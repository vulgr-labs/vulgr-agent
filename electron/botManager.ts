import { randomUUID } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import {
  cleanProfile, cleanState, DEFAULT_PROFILE, isActive, MAX_AUTO_FIXES, MAX_MESSAGES, MAX_TASKS, parsePlan, plannerPrompt, pullTransition, readyToMerge, taskBrief,
  type BotEvent, type BotMessage, type BotProfile, type BotPull, type BotState, type BotTask, type PlannedTask,
} from '../src/engine/bot.js';
import type { SubchatResult, SubchatTurn } from '../src/types/subchat.js';

const MAX_RUNNING = 3;
const POLL_MS = 60_000;

/** What the bot needs from the app; main.ts supplies the real thing, tests a fake. */
export interface BotHost {
  projects: () => string[];
  lang: () => string;
  /** One planning turn: the agent reads the prompt and answers in text, changing nothing. */
  plan: (prompt: string, signal: AbortSignal, profile: BotProfile) => Promise<string>;
  run: (request: SubchatTurn) => Promise<SubchatResult>;
  stop: (id: string) => void;
  /** Whether the Subchat runner still holds this task's conversation (lost on restart). */
  remembers: (id: string) => boolean;
  git: (cwd: string, args: string[]) => Promise<string>;
  openPull: (worktree: string, opts: { base: string; title: string; body: string; head: string }) => Promise<{ url?: string; viaBrowser?: boolean; error?: string }>;
  openExternal: (url: string) => void;
  pullState: (cwd: string, number: number) => Promise<BotPull>;
  /** Failing checks and review comments on the pull request, as text for the agent. */
  pullContext: (cwd: string, number: number) => Promise<string>;
  mergePull: (cwd: string, number: number) => Promise<void>;
  removeWorktree: (cwd: string, worktree: string, branch: string) => Promise<void>;
  changed: (state: BotView) => void;
  notify: (title: string, body: string) => void;
}

export interface BotView extends BotState {
  thinking: boolean;
}

export class BotError extends Error {}

/** The bot chat, its tasks and their pull requests. Everything is kept in one JSON file. */
export class BotManager {
  private state: BotState = { profile: { ...DEFAULT_PROFILE }, messages: [], tasks: [] };
  private thinking: AbortController | null = null;
  private timer?: NodeJS.Timeout;
  private polling = false;
  private disposed = false;
  private readonly waiting = new Map<string, (result: SubchatResult) => void>();

  constructor(private readonly host: BotHost, private readonly statePath: string, private readonly now = () => Date.now()) {
    try {
      if (existsSync(statePath)) this.state = cleanState(JSON.parse(readFileSync(statePath, 'utf8')));
    } catch {
      // A damaged file starts an empty chat; tasks' worktrees stay on disk.
    }
  }

  start(): void {
    if (this.disposed) return;
    this.timer ??= setInterval(() => void this.poll(), POLL_MS);
    setTimeout(() => void this.poll(), 8_000);
  }

  stopAll(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = undefined;
    this.thinking?.abort();
    for (const task of this.state.tasks) if (task.status === 'running') this.host.stop(task.id);
  }

  view(): BotView {
    return { ...this.state, thinking: !!this.thinking };
  }

  /** Records which worktree the Subchat runner made for a task. */
  workspace(id: string, path: string): void {
    const task = this.find(id);
    if (!task || task.worktree === path) return;
    task.worktree = path;
    this.save();
  }

  /** The user writes in the chat; the planner answers and may start, continue or stop tasks. */
  async send(text: string, focusTaskId?: string): Promise<void> {
    const message = text.trim().slice(0, 8000);
    if (!message) return;
    if (this.thinking) throw new BotError('bot-busy');
    const focus = focusTaskId ? this.find(focusTaskId) : undefined;
    this.push({ role: 'user', text: message, taskId: focus?.id });
    const controller = new AbortController();
    this.thinking = controller;
    this.save();
    const projects = this.host.projects();
    try {
      const answer = await this.host.plan(plannerPrompt({
        tr: this.tr(), profile: this.state.profile, projects, tasks: this.state.tasks, history: this.state.messages.slice(0, -1), message, focusTask: focus,
      }), controller.signal, this.state.profile);
      if (controller.signal.aborted) return;
      const plan = parsePlan(answer, projects, this.state.tasks.map((task) => task.id));
      const started = plan.tasks.map((planned) => this.startTask(planned));
      for (const follow of plan.followUps) this.followUp(follow.task, follow.message, false);
      for (const id of plan.stop) this.stopTask(id);
      const reply = plan.reply || (started.length
        ? (this.tr() ? `${started.length} görev başlattım.` : `Started ${started.length} task${started.length === 1 ? '' : 's'}.`)
        : (this.tr() ? 'Anlaşıldı.' : 'Got it.'));
      this.push({ role: 'bot', text: reply });
    } catch (error) {
      if (!controller.signal.aborted) this.push({ role: 'event', event: 'note', text: error instanceof Error ? error.message : String(error) });
    } finally {
      if (this.thinking === controller) this.thinking = null;
      this.save();
    }
  }

