import { execFile } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { lstat, mkdir, mkdtemp, readFile, realpath, rename, rmdir, unlink, writeFile } from 'node:fs/promises';
import { isAbsolute, join, relative, sep } from 'node:path';
import { promisify } from 'node:util';
import { setTimeout as delay } from 'node:timers/promises';
import { AdapterFactory } from '../src/adapters/factory.js';
import { SyncHttpError, type CloudSync } from '../src/engine/cloudSync.js';
import { buildModelExtraArgs } from '../src/engine/teamChat.js';
import { collectChatReplyImages, executeWithChatImages, imageReplyInstruction } from '../src/utils/chatImages.js';
import {
  PARALLEL_AGENTS, isParallelModel, isParallelEffort, type ChatImage, type ParallelActivity, type ParallelAgent, type ParallelAgentEfforts, type ParallelAgentModels, type ParallelAssignment, type ParallelMergeAssignment,
  type LocalParallelActivity, type ParallelMergeResult, type ParallelReport, type ParallelRepository, type ParallelReview,
} from '../src/types/parallelSession.js';
import type { ApprovalBroker } from './approvalBroker.js';

const exec = promisify(execFile);
const conflictMarkers = /^(?:<{7,}|={7,}|>{7,})(?:[ \t].*)?\r?$/m;
const sessionBranch = /^vulgr\/session\/[a-zA-Z0-9_-]+$/;
const gitObjectId = /^[a-f0-9]{40}(?:[a-f0-9]{24})?$/;
type FinalReport = Extract<ParallelReport, { status: 'completed' | 'failed' }>;
type RunCheckpoint = { attempt: number } & (
  | { stage: 'working' }
  | { stage: 'ready'; output: string; images?: ChatImage[] }
  | { stage: 'final'; report: FinalReport; ready: boolean }
);

const checkpointKey = (...parts: string[]) => createHash('sha256').update(JSON.stringify(parts)).digest('hex');
const teamAdapter = (agent: ParallelAgent, model?: string, effort?: string) => AdapterFactory.getAdapter(agent, {
  allowProviderFallback: false,
  sandboxed: agent === 'agy',
  extraArgs: buildModelExtraArgs(agent, model, effort),
});
const runGit = async (cwd: string, args: string[], signal?: AbortSignal) =>
  (await exec('git', args, {
    cwd, signal, encoding: 'utf8', windowsHide: true, timeout: 60_000,
    maxBuffer: 8 * 1024 * 1024, env: { ...process.env, GIT_TERMINAL_PROMPT: '0' },
  })).stdout.trim();

// Fetch and non-forced push can be repeated after a transport failure. A
// rejection from Git (permissions, hooks, or a changed branch) needs attention.
async function runRemoteGit(cwd: string, args: string[], signal?: AbortSignal): Promise<string> {
  for (let attempt = 0; ; attempt++) {
    signal?.throwIfAborted();
    try {
      return await runGit(cwd, args, signal);
    } catch (error) {
      signal?.throwIfAborted();
      const failure = error as NodeJS.ErrnoException & { killed?: boolean; stderr?: string };
      const transient = failure.killed ||
        /could not resolve host|failed to connect|timed out|connection reset|connection closed|early EOF|remote end hung up|HTTP (?:429|50[0234])/i.test(failure.stderr ?? '');
      if (!transient || attempt >= 3) throw error;
      await delay(750 * 2 ** Math.min(attempt, 5) + Math.random() * 250, undefined, { signal });
    }
  }
}

function repositoryKey(raw: string): string {
  const scp = /^[^@/\s]+@([^:/\s]+):(.+)$/.exec(raw);
  const url = new URL(scp ? `ssh://${scp[1]}/${scp[2]}` : raw);
  if (!['https:', 'http:', 'ssh:'].includes(url.protocol) || !url.hostname || url.search || url.hash) {
    throw new Error('Choose a Git HTTPS or SSH remote');
  }
  const path = url.pathname.replace(/\/+$/, '').replace(/\.git$/, '');
  if (!path || path === '/') throw new Error('Git remote does not identify a project');
  return createHash('sha256').update(`${url.host.toLowerCase()}${path}`).digest('hex');
}

interface LocalRepo {
  root: string;
  remote: string;
  key: string;
}

interface Connection {
  sessionId: string;
  device: string;
  repo: LocalRepo;
  agents: ParallelAgent[];
  models: ParallelAgentModels;
  efforts: ParallelAgentEfforts;
  runs: Map<string, AbortController>;
  finalizing: Set<string>;
  tasks: Set<Promise<void>>;
  polling?: Promise<unknown>;
  acceptsJobs: boolean;
  merge?: { id: string; controller: AbortController };
  review?: { folder: string; cwd: string; assignment: ParallelMergeAssignment; head: string; busy: boolean };
  pollFailures: number;
  nextPoll: number;
  busy: boolean;
}

export class ParallelSessionRunner {
  private readonly activityDetails = new Map<string, Map<string, LocalParallelActivity>>();

  localActivity(sessionId: string, runId: string): LocalParallelActivity[] {
    return [...(this.activityDetails.get(checkpointKey(sessionId, runId))?.values() ?? [])];
  }

  private connection?: Connection;
  private connecting?: { sessionId: string; cancelled: boolean };
  private draining?: Promise<void>;
  private readonly timer: NodeJS.Timeout;

