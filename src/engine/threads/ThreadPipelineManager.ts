import { realpath } from 'node:fs/promises';
import { WorktreeManager, type SandboxSession } from '../../git/worktreeManager.js';
import { ReviewLoopThread, verifyTeamWorkspace } from './ReviewLoopThread.js';
import { applyTeamPatch, captureTeamTree, checkTeamEdits, teamGit, teamTreeFiles } from './teamWorkspace.js';
import { executeAgentTurn } from './agentTurnWorker.js';
import {
  buildLeadPlanningPrompt,
  parseTaskPlanJson,
  buildWorkerTaskPrompt,
  buildLeadSynthesisPrompt,
  formatTeamTest,
} from './m2mPrompts.js';
import type { ThreadRunContext, SubagentTask, TaskPlan, ReviewFeedback, TeamTaskResult, TeamTestResult } from './types.js';
import {
  type ChatAgentId,
  type TeamMember,
  type AgentModelChoice,
  stripTurnControl,
} from '../teamChat.js';
import { excludeFromGit } from '../../git/gitUtils.js';

export interface PipelineOptions {
  members: TeamMember[];
  effectivePrompt: string;
  memorySnippet: string;
  compactHistory: string;
  modelFor: (agent: ChatAgentId, key?: string) => AgentModelChoice;
  /** Tasks that may run at once (entitlements' maxParallelAgents). Unset = 1. */
  maxParallel?: number;
}

/** How many ready tasks start together: dirty workspaces (no worktrees) run one writer at a time. */
export function pipelineBatchSize(maxParallel: number | undefined, hasWorktrees: boolean): number {
  if (!hasWorktrees) return 1;
  return Math.max(1, Math.floor(maxParallel ?? 1));
}

export interface PipelineResult {
  tasks?: SubagentTask[];
  allTouchedFiles: string[];
  finalSummary?: string;
  stoppedByUsageLimit?: boolean;
}

const workspaceRuns = new Map<string, Promise<void>>();
const identity = ['-c', 'user.name=Vulgr', '-c', 'user.email=vulgr@localhost'];

const git = (cwd: string, ...args: string[]) => teamGit(cwd, args);

class PipelineWorktrees {
  constructor(
    private readonly manager: WorktreeManager,
    private readonly integration: SandboxSession,
    private readonly base: string,
    readonly parallel: boolean,
  ) {}

  static async open(cwd: string): Promise<PipelineWorktrees> {
    if (!(await git(cwd, 'rev-parse', '--is-inside-work-tree').catch(() => '')).trim()) await git(cwd, 'init');
    excludeFromGit(cwd, '.vulgr-worktrees/');
    excludeFromGit(cwd, 'node_modules');
    const head = (await git(cwd, 'rev-parse', '--verify', 'HEAD').catch(() => '')).trim();
    const clean = !!head && !(await git(cwd, 'status', '--porcelain', '--untracked-files=normal'));
    const base = clean ? head : (await git(cwd, ...identity, 'commit-tree', await captureTeamTree(cwd, true),
      ...(head ? ['-p', head] : []), '-m', 'Vulgr workspace baseline')).trim();
    const manager = new WorktreeManager(cwd);
    return new PipelineWorktrees(manager, await manager.createSandbox(undefined, base, { copyEnvExample: false }), base, clean);
  }

  get cwd(): string { return this.integration.worktreePath; }

  async createTask(): Promise<SandboxSession> {
    const head = (await git(this.cwd, 'rev-parse', 'HEAD')).trim();
    return this.manager.createSandbox(undefined, head, { copyEnvExample: false });
  }

  async integrate(task: SandboxSession): Promise<string[]> {
    const cwd = task.worktreePath;
    const tree = await captureTeamTree(cwd);
    const files = await teamTreeFiles(cwd, task.baseBranch, tree);
    if (files.length) {
      const commit = (await git(cwd, ...identity, 'commit-tree', tree, '-p', task.baseBranch, '-m', 'Vulgr task result')).trim();
      try {
        await git(this.integration.worktreePath, ...identity, 'cherry-pick', '--no-gpg-sign', commit);
      } catch (error) {
        await git(this.integration.worktreePath, 'cherry-pick', '--abort').catch(() => {});
        throw new Error(`Could not integrate the task. Its worktree is saved at ${cwd}`, { cause: error });
      }
    }
    await this.manager.destroySandbox(cwd, task.branchName);
    return files;
  }

