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
}

/** Linear issue assigned to the signed-in Linear user. */
export interface LinearIssue {
  identifier: string;
  title: string;
  state: string;
  team: string;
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
  updatedAt: string;
  url: string;
}

export interface WorkflowRun {
  id: number;
  number: number;
  attempt: number;
  name: string;
  branch: string | null;
  sha: string;
  status: string;
  conclusion: string | null;
  updatedAt: string;
  url: string;
}

export interface WorkflowJob {
  id: number;
  name: string;
  status: string;
  conclusion: string | null;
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
