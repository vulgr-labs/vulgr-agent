import { StreamLines } from '../src/utils/streamText.js';
import { isolateProcessGroup, terminateChildProcessSafely, trackCliProcess } from '../src/utils/processTree.js';
import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { BrowserWindow } from 'electron';
import { ClaudeAdapter } from '../src/adapters/claude.js';
import { agentSearchPath } from '../src/utils/agentSearchPath.js';
import { cliInvocation, workingDirectoryError } from '../src/utils/cliInvocation.js';
import { collectChatReplyImages, imageReplyInstruction, stageChatAttachments } from '../src/utils/chatImages.js';
import type { ConfigManager } from '../src/engine/configManager.js';
import {
  approvalArgs,
  approvalResponseLine,
  readApprovalRequest,
  type ApprovalMode,
} from '../src/engine/toolApproval.js';
import type { ApprovalBroker } from './approvalBroker.js';
import { recordClaudeRateLimitEvent } from '../src/engine/claudeRateLimits.js';

const SAFE_TOKEN_RE = /^[a-zA-Z0-9._:/-]+$/;

import type { ChatAttachment, ChatImage } from '../src/types/parallelSession.js';

/**
 * Options for launching a structured Claude Code chat session.
 */
export interface ClaudeChatStartOptions {
  /** Renderer-generated session id used to route IPC events. */
  id: string;
  /** First user prompt to send once the process is ready. */
  prompt: string;
  /** Working directory Claude Code operates in. */
  cwd?: string;
  /** Model alias or id (e.g. 'fable', 'opus', 'sonnet', 'haiku'). */
  model?: string;
  /** Effort level: low | medium | high | xhigh | max. */
  effort?: string;
  /** Images attached to the opening prompt. */
  images?: ChatAttachment[];
  /** Resume a prior Claude Code session id (multi-turn continuation across restarts). */
  resumeSessionId?: string;
  /** Go on from `resumeSessionId` in a new session, leaving that one as it is. */
  forkSession?: boolean;
  /** How tools outside acceptEdits (shell commands...) are approved. Default 'ask'. */
  approvals?: ApprovalMode;
  teammateRequest?: boolean;
  /** UI language, for the message Claude gets when the user refuses. */
  lang?: string;
}

/**
 * A single Claude Code stream-json event, forwarded verbatim to the renderer.
 * The renderer maps these into chat bubbles.
 */
export type ClaudeChatEvent = Record<string, unknown> & { type?: string };

/**
 * Manages headless Claude Code processes running in streaming-JSON mode.
 *
 * Unlike the interactive xterm PTY, this spawns `claude --print
 * --output-format stream-json --input-format stream-json`, which emits one
 * structured JSON object per line (assistant messages, tool_use, tool_result,
 * result, ...) and accepts follow-up user messages on stdin. That gives us a
 * clean event stream to render as chat bubbles instead of parsing ANSI.
 */
export class ClaudeChatManager {
  private readonly stopping = new Map<string, Promise<void>>();
  private readonly starting = new Map<string, symbol>();
  private sessions = new Map<string, ChildProcessWithoutNullStreams>();
  private imageTurns = new Map<string, { cwd: string; startedAt: number; text: string }>();
  private turnAttachments = new Map<string, Array<() => void>>();
  private buffers = new Map<string, StreamLines>();
  private window: BrowserWindow | null = null;
  private configManager: ConfigManager | null = null;
  private approvals: ApprovalBroker | null = null;
  private modes = new Map<string, { approvals: ApprovalMode; isTr: boolean }>();

  setWindow(win: BrowserWindow) {
    this.window = win;
  }

  setConfigManager(cm: ConfigManager) {
    this.configManager = cm;
  }

  setApprovalBroker(broker: ApprovalBroker) {
    this.approvals = broker;
  }

  private buildArgs(options: ClaudeChatStartOptions): string[] {
    const args = [
      '--print',
      '--output-format',
      'stream-json',
      '--input-format',
      'stream-json',
      '--verbose',
      '--include-partial-messages',
    ];

    // Permission handling: a headless session cannot answer interactive
    // prompts, so we either bypass permission checks (autonomous file
    // creation + dependency installs, gated behind the user's config) or fall
    // back to auto-accepting edits only.
    const skip = this.configManager?.getConfig?.()?.claude?.skipPermissions ?? false;
    if (skip && !options.teammateRequest) {
      args.push('--dangerously-skip-permissions');
    } else {
      args.push('--permission-mode', options.teammateRequest ? 'default' : 'acceptEdits');
      // Other tools are asked about over stdio and answered by the user (or automatically).
      if (this.approvals) args.push(...approvalArgs(options.approvals ?? 'ask'));
    }

    const model = options.model || this.configManager?.getConfig?.()?.claude?.model;
    if (model && model !== 'default' && SAFE_TOKEN_RE.test(model)) {
      args.push('--model', model);
    }

    if (options.effort && SAFE_TOKEN_RE.test(options.effort)) {
      args.push('--effort', options.effort);
    }

    if (options.resumeSessionId && SAFE_TOKEN_RE.test(options.resumeSessionId)) {
      args.push('--resume', options.resumeSessionId);
      if (options.forkSession) args.push('--fork-session');
    }

    const extra = this.configManager?.getConfig?.()?.claude?.additionalFlags ?? [];
    if (!options.teammateRequest && Array.isArray(extra) && extra.length > 0) {
      for (const flag of extra) {
        if (typeof flag === 'string' && SAFE_TOKEN_RE.test(flag)) {
          args.push(flag);
        }
      }
    }

    return args;
  }