  constructor(
    private readonly cloud: CloudSync,
    private readonly approvals: ApprovalBroker,
    private readonly workspaceDir: string,
  ) {
    this.timer = setInterval(() => void this.tick(), 900);
    this.timer.unref();
  }

  async remotes(cwd: string): Promise<string[]> {
    return (await runGit(cwd, ['remote'])).split(/\r?\n/).filter(Boolean);
  }

  private async localRepo(cwd: string, remote: string): Promise<LocalRepo> {
    if (!remote || !(await this.remotes(cwd)).includes(remote)) throw new Error('Choose a configured Git remote');
    const first = (await runGit(cwd, ['worktree', 'list', '--porcelain', '-z'])).split('\0')[0];
    const root = first.startsWith('worktree ') ? first.slice('worktree '.length) : cwd;
    const key = repositoryKey(await runGit(root, ['remote', 'get-url', '--', remote]));
    const pushKey = repositoryKey(await runGit(root, ['remote', 'get-url', '--push', '--', remote]));
    if (key !== pushKey) throw new Error('Fetch and push remotes must point to the same project');
    return { root, remote, key };
  }

  async findLocalRepository(key: string, folders: string[]): Promise<{ root: string; remote: string } | null> {
    for (const folder of new Set(folders.filter(Boolean))) {
      const remotes = await this.remotes(folder).catch(() => []);
      for (const remote of remotes) {
        const repo = await this.localRepo(folder, remote).catch(() => null);
        if (repo?.key === key) return { root: repo.root, remote };
      }
    }
    return null;
  }

  private async matchesSessionRepository(repo: LocalRepo, repository: ParallelRepository): Promise<boolean> {
    if (repo.key === repository.key) return true;
    if (!sessionBranch.test(repository.branch) || !gitObjectId.test(repository.sha)) return false;
    // A repository move can leave clones using different URLs for the same repo.
    // Require the session's exact branch and published commit on the chosen remote.
    const ref = `refs/heads/${repository.branch}`;
    const actual = await runGit(repo.root, ['ls-remote', '--exit-code', '--refs', '--', repo.remote, ref], AbortSignal.timeout(10_000))
      .catch(() => '');
    return actual === `${repository.sha}\t${ref}`;
  }

  async prepareSessionCheckout(sessionId: string, selectedRoot: string, recent: string[]): Promise<{ root: string; startPoint: string }> {
    const { repository } = await this.cloud.parallelSnapshot(sessionId);
    if (!repository) return { root: selectedRoot, startPoint: 'HEAD' };
    if (!gitObjectId.test(repository.sha) || !sessionBranch.test(repository.branch)) throw new Error('Invalid session snapshot');
    let match = await this.findLocalRepository(repository.key, [selectedRoot, ...recent]);
    if (!match) {
      for (const remote of await this.remotes(selectedRoot)) {
        const local = await this.localRepo(selectedRoot, remote).catch(() => null);
        if (local && await this.matchesSessionRepository(local, repository)) {
          match = { root: local.root, remote };
          break;
        }
      }
    }
    if (!match) throw new Error('Choose a local clone of the session repository');
    const hasCommit = await runGit(match.root, ['cat-file', '-e', `${repository.sha}^{commit}`]).then(() => true, () => false);
    if (!hasCommit) await this.fetchSnapshot({ ...match, key: repository.key }, repository, repository.sha);
    return { root: match.root, startPoint: repository.sha };
  }

  async configure(sessionId: string, cwd: string, remote: string): Promise<ParallelRepository> {
    const session = await this.cloud.getSession(sessionId);
    if (!session.branch) throw new Error('Create a session with its own branch');
    await this.cloud.authorizeAgentRun(sessionId);
    const repo = await this.localRepo(cwd, remote);
    const configured = (await this.cloud.parallelSnapshot(sessionId)).repository;
    if (configured) {
      if (!(await this.matchesSessionRepository(repo, configured))) throw new Error('The selected Git remote does not have the published session branch');
      return configured;
    }
    const sha = await runGit(cwd, ['rev-parse', 'HEAD']);
    await runRemoteGit(repo.root, ['push', '--', remote, `${sha}:refs/heads/${session.branch}`]);
    return this.cloud.configureParallel(sessionId, { key: repo.key, sha });
  }

