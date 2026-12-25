import { execFile } from 'node:child_process';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { CHAT_AGENT_IDS } from '../types/agents.js';
import { DEFAULT_2026_MODELS, type AgentModelCatalog, type DiscoveredModel } from '../types/agentModels.js';
export type { AgentModelCatalog, DiscoveredModel } from '../types/agentModels.js';
import type { CustomEndpoint } from './configManager.js';
import { fetchModelsFromEndpoint } from './customEndpoints.js';
import { AgyAdapter } from '../adapters/agy.js';
import { ClaudeAdapter } from '../adapters/claude.js';
import { CodexAdapter } from '../adapters/codex.js';
import { listClaudeModels, listCodexModels } from './cliModelLists.js';
import { cliInvocation } from '../utils/cliInvocation.js';

const execFileAsync = promisify(execFile);

function buildDiscoveryEnv(): NodeJS.ProcessEnv {
  const home = os.homedir();
  const local = process.env.LOCALAPPDATA || path.join(home, 'AppData', 'Local');
  const roaming = process.env.APPDATA || path.join(home, 'AppData', 'Roaming');
  const extra = [
    '/opt/homebrew/bin',
    '/opt/homebrew/sbin',
    '/usr/local/bin',
    path.join(home, '.local', 'bin'),
    path.join(home, '.opencode', 'bin'),
    path.join(home, '.cargo', 'bin'),
    path.join(local, 'agy', 'bin'),
    path.join(local, 'cursor-agent'),
    path.join(local, 'Microsoft', 'WinGet', 'Links'),
    path.join(local, 'Programs', 'Claude'),
    path.join(local, 'Programs', 'claude-code'),
    path.join(local, 'AnthropicClaude'),
    path.join(home, '.claude', 'bin'),
    path.join(home, '.pi', 'agent', 'bin'),
    path.join(home, '.gemini', 'antigravity-cli', 'bin'),
    path.join(local, 'Programs', 'antigravity', 'bin'),
    path.join(roaming, 'npm'),
  ];
  const env = { ...process.env };
  const key = Object.keys(env).find((k) => k.toLowerCase() === 'path') || 'PATH';
  const merged = Array.from(new Set([...extra, ...(env[key] || '').split(path.delimiter)].filter(Boolean))).join(path.delimiter);
  env[key] = merged;
  env.PATH = merged;
  if (process.platform === 'win32') env.Path = merged;
  return env;
}

function dedupeModels(models: DiscoveredModel[]): DiscoveredModel[] {
  const seen = new Set<string>();
  const out: DiscoveredModel[] = [];
  for (const m of models) {
    if (!m.id || seen.has(m.id)) continue;
    seen.add(m.id);
    out.push(m);
  }
  return out;
}

let cachedCatalog: AgentModelCatalog | null = null;
let lastFetchedAt = 0;
const CACHE_TTL_MS = 60_000;
/** `agy models` alone takes over four seconds. The CLIs are asked at the same time, so this is the longest wait. */
const CLI_TIMEOUT_MS = 12_000;

/**
 * Asks the installed CLIs for their models (Claude Code and Codex over stdio, `agy models`,
 * `cursor-agent --list-models`, `opencode models`) and merges discovered live models with the 2026 baseline catalog.
 */
