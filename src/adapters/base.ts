import { appendTail, StreamLines } from '../utils/streamText.js';
import { cliInvocation, workingDirectoryError } from '../utils/cliInvocation.js';
import { spawn, execFile } from 'node:child_process';
import { accessSync, constants, statSync } from 'node:fs';
import { access, stat } from 'node:fs/promises';
import { promisify } from 'node:util';
import { agentSearchPath, refreshAgentSearchPath } from '../utils/agentSearchPath.js';
import { StringDecoder } from 'node:string_decoder';
import path from 'node:path';
import type { ICliAdapter, CliExecutionOptions, CliExecutionResult, CliAdapterConfig } from '../types/index.js';
import { isolateProcessGroup, terminateChildProcessSafely, trackCliProcess } from '../utils/processTree.js';
import type { OutputParser } from './outputParsers.js';
import { reportAgentUsage } from './usageEvents.js';

export interface StdinSession {
  initial: string;
  onLine: (line: string, io: { write: (text: string) => void; end: () => void }) => void;
}

export abstract class BaseCliAdapter implements ICliAdapter {
  abstract readonly name: string;
  readonly binaryPath: string;
  protected readonly defaultTimeoutMs: number;
  protected readonly maxBufferBytes: number;
  protected readonly defaultEnv: Record<string, string>;
  protected readonly extraArgs: string[];
  /**
   * How the prompt reaches the CLI. 'stdin' (the default) pipes it in, so
   * multi-line prompts with quotes survive intact on every platform; 'arg'
   * passes it as a command-line argument for CLIs that can't read stdin.
   */
  protected get promptVia(): 'stdin' | 'arg' {
    return 'stdin';
  }

  constructor(config: CliAdapterConfig = {}) {
    this.binaryPath = config.binaryPath || this.getDefaultBinary();
    this.defaultTimeoutMs = config.defaultTimeoutMs ?? 0;
    this.maxBufferBytes = config.maxBufferBytes ?? 10 * 1024 * 1024; // 10MB buffer cap
    this.defaultEnv = config.env ?? {};
    this.extraArgs = config.extraArgs ?? [];
  }

  /**
   * For CLIs whose output is machine-readable (e.g. JSON events): turns it back
   * into plain text and reads the run's usage. None by default.
   */
  protected createOutputParser(_options?: CliExecutionOptions): OutputParser | null {
    return null;
  }

  /**
   * For CLIs that talk back over stdin while running (e.g. to ask for a tool
   * approval): what to write first, and a handler for each stdout line that
   * can answer or close stdin. None by default: the prompt is written and
   * stdin closed.
   */
  protected createStdinSession(_prompt: string, _options?: CliExecutionOptions): StdinSession | null {
    return null;
  }

  /**
   * Default binary name for the CLI (e.g., 'claude' or 'gemini')
   */
  protected abstract getDefaultBinary(): string;

  /**
   * Constructs CLI arguments for non-interactive prompt execution.
   */
  protected abstract buildArgs(prompt: string, options?: CliExecutionOptions): string[];

  /**
   * PATH including the per-user install locations agent CLIs use (an app
   * started from the Start menu often doesn't have them).
   */
  protected buildPath(): string {
    return agentSearchPath();
  }

  private candidates(searchPath: string): string[] {
    if (path.isAbsolute(this.binaryPath)) return [this.binaryPath];
    const dirs = searchPath.split(path.delimiter).filter(Boolean);
    const exts = process.platform === 'win32' && !path.extname(this.binaryPath) ? ['.exe', '.cmd', '.bat'] : [''];
    return dirs.flatMap((dir) => exts.map((ext) => path.resolve(dir, this.binaryPath + ext)));
  }

  protected acceptsBinary(_file: string): boolean {
    return true;
  }

  resolveBinary(): string | null {
    return this.candidates(this.buildPath()).find((file) => {
      try {
        accessSync(file, constants.X_OK);
        return statSync(file).isFile() && this.acceptsBinary(file);
      } catch {
        return false;
      }
    }) ?? null;
  }

  async resolveBinaryAsync(searchPath?: string): Promise<string | null> {
    if (!searchPath) {
      await refreshAgentSearchPath();
      searchPath = this.buildPath();
    }
    for (const file of this.candidates(searchPath)) {
      try {
        await access(file, constants.X_OK);
        if ((await stat(file)).isFile() && this.acceptsBinary(file)) return file;
      } catch {}
    }
    return null;
  }

  async isAvailable(): Promise<boolean> {
    return (await this.resolveBinaryAsync()) !== null;
  }