  /** Encode a user turn (text + optional images) as a stream-json line. */
  private encodeUserMessage(text: string, images?: ChatImage[]): string {
    const content: Array<Record<string, unknown>> = [];
    if (text) content.push({ type: 'text', text });
    if (images) {
      for (const img of images) {
        content.push({
          type: 'image',
          source: { type: 'base64', media_type: img.mediaType, data: img.data },
        });
      }
    }
    if (content.length === 0) content.push({ type: 'text', text: '' });
    return JSON.stringify({ type: 'user', message: { role: 'user', content } }) + '\n';
  }

  /** The mode that applies to an approval right now, given the one the chat started with. */
  approvalGuard?: (mode: ApprovalMode) => ApprovalMode;

  /** Sees every event from Claude Code, besides the window. */
  onEvent?: (id: string, event: ClaudeChatEvent) => void;
  onExit?: (id: string) => void;

  private emit(id: string, event: ClaudeChatEvent) {
    if (this.window && !this.window.isDestroyed()) {
      this.window.webContents.send('claudechat:event', { id, event });
    }
  }

  async start(options: ClaudeChatStartOptions): Promise<{ id: string; pid: number; error?: string }> {
    // Reuse an existing live session for the same id: just send the prompt.
    const existing = this.sessions.get(options.id);
    if (existing && !existing.killed) {
      return this.send(options.id, options.prompt, options.images)
        ? { id: options.id, pid: existing.pid ?? -1 }
        : { id: options.id, pid: -1, error: 'Could not send chat message' };
    }

    const attempt = Symbol();
    this.starting.set(options.id, attempt);
    try {
      await this.stopping.get(options.id);
      const cwd = options.cwd || process.cwd();
      const cwdError = await workingDirectoryError(cwd);
      if (cwdError) throw new Error(cwdError);
      const resolved = await new ClaudeAdapter().resolveBinaryAsync();
      if (!resolved) throw new Error('Claude Code executable not found');
      const searchPath = agentSearchPath();
      const launch = await cliInvocation(resolved, this.buildArgs(options), { ...process.env, PATH: searchPath, Path: searchPath });
      if (this.starting.get(options.id) !== attempt) return { id: options.id, pid: -1, error: 'Startup cancelled' };
      const child = spawn(launch.file, launch.args, {
        cwd,
        env: launch.env,
        stdio: ['pipe', 'pipe', 'pipe'],
        windowsVerbatimArguments: launch.windowsVerbatimArguments,
        windowsHide: true,
        detached: isolateProcessGroup,
      });

      trackCliProcess(child);
      this.sessions.set(options.id, child);
      this.buffers.set(options.id, new StreamLines());
      this.modes.set(options.id, {
        approvals: options.approvals ?? 'ask',
        isTr: (options.lang ?? 'tr').startsWith('tr'),
      });

      const isCurrent = () => this.sessions.get(options.id) === child;
      child.stdout.setEncoding('utf-8');
      child.stdout.on('data', (chunk: string) => { if (isCurrent()) this.ingest(options.id, chunk); });

      child.stderr.setEncoding('utf-8');
      child.stderr.on('data', (chunk: string) => {
        const text = String(chunk).trim();
        if (text && isCurrent()) {
          this.emit(options.id, { type: 'stderr', text });
        }
      });

      const fail = (err: Error) => {
        if (!isCurrent()) return;
        this.emit(options.id, { type: 'fatal', text: err.message });
        this.cleanup(options.id);
        if (this.window && !this.window.isDestroyed()) {
          this.window.webContents.send('claudechat:exit', { id: options.id, code: 1 });
        }
        void this.terminate(options.id, child);
      };
      child.on('error', fail);
      child.stdin.on('error', fail);

      let drainTimer: ReturnType<typeof setTimeout> | undefined;
      const finish = (code: number | null) => {
        clearTimeout(drainTimer);
        if (!isCurrent()) return;
        void this.terminate(options.id, child);
        this.flush(options.id);
        this.cleanup(options.id);
        if (this.window && !this.window.isDestroyed()) {
          this.window.webContents.send('claudechat:exit', { id: options.id, code: code ?? 1 });
        }
      };
      child.on('close', finish);
      child.once('exit', (code) => {
        drainTimer = setTimeout(() => {
          finish(code);
          child.stdout.destroy();
          child.stderr.destroy();
        }, 250);
      });

      // Send the opening prompt (with any attached images).
      this.imageTurns.set(options.id, { cwd, startedAt: Date.now(), text: '' });
      if (!this.send(options.id, options.prompt, options.images)) {
        return { id: options.id, pid: -1, error: 'Could not send chat message' };
      }

      return { id: options.id, pid: child.pid ?? -1 };
    } catch (err: any) {
      if (this.starting.get(options.id) === attempt) this.emit(options.id, { type: 'fatal', text: err?.message || String(err) });
      return { id: options.id, pid: -1, error: err?.message || String(err) };
    } finally {
      if (this.starting.get(options.id) === attempt) this.starting.delete(options.id);
    }
  }

