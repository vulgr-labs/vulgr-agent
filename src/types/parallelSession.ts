export const PARALLEL_AGENTS = ['codex', 'claude', 'agy'] as const;
export type ParallelAgent = (typeof PARALLEL_AGENTS)[number];
export const CHAT_IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/webp'] as const;
export const CHAT_IMAGE_BUDGET = 600_000;
export const CHAT_ATTACHMENT_BUDGET = 2_796_204; // 2 MiB before base64 encoding
export const CHAT_ATTACHMENT_LIMIT = 4;
export interface ChatImage { mediaType: string; data: string; name?: never }
export interface ChatFile { mediaType: 'application/octet-stream'; data: string; name: string }
export type ChatAttachment = ChatImage | ChatFile;

export function chatAttachmentName(value: string): string {
  return value.replace(/[\/\\<>:"|?*\u0000-\u001f\u007f]/g, '_').slice(0, 120).trim().replace(/[. ]+$/g, '') || 'attachment';
}

export function readChatAttachments(value: unknown): ChatAttachment[] | undefined {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.length > CHAT_ATTACHMENT_LIMIT) return;
  let total = 0;
  let imageSize = 0;
  const attachments: ChatAttachment[] = [];
  for (const item of value) {
    if (!item || typeof item.data !== 'string' || (total += item.data.length) > CHAT_ATTACHMENT_BUDGET ||
      item.data.length % 4 || !/^[A-Za-z0-9+/]*={0,2}$/.test(item.data)) return;
    if (typeof item.name === 'string' && item.name === chatAttachmentName(item.name) &&
      item.mediaType === 'application/octet-stream') {
      attachments.push({ mediaType: item.mediaType, data: item.data, name: item.name });
    } else if (item.name === undefined && item.data.length &&
      CHAT_IMAGE_TYPES.some((type) => type === item.mediaType) && (imageSize += item.data.length) <= CHAT_IMAGE_BUDGET) {
      attachments.push({ mediaType: item.mediaType, data: item.data });
    } else return;
  }
  return attachments;
}

export function readChatImages(value: unknown): ChatImage[] | undefined {
  const attachments = readChatAttachments(value);
  if (attachments?.every((item): item is ChatImage => item.name === undefined)) return attachments;
}
export const chatImageUrl = (image: ChatImage) => `data:${image.mediaType};base64,${image.data}`;
export type ParallelAgentModels = Partial<Record<ParallelAgent, string>>;
export const PARALLEL_EFFORTS = ['default', 'low', 'medium', 'high', 'xhigh', 'max'] as const;
export type ParallelEffort = (typeof PARALLEL_EFFORTS)[number];
export type ParallelAgentEfforts = Partial<Record<ParallelAgent, ParallelEffort>>;
export const isParallelEffort = (value: unknown): value is ParallelEffort =>
  typeof value === 'string' && PARALLEL_EFFORTS.includes(value as ParallelEffort);

/** AGY model variants can already specify the effort used for the run. */
export function agyModelEffort(model?: string): string | undefined {
  return model?.match(/-(none|minimal|low|medium|high|xhigh|extra-high|max)(?:-thinking)?(?:-fast)?$/i)?.[1]?.toLowerCase();
}
export const isParallelModel = (value: unknown): value is string =>
  typeof value === 'string' && /^[a-zA-Z0-9][a-zA-Z0-9._/:-]{0,119}$/.test(value);

export function readParallelAgentMentions(text: string, firstOnly = false): { targets: Array<{ agent: ParallelAgent; login?: string }>; prompt: string } {
  const targets = new Map<string, { agent: ParallelAgent; login?: string }>();
  const prompt = text.replace(/(^|\s)@(claude|codex|agy)(?::([a-z0-9-]+))?(?=$|[\s,!?;)]|[.:](?:\s|$))/gi, (match: string, space: string, name: string, owner?: string) => {
    if (firstOnly && targets.size) return match;
    const agent = name.toLowerCase() as ParallelAgent;
    const login = owner?.toLowerCase();
    targets.set(`${agent}:${login ?? ''}`, { agent, login });
    return space;
  }).replace(/^[\s,:!?;.]+/, '').trim();
  return { targets: [...targets.values()], prompt: targets.size ? prompt : text.trim() };
}

export function readParallelPrompt(text: string) {
  const leading = /^\s*(?:@(?:claude|codex|agy)(?::[a-z0-9-]+)?(?=$|[\s,!?;)]|[.:](?:\s|$))[\s,:;]*)+/i.exec(text);
  if (leading) {
    const { targets } = readParallelAgentMentions(leading[0]);
    return { targets, prompt: text.slice(leading[0].length).trim() };
  }
  return readParallelAgentMentions(text);
}

