import { randomUUID } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import {
  cleanAutomations, githubEvents, scheduleDue, triggerLabel, unseenEvents,
  type Automation, type AutomationRun,
} from '../src/engine/automations.js';
import type { GitHubRepositoryStatus, SubchatResult, SubchatSource, SubchatTurn } from '../src/types/subchat.js';

const TICK_MS = 60_000;
const GITHUB_POLL_MS = 5 * 60_000;
const MAX_RUNNING = 2;
const MAX_HISTORY = 50;

interface State {
  lastRun: Record<string, number>;
  seen: Record<string, string[]>;
  runs: AutomationRun[];
}

export interface AutomationHost {
  automations: () => Automation[];
  run: (request: SubchatTurn) => Promise<SubchatResult>;
  stop: (id: string) => void;
  repositoryStatus: (cwd: string) => Promise<GitHubRepositoryStatus>;
  /** Shown when a run ends; the host decides whether to raise a system notification. */
  notify: (run: AutomationRun) => void;
  changed: (runs: AutomationRun[]) => void;
  lang: () => string;
}

/** Starts automations while the app is open. Run history and trigger bookkeeping live in one JSON file. */
export class AutomationScheduler {
  private state: State = { lastRun: {}, seen: {}, runs: [] };
  private timer?: NodeJS.Timeout;
  private lastPoll = 0;
  private ticking = false;
  private readonly workspaces = new Map<string, string>();

  constructor(private readonly host: AutomationHost, private readonly statePath: string, private readonly now = () => Date.now()) {
    try {
      if (existsSync(statePath)) {
        const saved = JSON.parse(readFileSync(statePath, 'utf8')) as Partial<State>;
        this.state = {
          lastRun: saved.lastRun ?? {},
          seen: saved.seen ?? {},
          // A run that was going when the app quit didn't finish.
          runs: (saved.runs ?? []).map((run) => run.status === 'running' ? { ...run, status: 'stopped' as const } : run),
        };
      }
    } catch {
      // Start fresh: the worst case is a GitHub trigger re-recording what's open.
    }
  }

  start(): void {
    this.timer ??= setInterval(() => void this.tick(), TICK_MS);
    setTimeout(() => void this.tick(), 5_000);
  }

  stopAll(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = undefined;
    for (const run of this.state.runs) if (run.status === 'running') this.host.stop(run.id);
  }

  runs(): AutomationRun[] {
    return this.state.runs.map((run) => ({ ...run, worktree: run.worktree ?? this.workspaces.get(run.id) }));
  }

  /** The Subchat runner reports each run's worktree; keep it for the history. */
  workspace(id: string, path: string): void {
    if (!this.state.runs.some((run) => run.id === id)) return;
    this.workspaces.set(id, path);
  }

  stop(id: string): void {
    if (this.state.runs.some((run) => run.id === id && run.status === 'running')) this.host.stop(id);
  }

  /** Forget runs and bookkeeping of automations that no longer exist. */
  prune(): void {
    const ids = new Set(this.host.automations().map((a) => a.id));
    for (const key of Object.keys(this.state.lastRun)) if (!ids.has(key)) delete this.state.lastRun[key];
    for (const key of Object.keys(this.state.seen)) if (!ids.has(key)) delete this.state.seen[key];
    this.save();
  }

  runNow(id: string): AutomationRun | null {
    const automation = this.list().find((a) => a.id === id);
    if (!automation || this.busy(automation.id)) return null;
    if (automation.trigger.kind === 'pull-opened' || automation.trigger.kind === 'ci-failed') {
      // Nothing to react to on demand: look at GitHub now instead of waiting for the next poll.
      this.lastPoll = 0;
      void this.tick();
      return null;
    }
    return this.launch(automation, { kind: 'task', title: automation.name }, triggerLabel(automation.trigger, this.host.lang() === 'tr'));
  }

  private list(): Automation[] {
    return cleanAutomations(this.host.automations());
  }