  async getVersion(): Promise<string | null> {
    try {
      const bin = await this.resolveBinaryAsync();
      if (!bin) return null;
      const searchPath = this.buildPath();
      const launch = await cliInvocation(bin, ['--version'], { ...process.env, PATH: searchPath, Path: searchPath });
      const { stdout } = await promisify(execFile)(launch.file, launch.args, {
        encoding: 'utf8',
        env: launch.env,
        timeout: 5000,
        windowsHide: true,
        windowsVerbatimArguments: launch.windowsVerbatimArguments,
      });
      return stdout.trim();
    } catch {
      return null;
    }
  }

  /**
   * Executes the CLI tool in isolated, non-interactive mode with streaming IPC.
   */
  async execute(prompt: string, options: CliExecutionOptions = {}): Promise<CliExecutionResult> {
    const startTime = Date.now();
    if (options.signal?.aborted) {
      return { exitCode: 130, stdout: '', stderr: '[Stopped.]', executionTimeMs: 0, timedOut: false };
    }
    const timeoutMs = options.timeoutMs ?? this.defaultTimeoutMs;
    const maxBuffer = options.maxBufferBytes ?? this.maxBufferBytes;
    // A UTF-16 code unit takes at most three UTF-8 bytes.
    const textLimit = Math.max(1, Math.floor(maxBuffer / 3));
    const cwd = options.cwd ?? process.cwd();
    const cwdError = await workingDirectoryError(cwd);
    if (cwdError) {
      return { exitCode: 1, stdout: '', stderr: cwdError, error: new Error(cwdError), executionTimeMs: Date.now() - startTime, timedOut: false };
    }

    await refreshAgentSearchPath();
    const fullPath = this.buildPath();
    const env = {
      ...process.env,
      ...this.defaultEnv,
      ...options.env,
      PATH: fullPath,
      Path: fullPath,
      CI: 'true', // Enforce non-interactive behavior in most CLIs
    };

    const args = [...this.buildArgs(prompt, options), ...(options.extraArgs ?? [])];
    const stdinInput = options.stdinInput ?? (this.promptVia === 'stdin' ? prompt : undefined);
    const session = options.stdinInput === undefined ? this.createStdinSession(prompt, options) : null;

    const resolved = await this.resolveBinaryAsync(fullPath);
    let launch: Awaited<ReturnType<typeof cliInvocation>>;
    try {
      if (!resolved) throw new Error(`CLI executable not found: ${this.binaryPath}`);
      launch = await cliInvocation(resolved, args, env);
    } catch (cause) {
      const error = cause instanceof Error ? cause : new Error(String(cause));
      return { exitCode: 1, stdout: '', stderr: error.message, error, executionTimeMs: Date.now() - startTime, timedOut: false };
    }
    if (options.signal?.aborted) {
      return { exitCode: 130, stdout: '', stderr: '[Stopped.]', executionTimeMs: Date.now() - startTime, timedOut: false };
    }

    const parser = this.createOutputParser(options);
    // Plain text and usage from the parser; a reported usage is also announced.
    const finalize = (result: CliExecutionResult): CliExecutionResult => {
      if (!parser) return result;
      const { stdout, usage } = parser.finish(result.stdout, result.stderr);
      if (usage) reportAgentUsage({ agent: this.name, cwd, tag: options.usageTag, usage, at: Date.now() });
      const terminalError = parser.terminalError;
      return {
        ...result, stdout, usage,
        exitCode: terminalError && result.exitCode === 0 ? 1 : result.exitCode,
        stderr: terminalError ? [result.stderr, terminalError].filter(Boolean).join('\n') : result.stderr,
      };
    };

    return new Promise<CliExecutionResult>((resolve, reject) => {
      let stdout = '';
      let stderr = '';
      let timedOut = false;
      let stdoutTruncated = false;
      let isSettled = false;
      const sessionLines = new StreamLines();
      const decodeStdout = new StringDecoder('utf8');
      const decodeStderr = new StringDecoder('utf8');
      let stderrTruncated = false;
      let exitGraceTimer: NodeJS.Timeout | null = null;
      let doneTimer: NodeJS.Timeout | null = null;
      let timeoutTimer: NodeJS.Timeout | null = null;
      let idleTimer: NodeJS.Timeout | undefined;
      let idle = false;

      const notifyIdle = (value: boolean) => {
        try {
          options.onIdleChange?.(value);
        } catch {}
      };
      const activity = () => {
        if (!options.onIdleChange) return;
        if (idle) {
          idle = false;
          notifyIdle(false);
        }
        if (idleTimer) idleTimer.refresh();
        else idleTimer = setTimeout(() => {
          idle = true;
          notifyIdle(true);
        }, 120_000);
      };

      // Spawn process safely
      const child = spawn(launch.file, launch.args, {
        cwd,
        env: launch.env,
        windowsVerbatimArguments: launch.windowsVerbatimArguments,
        windowsHide: true,
        detached: isolateProcessGroup,
        stdio: ['pipe', 'pipe', 'pipe'],
      });
      trackCliProcess(child);
      const sessionIo = {
        write: (text: string) => {
          if (isSettled || !child.stdin.writable) return;
          activity();
          child.stdin.write(text);
        },
        end: () => child.stdin?.end(),
      };

      const cleanupTimers = () => {
        if (timeoutTimer) clearTimeout(timeoutTimer);
        if (idleTimer) clearTimeout(idleTimer);
        if (exitGraceTimer) clearTimeout(exitGraceTimer);
        if (doneTimer) clearTimeout(doneTimer);
        options.signal?.removeEventListener('abort', onAbort);
      };

      const settle = async (code: number, err?: Error) => {
        if (isSettled) return;
        isSettled = true;
        cleanupTimers();

        await terminateChildProcessSafely(child);
        child.stdin.destroy();
        child.stdout.destroy();
        child.stderr.destroy();

        try {
          resolve(finalize({
            exitCode: code,
            stdout: stdout + decodeStdout.end(),
            stderr: [
              stderr + decodeStderr.end(),
              stdoutTruncated ? '[Earlier stdout output omitted.]' : '',
              stderrTruncated ? '[Earlier stderr output omitted.]' : '',
              err?.message,
            ].filter(Boolean).join('\n'),
            executionTimeMs: Date.now() - startTime,
            timedOut,
            error: err,
          }));
        } catch (error) {
          reject(error);
        }
      };

      // Stream handling for stdout
      child.stdout.on('data', (data: Buffer) => {
        if (isSettled) return;
        activity();
        const chunk = decodeStdout.write(data);
        stdoutTruncated ||= stdout.length + chunk.length > textLimit;
        stdout = appendTail(stdout, chunk, textLimit);
        try {
          if (session) sessionLines.push(chunk, (line) => {
            if (line.trim()) session.onLine(line.trim(), sessionIo);
          });
          const shown = parser ? parser.push(chunk) : chunk;
          if (shown) options.onStdout?.(shown);
        } catch (error) {
          void settle(1, error instanceof Error ? error : new Error(String(error)));
          return;
        }

        // When the parser confirms that the agent emitted its final result event,
        // give the CLI up to 800ms to exit naturally; if it lingers (e.g. MCP servers keep stdio open),
        // cleanly settle and kill the process tree.
        if (parser?.isDone && !doneTimer && !isSettled) {
          doneTimer = setTimeout(() => {
            settle(0);
          }, 800);
        }
      });

      // Stream handling for stderr
      child.stderr.on('data', (data: Buffer) => {
        if (isSettled) return;
        activity();
        const chunk = decodeStderr.write(data);
        stderrTruncated ||= stderr.length + chunk.length > textLimit;
        stderr = appendTail(stderr, chunk, textLimit);
        try {
          options.onStderr?.(chunk);
        } catch (error) {
          void settle(1, error instanceof Error ? error : new Error(String(error)));
        }
      });

      // Stopped from outside (e.g. the user pressed Stop or switched chats).
      const onAbort = () => {
        if (isSettled) return;
        stderr += '\n[Stopped.]';
        settle(130);
      };
      options.signal?.addEventListener('abort', onAbort, { once: true });

      // Strict timeout watcher (0 or Infinity disables timeout)
      if (timeoutMs > 0 && timeoutMs !== Infinity) {
        timeoutTimer = setTimeout(() => {
          timedOut = true;
          stderr += `\n[Process timed out after ${timeoutMs}ms. Initiating safe termination.]`;
          settle(124);
        }, timeoutMs);
      }

      // Handle child process error (e.g., spawn ENOENT)
      child.on('error', (err: Error) => {
        settle(1, err);
      });

      // Process exit: child process itself has finished execution.
      // Allow a brief grace window (250ms) for stdio streams to drain and trigger 'close'.
      // If 'close' does not fire within 250ms (common when grandchildren keep stdio open), settle immediately.
      const exitStatus = (code: number | null, signal: NodeJS.Signals | null) => {
        if (signal) stderr += `\n[CLI terminated by ${signal}.]`;
        return code ?? 1;
      };
      child.on('exit', (code, signal) => {
        if (!exitGraceTimer && !isSettled) {
          exitGraceTimer = setTimeout(() => {
            void settle(exitStatus(code, signal));
          }, 250);
        }
      });

      // Stdio streams fully closed
      child.on('close', (code, signal) => {
        if (!isSettled) void settle(exitStatus(code, signal));
      });
      child.stdin.on('error', (error: Error) => {
        if (!parser?.isDone) void settle(1, error);
      });
      if (options.signal?.aborted) onAbort();
      else {
        activity();
        if (session) child.stdin.write(session.initial);
        else child.stdin.end(stdinInput);
      }
    });
  }
}