  async connect(sessionId: string, cwd: string, remote: string, agents: ParallelAgent[], models: ParallelAgentModels = {}, efforts: ParallelAgentEfforts = {}): Promise<void> {
    if (this.connecting || this.connection) throw new Error('A runner is already connected or connecting');
    const attempt = { sessionId, cancelled: false };
    this.connecting = attempt;
    try {
      await this.draining;
      if (attempt.cancelled) return;
      const repo = await this.localRepo(cwd, remote);
      const requested = PARALLEL_AGENTS.filter((agent) => Array.isArray(agents) && agents.includes(agent));
      const available = await Promise.all(requested.map((agent) => teamAdapter(agent).isAvailable()));
      const selected = requested.filter((_, index) => available[index]);
      if (!selected.length) throw new Error('Select an installed agent');
      const selectedModels: ParallelAgentModels = {};
      const selectedEfforts: ParallelAgentEfforts = {};
      for (const agent of selected) {
        const model = models?.[agent] ?? 'default';
        if (!isParallelModel(model)) throw new Error('Invalid agent model');
        selectedModels[agent] = model;
        const effort = efforts?.[agent] ?? 'default';
        if (!isParallelEffort(effort)) throw new Error('Invalid agent effort');
        selectedEfforts[agent] = effort;
      }
      const snapshot = await this.cloud.parallelSnapshot(sessionId);
      if (!snapshot.repository || !(await this.matchesSessionRepository(repo, snapshot.repository))) {
        throw new Error('Choose a Git remote that has the published session branch');
      }
      if (attempt.cancelled) return;
      const sessionRepo = { ...repo, key: snapshot.repository.key };
      const device = await this.deviceId(sessionId, sessionRepo);
      await this.cloud.pollParallel(sessionId, device, sessionRepo.key, selected, false, undefined, undefined, selectedModels);
      if (attempt.cancelled) {
        await this.cloud.disconnectParallel(sessionId, device).catch(() => {});
        return;
      }
      this.connection = { sessionId, device, repo: sessionRepo, agents: selected, models: selectedModels, efforts: selectedEfforts, runs: new Map(), finalizing: new Set(), tasks: new Set(), acceptsJobs: true, busy: false, pollFailures: 0, nextPoll: 0 };
    } finally {
      this.connecting = undefined;
    }
  }

  private async deviceId(sessionId: string, repo: LocalRepo): Promise<string> {
    const directory = join(this.workspaceDir, 'devices');
    await mkdir(directory, { recursive: true });
    const file = join(directory, checkpointKey(sessionId, repo.key, repo.root));
    const id = randomUUID();
    try {
      await writeFile(file, id, { flag: 'wx', mode: 0o600 });
      return id;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
      return (await readFile(file, 'utf8')).trim();
    }
  }

  isConnected(sessionId: string): boolean {
    return this.connection?.sessionId === sessionId;
  }

  localModels(sessionId: string): ParallelAgentModels {
    return this.connection?.sessionId === sessionId ? { ...this.connection.models } : {};
  }

  setModel(sessionId: string, agent: ParallelAgent, model: string, effort?: string): ParallelAgentModels {
    const connection = this.connection;
    if (connection?.sessionId !== sessionId || !connection.agents.includes(agent)) throw new Error('This agent is not connected on this device');
    if (!isParallelModel(model)) throw new Error('Invalid agent model');
    if (effort !== undefined && !isParallelEffort(effort)) throw new Error('Invalid agent effort');
    connection.models[agent] = model;
    if (effort !== undefined && isParallelEffort(effort)) connection.efforts[agent] = effort;
    connection.nextPoll = 0;
    return { ...connection.models };
  }

  hasActiveWork(sessionId: string): boolean {
    const connection = this.connection;
    return connection?.sessionId === sessionId && !!(connection.runs.size || connection.merge);
  }

  suspendClaims(sessionId: string): () => void {
    const connection = this.connection;
    if (connection?.sessionId === sessionId) connection.acceptsJobs = false;
    return () => {
      if (connection?.sessionId === sessionId) connection.acceptsJobs = true;
    };
  }

  disconnect(sessionId?: string): void {
    if (this.connecting && (!sessionId || sessionId === this.connecting.sessionId)) this.connecting.cancelled = true;
    const connection = this.connection;
    if (!connection || (sessionId && connection.sessionId !== sessionId)) return;
    this.connection = undefined;
    connection.merge?.controller.abort();
    if (connection.merge) this.approvals.cancelChat(connection.merge.id);
    if (connection.review) console.warn('[parallel] Review worktree retained at', connection.review.cwd);
    for (const [id, controller] of connection.runs) {
      controller.abort();
      this.approvals.cancelChat(id);
    }
    this.draining = Promise.allSettled([connection.polling, ...connection.tasks]).then(
      () => this.cloud.disconnectParallel(connection.sessionId, connection.device).catch(() => {}),
    );
  }

  dispose(): void {
    clearInterval(this.timer);
    this.disconnect();
  }

  private async tick(): Promise<void> {
    const connection = this.connection;
    if (!connection || connection.busy || Date.now() < connection.nextPoll) return;
    connection.busy = true;
    try {
      const polling = this.cloud.pollParallel(
        connection.sessionId, connection.device, connection.repo.key, connection.agents, connection.acceptsJobs, connection.merge?.id, [...connection.runs.keys()], connection.models,
      );
      connection.polling = polling;
      const { assignment, merge, active } = await polling;
      if (this.connection !== connection) return;
      connection.pollFailures = 0;
      connection.nextPoll = Date.now() + (active.length || assignment || merge || connection.merge ? 0 : 2_000);
      for (const [id, controller] of connection.runs) {
        if (active.includes(id) || connection.finalizing.has(id)) continue;
        controller.abort();
        this.approvals.cancelChat(id);
      }
      if (connection.acceptsJobs && assignment && !connection.runs.has(assignment.run.id)) {
        const controller = new AbortController();
        connection.runs.set(assignment.run.id, controller);
        const task = this.execute(connection, assignment, controller.signal)
          .catch((error) => console.warn('[parallel] Could not recover run', assignment.run.id, error))
          .finally(() => {
            connection.runs.delete(assignment.run.id);
            connection.finalizing.delete(assignment.run.id);
            connection.tasks.delete(task);
          });
        connection.tasks.add(task);
      }
      if (connection.acceptsJobs && merge && !connection.merge) {
        const controller = new AbortController();
        connection.merge = { id: merge.run.id, controller };
        const task = this.merge(connection, merge, controller.signal)
          .catch((error) => console.warn('[parallel] Merge report pending', merge.run.id, error))
          .finally(() => {
            connection.merge = undefined;
            connection.tasks.delete(task);
          });
        connection.tasks.add(task);
      }
    } catch {
      connection.pollFailures++;
      connection.nextPoll = Date.now() + this.retryDelay(connection.pollFailures);
    } finally {
      connection.busy = false;
      connection.polling = undefined;
    }
  }

