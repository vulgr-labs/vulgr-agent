import type { ChatMessage, ChatSessionMeta, FileEdit } from '../types/warp.js';
import { chatImageUrl, readChatImages } from '../../../src/types/parallelSession.js';

/** A raw Claude Code stream-json event (loosely typed). */
export type ClaudeEvent = Record<string, any> & { type?: string };

export interface ChatReducerState {
  messages: ChatMessage[];
  meta: ChatSessionMeta;
  /** Live text accumulated from partial-message deltas, shown as a transient bubble. */
  streamingText: string;
  /** Id of the thinking bubble being streamed; the finished block keeps it so the UI sees one block settle. */
  liveThinkingId?: string;
}

const STREAMING_ID = '__streaming__';

let counter = 0;
function nextId(prefix: string): string {
  counter += 1;
  return `${prefix}-${Date.now()}-${counter}`;
}

function now(): string {
  return new Date().toISOString();
}

/** Normalize a tool_use input object into a short, human-readable line. */
export function summarizeToolInput(name: string, input: any): string {
  if (!input || typeof input !== 'object') return '';
  switch (name) {
    case 'Bash':
      return String(input.command ?? '').slice(0, 400);
    case 'Read':
    case 'Edit':
    case 'MultiEdit':
    case 'Write':
    case 'NotebookEdit':
      return String(input.file_path ?? input.path ?? '');
    case 'Glob':
      return String(input.pattern ?? '');
    case 'Grep':
      return String(input.pattern ?? '') + (input.path ? ` in ${input.path}` : '');
    case 'WebFetch':
      return String(input.url ?? '');
    case 'TodoWrite':
      return Array.isArray(input.todos) ? `${input.todos.length} todos` : '';
    default: {
      try {
        const s = JSON.stringify(input);
        return s.length > 300 ? s.slice(0, 300) + '…' : s;
      } catch {
        return '';
      }
    }
  }
}

// Edits are kept with the chat history, so very large ones are cut.
const EDIT_TEXT_MAX = 20000;
const EDIT_HUNKS_MAX = 30;
const clip = (v: unknown) => (typeof v === 'string' ? v.slice(0, EDIT_TEXT_MAX) : '');

/** The file change an Edit, MultiEdit or Write call makes, or undefined for any other tool. */
export function fileEditOf(name: string, input: any): FileEdit | undefined {
  if (!input || typeof input !== 'object') return undefined;
  const path = String(input.file_path ?? input.path ?? '');
  if (!path) return undefined;
  switch (name) {
    case 'Edit':
      return { path, hunks: [{ before: clip(input.old_string), after: clip(input.new_string) }] };
    case 'MultiEdit':
      return Array.isArray(input.edits)
        ? {
            path,
            hunks: input.edits
              .slice(0, EDIT_HUNKS_MAX)
              .map((e: any) => ({ before: clip(e?.old_string), after: clip(e?.new_string) })),
          }
        : undefined;
    case 'Write':
      return { path, created: true, hunks: [{ before: '', after: clip(input.content) }] };
    default:
      return undefined;
  }
}

/** Flatten Anthropic content (string | block[]) into plain text. */
function contentToText(content: any): string {
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) {
    return content
      .map((block) => {
        if (typeof block === 'string') return block;
        if (block?.type === 'text') return block.text ?? '';
        if (block?.type === 'tool_result') return contentToText(block.content);
        return '';
      })
      .filter(Boolean)
      .join('\n');
  }
  return '';
}

export function initialChatState(): ChatReducerState {
  return { messages: [], meta: {}, streamingText: '' };
}

const STREAMING_THINKING_ID = '__streaming_thinking__';

function withoutStreaming(messages: ChatMessage[], liveThinkingId?: string): ChatMessage[] {
  return messages.filter((m) => m.id !== STREAMING_ID && m.id !== STREAMING_THINKING_ID && m.id !== liveThinkingId);
}

/**
 * Fold one Claude Code stream-json event into chat state.
 * Pure: returns a new state object.
 */
