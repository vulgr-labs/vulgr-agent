import { useSyncExternalStore } from 'react';

/**
 * What moves behind the AI chat: the snow, and the octopuses of an empty chat with their colour.
 * Settings and the chat's header both change it, and the chat follows at once.
 */
export interface Ambience {
  snow: boolean;
  octopus: boolean;
  /** The octopuses' main colour, as #rrggbb. */
  octopusColor: string;
}

/** The red of the Vulgr logo. */
export const VULGR_RED = '#D72323';
export const OCTOPUS_COLORS = [VULGR_RED, '#F97316', '#EAB308', '#22C55E', '#3B82F6', '#8B5CF6', '#EC4899'];

const KEYS: Record<keyof Ambience, string> = {
  snow: 'vulgr.chatSnow',
  octopus: 'vulgr.chatOctopus',
  octopusColor: 'vulgr.chatOctopusColor',
};

const read = (key: string): string | null => {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
};

/** Both are on until switched off, except for someone whose system asks for less motion. */
const load = (): Ambience => {
  const moves = !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const isOn = (key: string) => (read(key) ?? (moves ? '1' : '0')) === '1';
  const color = read(KEYS.octopusColor) ?? '';
  return { snow: isOn(KEYS.snow), octopus: isOn(KEYS.octopus), octopusColor: /^#[0-9a-f]{6}$/i.test(color) ? color : VULGR_RED };
};

let ambience: Ambience | undefined;
const listeners = new Set<() => void>();
const current = () => (ambience ??= load());

export function setAmbience(changes: Partial<Ambience>): void {
  ambience = { ...current(), ...changes };
  try {
    for (const [name, value] of Object.entries(changes)) {
      localStorage.setItem(KEYS[name as keyof Ambience], typeof value === 'boolean' ? (value ? '1' : '0') : value);
    }
  } catch {}
  listeners.forEach((l) => l());
}

export function useAmbience(): Ambience {
  return useSyncExternalStore((listener) => {
    listeners.add(listener);
    return () => listeners.delete(listener);
  }, current);
}