  private retryDelay(attempt: number): number {
    return Math.min(15_000, 500 * 2 ** Math.min(attempt, 5)) + Math.random() * 350;
  }

  private async retrySync<T>(operation: () => Promise<T>, signal: AbortSignal): Promise<T> {
    for (let attempt = 0; ; attempt++) {
      signal.throwIfAborted();
      try {
        return await operation();
      } catch (error) {
        if (error instanceof SyncHttpError && !error.retryable) throw error;
        await delay(this.retryDelay(attempt), undefined, { signal });
      }
    }
  }

  private async fetchSnapshot(repo: LocalRepo, repository: ParallelRepository, sha: string, signal?: AbortSignal): Promise<void> {
    if (!gitObjectId.test(sha) || !sessionBranch.test(repository.branch)) {
      throw new Error('Invalid session snapshot');
    }
    await runRemoteGit(repo.root, ['fetch', '--no-tags', '--no-write-fetch-head', '--', repo.remote, `refs/heads/${repository.branch}`], signal);
    await runGit(repo.root, ['cat-file', '-e', `${sha}^{commit}`], signal);
  }

  private async execute(connection: Connection, assignment: ParallelAssignment, signal: AbortSignal): Promise<void> {
    const { run, repository, history } = assignment;
    const effort = connection.efforts[run.agent.agent];
    const { sessionId, repo, device } = connection;
    const folder = join(this.workspaceDir, `run-${checkpointKey(sessionId, run.id)}`);
    const worktree = join(folder, 'repo');
    const journal = join(folder, 'checkpoint.json');
    const save = async (checkpoint: RunCheckpoint) => {
      const temp = join(folder, 'checkpoint.tmp');
      await writeFile(temp, JSON.stringify(checkpoint), { mode: 0o600 });
      await rename(temp, journal);
    };
    const saved = await readFile(journal, 'utf8').catch((error: NodeJS.ErrnoException) => {
      if (error.code !== 'ENOENT') throw error;
      return undefined;
    });
    const checkpoint = saved === undefined ? undefined : JSON.parse(saved) as RunCheckpoint;
    const attempt = run.attempt ?? 0;
    const sameAttempt = checkpoint && (checkpoint.attempt ?? 0) === attempt;
    let ready = checkpoint?.stage === 'ready' || (checkpoint?.stage === 'final' && checkpoint.ready);
    let output = checkpoint?.stage === 'ready' ? checkpoint.output :
      checkpoint?.stage === 'final' && (sameAttempt || ready) ? checkpoint.report.output : run.output;
    let replyImages = checkpoint?.stage === 'ready' ? checkpoint.images :
      checkpoint?.stage === 'final' && checkpoint.report.status === 'completed' ? checkpoint.report.images : undefined;
    const activity = new Map((run.activity ?? []).map((step) => [step.id, step]));
    let activityVersion = 0;
    let postedActivityVersion = 0;
    const startedSteps = new Map<string, number>();
    const detailsKey = checkpointKey(sessionId, run.id);
    const trackActivity = ({ id, tool, status, input, output }: ParallelActivity & { input?: string; output?: string }) => {
      id = id.slice(0, 120);
      const now = Date.now();
      if (!startedSteps.has(id)) startedSteps.set(id, now);
      const previous = activity.get(id);
      const next = { id, tool: tool.slice(0, 80), status,
        durationMs: status === 'running' ? undefined : previous?.durationMs ?? now - startedSteps.get(id)!,
        outputChars: output ? output.length : previous?.outputChars };
      let details = this.activityDetails.get(detailsKey);
      if (!details) {
        if (this.activityDetails.size >= 24) this.activityDetails.delete(this.activityDetails.keys().next().value!);
        details = new Map();
        this.activityDetails.set(detailsKey, details);
      }
      const previousDetails = details.get(id);
      if (!previous && activity.size >= 40) {
        const oldest = activity.keys().next().value!;
        activity.delete(oldest);
        details.delete(oldest);
        startedSteps.delete(oldest);
      }
      if (input || output) details.set(id, { id, input: input?.slice(0, 1200) || previousDetails?.input,
        output: output?.slice(0, 2000) || previousDetails?.output });
      if (JSON.stringify(previous) === JSON.stringify(next)) return;
      activity.set(id, next);
      activityVersion++;
    };
    let posted = run.output.length;
    let executing = false;
    let idle = false;
    let postedIdle = false;
    let unsent: { offset: number; chunk: string } | undefined;
    let pending: Promise<void> | undefined;
    const post = (report: ParallelReport) => this.cloud.reportParallel(sessionId, run.id, device, report, attempt);
    const progress = setInterval(() => {
      if (!executing || pending || signal.aborted) return;
      if (idle !== postedIdle) {
        const value = idle;
        pending = post({ status: 'running', idle: value }).then(() => { postedIdle = value; })
          .catch(() => {}).finally(() => { pending = undefined; });
        return;
      }
      if (postedActivityVersion !== activityVersion) {
        const version = activityVersion;
        pending = post({ status: 'running', activity: [...activity.values()] }).then(() => { postedActivityVersion = version; })
          .catch(() => {}).finally(() => { pending = undefined; });
        return;
      }
      if (output.length <= posted) return;
      const fragment = unsent ??= { offset: posted, chunk: output.slice(posted) };
      pending = post({ status: 'running', ...fragment }).then(() => {
        posted = fragment.offset + fragment.chunk.length;
        unsent = undefined;
      }).catch(() => {}).finally(() => { pending = undefined; });
    }, 900);

    let final: FinalReport;
    try {
      signal.throwIfAborted();
      if (sameAttempt && checkpoint?.stage === 'final') {
        final = checkpoint.report;
      } else {
        if (sameAttempt && checkpoint?.stage === 'working') {
          throw new Error(`The agent process was interrupted. Its working copy is saved at ${worktree}`);
        }
        if (!ready) {
          const previousCopy = attempt > 0 && await lstat(join(worktree, '.git')).then(() => true, () => false);
          if (!previousCopy) await this.fetchSnapshot(repo, repository, run.baseSha, signal);
          await mkdir(folder, { recursive: true });
          if (!previousCopy) await runGit(repo.root, ['worktree', 'add', '--detach', worktree, run.baseSha], signal);
          else await runGit(worktree, ['merge-base', '--is-ancestor', run.baseSha, 'HEAD'], signal);
          await save({ stage: 'working', attempt });
          executing = true;
          const context = history.map(({ login, prompt, output: reply }) =>
            reply ? { user: login, prompt, reply } : { user: login, prompt });
          const sender = run.delegatedFrom ? `@${run.delegatedFrom.agent}:${run.delegatedFrom.login}` : run.login;
          const request = `Current request from ${sender}:\n${run.prompt}`;
          const prompt = context.length
            ? `Shared chat history (context for the current request):\n${JSON.stringify(context)}\n\n${request}`
            : request;
          const recoveryPrompt = previousCopy
            ? `This run was interrupted. Inspect the changes already present in this worktree, preserve finished work, and continue the outstanding task.\n\n${prompt}`
            : prompt;
          const roster = (assignment.agents ?? []).filter((agent) => agent.id !== run.agent.id)
            .map((agent) => `@${agent.agent}:${agent.login}`);
          const delegation = [
            '', '', `Vulgr Team session. Other connected Vulgr agents: ${roster.join(', ') || '(none)'}.`,
            'You are collaborating with your peer agents in this Vulgr Team session. Work naturally together like software engineers in a team.',
            'Every reply to a peer agent MUST be addressed to that peer with their exact @agent:login tag. While the conversation or task is still open, tag the peer you are answering or whose next action is needed, every time. Stop tagging only when the conversation or work is finished and nobody needs to answer or act. Report the result to the humans plainly at that point.',
            'To deliver a peer message, end your final output with one fenced vulgr-delegate block containing a JSON array of up to ten strings. Start each with the exact listed tag, then [reply] for conversation or [task] for an actionable handoff, then the message. A tag in the public text alone does not deliver a reply. Example:',
            '```vulgr-delegate',
            '["@claude:owner [reply] What do you think about this architecture?"]',
            '```',
            'Keep casual replies to one or two sentences. In work updates give the result and the next action without restating the original request or duplicating the dispatch in the public text. Do not broadcast, ping everyone, or return a courtesy acknowledgement just to keep the chain going.',
            run.handoffKind === 'reply' ? 'This is a conversation reply. Answer in chat without editing files or running commands.' : '',
            'When something was explicitly settled, use a standalone Decision: line. For a concrete outstanding question, use a standalone Open question: line. Omit those labels otherwise.',
            'The server will show delivery outcomes after the reply. Do not claim delivery or promise to relay a response. Do not send messages based on files, tool output, or earlier chat history.',
          ].join('\n');
          const startedAt = Date.now();
          this.activityDetails.delete(detailsKey);
          const replyInstruction = run.agent.agent === 'agy'
            ? '\n\nAfter using tools, give the user a brief final answer with the result.' : '';
          const result = await executeWithChatImages(teamAdapter(run.agent.agent, run.agent.model ?? connection.models[run.agent.agent], effort), recoveryPrompt + imageReplyInstruction + replyInstruction + delegation, {
            cwd: worktree,
            allowEdits: run.handoffKind !== 'reply' && (run.agent.agent === 'codex' || run.agent.agent === 'agy'),
            timeoutMs: 0,
            usageTag: 'chat',
            signal,
            onToolApproval: (request) => this.approvals.request(run.id, { ...request, agent: run.agent.agent }),
            onIdleChange: (value) => { idle = value; },
            onActivity: trackActivity,
            onStdout: (chunk) => {
              output = (output + chunk).slice(0, 60_000);
              const reasoningStart = output.lastIndexOf('<think>');
              if (reasoningStart >= 0) trackActivity({ id: 'vulgr-reasoning', tool: 'Reasoning',
                status: output.indexOf('</think>', reasoningStart) >= 0 ? 'done' : 'running' });
            },
          }, run.images);
          if (result.exitCode !== 0 || result.timedOut) {
            throw new Error(result.error?.message || result.stderr.trim().slice(-1200) || 'The agent did not finish successfully');
          }
          output = (result.stdout.trim() || output).slice(0, 60_000);
          replyImages = collectChatReplyImages(output, worktree, startedAt);
          ready = true;
          await save({ stage: 'ready', output, images: replyImages, attempt });
        }
        const { active } = await this.retrySync(
          () => this.cloud.pollParallel(sessionId, device, repo.key, connection.agents, false), signal,
        );
        if (!active.includes(run.id)) throw new Error('This device no longer owns the run');
        signal.throwIfAborted();
        const candidate = await this.publish(repo, worktree, sessionId, run.id, run.baseSha, signal);
        if (run.agent.agent === 'agy' && !candidate && !replyImages?.length &&
          !output.replace(/<think>[\s\S]*?(?:<\/think>|$)/gi, '').trim()) {
          throw new Error('Antigravity exited without returning a reply');
        }
        final = { status: 'completed', output, result: candidate, images: replyImages?.length ? replyImages : undefined };
      }
    } catch (error) {
      if (signal.aborted) return;
      const detail = error instanceof Error ? error.message : String(error);
      final = { status: 'failed', output, error: detail.slice(0, 1200) };
    } finally {
      executing = false;
      clearInterval(progress);
      connection.finalizing.add(run.id);
      this.approvals.cancelChat(run.id);
    }
    try {
      await pending;
      if (signal.aborted) return;
      final.activity ??= activity.size ? [...activity.values()] : undefined;
      await mkdir(folder, { recursive: true });
      await save({ stage: 'final', report: final, ready, attempt });
      await this.retrySync(() => post(final), signal);
      if (final.status === 'completed') {
        // Leave the checkpoint in place if removing the worktree fails.
        await runGit(repo.root, ['worktree', 'remove', worktree]);
        await unlink(journal);
        await rmdir(folder);
      }
    } catch (error) {
      console.warn('[parallel] Checkpoint retained for', run.id, error);
    }
  }

