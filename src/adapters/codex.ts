import { BaseCliAdapter } from './base.js';
import { ClaudeAdapter } from './claude.js';
import type { CliAdapterConfig, CliExecutionOptions, CliExecutionResult } from '../types/index.js';
import { codexJsonParser, type OutputParser } from './outputParsers.js';

export class CodexAdapter extends BaseCliAdapter {
  readonly name = 'codex';
  private readonly allowProviderFallback: boolean;

  constructor(config: CliAdapterConfig = {}) {
    super(config);
    this.allowProviderFallback = config.allowProviderFallback !== false;
  }

  protected getDefaultBinary(): string {
    return 'codex';
  }

  /** Reads Codex's JSON events: the answer, each step it takes and the tokens used. */
  protected override createOutputParser(options?: CliExecutionOptions): OutputParser {
    return codexJsonParser(options?.onActivity);
  }

  /**
   * `codex exec --json -` runs one task non-interactively, reading it from
   * stdin and printing one JSON event per line.
   * Builders get a workspace-write sandbox (edits inside the workspace); reviewers a
   * read-only one. (`--full-auto` meant the same but newer Codex versions reject it.)
   */
  protected buildArgs(_prompt: string, options?: CliExecutionOptions): string[] {
    const args: string[] = ['exec', '--json'];
    args.push('--sandbox', options?.allowEdits ? 'workspace-write' : 'read-only');
    for (const image of options?.imagePaths ?? []) args.push('--image', image);
    if (this.extraArgs.length > 0) args.push(...this.extraArgs);
    args.push('-');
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
      return claude.execute(`[Role: Codex / Assistant]\n${prompt}`, options);
    }
    return super.execute(prompt, options);
  }
}

