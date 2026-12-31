import type { ChatAgentId } from './agents.js';

export interface DiscoveredModel {
  id: string;
  label: string;
  thinking?: boolean;
  fast?: boolean;
  /** Effort levels the CLI itself reports for this model; empty when it takes none. */
  efforts?: string[];
  source?: 'cli' | 'builtin' | 'endpoint';
}

export type AgentModelCatalog = Record<ChatAgentId, DiscoveredModel[]>;

/** Up-to-date 2026 fallback & curated models per CLI agent. */
export const DEFAULT_2026_MODELS: AgentModelCatalog = {
  // Claude Code takes model aliases; effort is a separate `--effort` flag.
  claude: [
    { id: 'default', label: 'Varsayılan (CLI Default)', source: 'builtin' },
    { id: 'fable', label: 'Claude Fable 5.2', thinking: true, source: 'builtin' },
    { id: 'opus', label: 'Claude Opus 5.6', thinking: true, source: 'builtin' },
    { id: 'sonnet', label: 'Claude Sonnet 5.6', source: 'builtin' },
    { id: 'haiku', label: 'Claude Haiku 5.5', fast: true, source: 'builtin' },
  ],
  agy: [
    { id: 'default', label: 'Varsayılan (AGY Default)', source: 'builtin' },
    { id: 'gemini-4-argon-high', label: 'Gemini 4 Argon High (En Yeni 🧠)', thinking: true, source: 'builtin' },
    { id: 'gemini-4-argon-medium', label: 'Gemini 4 Argon Medium', thinking: true, source: 'builtin' },
    { id: 'gemini-3.8-flash-high', label: 'Gemini 3.8 Flash High (Kota Dostu ⚡)', fast: true, source: 'builtin' },
    { id: 'gemini-3.8-flash-medium', label: 'Gemini 3.8 Flash Medium ⚡', fast: true, source: 'builtin' },
    { id: 'gemini-3.7-flash-high', label: 'Gemini 3.7 Flash High ⚡', fast: true, source: 'builtin' },
    { id: 'gemini-3.6-flash-high', label: 'Gemini 3.6 Flash High', fast: true, source: 'builtin' },
    { id: 'gemini-3.1-pro', label: 'Gemini 3.1 Pro (Derin Mimari 🧠)', thinking: true, source: 'builtin' },
    { id: 'gemini-2.5-pro', label: 'Gemini 2.5 Pro', source: 'builtin' },
    { id: 'gemini-2.5-flash', label: 'Gemini 2.5 Flash ⚡', fast: true, source: 'builtin' },
  ],
  codex: [
    { id: 'default', label: 'Varsayılan (Codex Default)', source: 'builtin' },
    { id: 'gpt-6.1-sol', label: 'GPT-6.1 Sol (En Yeni 🧠)', thinking: true, source: 'builtin' },
    { id: 'gpt-6.1-sol-fast', label: 'GPT-6.1 Sol Fast ⚡', fast: true, source: 'builtin' },
    { id: 'gpt-6-sol', label: 'GPT-6 Sol 🧠', thinking: true, source: 'builtin' },
    { id: 'gpt-6-luna', label: 'GPT-6 Luna 🧠', thinking: true, source: 'builtin' },
    { id: 'gpt-6-astra-fast', label: 'GPT-6 Astra Fast ⚡', fast: true, source: 'builtin' },
    { id: 'gpt-5.6-terra-high', label: 'GPT-5.6 Terra 1M High 🧠', thinking: true, source: 'builtin' },
    { id: 'gpt-5.6-sol-high', label: 'GPT-5.6 Sol 1M High 🧠', thinking: true, source: 'builtin' },
    { id: 'gpt-5.6-luna-high', label: 'GPT-5.6 Luna 1M High', source: 'builtin' },
    { id: 'gpt-5.5-fast', label: 'GPT-5.5 Fast ⚡', fast: true, source: 'builtin' },
    { id: 'gpt-5.4-high', label: 'GPT-5.4 1M High', source: 'builtin' },
    { id: 'gpt-5.4-mini', label: 'GPT-5.4 Mini (Kota Dostu ⚡)', fast: true, source: 'builtin' },
    { id: 'gpt-5.3-codex-high', label: 'Codex 5.3 High 🧠', thinking: true, source: 'builtin' },
    { id: 'gpt-5.3-codex-fast', label: 'Codex 5.3 Fast ⚡', fast: true, source: 'builtin' },
  ],
  cursor: [
    { id: 'default', label: 'Auto (Cursor Varsayılan)', source: 'builtin' },
    { id: 'claude-fable-5-1-thinking-max', label: 'Claude Fable 5.1 1M Max Thinking 🧠', thinking: true, source: 'builtin' },
    { id: 'claude-opus-5-5-high', label: 'Claude Opus 5.5 1M High 🧠', thinking: true, source: 'builtin' },
    { id: 'claude-opus-5-thinking-high', label: 'Claude Opus 5 1M Thinking 🧠', thinking: true, source: 'builtin' },
    { id: 'claude-sonnet-5-5-high', label: 'Claude Sonnet 5.5 High', source: 'builtin' },
    { id: 'claude-sonnet-5-thinking-high', label: 'Claude Sonnet 5 1M Thinking 🧠', thinking: true, source: 'builtin' },
    { id: 'claude-haiku-5-5-thinking-medium', label: 'Claude Haiku 5.5 Thinking ⚡', thinking: true, fast: true, source: 'builtin' },
    { id: 'gpt-5.6-terra-high', label: 'GPT-5.6 Terra 1M High 🧠', thinking: true, source: 'builtin' },
    { id: 'gpt-5.6-sol-high', label: 'GPT-5.6 Sol 1M High 🧠', thinking: true, source: 'builtin' },
    { id: 'gpt-5.3-codex-high', label: 'Codex 5.3 High', source: 'builtin' },
    { id: 'gemini-4-argon-high', label: 'Gemini 4 Argon High 🧠', thinking: true, source: 'builtin' },
    { id: 'gemini-3.8-flash-high', label: 'Gemini 3.8 Flash High ⚡', fast: true, source: 'builtin' },
    { id: 'composer-2.5', label: 'Cursor Composer 2.5', source: 'builtin' },
    { id: 'grok-4.7-high', label: 'Grok 4.7 High', source: 'builtin' },
  ],
  opencode: [
    { id: 'default', label: 'Varsayılan (OpenCode Default)', source: 'builtin' },
    { id: 'openai/gpt-6.1-sol', label: 'OpenAI GPT-6.1 Sol 🧠', thinking: true, source: 'builtin' },
    { id: 'openai/gpt-6.1-sol-fast', label: 'OpenAI GPT-6.1 Sol Fast ⚡', fast: true, source: 'builtin' },
    { id: 'openai/gpt-6-astra', label: 'OpenAI GPT-6 Astra 🧠', thinking: true, source: 'builtin' },
    { id: 'openai/gpt-6-luna', label: 'OpenAI GPT-6 Luna', source: 'builtin' },
    { id: 'openai/gpt-5.6-terra', label: 'OpenAI GPT-5.6 Terra', source: 'builtin' },
    { id: 'openai/gpt-5.4-mini', label: 'OpenAI GPT-5.4 Mini ⚡', fast: true, source: 'builtin' },
    { id: 'openai/gpt-5.3-codex-spark', label: 'OpenAI GPT-5.3 Codex Spark ⚡', fast: true, source: 'builtin' },
    { id: 'opencode/deepseek-v4.1-flash-free', label: 'DeepSeek v4.1 Flash (Ücretsiz ⚡)', fast: true, source: 'builtin' },
    { id: 'opencode/glm-5.3-flash-free', label: 'GLM 5.3 Flash (Ücretsiz ⚡)', fast: true, source: 'builtin' },
    { id: 'opencode/nemotron-3.5-super-vl-free', label: 'Nemotron 3.5 Super VL (Ücretsiz)', fast: true, source: 'builtin' },
  ],
  gemini: [
    { id: 'default', label: 'Varsayılan (Gemini CLI Default)', source: 'builtin' },
    { id: 'gemini-4-argon-high', label: 'Gemini 4 Argon High (En Yeni 🧠)', thinking: true, source: 'builtin' },
    { id: 'gemini-3.8-flash-high', label: 'Gemini 3.8 Flash High (Kota Dostu ⚡)', fast: true, source: 'builtin' },
    { id: 'gemini-3.7-flash-high', label: 'Gemini 3.7 Flash High ⚡', fast: true, source: 'builtin' },
    { id: 'gemini-3.1-pro', label: 'Gemini 3.1 Pro 🧠', thinking: true, source: 'builtin' },
    { id: 'gemini-2.5-pro', label: 'Gemini 2.5 Pro', source: 'builtin' },
    { id: 'gemini-2.5-flash', label: 'Gemini 2.5 Flash ⚡', fast: true, source: 'builtin' },
  ],
  custom: [
    { id: 'default', label: 'Varsayılan (Endpoint Default)', source: 'builtin' },
  ],
};