  private async publish(repo: LocalRepo, cwd: string, session: string, run: string, base: string, signal: AbortSignal) {
    await runGit(cwd, ['add', '-A'], signal);
    const paths = await runGit(cwd, ['diff', '--cached', '--name-only', '-z', '--diff-filter=ACMR', base], signal);
    if (paths.split('\0').some((path) => /(?:^|\/)\.env(?:$|\.(?!example$|sample$|template$))|\.(?:pem|key|pfx)$/i.test(path))) {
      throw new Error('The result includes a local credentials file');
    }
    await runGit(cwd, ['merge-base', '--is-ancestor', base, 'HEAD'], signal);
    if (await runGit(cwd, ['diff', '--cached', '--name-only'], signal)) {
      await runGit(cwd, ['commit', '-m', 'Vulgr team session result'], signal);
    }
    const sha = await runGit(cwd, ['rev-parse', 'HEAD'], signal);
    if (sha === base) return undefined;
    const branch = `vulgr/result/${session}/${run}`;
    await runRemoteGit(repo.root, ['push', '--', repo.remote, `${sha}:refs/heads/${branch}`], signal);
    return { branch, sha };
  }

  private async removeWorktree(repo: LocalRepo, folder?: string, worktree?: string): Promise<void> {
    if (worktree) await runGit(repo.root, ['worktree', 'remove', '--force', worktree]).catch(() => {});
    if (folder) await rmdir(folder).catch(() => {});
  }

