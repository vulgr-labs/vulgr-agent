import { AgentThread } from './AgentThread.js';
import type { ThreadRunContext, ThreadStatus, SubagentTask, ReviewFeedback, TeamTestResult } from './types.js';
import { executeAgentTurn } from './agentTurnWorker.js';
import { detectTestCommand } from '../testPlan.js';
import { captureTeamTree, checkTeamEdits, reviewDelta, teamGit } from './teamWorkspace.js';
import {
  runZeroTokenVerify,
  stripTurnControl,
  type TeamMember,
  type AgentModelChoice,
  type ChatAgentId,
} from '../teamChat.js';
import { buildReviewerPrompt, parseReviewOutput, buildWorkerFixPrompt } from './m2mPrompts.js';

export interface ReviewLoopOptions {
  id?: string;
  task: SubagentTask;
  worker: TeamMember;
  reviewer: TeamMember;
  modelFor: (agent: ChatAgentId, key?: string) => AgentModelChoice;
  maxRounds?: number;
  baseTree?: string;
  rules?: string;
  dependencyResults?: string[];
}

export interface ReviewLoopResult {
  approved: boolean;
  rounds: number;
  issues: string[];
  touchedFiles: string[];
  status: ThreadStatus;
  summary: string;
  tests: TeamTestResult;
  repairSummary?: string;
}

export async function verifyTeamWorkspace(cwd: string, signal: AbortSignal): Promise<TeamTestResult> {
  let command = detectTestCommand(cwd);
  if (!command) {
    const files = (await teamGit(cwd, ['ls-files', '--cached', '--others', '--exclude-standard', '-z'])).split('\0');
    if (files.some((file) => /(?:^|\/)test\/.*\.[cm]?js$|(?:^|[._-])test\.[cm]?js$/i.test(file))) {
      command = 'node --test';
    }
  }
  if (!command) return { status: 'unavailable' };
  const result = await runZeroTokenVerify(command, cwd, signal);
  signal.throwIfAborted();
  return result.ok
    ? { command, status: 'passed' }
    : { command, status: 'failed', detail: result.output.slice(-1200) };
}

export class ReviewLoopThread extends AgentThread<ReviewLoopResult> {
  private readonly task: SubagentTask;
  private readonly worker: TeamMember;
  private readonly reviewer: TeamMember;
  private readonly modelFor: (agent: ChatAgentId, key?: string) => AgentModelChoice;
  private readonly maxRounds: number;
  private testReviewExecutor?: () => Promise<ReviewFeedback>;
  private testFixExecutor?: () => Promise<void>;

  constructor(private readonly options: ReviewLoopOptions) {
    super({
      id: options.id,
      type: 'verification',
      title: `Review: ${options.task.title}`,
    });
    this.task = options.task;
    this.worker = options.worker;
    this.reviewer = options.reviewer;
    this.modelFor = options.modelFor;
    this.maxRounds = options.maxRounds ?? 2;
  }

  setReviewExecutorForTest(fn: () => Promise<ReviewFeedback>): void {
    this.testReviewExecutor = fn;
  }

  setFixExecutorForTest(fn: () => Promise<void>): void {
    this.testFixExecutor = fn;
  }

