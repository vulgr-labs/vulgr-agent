import { BaseCliAdapter } from './base.js';
import { ClaudeAdapter } from './claude.js';
import type { CliAdapterConfig, CliExecutionOptions, CliExecutionResult } from '../types/index.js';
import { agyStreamJsonParser, type OutputParser } from './outputParsers.js';
import { ContextOptimizer } from '../engine/contextOptimizer.js';
import { realpathSync } from 'node:fs';

// Windows caps a whole command line at 32,767 characters.
const MAX_PROMPT_CHARS = 24_000;

export class AgyAdapter extends BaseCliAdapter {
  readonly name = 'agy';
  private readonly allowProviderFallback: boolean;
  private readonly sandboxed: boolean;
  // `agy -p` ignores stdin, so the prompt has to be an argument.
  protected get promptVia(): 'stdin' | 'arg' {
    return 'arg';
  }

  constructor(config: CliAdapterConfig = {}) {
    super(config);
    this.allowProviderFallback = config.allowProviderFallback !== false;
    this.sandboxed = config.sandboxed === true;
  }

  protected getDefaultBinary(): string {
    return 'agy';
  }

  protected override acceptsBinary(file: string): boolean {
    const target = realpathSync(file).replace(/\\/g, '/').toLowerCase();
    // The IDE can expose an executable or symlink on PATH, but it cannot run AGY prompts.
    return !/(?:^|\/)antigravity(?:\.exe|\.cmd|\.bat)?$|\/antigravity\.app\//.test(target);
  }

  /** JSON events, so each tool call and live output shows up while the agent works. */
  protected override createOutputParser(options?: CliExecutionOptions): OutputParser {
    return agyStreamJsonParser(options?.onActivity);
  }

  /**
   * `agy -p "<prompt>"` runs one turn non-interactively.
   * Uses stream-json format for live step and response streaming.
   * Shared runs use AGY's sandbox and leave its permission checks enabled.
   */
  protected buildArgs(prompt: string, options?: CliExecutionOptions): string[] {
    const text = ContextOptimizer.optimizePrompt(prompt, MAX_PROMPT_CHARS);
    const args: string[] = ['-p', text, '--output-format', 'stream-json'];
    if (this.sandboxed) args.push('--sandbox', '--mode', options?.allowEdits ? 'accept-edits' : 'plan', '--disable-slash-commands');
    else args.push('--dangerously-skip-permissions');
    if (this.extraArgs.length > 0) args.push(...this.extraArgs);
    return args;
  }

  override async execute(prompt: string, options: CliExecutionOptions = {}): Promise<CliExecutionResult> {
    if (this.allowProviderFallback && !(await this.isAvailable())) {
      const claude = new ClaudeAdapter({
        defaultTimeoutMs: this.defaultTimeoutMs,
        maxBufferBytes: this.maxBufferBytes,
        env: this.defaultEnv,
        extraArgs: this.extraArgs,
      });
      return claude.execute(`[Role: AGY Engine / Verifier]\n${prompt}`, options);
    }
    return super.execute(prompt, options);
  }
}

