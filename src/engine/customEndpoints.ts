import type { CustomEndpoint, WarpConfig } from './configManager.js';
import type { DiscoveredModel } from './modelDiscovery.js';

export interface EndpointTestResult {
  ok: boolean;
  models: DiscoveredModel[];
  error?: string;
  statusCode?: number;
  durationMs?: number;
}

/**
 * Normalizes user-entered endpoint URLs.
 * Examples:
 * - "localhost:11434" -> "http://localhost:11434/v1"
 * - "http://localhost:11434" -> "http://localhost:11434/v1"
 * - "http://localhost:11434/v1" -> "http://localhost:11434/v1"
 * - "https://api.openai.com/v1/" -> "https://api.openai.com/v1"
 */
export function normalizeEndpointUrl(rawUrl: string): { baseUrl: string; origin: string } {
  let cleaned = (rawUrl || '').trim();
  if (!cleaned) {
    return { baseUrl: '', origin: '' };
  }

  // Add protocol if missing
  if (!/^https?:\/\//i.test(cleaned)) {
    cleaned = `http://${cleaned}`;
  }

  // Remove trailing slashes
  cleaned = cleaned.replace(/\/+$/, '');

  // Extract base origin
  const originMatch = cleaned.match(/^(https?:\/\/[^/]+)/i);
  const origin = originMatch ? originMatch[1] : cleaned;

  // If URL doesn't end with /v1, append /v1 for standard OpenAI compatibility
  const baseUrl = /\/v1$/i.test(cleaned) ? cleaned : `${cleaned}/v1`;

  return { baseUrl, origin };
}

/**
 * Discovers if a model ID represents a reasoning/thinking model or a fast/efficient model.
 */
export function classifyModelCapabilities(modelId: string): { thinking: boolean; fast: boolean } {
  const lower = modelId.toLowerCase();
  const isThinking =
    /deepseek.*(r1|reasoner)|qwq|o1|o3|thinking|reasoning|reflect|cot/i.test(lower);
  const isFast =
    /flash|mini|nano|small|lite|micro|instant|fast|1b|0\.5b|3b|8b-instant/i.test(lower);

  return { thinking: isThinking, fast: isFast };
}

/**
 * Fetches available models from an OpenAI-compatible endpoint.
 * Tries the `/v1/models` route, and falls back to `/models` or Ollama `/api/tags` if needed.
 */
export async function fetchModelsFromEndpoint(
  rawUrl: string,
  apiKey?: string,
  timeoutMs = 6000
): Promise<EndpointTestResult> {
  const startTime = Date.now();
  const { baseUrl, origin } = normalizeEndpointUrl(rawUrl);

  if (!baseUrl) {
    return {
      ok: false,
      models: [],
      error: 'Geçersiz URL. Lütfen geçerli bir sunucu adresi girin (örn: http://localhost:11434/v1).',
      durationMs: 0,
    };
  }

  const candidateUrls = [
    `${baseUrl}/models`,
    `${origin}/models`,
    `${origin}/v1/models`,
    `${origin}/api/tags`, // Ollama native endpoint
  ];

  // Deduplicate candidate URLs
  const uniqueUrls = Array.from(new Set(candidateUrls));
  let lastError = 'Sunucuya bağlanılamadı.';
  let lastStatus = 0;

  for (const url of uniqueUrls) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    try {
      const headers: Record<string, string> = {
        Accept: 'application/json',
      };
      if (apiKey && apiKey.trim()) {
        headers.Authorization = `Bearer ${apiKey.trim()}`;
      }

      const res = await fetch(url, {
        method: 'GET',
        headers,
        signal: controller.signal,
      });

      clearTimeout(timer);
      lastStatus = res.status;

      if (!res.ok) {
        lastError = `Sunucu HTTP ${res.status} yanıtı verdi (${res.statusText || 'Bilinmeyen hata'}).`;
        continue;
      }

      const json = await res.json() as any;
      const discovered = parseModelsFromJson(json);

      if (discovered.length > 0) {
        return {
          ok: true,
          models: discovered,
          statusCode: res.status,
          durationMs: Date.now() - startTime,
        };
      }
    } catch (err: any) {
      clearTimeout(timer);
      if (err.name === 'AbortError') {
        lastError = `Bağlantı zaman aşımına uğradı (${timeoutMs / 1000}s). Sunucu açık mı?`;
      } else {
        lastError = err.message || String(err);
      }
    }
  }

  return {
    ok: false,
    models: [],
    error: lastError,
    statusCode: lastStatus,
    durationMs: Date.now() - startTime,
  };
}