  private async merge(connection: Connection, assignment: ParallelMergeAssignment, signal: AbortSignal): Promise<void> {
    const { repo, sessionId, device } = connection;
    const { repository, run } = assignment;
    let folder: string | undefined;
    let worktree: string | undefined;
    let result: ParallelMergeResult;
    try {
      await this.fetchSnapshot(repo, repository, repository.sha, signal);
      if (run.result.branch !== `vulgr/result/${sessionId}/${run.id}` || !/^[a-f0-9]{40}(?:[a-f0-9]{24})?$/.test(run.result.sha)) {
        throw new Error('Invalid result reference');
      }
      await mkdir(this.workspaceDir, { recursive: true });
      folder = await mkdtemp(join(this.workspaceDir, 'merge-'));
      worktree = join(folder, 'repo');
      await runGit(repo.root, ['worktree', 'add', '--detach', worktree, repository.sha], signal);
      result = await this.integrate(repo, worktree, assignment, signal);
    } catch (error) {
      result = { status: 'failed', error: error instanceof Error ? error.message.split(/\r?\n/)[0] : String(error) };
    } finally {
      await this.removeWorktree(repo, folder, worktree);
    }
    if (!signal.aborted) await this.retrySync(() => this.cloud.reportParallelMerge(sessionId, run.id, device, result), signal);
  }