export async function discoverAgentModels(
  forceRefresh = false,
  customEndpoints?: CustomEndpoint[]
): Promise<AgentModelCatalog> {
  if (!forceRefresh && cachedCatalog && Date.now() - lastFetchedAt < CACHE_TTL_MS) {
    return cachedCatalog;
  }

  const env = buildDiscoveryEnv();
  const result = Object.fromEntries(CHAT_AGENT_IDS.map((id) => [id,
    id === 'cursor' || id === 'opencode' ? DEFAULT_2026_MODELS[id].slice(0, 1) : [...DEFAULT_2026_MODELS[id]],
  ])) as AgentModelCatalog;

  const claude = async () => {
    const bin = await new ClaudeAdapter().resolveBinaryAsync(env.PATH);
    const models = bin ? await listClaudeModels(bin, env, CLI_TIMEOUT_MS) : [];
    if (models.length > 0) result.claude = [result.claude[0], ...models];
  };

  const codex = async () => {
    const bin = await new CodexAdapter().resolveBinaryAsync(env.PATH);
    const models = bin ? await listCodexModels(bin, env, CLI_TIMEOUT_MS) : [];
    if (models.length > 0) result.codex = [result.codex[0], ...models];
  };

  // Use AGY's actual model IDs, including its low/medium/high variants.
  const agy = async () => { try {
    const bin = await new AgyAdapter().resolveBinaryAsync(env.PATH);
    const launch = bin ? await cliInvocation(bin, ['models'], env) : null;
    const stdout = launch ? (await execFileAsync(launch.file, launch.args, {
      env: launch.env, timeout: CLI_TIMEOUT_MS, windowsHide: true,
    })).stdout : '';
    const models: DiscoveredModel[] = [];
    for (const line of stdout.split(/\r?\n/)) {
      const match = line.trim().match(/^([a-zA-Z0-9._:/-]+)\s+(.+)$/);
      if (!match) continue;
      const [, id, label] = match;
      if (id === 'Fetching') continue;
      models.push({ id, label, thinking: /thinking|reasoning|-(low|medium|high)$/.test(id) || /thinking/i.test(label), fast: /flash|mini|haiku/.test(id), source: 'cli' });
    }
    if (models.length > 0) result.agy = models;
  } catch {
    // Keep the built-in catalog when AGY is unavailable.
  } };

  const cursor = async () => { try {
    const { stdout } = await execFileAsync('cursor-agent', ['--list-models'], {
      env,
      timeout: CLI_TIMEOUT_MS,
      windowsHide: true,
    });
    const lines = stdout.split(/\r?\n/);
    const cursorDiscovered: DiscoveredModel[] = [];
    for (const line of lines) {
      const m = line.trim().match(/^([a-zA-Z0-9._:/-]+)\s+-\s+(.+)$/);
      if (!m) continue;
      const id = m[1].trim();
      const rawLabel = m[2].trim().replace(/\s*\(NO ZDR\)\s*/gi, '');
      if (id === 'auto') continue;
      const isThinking = /thinking|fable|opus-5|argon/i.test(id) || /thinking/i.test(rawLabel);
      const isFast = /fast|flash|mini|nano|haiku/i.test(id);
      const badge = isThinking ? ' 🧠' : isFast ? ' ⚡' : '';
      const entry: DiscoveredModel = {
        id,
        label: `${rawLabel}${badge}`,
        thinking: isThinking,
        fast: isFast,
        source: 'cli',
      };
      // Cursor's ids (e.g. `claude-opus-4-7-thinking-high`) are its own; the
      // native CLIs reject them, so they stay in Cursor's list only.
      cursorDiscovered.push(entry);
    }
    if (cursorDiscovered.length > 0) {
      result.cursor.push(...cursorDiscovered);
    } else {
      result.cursor.push(...DEFAULT_2026_MODELS.cursor.slice(1));
    }
  } catch {
    result.cursor.push(...DEFAULT_2026_MODELS.cursor.slice(1));
  } };

  const opencode = async () => { try {
    const { stdout } = await execFileAsync('opencode', ['models'], {
      env,
      timeout: CLI_TIMEOUT_MS,
      windowsHide: true,
    });
    const lines = stdout
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter((l) => /^[a-zA-Z0-9._-]+(\/[a-zA-Z0-9._:-]+)+$/.test(l));

    if (lines.length > 0) {
      // Put high-priority / newest models first (gpt-6*, gpt-5*, deepseek*, glm*, ollama*)
      const sorted = [...lines].sort((a, b) => {
        const score = (s: string) =>
          s.includes('gpt-6') ? 0 : s.includes('gpt-5') ? 1 : s.includes('deepseek') ? 2 : s.includes('ollama') ? 3 : 4;
        return score(a) - score(b);
      });
      for (const id of sorted) {
        const isFast = /fast|flash|mini|free|spark|lightning/i.test(id);
        const isThinking = /gpt-6|sol|terra|luna|astra|ultra|deepseek/i.test(id);
        const badge = isThinking ? ' 🧠' : isFast ? ' ⚡' : '';
        result.opencode.push({
          id,
          label: `${id}${badge}`,
          thinking: isThinking,
          fast: isFast,
          source: 'cli',
        });
      }
    } else {
      result.opencode.push(...DEFAULT_2026_MODELS.opencode.slice(1));
    }
  } catch {
    result.opencode.push(...DEFAULT_2026_MODELS.opencode.slice(1));
  } };

  const endpoints = async () => { if (Array.isArray(customEndpoints) && customEndpoints.length > 0) {
    const enabled = customEndpoints.filter((e) => e.enabled && e.baseUrl);
    for (const ep of enabled) {
      try {
        const testRes = await fetchModelsFromEndpoint(ep.baseUrl, ep.apiKey, 4500);
        if (testRes.ok && testRes.models.length > 0) {
          result.custom.push(...testRes.models);
        }
      } catch {
        // Silently keep default for unreachable endpoints
      }
    }
  } };

  // One that fails or isn't installed keeps its built-in list and doesn't hold up the others.
  await Promise.allSettled([claude(), codex(), agy(), cursor(), opencode(), endpoints()]);

  for (const id of CHAT_AGENT_IDS) result[id] = dedupeModels(result[id]);
  cachedCatalog = result;
  lastFetchedAt = Date.now();
  return cachedCatalog;
}
