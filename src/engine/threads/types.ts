import type { ChatAgentId, AgentModelChoice, TeamChatEvent, TeamChatTurn } from '../teamChat.js';
import type { AgentActivity, ToolApprovalRequest } from '../../types/index.js';

export type ThreadType = 'main' | 'discussion' | 'verification' | 'synthesis' | 'worker';
export type ThreadStatus = 'pending' | 'running' | 'completed' | 'failed' | 'aborted';

export type TeamRoleCategory = 'lead' | 'worker' | 'reviewer';

export interface SubagentTask {
  id: string;
  title: string;
  description: string;
  role: string;
  assigneeKey: string;
  targetFiles: string[];
  dependsOn: string[];
  kind?: 'code' | 'read' | 'test';
  specialty?: 'frontend' | 'backend' | 'general';
  acceptanceCriteria?: string[];
  attachments?: number[];
  status: 'pending' | 'running' | 'reviewing' | 'completed' | 'failed';
}

export interface TaskPlan {
  architectureSummary: string;
  tasks: SubagentTask[];
  answer?: string;
  blockedReason?: string;
}

export interface TeamTestResult {
  command?: string;
  status: 'passed' | 'failed' | 'unavailable';
  detail?: string;
}

export interface TeamTaskResult {
  summary: string;
  files: string[];
  review?: string;
  tests?: TeamTestResult;
}

export interface ReviewFeedback {
  approved: boolean;
  issues: string[];
  summary: string;
}

export interface ThreadItem {
  id: string;
  threadId: string;
  kind: 'message' | 'tool' | 'thinking' | 'system';
  agent?: ChatAgentId;
  member?: string;
  roleLabel?: string;
  text?: string;
  activity?: AgentActivity;
  timestamp: string;
}

export interface ThreadStartEvent {
  type: 'thread_start';
  threadId: string;
  threadType: ThreadType;
  title: string;
  agents: ChatAgentId[];
  timestamp: string;
}

export interface ThreadDoneEvent {
  type: 'thread_done';
  threadId: string;
  threadType: ThreadType;
  status: ThreadStatus;
  summary?: string;
  touchedFiles?: string[];
  timestamp: string;
}

export interface ThreadItemEvent {
  type: 'thread_item';
  threadId: string;
  item: ThreadItem;
}

export type ThreadLifecycleEvent = ThreadStartEvent | ThreadDoneEvent | ThreadItemEvent;

export interface ThreadRunContext {
  images?: import('../../types/parallelSession.js').ChatAttachment[];
  cwd: string;
  isTr: boolean;
  signal: AbortSignal;
  onEvent: (event: TeamChatEvent) => void;
  onToolApproval?: (request: ToolApprovalRequest & { agent: ChatAgentId }) => Promise<boolean>;
}

export interface TurnExecutionResult {
  text: string;
  touchedFiles: string[];
  tokensUsed?: number;
  costUsd?: number;
  isUsageLimit?: boolean;
}