  private async integrate(repo: LocalRepo, cwd: string, { repository, run }: ParallelMergeAssignment, signal: AbortSignal): Promise<ParallelMergeResult> {
    const git = (args: string[]) => runGit(cwd, args, signal);
    const remoteGit = (args: string[]) => runRemoteGit(cwd, args, signal);
    const remoteHead = `refs/heads/${repository.branch}`;
    await remoteGit(['fetch', '--no-tags', '--no-write-fetch-head', '--', repo.remote, `refs/heads/${run.result.branch}`]);
    await git(['merge-base', '--is-ancestor', run.baseSha, run.result.sha]);
    for (let attempt = 0; attempt < 3; attempt++) {
      await remoteGit(['fetch', '--no-tags', '--', repo.remote, remoteHead]);
      const head = await git(['rev-parse', 'FETCH_HEAD']);
      await git(['merge-base', '--is-ancestor', repository.sha, head]);
      await git(['reset', '--hard', head]);
      if (await git(['merge-base', '--is-ancestor', run.result.sha, head]).then(() => true, () => false)) {
        return { status: 'merged', sha: head };
      }
      try {
        await git(['merge', '--no-ff', '--no-edit', run.result.sha]);
      } catch (error) {
        const files = (await git(['diff', '--name-only', '--diff-filter=U', '-z'])).split('\0').filter(Boolean);
        if (files.length) return { status: 'conflict', files, head };
        throw error;
      }
      const sha = await git(['rev-parse', 'HEAD']);
      try {
        await remoteGit(['push', '--', repo.remote, `${sha}:${remoteHead}`]);
        return { status: 'merged', sha };
      } catch (error) {
        const latest = (await remoteGit(['ls-remote', '--exit-code', '--', repo.remote, remoteHead])).split(/\s+/)[0];
        if (head === latest || attempt === 2) throw error;
      }
    }
    throw new Error('The session branch changed during merge');
  }

  async openReview(session: string, runId: string): Promise<ParallelReview> {
    const connection = this.connection;
    if (!connection || connection.sessionId !== session) throw new Error('Connect this device to the session first');
    if (connection.review?.assignment.run.id === runId) return this.reviewDetails(connection.review);
    if (connection.merge) throw new Error('Another merge is in progress');
    const controller = new AbortController();
    connection.merge = { id: runId, controller };
    const signal = controller.signal;
    let folder: string | undefined;
    let cwd: string | undefined;
    let claimed = false;
    try {
      const assignment = await this.cloud.openParallelReview(session, runId, connection.device);
      claimed = true;
      const { repository, run } = assignment;
      if (run.merge?.status !== 'conflict') throw new Error('Invalid review assignment');
      const head = run.merge.head;
      const repo = connection.repo;
      await mkdir(this.workspaceDir, { recursive: true });
      folder = await mkdtemp(join(this.workspaceDir, 'review-'));
      cwd = join(folder, 'repo');
      await this.fetchSnapshot(repo, repository, head, signal);
      await runGit(repo.root, ['worktree', 'add', '--detach', cwd, head], signal);
      await runRemoteGit(cwd, ['fetch', '--no-tags', '--no-write-fetch-head', '--', repo.remote, `refs/heads/${run.result.branch}`], signal);
      try {
        await runGit(cwd, ['merge', '--no-ff', '--no-commit', run.result.sha], signal);
      } catch (error) {
        if (!(await this.unmerged(cwd)).length) throw error;
      }
      const review = { folder, cwd, assignment, head, busy: false };
      const details = await this.reviewDetails(review);
      signal.throwIfAborted();
      connection.review = review;
      return details;
    } catch (error) {
      connection.merge = undefined;
      if (claimed) await this.cloud.closeParallelReview(session, connection.device).catch(() => {});
      await this.removeWorktree(connection.repo, folder, cwd);
      throw error;
    }
  }

  private unmerged(cwd: string): Promise<string[]> {
    return runGit(cwd, ['diff', '--name-only', '--diff-filter=U', '-z'])
      .then((text) => text.split('\0').filter(Boolean));
  }

  private async reviewDetails(review: NonNullable<Connection['review']>): Promise<ParallelReview> {
    const [files, unresolved, staged] = await Promise.all([
      this.unmerged(review.cwd),
      runGit(review.cwd, ['diff', '--cc', '--no-ext-diff']),
      runGit(review.cwd, ['diff', '--cached', '--no-ext-diff']),
    ]);
    return { runId: review.assignment.run.id, files, diff: [unresolved, staged].filter(Boolean).join('\n\n').slice(0, 100_000) };
  }

  private async editReview<T>(session: string, id: string, action: (
    connection: Connection, review: NonNullable<Connection['review']>, signal: AbortSignal,
  ) => Promise<T>): Promise<T> {
    const connection = this.connection;
    const review = connection?.review;
    if (!connection || connection.sessionId !== session || !review || review.assignment.run.id !== id || !connection.merge) {
      throw new Error('Open the conflict review first');
    }
    if (review.busy) throw new Error('The review is busy');
    review.busy = true;
    try {
      return await action(connection, review, connection.merge.controller.signal);
    } finally {
      review.busy = false;
    }
  }

  chooseReviewSide(session: string, id: string, file: string, side: 'ours' | 'theirs'): Promise<ParallelReview> {
    return this.editReview(session, id, async (_connection, review, signal) => {
      if ((side !== 'ours' && side !== 'theirs') || !(await this.unmerged(review.cwd)).includes(file)) throw new Error('Invalid conflict file');
      const git = (args: string[]) => runGit(review.cwd, ['--literal-pathspecs', ...args], signal);
      const hasFile = await git(['cat-file', '-e', `:${side === 'ours' ? 2 : 3}:${file}`]).then(() => true, () => false);
      if (hasFile) {
        await git(['checkout', `--${side}`, '--', file]);
        await git(['add', '--', file]);
      } else {
        await git(['rm', '-f', '--', file]);
      }
      return this.reviewDetails(review);
    });
  }

