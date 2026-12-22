import { usageTokens } from '../../adapters/outputParsers.js';
import { appendTail } from '../../utils/streamText.js';
import { AdapterFactory } from '../../adapters/factory.js';
import {
  buildModelExtraArgs,
  cleanLogText,
  type ChatAgentId,
  type TeamChatEvent,
  type TeamContextUsage,
} from '../teamChat.js';
import type { AgentActivity, ToolApprovalRequest } from '../../types/index.js';
import { reportAgentUsage } from '../../adapters/usageEvents.js';
import { collectChatReplyImages, executeWithChatImages, imageReplyInstruction } from '../../utils/chatImages.js';
import type { ChatAttachment, ChatImage } from '../../types/parallelSession.js';

// 0 disables the arbitrary turn timeout; agents run without artificial cutoff until done or stopped by user.
export const CHAT_TURN_TIMEOUT_MS = 0;

export const REPORTS_STEPS = new Set<ChatAgentId>(['claude', 'codex', 'cursor', 'agy']);

export interface SingleAgentTurnParams {
  images?: ChatAttachment[];
  agent: ChatAgentId;
  model?: string;
  effort?: string;
  roleLabel: string;
  prompt: string;
  cwd: string;
  allowEdits: boolean;
  onEvent: (event: TeamChatEvent) => void;
  isTr: boolean;
  display?: (text: string) => string;
  replyTo?: ChatAgentId;
  member?: string;
  replyToMember?: string;
  isSummary?: boolean;
  isFinalAnswer?: (text: string) => boolean;
  phase?: TeamContextUsage['phase'];
  threadId?: string;
  signal?: AbortSignal;
  onToolApproval?: (request: ToolApprovalRequest & { agent: ChatAgentId }) => Promise<boolean>;
}

export function extractThinkingAndClean(raw: string): { thinking: string; clean: string } {
  const thinkBlocks: string[] = [];
  let cleaned = raw.replace(/<think(?:ing)?>([\s\S]*?)<\/think(?:ing)?>/gi, (_m, inner) => {
    if (inner && inner.trim()) thinkBlocks.push(inner.trim());
    return '';
  });
  // Handle unclosed <think> while streaming
  const openMatch = cleaned.match(/<think(?:ing)?>([\s\S]*)$/i);
  if (openMatch) {
    if (openMatch[1]?.trim()) thinkBlocks.push(openMatch[1].trim());
    cleaned = cleaned.slice(0, openMatch.index);
  }
  return {
    thinking: thinkBlocks.join('\n\n').trim(),
    clean: cleaned.trim(),
  };
}