  /** Append raw stdout, split on newlines, parse and forward complete JSON lines. */
  private ingest(id: string, chunk: string) {
    this.buffers.get(id)?.push(chunk, (line) => {
      if (line.trim()) this.parseLine(id, line.trim());
    });
  }

  private flush(id: string) {
    const remaining = this.buffers.get(id)?.finish().trim();
    if (remaining) this.parseLine(id, remaining);
  }

  private parseLine(id: string, line: string) {
    try {
      const parsed = JSON.parse(line) as ClaudeChatEvent;
      recordClaudeRateLimitEvent(parsed);
      const req = readApprovalRequest(parsed);
      if (req) {
        this.answerApproval(id, req);
        return;
      }
      const turn = this.imageTurns.get(id);
      if (turn && parsed.type === 'assistant') {
        const message = parsed.message as { content?: Array<{ type?: string; text?: string }> } | undefined;
        turn.text = (turn.text + (Array.isArray(message?.content) ? message.content.map((part) => part.type === 'text' ? part.text ?? '' : '').join('') : '')).slice(-60_000);
      } else if (turn && parsed.type === 'result' && !parsed.is_error) {
        const text = typeof parsed.result === 'string' ? `${turn.text}\n${parsed.result}` : turn.text;
        const images = collectChatReplyImages(text, turn.cwd, turn.startedAt);
        if (images.length) parsed.replyImages = images;
      }
      if (parsed.type === 'result') {
        const queue = this.turnAttachments.get(id);
        queue?.shift()?.();
        if (!queue?.length) this.turnAttachments.delete(id);
      }
      this.emit(id, parsed);
      this.onEvent?.(id, parsed);
    } catch {
      // Non-JSON output (rare in stream-json mode) is surfaced as raw text.
      this.emit(id, { type: 'raw', text: line });
    }
  }

  private answerApproval(id: string, req: NonNullable<ReturnType<typeof readApprovalRequest>>) {
    const mode = this.modes.get(id) ?? { approvals: 'ask' as ApprovalMode, isTr: true };
    const approvals = this.approvalGuard ? this.approvalGuard(mode.approvals) : mode.approvals;
    const child = this.sessions.get(id);
    const decision =
      approvals === 'auto'
        ? Promise.resolve(true)
        : approvals === 'deny' || !this.approvals
        ? Promise.resolve(false)
        : this.approvals.request(id, { agent: 'claude', tool: req.tool, input: req.input, description: req.description });
    void decision.catch(() => false).then((allow) => {
      if (child && this.sessions.get(id) === child && child.stdin.writable) {
        child.stdin.write(approvalResponseLine(req.requestId, allow, req.rawInput, mode.isTr));
      }
    });
  }

  /** Send a user turn with native images and references to other attached files. */
  send(id: string, text: string, attachments?: ChatAttachment[]): boolean {
    const child = this.sessions.get(id);
    if (!child || child.killed || !child.stdin.writable) return false;
    try {
      const { images, instructions, dispose } = stageChatAttachments(attachments);
      const queue = this.turnAttachments.get(id) ?? [];
      queue.push(dispose);
      this.turnAttachments.set(id, queue);
      const turn = this.imageTurns.get(id);
      if (turn) { turn.startedAt = Date.now(); turn.text = ''; }
      child.stdin.write(this.encodeUserMessage(text + instructions + imageReplyInstruction, images));
      return true;
    } catch (error) {
      this.emit(id, { type: 'fatal', text: error instanceof Error ? error.message : String(error) });
      this.stop(id);
      return false;
    }
  }

  stop(id: string): boolean {
    const wasStarting = this.starting.delete(id);
    const child = this.sessions.get(id);
    if (child) {
      try {
        child.stdin.end();
      } catch {}
      this.cleanup(id);
      void this.terminate(id, child);
      return true;
    }
    return wasStarting;
  }

  private terminate(id: string, child: ChildProcessWithoutNullStreams): Promise<void> {
    const pending = terminateChildProcessSafely(child);
    this.stopping.set(id, pending);
    void pending.finally(() => {
      if (this.stopping.get(id) === pending) this.stopping.delete(id);
    });
    return pending;
  }

  private cleanup(id: string) {
    for (const dispose of this.turnAttachments.get(id) ?? []) dispose();
    this.turnAttachments.delete(id);
    this.imageTurns.delete(id);
    this.sessions.delete(id);
    this.buffers.delete(id);
    this.modes.delete(id);
    this.approvals?.cancelChat(id);
    this.onExit?.(id);
  }

  killAll() {
    this.starting.clear();
    for (const [id] of this.sessions) {
      this.stop(id);
    }
  }
}