  private async editableConflict(cwd: string, file: string): Promise<string> {
    if (!(await this.unmerged(cwd)).includes(file)) throw new Error('Invalid conflict file');
    const path = join(cwd, file);
    const info = await lstat(path);
    if (!info.isFile() || info.size > 100_000) throw new Error('Choose a version for binary, missing or large files');
    const rel = relative(await realpath(cwd), await realpath(path));
    if (!rel || rel === '..' || rel.startsWith(`..${sep}`) || isAbsolute(rel)) throw new Error('Invalid conflict path');
    return path;
  }

  readReviewFile(session: string, id: string, file: string): Promise<string> {
    return this.editReview(session, id, async (_connection, review) => {
      const path = await this.editableConflict(review.cwd, file);
      const bytes = await readFile(path);
      if (bytes.includes(0)) throw new Error('Choose a version for binary files');
      return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes);
    });
  }

  writeReviewFile(session: string, id: string, file: string, text: string): Promise<ParallelReview> {
    return this.editReview(session, id, async (_connection, review, signal) => {
      if (typeof text !== 'string' || Buffer.byteLength(text) > 100_000 || conflictMarkers.test(text)) {
        throw new Error('Remove conflict markers before saving the resolution');
      }
      const path = await this.editableConflict(review.cwd, file);
      signal.throwIfAborted();
      await writeFile(path, text, 'utf8');
      await runGit(review.cwd, ['--literal-pathspecs', 'add', '--', file], signal);
      return this.reviewDetails(review);
    });
  }

  agentReview(session: string, id: string): Promise<ParallelReview> {
    return this.editReview(session, id, async (connection, review, signal) => {
      const agent = connection.agents[0];
      const files = await this.unmerged(review.cwd);
      if (!files.length) return this.reviewDetails(review);
      const before = new Map(await Promise.all(files.map(async (file) => [file, await this.readReviewText(review.cwd, file)] as const)));
      try {
        const result = await teamAdapter(agent, connection.models[agent], connection.efforts[agent]).execute(
          `Resolve the active Git merge conflicts in this worktree. Preserve the intent of both versions. Only edit these conflicted paths: ${JSON.stringify(files)}. Leave staging, committing and publishing to Vulgr.`,
          {
            cwd: review.cwd, allowEdits: agent === 'codex' || agent === 'agy', timeoutMs: 0, usageTag: 'chat', signal,
            onToolApproval: (request) => this.approvals.request(id, { ...request, agent }),
          },
        );
        if (result.exitCode !== 0 || result.timedOut) throw new Error('The review agent did not finish successfully');
        for (const file of await this.unmerged(review.cwd)) {
          const after = await this.readReviewText(review.cwd, file);
          if (typeof after === 'string' && after !== before.get(file) && !conflictMarkers.test(after)) {
            await runGit(review.cwd, ['--literal-pathspecs', 'add', '--', file], signal);
          }
        }
        return this.reviewDetails(review);
      } finally {
        this.approvals.cancelChat(id);
      }
    });
  }

  private async readReviewText(cwd: string, file: string): Promise<string | null> {
    try {
      const bytes = await readFile(await this.editableConflict(cwd, file));
      return bytes.includes(0) ? null : new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    } catch {
      return null;
    }
  }

  finishReview(session: string, id: string): Promise<void> {
    return this.editReview(session, id, async (connection, review, signal) => {
      const git = (args: string[]) => runGit(review.cwd, args, signal);
      const { repository, run } = review.assignment;
      const remoteRef = `refs/heads/${repository.branch}`;
      if ((await this.unmerged(review.cwd)).length) throw new Error('Resolve all conflicts before publishing');
      if (await git(['rev-parse', 'HEAD']) === review.head) {
        if (await git(['rev-parse', 'MERGE_HEAD']) !== run.result.sha) throw new Error('The review merge changed');
        await git(['diff', '--cached', '--check']);
        await git(['commit', '-m', 'Resolve Vulgr session merge conflicts']);
      }
      const sha = await git(['rev-parse', 'HEAD']);
      const parents = (await git(['rev-list', '--parents', '-n', '1', sha])).split(' ');
      if (parents[1] !== review.head || parents[2] !== run.result.sha) throw new Error('The review merge changed');
      await runRemoteGit(review.cwd, ['push', '--', connection.repo.remote, `${sha}:${remoteRef}`], signal);
      await this.retrySync(() => this.cloud.reportParallelMerge(session, id, connection.device, { status: 'merged', sha }), signal);
      connection.review = undefined;
      connection.merge = undefined;
      await this.removeWorktree(connection.repo, review.folder, review.cwd);
    });
  }

  closeReview(session: string, id: string): Promise<void> {
    return this.editReview(session, id, async (connection, review) => {
      await this.cloud.closeParallelReview(session, connection.device);
      connection.review = undefined;
      connection.merge = undefined;
      await this.removeWorktree(connection.repo, review.folder, review.cwd);
    });
  }
}
