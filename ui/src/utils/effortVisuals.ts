import { EFFORT_ORDER, effectiveEffort, effortsFor, type ChatEffort, type ModelFamily, type ModelFlags } from './modelFamilies.js';

/** Shared provider colors for the effort track and ultra composer. */
export const effortAccent = (agent: string): string => ({
  claude: '#D72323',
  opencode: '#1E1515',
  agy: '#4B8EFC',
  cursor: '#141414',
  codex: '#A855F7',
  gemini: '#4B8EFC',
  custom: '#e5322b',
}[agent] ?? '#D72323');

export function mixEffortColor(a: string, b: string, amount: number): string {
  const channel = (hex: string, offset: number) => parseInt(hex.slice(offset, offset + 2), 16);
  return `#${[1, 3, 5].map((offset) => Math.round(
    channel(a, offset) * (1 - amount) + channel(b, offset) * amount
  ).toString(16).padStart(2, '0')).join('')}`;
}

export function effortRgba(hex: string, alpha: number): string {
  const value = parseInt(hex.slice(1), 16);
  return `rgba(${value >> 16},${(value >> 8) & 255},${value & 255},${alpha})`;
}

/** The same highest-supported-level trigger used by the effort slider. */
export function isTopEffort<T>(levels: T[], selected: T | undefined): boolean {
  return levels.length > 1 && selected === levels[levels.length - 1];
}

/** Presentation fallback only: resolveModel still uses the provider's real capabilities. */
export function effortVisualState(agent: string, family: ModelFamily | undefined, wanted: ChatEffort, flags: ModelFlags) {
  const supported = effortsFor(agent, family, flags);
  const providerControlled = supported.length > 0;
  return {
    levels: providerControlled ? supported : EFFORT_ORDER,
    value: effectiveEffort(agent, family, wanted, flags) ?? wanted,
    providerControlled,
  };
}