/**
 * Defensively extracts model IDs from diverse OpenAI-compatible or Ollama-compatible payloads.
 */
function parseModelsFromJson(json: any): DiscoveredModel[] {
  const rawList: string[] = [];

  if (!json || typeof json !== 'object') {
    return [];
  }

  // 1. Standard OpenAI: { data: [ { id: "gpt-4o" } ] }
  if (Array.isArray(json.data)) {
    for (const item of json.data) {
      if (typeof item === 'string' && item.trim()) {
        rawList.push(item.trim());
      } else if (item && typeof item.id === 'string' && item.id.trim()) {
        rawList.push(item.id.trim());
      }
    }
  }

  // 2. Direct array: [ { id: "model-1" } ] or [ "model-1" ]
  if (Array.isArray(json)) {
    for (const item of json) {
      if (typeof item === 'string' && item.trim()) {
        rawList.push(item.trim());
      } else if (item && typeof item.id === 'string' && item.id.trim()) {
        rawList.push(item.id.trim());
      } else if (item && typeof item.name === 'string' && item.name.trim()) {
        rawList.push(item.name.trim());
      }
    }
  }

  // 3. Ollama native tags / models: { models: [ { name: "llama3.2:latest" } ] }
  if (Array.isArray(json.models)) {
    for (const item of json.models) {
      if (typeof item === 'string' && item.trim()) {
        rawList.push(item.trim());
      } else if (item && typeof item.name === 'string' && item.name.trim()) {
        rawList.push(item.name.trim());
      } else if (item && typeof item.id === 'string' && item.id.trim()) {
        rawList.push(item.id.trim());
      }
    }
  }

  // Deduplicate
  const seen = new Set<string>();
  const out: DiscoveredModel[] = [];

  for (const id of rawList) {
    if (!id || seen.has(id)) continue;
    seen.add(id);

    const { thinking, fast } = classifyModelCapabilities(id);
    const badge = thinking ? ' 🧠' : fast ? ' ⚡' : '';

    out.push({
      id,
      label: `${id}${badge}`,
      thinking,
      fast,
      source: 'endpoint',
    });
  }

  return out;
}

/**
 * Returns the currently active custom endpoint, or the first enabled one.
 */
export function getActiveCustomEndpoint(config: WarpConfig): CustomEndpoint | undefined {
  const endpoints = config.customEndpoints || [];
  if (config.activeEndpointId) {
    const active = endpoints.find((e) => e.id === config.activeEndpointId && e.enabled);
    if (active) return active;
  }
  // Vulgr's billed endpoint is only ever used when picked; it's never the fallback for someone's own.
  return endpoints.find((e) => e.enabled && !e.hosted);
}

/** Where Vulgr's billed endpoint is and how to sign in to it: from the app itself, never from settings a file could set. */
export type HostedAiAccess = () => Promise<{ baseUrl: string; token: string } | null>;
let hostedAiAccess: HostedAiAccess | null = null;
export const setHostedAiAccess = (access: HostedAiAccess | null) => {
  hostedAiAccess = access;
};
export const getHostedAiAccess = () => hostedAiAccess?.() ?? Promise.resolve(null);
export const HOSTED_ENDPOINT_ID = 'vulgr-credits';