  async apply(cwd: string): Promise<void> {
    const patch = await git(this.cwd, 'diff', '--binary', '--no-ext-diff', '--no-textconv', this.base, 'HEAD');
    try {
      await applyTeamPatch(cwd, patch);
    } catch (error) {
      throw new Error(`Could not apply the combined changes. They are saved at ${this.cwd}`, { cause: error });
    }
    await this.manager.destroySandbox(this.cwd, this.integration.branchName);
  }
}

function validateTaskPlan(plan: TaskPlan, members: Map<string, TeamMember>, reviewer: TeamMember | undefined, isTr: boolean): void {
  const ids = new Set(plan.tasks.map((task) => task.id));
  if (ids.size !== plan.tasks.length || plan.tasks.some((task) => task.dependsOn.some((id) => !ids.has(id)))) {
    throw new Error(isTr ? 'Görev planında geçersiz kimlik veya bağımlılık var.' : 'The task plan has an invalid ID or dependency.');
  }
  for (const task of plan.tasks) {
    const member = members.get(task.assigneeKey);
    const kind = task.kind ?? 'code';
    const specialty = task.specialty ?? 'general';
    const matchesSpecialty = specialty === 'general' ||
      (specialty === 'frontend' ? /front[ -]?end|\bui\b|arayüz/i : /back[ -]?end|\bapi\b|veritabanı/i).test(member?.role ?? '');
    const valid = member && (
      kind === 'read' ||
      (kind === 'test' && member.roleCategory === 'reviewer') ||
      (kind === 'code' && member.roleCategory === 'worker' && matchesSpecialty && reviewer)
    );
    if (!valid) throw new Error(isTr
      ? `Takım rolleri görevi karşılamıyor: ${task.title}. Üretim kodu için uygun geliştirici ve Reviewer seçin.`
      : `Team roles cannot fulfill "${task.title}". Production edits need a matching developer and a reviewer.`);
    task.role = member.role;
  }
}

export class ThreadPipelineManager {
  private readonly activeThreads = new Set<ReviewLoopThread>();
  private readonly cancellation = new AbortController();
  private aborted = false;

  // Test hooks for unit testing
  private testPlanningExecutor?: () => Promise<TaskPlan>;
  private testWorkerExecutor?: (task: SubagentTask) => Promise<{ text: string; touchedFiles?: string[] }>;
  private testReviewExecutor?: () => Promise<ReviewFeedback>;
  private testSynthesisExecutor?: () => Promise<string>;

  abort(): void {
    this.aborted = true;
    this.cancellation.abort();
    for (const thread of this.activeThreads) thread.abort();
  }

  setPlanningExecutorForTest(fn: () => Promise<TaskPlan>): void {
    this.testPlanningExecutor = fn;
  }

  setWorkerExecutorForTest(fn: (task: SubagentTask) => Promise<{ text: string; touchedFiles?: string[] }>): void {
    this.testWorkerExecutor = fn;
  }

  setReviewExecutorForTest(fn: () => Promise<ReviewFeedback>): void {
    this.testReviewExecutor = fn;
  }

  setSynthesisExecutorForTest(fn: () => Promise<string>): void {
    this.testSynthesisExecutor = fn;
  }