  async run(context: ThreadRunContext): Promise<ReviewLoopResult> {
    this.status = 'running';
    const capture = () => captureTeamTree(context.cwd);
    let reviewedTree = this.options.baseTree;
    const touchedFilesSet = new Set<string>();

    context.onEvent({
      type: 'thread_start',
      threadId: this.id,
      threadType: 'verification',
      title: context.isTr
        ? `Kod İnceleme: ${this.task.title} (${this.reviewer.name})`
        : `Code Review: ${this.task.title} (${this.reviewer.name})`,
      agents: [this.reviewer.agent],
      timestamp: new Date().toISOString(),
    } as any);

    let round = 0;
    let approved = false;
    let lastIssues: string[] = [];
    let incompleteReview = false;
    let tests: TeamTestResult = { status: 'unavailable' };
    let summary = '';
    let repairSummary: string | undefined;
    const testOnly = this.task.kind === 'test';

    while (round < this.maxRounds) {
      if (this.aborted || context.signal.aborted) {
        this.status = 'aborted';
        break;
      }

      round++;
      let reviewResult: ReviewFeedback;
      if (this.testReviewExecutor) {
        reviewResult = await this.testReviewExecutor();
      } else {
        const before = await capture();
        const diff = reviewedTree ? await reviewDelta(context.cwd, reviewedTree, before) : '';
        const reviewerChoice = this.modelFor(this.reviewer.agent, this.reviewer.key);
        const reviewPrompt = buildReviewerPrompt({
          task: this.task,
          reviewer: this.reviewer,
          worker: this.worker,
          diff,
          testOutput: tests.status === 'failed' ? tests.detail : undefined,
          round,
          maxRounds: this.maxRounds,
          previousIssues: round > 1 ? lastIssues : undefined,
          dependencyResults: round === 1 ? this.options.dependencyResults : undefined,
          isTr: context.isTr,
        });

        const turnExec = await executeAgentTurn({
          agent: this.reviewer.agent,
          member: this.reviewer.name,
          model: reviewerChoice.model,
          effort: reviewerChoice.effort,
          roleLabel: context.isTr ? 'Kod Denetçisi' : 'Code Reviewer',
          display: stripTurnControl,
          prompt: reviewPrompt,
          cwd: context.cwd,
          images: round === 1 ? context.images : undefined,
          allowEdits: true,
          phase: round === 1 ? 'review' : 'recheck',
          onEvent: context.onEvent,
          isTr: context.isTr,
          threadId: this.id,
          signal: context.signal,
          onToolApproval: context.onToolApproval,
        });

        reviewResult = parseReviewOutput(turnExec.text);
        reviewedTree = await capture();
        for (const file of await checkTeamEdits(context.cwd, before, reviewedTree, 'reviewer')) touchedFilesSet.add(file);
        tests = await verifyTeamWorkspace(context.cwd, context.signal);
        await checkTeamEdits(context.cwd, reviewedTree, await capture(), 'read');
      }

      summary = reviewResult.summary;
      if (reviewResult.approved && tests.status !== 'failed') {
        approved = true;
        context.onEvent({
          type: 'tool_card',
          agent: this.reviewer.agent,
          title: context.isTr
            ? `✓ ${this.task.title} Onaylandı (${round}. tur)`
            : `✓ ${this.task.title} Approved (Round ${round})`,
          detail: reviewResult.summary,
          threadId: this.id,
        } as any);
        break;
      }

      lastIssues = reviewResult.issues;
      if (tests.status === 'failed') lastIssues = [
        ...lastIssues,
        `Verification failed (${tests.command}): ${tests.detail ?? ''}`,
      ];
      if (lastIssues.length === 0) {
        incompleteReview = true;
        break;
      }
      context.onEvent({
        type: 'tool_card',
        agent: this.reviewer.agent,
        title: context.isTr
          ? `⚠ Düzeltme İstendi (${lastIssues.length} sorun)`
          : `⚠ Revision Requested (${lastIssues.length} issues)`,
        detail: lastIssues.join(' | ').slice(0, 300),
        isError: true,
        threadId: this.id,
      } as any);

      if (this.aborted || context.signal.aborted || round === this.maxRounds) break;
      if (testOnly) continue;

      if (this.testFixExecutor) {
        await this.testFixExecutor();
      } else {
        const workerChoice = this.modelFor(this.worker.agent, this.worker.key);
        const fixPrompt = buildWorkerFixPrompt({
          task: this.task,
          worker: this.worker,
          issues: lastIssues,
          rules: this.options.rules,
          isTr: context.isTr,
        });

        const before = await capture();
        const repair = await executeAgentTurn({
          agent: this.worker.agent,
          member: this.worker.name,
          model: workerChoice.model,
          effort: workerChoice.effort,
          roleLabel: context.isTr ? 'Düzeltme Uygulayıcı' : 'Surgical Fixer',
          display: stripTurnControl,
          prompt: fixPrompt,
          cwd: context.cwd,
          allowEdits: true,
          phase: 'fix',
          onEvent: context.onEvent,
          isTr: context.isTr,
          threadId: this.id,
          signal: context.signal,
          onToolApproval: context.onToolApproval,
        });

        repairSummary = repair.text.slice(0, 400);
        for (const file of await checkTeamEdits(context.cwd, before, await capture(), 'developer')) touchedFilesSet.add(file);
      }
    }

    if (this.status !== 'aborted') {
      this.status = approved ? 'completed' : 'failed';
    }

    context.onEvent({
      type: 'thread_done',
      threadId: this.id,
      threadType: 'verification',
      status: this.status,
      summary: approved
        ? context.isTr
          ? `${this.task.title} onaylandı.`
          : `${this.task.title} review passed.`
        : incompleteReview
          ? context.isTr ? 'Denetçi onay veya düzeltilebilir bir bulgu bildirmedi.' : 'The reviewer returned neither approval nor an actionable finding.'
          : context.isTr ? `Denetim ${round} tur sonunda onaylanmadı.` : `Review did not pass after ${round} rounds.`,
      timestamp: new Date().toISOString(),
    } as any);

    return {
      approved,
      rounds: round,
      issues: lastIssues,
      touchedFiles: Array.from(touchedFilesSet),
      status: this.status,
      summary,
      tests,
      repairSummary,
    };
  }
}