export function splitParallelReply(output: string): { text: string; dispatch?: string; detail?: string } {
  const outputWithoutThinking = output.replace(/<think>[\s\S]*?(?:<\/think>|$)/gi, '');
  const block = /(?:^|\r?\n)[ \t]*\x60{3}vulgr-delegate[ \t]*(?:\r?\n|$)/i.exec(outputWithoutThinking);
  const text = block ? outputWithoutThinking.slice(0, block.index).trim() : outputWithoutThinking.trim();
  const legacy = /(?:^|\r?\n)(@(?:claude|codex|agy)(?::[a-z0-9-]+)? · (?:queued|running|completed|failed|cancelled|agent offline|specify an agent owner)(?:\r?\n|$))+$/i.exec(text);
  if (!block) return legacy ? { text: text.slice(0, legacy.index).trim(), detail: legacy[0].trim() } : { text };
  const remainder = outputWithoutThinking.slice(block.index + block[0].length);
  const closed = /^([\s\S]*?)\r?\n[ \t]*\x60{3}[ \t]*$/.exec(remainder.trimEnd());
  return { text, dispatch: closed?.[1], detail: remainder.replace(/\r?\n[ \t]*\x60{3}[ \t]*$/, '').trim() || undefined };
}

export function readParallelDispatch(line: string): { agent: ParallelAgent; login: string; kind?: 'reply' | 'task'; prompt: string } | null {
  const match = /^@(claude|codex|agy):([a-z0-9-]+)[ \t]+(?:\[(reply|task)\][ \t]+)?([\s\S]+)$/i.exec(line.trim());
  if (!match || !match[4].trim() || /^\[(reply|task)\]$/i.test(match[4].trim())) return null;
  const kind = match[3]?.toLowerCase() as 'reply' | 'task' | undefined;
  return { agent: match[1].toLowerCase() as ParallelAgent, login: match[2].toLowerCase(), kind, prompt: match[4].trim() };
}

export interface ParallelRepository {
  key: string;
  branch: string;
  sha: string;
}

export interface ParallelAgentInstance {
  id: string;
  agent: ParallelAgent;
  login: string;
  model?: string;
}

export interface ParallelRun {
  id: string;
  seq: number;
  login: string;
  createdAt?: number;
  delegatedBy?: string;
  delegatedFrom?: ParallelAgentInstance;
  handoffKind?: 'reply' | 'task';
  batchId?: string;
  deliveryDetails?: string[];
  prompt: string;
  displayPrompt?: string;
  images?: ChatAttachment[]; // Historical wire field for user attachments.
  replyImages?: ChatImage[];
  activity?: ParallelActivity[];
  agent: ParallelAgentInstance;
  baseSha: string;
  attempt?: number;
  status: 'queued' | 'running' | 'completed' | 'failed' | 'cancelled';
  output: string;
  idle?: boolean;
  error?: string;
  result?: { branch: string; sha: string };
  finishedSeq?: number;
  merge?: ParallelMergeResult;
}

export type ParallelMergeResult =
  | { status: 'merged'; sha: string }
  | { status: 'conflict'; files: string[]; head: string }
  | { status: 'failed'; error: string };

export interface ParallelMergeAssignment {
  run: ParallelRun & { result: NonNullable<ParallelRun['result']> };
  repository: ParallelRepository;
}

export interface ParallelReview {
  runId: string;
  files: string[];
  diff: string;
}

export interface ParallelSnapshot {
  repository: ParallelRepository | null;
  agents: ParallelAgentInstance[];
  runs: ParallelRun[];
  seq: number;
  olderBefore?: number;
}

export interface ParallelAssignment {
  run: ParallelRun;
  repository: ParallelRepository;
  agents?: ParallelAgentInstance[];
  history: Array<Pick<ParallelRun, 'login' | 'prompt' | 'output'>>;
}

export interface ParallelActivity {
  id: string;
  tool: string;
  status: 'running' | 'done' | 'error';
  durationMs?: number;
  outputChars?: number;
}

export type LocalParallelActivity = Pick<ParallelActivity, 'id'> & { input?: string; output?: string };

export type ParallelSubmit = { clientId: string; target: string; prompt: string; after: number; displayPrompt?: string; images?: ChatAttachment[] };
export type ParallelBatchSubmit = Omit<ParallelSubmit, 'clientId' | 'target'> & { targets: Array<Pick<ParallelSubmit, 'clientId' | 'target'>> };

export type ParallelReport =
  | { status: 'running'; output: string }
  | { status: 'running'; offset: number; chunk: string }
  | { status: 'running'; idle: boolean }
  | { status: 'running'; activity: ParallelActivity[] }
  | { status: 'completed'; output: string; result?: ParallelRun['result']; activity?: ParallelActivity[]; images?: ChatImage[] }
  | { status: 'failed'; output: string; error: string; activity?: ParallelActivity[] };
export interface ChatPointer {
  anchor: string | null;
  offset?: number;
  x: number;
  y: number;
}

export interface ChatHighlight {
  id: string;
  anchor: string;
  start: number;
  end: number;
}

export interface ChatSignalsInput {
  pointer: ChatPointer | null;
  highlight?: ChatHighlight;
}

export interface ChatSignalsSnapshot {
  now: number;
  pointers: (ChatPointer & { userId: number; login: string; expiresAt: number })[];
  highlights: (ChatHighlight & { userId: number; login: string; expiresAt: number })[];
}