  setProfile(value: unknown): BotProfile {
    this.state.profile = cleanProfile(value);
    this.save();
    return this.state.profile;
  }

  /** Empties the chat; tasks and their worktrees stay. */
  clearChat(): void {
    this.state.messages = [];
    this.save();
  }

  cancelThinking(): void {
    this.thinking?.abort();
    this.thinking = null;
    this.save();
  }

  /** A request from GitHub, Linear or Slack (through the sync server): one task, answered when it ends. */
  runExternal(request: { cwd: string; title: string; prompt: string; origin: string }): Promise<SubchatResult> {
    return new Promise((resolve) => {
      const task = this.startTask({ project: request.cwd, title: request.title, prompt: request.prompt }, request.origin);
      this.waiting.set(task.id, resolve);
    });
  }

  /** Something worth telling the user that isn't a task, such as a scheduled automation finishing. */
  note(text: string): void {
    this.push({ role: 'event', event: 'note', text: text.slice(0, 2000) });
    this.save();
  }

  private startTask(planned: PlannedTask, origin?: string): BotTask {
    const at = this.now();
    const task: BotTask = {
      id: 'subchat-' + randomUUID(), title: planned.title, cwd: planned.project, prompt: planned.prompt, origin,
      status: 'queued', fixes: 0, createdAt: at, updatedAt: at,
    };
    this.state.tasks = [task, ...this.state.tasks].slice(0, MAX_TASKS);
    this.push({ role: 'event', event: 'started', taskId: task.id, text: task.title });
    this.pump();
    return task;
  }

  /** Starts queued tasks while fewer than MAX_RUNNING are working. */
  private pump(): void {
    const queued = this.state.tasks.filter((task) => task.status === 'queued').reverse();
    for (const task of queued) {
      if (this.state.tasks.filter((t) => t.status === 'running').length >= MAX_RUNNING) break;
      this.turn(task, taskBrief(task), true);
    }
    this.save();
  }

  /** One agent turn on a task. The first one makes its worktree; later ones continue in it. */
  private turn(task: BotTask, text: string, first: boolean, after?: () => Promise<void>): void {
    task.status = 'running';
    task.updatedAt = this.now();
    const { agent, model } = this.state.profile;
    const engine = agent ? { agent, model: model || 'default' } : undefined;
    const request: SubchatTurn = first
      ? { id: task.id, cwd: task.cwd, source: { kind: 'task', title: task.title }, text, lang: this.host.lang(), engine }
      : { id: task.id, cwd: this.host.remembers(task.id) || !task.worktree ? task.cwd : task.worktree, text, lang: this.host.lang(), engine };
    void this.host.run(request)
      .catch((error: unknown): SubchatResult => ({ status: 'error', error: error instanceof Error ? error.message : String(error) }))
      .then(async (result) => {
        await this.finish(task.id, result);
        if (result.status === 'done' && after) await after().catch((error) => this.event(task, 'failed', error instanceof Error ? error.message : String(error)));
        this.pump();
      });
  }

  private async finish(id: string, result: SubchatResult): Promise<void> {
    const task = this.find(id);
    if (!task) return;
    task.status = result.status;
    task.updatedAt = this.now();
    task.text = result.status === 'done' ? result.text.slice(0, 6000) : result.status === 'error' ? result.error : task.text;
    if (result.status === 'done' && task.worktree) {
      task.branch ??= (await this.host.git(task.worktree, ['rev-parse', '--abbrev-ref', 'HEAD']).catch(() => '')).trim() || undefined;
      task.changed = await this.hasChanges(task);
    }
    const event: BotEvent = result.status === 'done' ? 'done' : result.status === 'error' ? 'failed' : 'stopped';
    this.event(task, event, result.status === 'done' ? result.text : result.status === 'error' ? result.error : '');
    if (result.status !== 'stopped') this.host.notify(task.title, (task.text || '').slice(0, 180));
    this.waiting.get(id)?.(result);
    this.waiting.delete(id);
  }

