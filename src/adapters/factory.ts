import { CHAT_AGENT_IDS, type ChatAgentId } from '../types/agents.js';
import type { ICliAdapter, CliAdapterConfig } from '../types/index.js';
import { ClaudeAdapter } from './claude.js';
import { GeminiAdapter } from './gemini.js';
import { AgyAdapter } from './agy.js';
import { CodexAdapter } from './codex.js';
import { OpenCodeAdapter } from './opencode.js';
import { CursorAgentAdapter } from './cursor.js';
import { MockCliAdapter } from './mock.js';
import { CustomEndpointAdapter } from './customEndpoint.js';
import type { ConfigManager } from '../engine/configManager.js';

export class AdapterFactory {
  static globalConfigManager?: ConfigManager;

  static setConfigManager(cm: ConfigManager): void {
    AdapterFactory.globalConfigManager = cm;
  }
  private static readonly creators: Record<ChatAgentId, (cfg?: CliAdapterConfig) => ICliAdapter> = {
    claude: (cfg) => new ClaudeAdapter(cfg),
    gemini: (cfg) => new GeminiAdapter(cfg),
    agy: (cfg) => new AgyAdapter(cfg),
    codex: (cfg) => new CodexAdapter(cfg),
    opencode: (cfg) => new OpenCodeAdapter(cfg),
    cursor: (cfg) => new CursorAgentAdapter(cfg),
    custom: (cfg) => new CustomEndpointAdapter({ ...cfg, configManager: AdapterFactory.globalConfigManager }),
  };

  private static readonly adapters = new Map<string, (cfg?: CliAdapterConfig) => ICliAdapter>([
    ...CHAT_AGENT_IDS.map((id) => [id, this.creators[id]] as const),
    ['mock', () => new MockCliAdapter('mock')],
  ]);

  /**
   * Resolves an ICliAdapter instance by name.
   */
  static getAdapter(name: string, config?: CliAdapterConfig): ICliAdapter {
    const normalized = name.toLowerCase().trim();
    const creator = this.adapters.get(normalized);

    if (!creator) {
      throw new Error(
        `Unsupported CLI adapter: "${name}". Available adapters: ${this.listSupportedAdapters().join(', ')}`
      );
    }

    // Codex's command from Settings, unless the caller names its own binary.
    if (normalized === 'codex' && !config?.binaryPath) {
      const binaryPath = AdapterFactory.globalConfigManager?.getConfig().codex.binaryPath?.trim();
      if (binaryPath) config = { ...config, binaryPath };
    }
    return creator(config);
  }

  /**
   * Registers a custom adapter constructor.
   */
  static registerAdapter(name: string, creator: (cfg?: CliAdapterConfig) => ICliAdapter): void {
    this.adapters.set(name.toLowerCase().trim(), creator);
  }

  /**
   * Lists all supported adapter names.
   */
  static listSupportedAdapters(): string[] {
    return Array.from(this.adapters.keys());
  }
}