export async function executeAgentTurn(params: SingleAgentTurnParams): Promise<{
  text: string;
  images?: ChatImage[];
  tokensUsed?: number;
  costUsd?: number;
  timedOut?: boolean;
}> {
  const shown = params.display ?? ((t: string) => t);
  const messageId = `msg-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  const thinkingId = `think-${messageId}`;
  const resolvedModel = params.model && params.model !== 'default' ? params.model : undefined;
  const modelLabel = resolvedModel
    ? params.effort
      ? `${resolvedModel} · ${params.effort}`
      : resolvedModel
    : params.effort;

  params.onEvent({
    type: 'agent_start',
    messageId,
    agent: params.agent,
    roleLabel: params.roleLabel,
    model: modelLabel,
    replyTo: params.replyTo,
    member: params.member,
    replyToMember: params.replyToMember,
    isSummary: params.isSummary,
    threadId: params.threadId,
  } as any);

  const extraArgs = buildModelExtraArgs(params.agent, params.model, params.effort);
  const adapter = AdapterFactory.getAdapter(params.agent, {
    extraArgs,
    allowProviderFallback: false,
    sandboxed: !!params.phase,
  });

  let pendingText = '';
  let liveChars = 0;
  let liveThinking = '';
  let inThinking = false;
  let flushTimer: ReturnType<typeof setTimeout> | undefined;

  const flushLive = (final = false) => {
    clearTimeout(flushTimer);
    flushTimer = undefined;
    let clean = '';
    let thinking = '';
    const add = (text: string) => {
      if (inThinking) thinking += text;
      else clean += text;
    };
    const tag = /<\/?think(?:ing)?>/gi;
    let start = 0;
    for (const match of pendingText.matchAll(tag)) {
      add(pendingText.slice(start, match.index));
      inThinking = !match[0].startsWith('</');
      start = match.index + match[0].length;
    }
    const rest = pendingText.slice(start);
    const partial = final ? null : rest.match(/<[^<>]{0,10}$/);
    add(partial ? rest.slice(0, partial.index) : rest);
    pendingText = partial?.[0] ?? '';

    if (thinking.trim() || (thinking && liveThinking)) {
      liveThinking = appendTail(liveThinking, thinking, 96_000);
      params.onEvent({
        type: 'thinking', id: thinkingId, agent: params.agent, roleLabel: params.roleLabel,
        model: modelLabel, streaming: true, text: thinking, append: true, threadId: params.threadId,
      });
    }
    if (clean) {
      params.onEvent({
        type: 'agent_chunk', messageId, agent: params.agent, text: clean, append: true, threadId: params.threadId,
      });
    }
  };
  const openSteps = new Map<string, string>();
  const activity = (a: AgentActivity) =>
    params.onEvent({
      type: 'agent_activity',
      messageId,
      agent: params.agent,
      activity: a,
      threadId: params.threadId,
    } as any);

  // Agents without step events: their stderr (progress, tool logs) as one live log row.
  let log = '';
  const logId = `log-${messageId}`;
  const onStderr = REPORTS_STEPS.has(params.agent)
    ? undefined
    : (chunk: string) => {
        const clean = cleanLogText(chunk);
        if (!clean) return;
        log = `${log}${log ? '\n' : ''}${clean}`.slice(-4000);
        const lastLine = clean.split('\n').pop() ?? '';
        activity({ id: logId, tool: 'Log', input: lastLine.slice(0, 160), status: 'running', output: log });
      };

  const idleActivityId = `cli-idle-${messageId}`;
  let cliIdle = false;
  const startedAt = Date.now();
  const prompt = params.prompt + (params.phase ? '' : imageReplyInstruction);
  const res = await executeWithChatImages(adapter, prompt, {
    cwd: params.cwd,
    allowEdits: params.allowEdits,
    timeoutMs: CHAT_TURN_TIMEOUT_MS,
    usageTag: 'chat',
    onToolApproval: params.onToolApproval
      ? (req: ToolApprovalRequest) => params.onToolApproval!({ ...req, agent: params.agent })
      : undefined,
    signal: params.signal,
    onActivity: (step) => {
      if (step.status === 'running') {
        openSteps.delete(step.id);
        openSteps.set(step.id, step.tool);
      } else {
        openSteps.delete(step.id);
      }
      activity(step);
    },
    onIdleChange: (idle) => {
      cliIdle = idle;
      const lastOpenStep = Array.from(openSteps.values()).at(-1);
      activity({
        id: idleActivityId,
        tool: params.isTr ? 'CLI yanıtı' : 'CLI response',
        status: idle ? 'running' : 'done',
        input: idle
          ? lastOpenStep
            ? params.isTr
              ? `İki dakikadır CLI çıktısı yok. Tamamlanma olayı beklenen araç: ${lastOpenStep}`
              : `No CLI output for two minutes. Awaiting a completion event for ${lastOpenStep}`
            : params.isTr
              ? 'İki dakikadır CLI çıktısı yok. Ajanın bir sonraki olayı bekleniyor.'
              : 'No CLI output for two minutes. Awaiting the next agent event.'
          : params.isTr ? 'CLI yeniden çıktı veriyor' : 'CLI output resumed',
      });
    },
    onStderr,
    onStdout: (chunk: string) => {
      liveChars += chunk.length;
      pendingText += chunk;
      if (pendingText.length >= 64_000) flushLive();
      else flushTimer ??= setTimeout(() => flushLive(), 100);
    },
  }, params.images).finally(() => clearTimeout(flushTimer));
  flushLive(true);

  if (cliIdle) activity({
    id: idleActivityId,
    tool: params.isTr ? 'CLI yanıtı' : 'CLI response',
    status: res.exitCode === 0 ? 'done' : 'error',
    output: res.error?.message,
  });
  if (log) activity({ id: logId, tool: 'Log', status: res.exitCode === 0 ? 'done' : 'error', output: log });
  const rawFull = (res.stdout || res.stderr || '').trim();
  const { thinking: rawThinking, clean: cleanText } = extractThinkingAndClean(rawFull);
  // Codex and Cursor stream their reasoning live but leave it out of the final answer.
  const finalThinking = rawThinking || liveThinking.trim();
  const text = cleanText || rawFull || (params.isTr ? '(Yanıt tamamlandı)' : '(Completed)');

  // Determine token usage: use CLI-reported usage if available; otherwise calculate
  // a defensive fallback estimate from prompt + output so quotas and 5-hour tracking remain accurate.
  const failed = res.exitCode !== 0 || res.timedOut || !!res.error;
  const fallbackTokens =
    !res.usage && (!failed || liveChars > 0 || !!res.stdout.trim())
      ? Math.round((prompt.length + Math.max(rawFull.length, liveChars)) / 3.8)
      : undefined;
  const tokensUsed = res.usage
    ? usageTokens(res.usage)
    : fallbackTokens && fallbackTokens > 0
    ? fallbackTokens
    : undefined;

  if (!res.usage && tokensUsed) {
    const inputEst = Math.round(prompt.length / 3.8);
    const outputEst = Math.max(0, tokensUsed - inputEst);
    reportAgentUsage({
      agent: params.agent,
      cwd: params.cwd,
      tag: 'chat',
      usage: {
        inputTokens: inputEst,
        outputTokens: outputEst,
        totalTokens: tokensUsed,
      },
      at: Date.now(),
    });
  }

  const contextUsage: TeamContextUsage | undefined = params.phase && {
    phase: params.phase,
    promptChars: prompt.length,
    attachments: params.images?.length ?? 0,
    inputTokens: res.usageEstimated ? undefined : res.usage?.inputTokens,
    cacheReadTokens: res.usageEstimated ? undefined : res.usage?.cacheReadTokens,
  };
  const tokensEstimated = tokensUsed !== undefined && (!res.usage || !!res.usageEstimated);

  if (failed) {
    const message = res.error?.message || (res.stderr || res.stdout).trim().slice(-1200) ||
      `${params.agent}: CLI exited with code ${res.exitCode}`;
    params.onEvent({ type: 'agent_failed', messageId, message, tokensUsed, tokensEstimated, contextUsage, threadId: params.threadId });
    throw new Error(message);
  }

  if (finalThinking) {
    params.onEvent({
      type: 'thinking',
      id: thinkingId,
      agent: params.agent,
      roleLabel: params.roleLabel,
      model: modelLabel,
      streaming: false,
      text: finalThinking,
      threadId: params.threadId,
    } as any);
  }

  const images = collectChatReplyImages(text, params.cwd, startedAt);
  params.onEvent({
    type: 'agent_done',
    images,
    messageId,
    agent: params.agent,
    roleLabel: params.roleLabel,
    text: shown(text) || text,
    model: modelLabel,
    tokensUsed,
    tokensEstimated,
    costUsd: res.usage?.costUsd,
    contextUsage,
    isSummary: params.isSummary || params.isFinalAnswer?.(text),
    threadId: params.threadId,
  } as any);

  return {
    text,
    images,
    tokensUsed,
    costUsd: res.usage?.costUsd,
    timedOut: res.timedOut,
  };
}