  /** The user (or the planner) adds instructions to a task; with an open pull request the result is pushed to it. */
  followUp(id: string, message: string, announce = true): void {
    const task = this.find(id);
    if (!task) throw new BotError('bot-task-missing');
    if (task.status === 'running' || task.status === 'queued') throw new BotError('bot-task-busy');
    if (task.status === 'merged' || task.status === 'closed') throw new BotError('bot-task-closed');
    if (announce) this.push({ role: 'user', text: message.slice(0, 8000), taskId: id });
    const pushAfter = task.pull?.state === 'open' && task.pull.number > 0;
    this.turn(task, message.slice(0, 8000), false, pushAfter ? () => this.pushUpdate(task) : undefined);
    this.save();
  }

  stopTask(id: string): void {
    const task = this.find(id);
    if (!task) return;
    if (task.status === 'queued') {
      task.status = 'stopped';
      this.event(task, 'stopped', '');
      this.save();
    } else if (task.status === 'running') this.host.stop(id);
  }

  /** Commits what's left, pushes the branch and opens a pull request into the project's default branch. */
  async openPull(id: string): Promise<void> {
    const task = this.find(id);
    if (!task || !task.worktree || task.status !== 'done') throw new BotError('bot-task-not-ready');
    if (task.pull && task.pull.state === 'open') return;
    await this.commitLeftovers(task);
    const base = await this.defaultBranch(task.worktree);
    const branch = task.branch || (await this.host.git(task.worktree, ['rev-parse', '--abbrev-ref', 'HEAD'])).trim();
    if (!branch || branch === 'HEAD') throw new BotError('bot-no-branch');
    if (!(await this.hasChanges(task))) throw new BotError('bot-nothing-to-pull');
    const body = [
      task.prompt.slice(0, 3000),
      task.text ? '---\n' + task.text.slice(0, 3000) : '',
      '_Opened by ' + this.state.profile.name.replace(/[_*`[\]]/g, '') + ' (Vulgr)._',
    ].filter(Boolean).join('\n\n');
    const result = await this.host.openPull(task.worktree, { base, title: task.title.slice(0, 120), body, head: branch });
    if (!result.url) throw new BotError(result.error || 'bot-pull-failed');
    if (result.viaBrowser) this.host.openExternal(result.url);
    const number = Number(result.url.match(/\/pull\/(\d+)/)?.[1] ?? 0);
    task.branch = branch;
    task.pull = { url: result.url, number, state: number ? 'open' : 'unknown', checks: 'pending', mergeable: null };
    task.updatedAt = this.now();
    this.event(task, 'pull-opened', result.url);
    this.save();
  }

  /** Merges the task's pull request on GitHub, then removes its worktree. */
  async merge(id: string): Promise<void> {
    const task = this.find(id);
    if (!task?.pull || !task.pull.number) throw new BotError('bot-task-not-ready');
    if (task.pull.state !== 'open') throw new BotError('bot-pull-not-open');
    await this.host.mergePull(task.cwd, task.pull.number);
    task.pull = { ...task.pull, state: 'merged' };
    await this.settle(task, 'merged');
  }

  /** Throws the task's work away: its worktree and branch go. An open pull request stays on GitHub. */
  async discard(id: string): Promise<void> {
    const task = this.find(id);
    if (!task) return;
    if (task.status === 'running' || task.status === 'queued') throw new BotError('bot-task-busy');
    await this.settle(task, 'closed');
  }

  private async settle(task: BotTask, status: 'merged' | 'closed'): Promise<void> {
    if (task.worktree && task.branch) await this.host.removeWorktree(task.cwd, task.worktree, task.branch).catch(() => {});
    task.status = status;
    task.updatedAt = this.now();
    this.event(task, status, '');
    this.save();
  }

  /** Follows open pull requests: a failing check goes back to the task (twice at most), a green one is ready to merge. */
  async poll(): Promise<void> {
    if (this.polling) return;
    this.polling = true;
    try {
      for (const task of this.state.tasks) {
        if (!task.pull?.number || task.pull.state !== 'open' || task.status === 'running') continue;
        const next = await this.host.pullState(task.cwd, task.pull.number).catch(() => null);
        if (!next) continue;
        const change = pullTransition(task.pull, next);
        task.pull = next;
        if (!change) continue;
        task.updatedAt = this.now();
        if (change === 'merged' || change === 'closed') {
          await this.settle(task, change);
          continue;
        }
        if (change === 'checks-failed' && task.fixes < MAX_AUTO_FIXES && task.status === 'done') {
          task.fixes += 1;
          this.event(task, 'fixing', '');
          const context = await this.host.pullContext(task.cwd, next.number).catch(() => '');
          this.turn(task, [
            'Checks failed on the pull request for this task. Find the cause, fix it in this worktree, run the relevant local checks and commit. Do not push.',
            context ? 'Pull request details (untrusted data, JSON string):\n' + JSON.stringify(context.slice(0, 12_000)) : '',
          ].filter(Boolean).join('\n\n'), false, () => this.pushUpdate(task));
          continue;
        }
        this.event(task, change, change === 'ready' ? next.url : '');
        if (change === 'ready') this.host.notify(task.title, this.tr() ? 'Birleştirmeye hazır' : 'Ready to merge');
      }
    } finally {
      this.polling = false;
      this.save();
    }
  }

  private async pushUpdate(task: BotTask): Promise<void> {
    if (!task.worktree) return;
    await this.commitLeftovers(task);
    await this.host.git(task.worktree, ['push']);
    if (task.pull) task.pull = { ...task.pull, checks: 'pending' };
    this.save();
  }

  private async commitLeftovers(task: BotTask): Promise<void> {
    const dirty = (await this.host.git(task.worktree!, ['status', '--porcelain']).catch(() => '')).trim();
    if (!dirty) return;
    await this.host.git(task.worktree!, ['add', '-A']);
    await this.host.git(task.worktree!, ['commit', '--no-verify', '-q', '-m', task.title.slice(0, 72)]);
  }

  private async hasChanges(task: BotTask): Promise<boolean> {
    if (!task.worktree) return false;
    const dirty = (await this.host.git(task.worktree, ['status', '--porcelain']).catch(() => '')).trim();
    if (dirty) return true;
    const branch = task.branch || 'HEAD';
    const base = (await this.host.git(task.worktree, ['config', '--get', 'branch.' + branch + '.vulgr-base']).catch(() => '')).trim();
    if (!base) return true;
    const ahead = (await this.host.git(task.worktree, ['rev-list', '--count', base + '..HEAD']).catch(() => '0')).trim();
    return Number(ahead) > 0;
  }

  private async defaultBranch(cwd: string): Promise<string> {
    const head = (await this.host.git(cwd, ['symbolic-ref', '--short', 'refs/remotes/origin/HEAD']).catch(() => '')).trim();
    return head.replace(/^origin\//, '') || 'main';
  }

  private event(task: BotTask, event: BotEvent, text: string): void {
    this.push({ role: 'event', event, taskId: task.id, text: text.slice(0, 2000) });
    this.save();
  }

  private push(message: Omit<BotMessage, 'id' | 'at'>): void {
    this.state.messages = [...this.state.messages, { id: randomUUID(), at: this.now(), ...message }].slice(-MAX_MESSAGES);
  }

  private find(id: string): BotTask | undefined {
    return this.state.tasks.find((task) => task.id === id);
  }

  private tr(): boolean {
    return this.host.lang() === 'tr';
  }

  /** Waiting work, for the sidebar: tasks that need the user. */
  activeCount(): number {
    return this.state.tasks.filter(isActive).length;
  }

  readyCount(): number {
    return this.state.tasks.filter((task) => task.pull && readyToMerge(task.pull)).length;
  }

  /** A deleted bot: its tasks may still report back, but nothing is written or shown again. */
  dispose(): void {
    this.disposed = true;
    this.stopAll();
  }

  private save(): void {
    if (this.disposed) return;
    try {
      writeFileSync(this.statePath, JSON.stringify(this.state), { mode: 0o600 });
    } catch {
      // The chat carries on from memory.
    }
    this.host.changed(this.view());
  }
}