  async runPipeline(options: PipelineOptions, context: ThreadRunContext): Promise<PipelineResult> {
    const root = (await git(context.cwd, 'rev-parse', '--show-toplevel').catch(() => '')).trim() || context.cwd;
    const canonical = await realpath(root).catch(() => root);
    const key = process.platform === 'win32' ? canonical.toLowerCase() : canonical;
    const previous = workspaceRuns.get(key) ?? Promise.resolve();
    let unlock!: () => void;
    const lock = new Promise<void>((resolve) => { unlock = resolve; });
    const tail = previous.then(() => lock);
    workspaceRuns.set(key, tail);
    const signal = AbortSignal.any([context.signal, this.cancellation.signal]);
    try {
      await previous;
      if (signal.aborted) return { allTouchedFiles: [] };
      return await this.run(options, { ...context, cwd: root, signal });
    } finally {
      unlock();
      if (workspaceRuns.get(key) === tail) workspaceRuns.delete(key);
    }
  }

  private async run(options: PipelineOptions, context: ThreadRunContext): Promise<PipelineResult> {
    const { members, effectivePrompt, memorySnippet, modelFor } = options;
    const byKey = new Map(members.map((m) => [m.key, m]));

    const leadMember = members.find((m) => m.roleCategory === 'lead');
    if (!leadMember) throw new Error(context.isTr ? 'Takım için Proje Lideri seçin.' : 'Select a Project Lead for the team.');
    const reviewerMember = members.find((m) => m.roleCategory === 'reviewer');
    const planThreadId = `plan-${Date.now()}`;

    // ==========================================
    // Stage 1: Lead Planning
    // ==========================================
    context.onEvent({
      type: 'thread_start',
      threadId: planThreadId,
      threadType: 'main',
      title: context.isTr ? 'Proje Lideri: Görev Planlama' : 'Project Lead: Task Planning',
      agents: [leadMember.agent],
      timestamp: new Date().toISOString(),
    } as any);

    let plan: TaskPlan;
    if (this.testPlanningExecutor) {
      plan = await this.testPlanningExecutor();
    } else {
      const leadChoice = modelFor(leadMember.agent, leadMember.key);
      const planPrompt = buildLeadPlanningPrompt({
        request: effectivePrompt,
        members,
        rules: memorySnippet,
        history: options.compactHistory,
        attachments: context.images?.map((item) => item.name ?? item.mediaType),
        isTr: context.isTr,
      });
      const directAnswer = (text: string) => {
        try { return parseTaskPlanJson(text, members).answer; }
        catch { return undefined; }
      };

      const planTurn = await executeAgentTurn({
        agent: leadMember.agent,
        member: leadMember.key === leadMember.agent ? undefined : leadMember.name,
        model: leadChoice.model,
        effort: leadChoice.effort,
        roleLabel: context.isTr ? 'Görev Planlayıcı' : 'Task Planner',
        display: (text) => directAnswer(text) || stripTurnControl(text),
        isFinalAnswer: (text) => !!directAnswer(text),
        prompt: planPrompt,
        cwd: context.cwd,
        images: context.images,
        allowEdits: false,
        phase: 'plan',
        onEvent: context.onEvent,
        isTr: context.isTr,
        threadId: planThreadId,
        signal: context.signal,
        onToolApproval: context.onToolApproval,
      });

      plan = parseTaskPlanJson(planTurn.text, members);
    }

    if (this.aborted || context.signal.aborted) return { allTouchedFiles: [] };
    if (plan.blockedReason) throw new Error(plan.blockedReason);
    validateTaskPlan(plan, byKey, reviewerMember, context.isTr);
    context.onEvent({
      type: 'thread_done', threadId: planThreadId, threadType: 'main', status: 'completed',
      timestamp: new Date().toISOString(),
    });
    if (!plan.tasks.length) return { tasks: [], allTouchedFiles: [], finalSummary: plan.answer };

    // Emit task_plan so the UI cards display the tasks
    context.onEvent({
      type: 'task_plan',
      tasks: plan.tasks.map((t) => ({
        id: t.id,
        agent: byKey.get(t.assigneeKey)!.agent,
        roleLabel: byKey.get(t.assigneeKey)!.role,
        title: t.title,
      })),
    } as any);

    if (this.aborted || context.signal.aborted) {
      return { tasks: plan.tasks, allTouchedFiles: [] };
    }

    // ==========================================
    // Stage 2: Concurrency & Dependency Graph Worker Execution + Review Loop
    // ==========================================
    const allTouchedFiles = new Set<string>();
    const completedTaskIds = new Set<string>();
    const tasks = plan.tasks;

    const worktrees = this.testWorkerExecutor ? undefined : await PipelineWorktrees.open(context.cwd);
    const failures: string[] = [];
    const taskResults = new Map<string, TeamTaskResult>();

    while (!context.signal.aborted) {
      const pending = tasks.filter((task) => task.status === 'pending');
      if (!pending.length) break;
      const ready = pending.filter((task) => task.dependsOn.every((dep) => completedTaskIds.has(dep)));
      if (!ready.length) {
        for (const task of pending) task.status = 'failed';
        failures.push(context.isTr
          ? `Bağımlılığı tamamlanmayan görevler: ${pending.map((task) => task.title).join(', ')}`
          : `Tasks blocked by unfinished dependencies: ${pending.map((task) => task.title).join(', ')}`);
        break;
      }

      // Only isolated worktrees run tasks side by side; a dirty workspace runs one writer at a time.
      const batch = ready.slice(0, pipelineBatchSize(options.maxParallel, !!worktrees?.parallel));
      const results = await Promise.all(batch.map(async (task) => {
        let sandbox: SandboxSession | undefined;
        try {
          task.status = 'running';
          sandbox = await worktrees?.createTask();
          context.signal.throwIfAborted();
          const taskCwd = sandbox?.worktreePath ?? context.cwd;
          const worker = byKey.get(task.assigneeKey)!;
          const taskBase = sandbox ? await captureTeamTree(taskCwd) : undefined;
          const dependencies = task.dependsOn.map((id) => `${id}: ${taskResults.get(id)?.summary ?? ''}`).slice(0, 6);
          const images = task.attachments?.flatMap((id) => context.images?.[id - 1] ? [context.images[id - 1]] : []);
          const result: TeamTaskResult = { summary: '', files: [] };

          if (this.testWorkerExecutor && task.kind !== 'test') {
            const execution = await this.testWorkerExecutor(task);
            result.summary = execution.text.slice(0, 400);
            result.files = execution.touchedFiles ?? [];
          } else if (task.kind !== 'test') {
            const workerChoice = modelFor(worker.agent, worker.key);
            const taskPrompt = buildWorkerTaskPrompt({
              task,
              worker,
              rules: memorySnippet,
              dependencies,
              isTr: context.isTr,
            });

            const execution = await executeAgentTurn({
              agent: worker.agent,
              member: worker.key === worker.agent ? undefined : worker.name,
              replyTo: leadMember.agent,
              replyToMember: leadMember.key === leadMember.agent ? undefined : leadMember.name,
              model: workerChoice.model,
              effort: workerChoice.effort,
              roleLabel: worker.role,
              display: stripTurnControl,
              prompt: taskPrompt,
              cwd: taskCwd,
              images,
              allowEdits: task.kind !== 'read',
              phase: 'worker',
              isSummary: task.kind === 'read' && tasks.length === 1,
              onEvent: context.onEvent,
              isTr: context.isTr,
              signal: context.signal,
              onToolApproval: context.onToolApproval,
            });

            result.summary = execution.text.slice(0, 400);
            if (taskBase) {
              result.files = await checkTeamEdits(taskCwd, taskBase, await captureTeamTree(taskCwd),
                task.kind === 'read' ? 'read' : 'developer');
            }
          }

          context.signal.throwIfAborted();
          if (task.kind === 'read') return { task, sandbox, result };

          // Run Adversarial Review Loop
          task.status = 'reviewing';
          const reviewLoop = new ReviewLoopThread({
            task,
            worker,
            reviewer: task.kind === 'test' ? worker : reviewerMember!,
            modelFor,
            baseTree: taskBase,
            rules: memorySnippet,
            dependencyResults: dependencies,
          });
          if (this.testReviewExecutor) {
            reviewLoop.setReviewExecutorForTest(this.testReviewExecutor);
          }

          this.activeThreads.add(reviewLoop);
          try {
            const review = await reviewLoop.run({ ...context, cwd: taskCwd, images });
            if (!review.approved) throw new Error(review.issues.join('\n') || 'Review did not pass');
            result.review = review.summary;
            result.tests = review.tests;
            if (review.repairSummary) result.summary = review.repairSummary;
            result.files = [...new Set([...result.files, ...review.touchedFiles])];
            return { task, sandbox, result };
          } finally {
            this.activeThreads.delete(reviewLoop);
          }
        } catch (error) {
          return { task, sandbox, error: error instanceof Error ? error.message : String(error) };
        }
      }));

      for (const { task, sandbox, error, result } of results) {
        if (context.signal.aborted) break;
        try {
          if (error !== undefined) throw new Error(error);
          if (!result) throw new Error('No task result was returned.');
          if (sandbox && worktrees) result.files = await worktrees.integrate(sandbox);
          for (const file of result.files) allTouchedFiles.add(file);
          taskResults.set(task.id, result);
          task.status = 'completed';
          completedTaskIds.add(task.id);
        } catch (failure) {
          task.status = 'failed';
          const location = sandbox ? ` (${sandbox.worktreePath})` : '';
          failures.push(`${task.title}${location}: ${failure instanceof Error ? failure.message : String(failure)}`);
        }
      }
    }

    let verification: TeamTestResult | undefined;
    if (!context.signal.aborted && worktrees) {
      if (allTouchedFiles.size) {
        const beforeTests = await captureTeamTree(worktrees.cwd);
        verification = await verifyTeamWorkspace(worktrees.cwd, context.signal);
        await checkTeamEdits(worktrees.cwd, beforeTests, await captureTeamTree(worktrees.cwd), 'read');
        if (verification.status === 'failed') {
          throw new Error(`${context.isTr ? 'Birleştirilmiş değişiklikler testten geçmedi. Kopya' : 'Integrated changes failed verification. Saved at'}: ${worktrees.cwd}\n${formatTeamTest(verification)}`);
        }
      }
      context.signal.throwIfAborted();
      await worktrees.apply(context.cwd);
    }

    if (!context.signal.aborted && failures.length) {
      const applied = [...allTouchedFiles].join(', ');
      throw new Error([applied && `${context.isTr ? 'Uygulanan dosyalar' : 'Applied files'}: ${applied}`, ...failures].filter(Boolean).join('\n'));
    }
    if (this.aborted || context.signal.aborted) {
      return {
        tasks,
        allTouchedFiles: Array.from(allTouchedFiles),
      };
    }

    // ==========================================
    // Stage 3: Lead Final Human Synthesis
    // ==========================================
    let finalSummary: string | undefined;
    if (tasks.length === 1 && tasks[0].kind === 'read') {
      finalSummary = taskResults.get(tasks[0].id)?.summary;
    } else if (this.testSynthesisExecutor) {
      finalSummary = await this.testSynthesisExecutor();
    } else {
      const leadChoice = modelFor(leadMember.agent, leadMember.key);
      const synthPrompt = buildLeadSynthesisPrompt({
        effectivePrompt,
        leadMember,
        tasks,
        allTouchedFiles: Array.from(allTouchedFiles),
        results: taskResults,
        verification,
        isTr: context.isTr,
      });

      const synthTurn = await executeAgentTurn({
        agent: leadMember.agent,
        member: leadMember.key === leadMember.agent ? undefined : leadMember.name,
        model: leadChoice.model,
        effort: leadChoice.effort,
        roleLabel: context.isTr ? 'Sonuç Özeti' : 'Final Summary',
        isSummary: true,
        display: stripTurnControl,
        prompt: synthPrompt,
        cwd: context.cwd,
        allowEdits: false,
        phase: 'summary',
        onEvent: context.onEvent,
        isTr: context.isTr,
        signal: context.signal,
        onToolApproval: context.onToolApproval,
      });
      finalSummary = synthTurn.text;
    }

    return {
      tasks,
      allTouchedFiles: Array.from(allTouchedFiles),
      finalSummary,
    };
  }
}