  private busy(automationId: string): boolean {
    return this.state.runs.some((run) => run.automationId === automationId && run.status === 'running');
  }

  private running(): number {
    return this.state.runs.filter((run) => run.status === 'running').length;
  }

  async tick(): Promise<void> {
    if (this.ticking) return;
    this.ticking = true;
    try {
      const now = this.now();
      const automations = this.list().filter((a) => a.enabled);
      for (const automation of automations) {
        if (this.running() >= MAX_RUNNING) break;
        if (!this.busy(automation.id) && scheduleDue(automation, this.state.lastRun[automation.id], new Date(now))) {
          this.launch(automation, { kind: 'task', title: automation.name }, triggerLabel(automation.trigger, this.host.lang() === 'tr'));
        }
      }
      if (now - this.lastPoll < GITHUB_POLL_MS) return;
      const watching = automations.filter((a) => a.trigger.kind === 'pull-opened' || a.trigger.kind === 'ci-failed');
      if (!watching.length) return;
      this.lastPoll = now;
      const statuses = new Map<string, Promise<GitHubRepositoryStatus | null>>();
      for (const automation of watching) {
        if (!statuses.has(automation.cwd)) statuses.set(automation.cwd, this.host.repositoryStatus(automation.cwd).catch(() => null));
        const status = await statuses.get(automation.cwd)!;
        const events = status && githubEvents(automation.trigger, status);
        if (!events) continue;
        const { fresh, seen } = unseenEvents(events, this.state.seen[automation.id]);
        const later = new Set<string>();
        // Oldest first, and only as many as may run; the rest stay unseen for the next poll.
        for (const event of fresh.reverse()) {
          if (this.running() >= MAX_RUNNING || this.busy(automation.id)) later.add(event.key);
          else this.launch(automation, event.source, event.subject);
        }
        this.state.seen[automation.id] = seen.filter((key) => !later.has(key));
      }
      this.save();
    } finally {
      this.ticking = false;
    }
  }

  /** A run that didn't come from an automation (a bot request), kept in the same history. */
  runExternal(task: { key: string; name: string; subject: string; cwd: string; source: SubchatSource; text: string }): Promise<SubchatResult> {
    return new Promise((resolve) => {
      this.launch({ id: task.key, name: task.name, cwd: task.cwd, prompt: task.text }, task.source, task.subject, resolve);
    });
  }

  private launch(
    automation: Pick<Automation, 'id' | 'name' | 'cwd' | 'prompt' | 'profileId'>, source: SubchatSource, subject: string,
    done?: (result: SubchatResult) => void,
  ): AutomationRun {
    const run: AutomationRun = {
      id: 'subchat-' + randomUUID(), automationId: automation.id, name: automation.name, subject,
      startedAt: this.now(), status: 'running',
    };
    this.state.lastRun[automation.id] = run.startedAt;
    this.state.runs = [run, ...this.state.runs].slice(0, MAX_HISTORY);
    this.save();
    this.host.changed(this.runs());
    void this.host.run({
      id: run.id, cwd: automation.cwd, profileId: automation.profileId, source, text: automation.prompt, lang: this.host.lang(),
    }).catch((error: unknown): SubchatResult => ({ status: 'error', error: error instanceof Error ? error.message : String(error) }))
      .then((result) => { this.finish(run.id, result); done?.(result); });
    return run;
  }

  private finish(id: string, result: SubchatResult): void {
    const run = this.state.runs.find((item) => item.id === id);
    if (!run) return;
    run.finishedAt = this.now();
    run.status = result.status;
    if (result.status === 'done') run.text = result.text.slice(0, 4000);
    if (result.status === 'error') run.error = result.error;
    run.worktree = this.workspaces.get(id);
    this.save();
    this.host.changed(this.runs());
    this.host.notify({ ...run });
  }

  private save(): void {
    try {
      writeFileSync(this.statePath, JSON.stringify(this.state), { mode: 0o600 });
    } catch {
      // History is a convenience; scheduling carries on from memory.
    }
  }
}