export function reduceChatEvent(state: ChatReducerState, event: ClaudeEvent): ChatReducerState {
  const type = event?.type;

  switch (type) {
    case 'system': {
      // init event carries session id / model / cwd / tool list
      const meta: ChatSessionMeta = {
        ...state.meta,
        claudeSessionId: event.session_id ?? state.meta.claudeSessionId,
        model: event.model ?? state.meta.model,
        cwd: event.cwd ?? state.meta.cwd,
      };
      return { ...state, meta };
    }

    case 'stream_event': {
      // Partial message deltas: accumulate a live preview bubble.
      const inner = event.event;
      if (inner?.type === 'message_start') {
        return { ...state, streamingText: '' };
      }
      if (inner?.type === 'content_block_delta' && inner.delta?.type === 'thinking_delta') {
        const deltaThinking = String(inner.delta.thinking ?? '');
        if (!deltaThinking) return state;
        const liveThinkingId = state.liveThinkingId ?? nextId('thinking');
        const existingThinking = state.messages.find((m) => m.id === liveThinkingId);
        const nextThinkingText = (existingThinking?.text ?? '') + deltaThinking;
        const others = state.messages.filter((m) => m.id !== liveThinkingId);
        const thinkingBubble: ChatMessage = {
          id: liveThinkingId,
          kind: 'thinking',
          agent: 'claude',
          roleLabel: 'Claude Düşünme Süreci',
          model: state.meta.model,
          text: nextThinkingText,
          streaming: true,
          timestamp: now(),
        };
        return { ...state, liveThinkingId, messages: [...others, thinkingBubble] };
      }
      if (inner?.type === 'content_block_delta' && inner.delta?.type === 'text_delta') {
        const streamingText = state.streamingText + (inner.delta.text ?? '');
        const others = state.messages.filter((m) => m.id !== STREAMING_ID);
        const bubble: ChatMessage = {
          id: STREAMING_ID,
          kind: 'assistant',
          agent: 'claude',
          model: state.meta.model,
          text: streamingText,
          streaming: true,
          timestamp: now(),
        };
        return { ...state, streamingText, messages: [...others, bubble] };
      }
      return state;
    }

    case 'assistant': {
      // Finalized assistant turn: drop the streaming preview, emit real bubbles.
      const blocks = event.message?.content;
      const messages = withoutStreaming(state.messages, state.liveThinkingId);
      let liveThinkingId = state.liveThinkingId;
      const additions: ChatMessage[] = [];
      const msgModel = event.message?.model ?? state.meta.model;

      if (Array.isArray(blocks)) {
        for (const block of blocks) {
          if (block?.type === 'thinking' && (block.thinking || '').trim()) {
            additions.push({
              id: liveThinkingId ?? nextId('thinking'),
              kind: 'thinking',
              agent: 'claude',
              roleLabel: 'Düşünme Süreci',
              model: msgModel,
              text: block.thinking,
              timestamp: now(),
            });
            liveThinkingId = undefined;
          } else if (block?.type === 'text' && block.text?.trim()) {
            additions.push({
              id: nextId('assistant'),
              kind: 'assistant',
              agent: 'claude',
              model: msgModel,
              text: block.text,
              timestamp: now(),
            });
          } else if (block?.type === 'tool_use') {
            additions.push({
              id: block.id || nextId('tool'),
              kind: 'tool_use',
              agent: 'claude',
              text: '',
              toolName: block.name,
              toolInput: summarizeToolInput(block.name, block.input),
              edit: fileEditOf(block.name, block.input),
              timestamp: now(),
            });
          }
        }
      } else {
        const text = contentToText(event.message?.content);
        if (text.trim()) {
          additions.push({ id: nextId('assistant'), kind: 'assistant', agent: 'claude', model: msgModel, text, timestamp: now() });
        }
      }

      const meta = event.message?.model ? { ...state.meta, model: event.message.model } : state.meta;
      return { ...state, meta, streamingText: '', liveThinkingId: undefined, messages: [...messages, ...additions] };
    }

    case 'user': {
      // Tool results are delivered as synthetic user messages.
      const blocks = event.message?.content;
      const additions: ChatMessage[] = [];
      if (Array.isArray(blocks)) {
        for (const block of blocks) {
          if (block?.type === 'tool_result') {
            additions.push({
              id: nextId('result'),
              kind: 'tool_result',
              text: contentToText(block.content),
              isError: !!block.is_error,
              toolUseId: block.tool_use_id,
              timestamp: now(),
            });
          }
        }
      }
      if (additions.length === 0) return state;
      return { ...state, messages: [...state.messages, ...additions] };
    }

    case 'result': {
      const meta: ChatSessionMeta = {
        ...state.meta,
        claudeSessionId: event.session_id ?? state.meta.claudeSessionId,
        totalCostUsd: event.total_cost_usd ?? state.meta.totalCostUsd,
        numTurns: event.num_turns ?? state.meta.numTurns,
        durationMs: event.duration_ms ?? state.meta.durationMs,
      };
      // Only surface an explicit bubble on error turns; success is implicit.
      if (event.is_error || (typeof event.subtype === 'string' && event.subtype !== 'success')) {
        const errText = String(event.result ?? event.subtype ?? 'Turn ended with an error.');
        const base = withoutStreaming(state.messages, state.liveThinkingId);
        // Deduplicate: Claude often emits the same text as an assistant message
        // AND as the error result (e.g. spend-limit notices). Don't show twice.
        const last = base[base.length - 1];
        if (last && last.text.trim() === errText.trim()) {
          return { ...state, meta, streamingText: '', liveThinkingId: undefined, messages: base };
        }
        const bubble: ChatMessage = {
          id: nextId('result'),
          kind: 'error',
          text: errText,
          isError: true,
          timestamp: now(),
        };
        return { ...state, meta, liveThinkingId: undefined, messages: [...base, bubble] };
      }
      const messages = withoutStreaming(state.messages, state.liveThinkingId);
      const images = readChatImages(event.replyImages)?.map(chatImageUrl);
      if (images?.length) {
        for (let index = messages.length - 1; index >= 0; index--) {
          if (messages[index].kind === 'user') break;
          if (messages[index].kind === 'assistant') {
            messages[index] = { ...messages[index], images };
            return { ...state, meta, streamingText: '', liveThinkingId: undefined, messages };
          }
        }
        messages.push({ id: nextId('image'), kind: 'assistant', text: '', timestamp: now(), images });
      }
      return {
        ...state,
        meta,
        streamingText: '',
        liveThinkingId: undefined,
        messages,
      };
    }

    case 'stderr':
    case 'fatal':
    case 'raw': {
      const text = String(event.text ?? '').trim();
      if (!text) return state;
      const bubble: ChatMessage = {
        id: nextId('err'),
        kind: type === 'raw' ? 'assistant' : 'error',
        text,
        isError: type !== 'raw',
        timestamp: now(),
      };
      return { ...state, messages: [...state.messages, bubble] };
    }

    default:
      return state;
  }
}

/** Append a locally-authored user message (echoed immediately on send). */
export function appendUserMessage(
  state: ChatReducerState,
  text: string,
  images?: string[],
  files?: ChatMessage['files']
): ChatReducerState {
  const bubble: ChatMessage = {
    id: nextId('user'),
    kind: 'user',
    text,
    images: images && images.length > 0 ? images : undefined,
    ...(files?.length ? { files } : {}),
    timestamp: now(),
  };
  return { ...state, messages: [...state.messages, bubble] };
}
