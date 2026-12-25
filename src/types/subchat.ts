import { AGENT_CATALOG, CHAT_AGENT_IDS, type ChatAgentId } from './agents.js';
import type { ChatAttachment, ChatImage } from './parallelSession.js';
import type { AgentActivity } from './index.js';

export type SubchatAgent = ChatAgentId;

export const SUBCHAT_AGENTS = Object.fromEntries(CHAT_AGENT_IDS.map((id) =>
  [id, id === 'custom' ? 'OpenAI-compatible' : AGENT_CATALOG[id].label])) as Record<SubchatAgent, string>;

export const SUBCHAT_EFFORTS = {
  claude: ['low', 'medium', 'high', 'max'],
  codex: ['low', 'medium', 'high', 'xhigh'],
} as const;

type SubchatEffort = (typeof SUBCHAT_EFFORTS)[keyof typeof SUBCHAT_EFFORTS][number];

export interface SubchatModelSettings {
  agent: SubchatAgent;
  model: string;
  effort?: SubchatEffort;
}

export interface SubchatProfile extends SubchatModelSettings {
  id: string;
  name: string;
  role: string;
}

export function subchatEfforts(agent: SubchatAgent): readonly SubchatEffort[] {
  return agent === 'claude' || agent === 'codex' ? SUBCHAT_EFFORTS[agent] : [];
}

export type GitHubSource =
  | { kind: 'issue'; repository: string; number: number }
  | { kind: 'pull'; repository: string; number: number }
  | { kind: 'workflow'; repository: string; runId: number; attempt: number; jobId?: number };

/** `task`: a scheduled automation or a bot request (its text in `context`, treated as untrusted), in its own worktree. */
export type SubchatSource = GitHubSource | { kind: 'linear'; identifier: string } | { kind: 'task'; title: string; context?: string };

export function isGitHubSource(source: SubchatSource): source is GitHubSource {
  return source.kind === 'issue' || source.kind === 'pull' || source.kind === 'workflow';
}

/** Open pull request with what reviewers and checks said about it. */
export interface RepositoryPull {
  number: number;
  title: string;
  branch: string;
  draft: boolean;
  updatedAt: string;
  url: string;
  author?: string;
  avatar?: string;
  /** The branch it goes into. */
  base?: string;
  createdAt?: string;
  /** Its newest commit. */
  sha?: string;
}

/** The checks of a pull request's newest commit, counted. */
export interface PullChecks {
  total: number;
  done: number;
  failed: number;
}

/** A pull request opened for reading: what it says and what it changes. */
export interface PullDetail {
  pull: RepositoryPull;
  body: string;
  /** How the description starts, as plain text. */
  summary: string;
  commits: number;
  additions: number;
  deletions: number;
  /** How many files it changes. */
  files: number;
  /** Teams asked to review it, then people. */
  reviewers: string[];
  /** Unified diff; null when GitHub won't send one this large. */
  diff: string | null;
  /** Whether it merges without conflicts; null while GitHub is still working that out. */
  mergeable: boolean | null;
}

/** One thing that happened on a branch. `sync`: the base was taken in; `start`: the branch was made. */
export interface ActivityCommit {
  sha: string;
  title: string;
  author: string;
  avatar?: string;
  at: string;
  branch: string;
  kind: 'commit' | 'merge' | 'sync' | 'start';
  /** The pull request a merge brought in. */
  pull?: number;
  /** Null where there is no remote to push to. */
  pushed: boolean | null;
}

export interface ActivityBranch {
  name: string;
  /** All its commits are listed, so its line can go back to where it left the base. */
  whole: boolean;
  /** The folder it is checked out in, beside the project's own. */
  worktree?: string;
}

/** What happened in a repository lately, newest first; the base branch comes first in `branches`. */
export interface RepositoryActivity {
  base: string | null;
  current: string | null;
  branches: ActivityBranch[];
  commits: ActivityCommit[];
}

/** A label as its owner made it; `color` is six hex digits after a #. */
export interface IssueLabel {
  name: string;
  color?: string;
}

/** Linear issue assigned to the signed-in Linear user. */
export interface LinearIssue {
  identifier: string;
  title: string;
  state: string;
  /** Linear's kind of state, the same in every team: triage, backlog, unstarted or started. */
  stateType: string;
  stateColor?: string;
  /** Where the state stands among its team's. */
  statePosition: number;
  team: string;
  /** 1 (urgent) to 4 (low); 0 without one. */
  priority: number;
  project?: string;
  labels: IssueLabel[];
  body: string;
  /** How the description starts, as plain text. */
  summary: string;
  createdAt: string;
  updatedAt: string;
  url: string;
}

export interface LinearStatus {
  connected: boolean;
  user?: string;
}

export interface RepositoryIssue {
  number: number;
  title: string;
  author?: string;
  avatar?: string;
  labels: IssueLabel[];
  assignees: string[];
  comments: number;
  body: string;
  /** How the description starts, as plain text. */
  summary: string;
  createdAt: string;
  updatedAt: string;
  url: string;
}

export interface WorkflowRun {
  id: number;
  number: number;
  attempt: number;
  name: string;
  /** What it ran for: the commit's or the pull request's title. */
  title: string;
  /** What started it, as GitHub names it: push, pull_request, schedule and so on. */
  event: string;
  author?: string;
  avatar?: string;
  branch: string | null;
  sha: string;
  status: string;
  conclusion: string | null;
  startedAt: string;
  /** Once it is over, when that was. */
  updatedAt: string;
  url: string;
}

export interface WorkflowStep {
  name: string;
  status: string;
  conclusion: string | null;
  startedAt?: string;
  completedAt?: string;
}

export interface WorkflowJob {
  id: number;
  name: string;
  status: string;
  conclusion: string | null;
  startedAt?: string;
  completedAt?: string;
  steps: WorkflowStep[];
  failedSteps: string[];
}

export interface GitHubRepositoryStatus {
  repository: string;
  branch: string | null;
  workflows: { items: WorkflowRun[]; error?: string };
  issues: { items: RepositoryIssue[]; error?: string };
  pulls: { items: RepositoryPull[]; error?: string };
}

export interface SubchatTurn {
  id: string;
  cwd: string;
  profileId?: string;
  /** Runs with this agent and model directly (a bot's own choice), ahead of `profileId` and the default. */
  engine?: SubchatModelSettings;
  source?: SubchatSource;
  text: string;
  lang: string;
  images?: ChatAttachment[];
}

export type SubchatEvent = { id: string } & (
  | { type: 'working'; agent: SubchatAgent }
  | { type: 'workspace'; path: string }
  | { type: 'workspace-ready'; path: string }
  | { type: 'activity'; activity: AgentActivity }
);

export type SubchatResult =
  | { status: 'done'; text: string; images?: ChatImage[] }
  | { status: 'stopped' }
  | { status: 'error'; error: string };

export function workflowFailed(conclusion: string | null | undefined): boolean {
  return conclusion === 'failure' || conclusion === 'timed_out' || conclusion === 'startup_failure';
}

/** A file that differs from what a worktree was made from. */
export interface WorktreeChange {
  file: string;
  additions: number;
  deletions: number;
}

/** One of the app's worktrees and the work in it, committed or not. */
export interface WorktreeStatus {
  id: string;
  branch: string;
  path: string;
  createdAt: string;
  /** The branch it is merged into: the one checked out in the folder it was made in. */
  into?: string;
  commits: number;
  /** The files with the most changed lines first. */
  changes: WorktreeChange[];
  /** Worktrees made inside this one; it can't be merged or thrown out before them. */
  nested: number;
}
