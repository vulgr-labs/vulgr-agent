import { Bot, Brain, Cat, Cpu, Flame, Ghost, Orbit, Rocket, Sparkles, Star, WandSparkles, Zap, type LucideIcon } from 'lucide-react';
import type { BotColor, BotIcon, BotProfile } from '../../../src/engine/bot.js';
import { CHARACTERS, isCharacter } from './BotCharacters.js';

export const AVATAR_ICONS: Record<BotIcon, LucideIcon> = {
  sparkles: Sparkles, bot: Bot, zap: Zap, rocket: Rocket, brain: Brain, ghost: Ghost,
  cat: Cat, flame: Flame, star: Star, orbit: Orbit, wand: WandSparkles, cpu: Cpu,
};

/** Each color as a two-stop gradient, with a matching glow for the large avatar. */
export const AVATAR_COLORS: Record<BotColor, { from: string; to: string; glow: string; label: [string, string] }> = {
  ember: { from: '#ff5a4e', to: '#a3121a', glow: 'rgba(215,35,35,0.35)', label: ['Kor', 'Ember'] },
  violet: { from: '#a78bfa', to: '#5b21b6', glow: 'rgba(139,92,246,0.35)', label: ['Mor', 'Violet'] },
  sky: { from: '#7dd3fc', to: '#0369a1', glow: 'rgba(56,189,248,0.32)', label: ['Gök', 'Sky'] },
  emerald: { from: '#6ee7b7', to: '#047857', glow: 'rgba(16,185,129,0.32)', label: ['Zümrüt', 'Emerald'] },
  amber: { from: '#fcd34d', to: '#b45309', glow: 'rgba(245,158,11,0.32)', label: ['Kehribar', 'Amber'] },
  rose: { from: '#fda4af', to: '#be123c', glow: 'rgba(244,63,94,0.32)', label: ['Gül', 'Rose'] },
  mono: { from: '#e4e4e7', to: '#3f3f46', glow: 'rgba(161,161,170,0.28)', label: ['Gri', 'Mono'] },
};

/** The bot's face: a drawn character on a tinted tile, or its icon on its color, round. `glow` adds a soft halo for the large, hero size. */
export function BotAvatar({ profile, size = 28, glow = false, pulse = false, className = '' }: {
  profile: Pick<BotProfile, 'avatar' | 'color'>; size?: number; glow?: boolean; pulse?: boolean; className?: string;
}) {
  const color = AVATAR_COLORS[profile.color] ?? AVATAR_COLORS.ember;
  const dot = pulse && (
    <span className="absolute -bottom-0.5 -right-0.5 flex h-2.5 w-2.5">
      <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400/70 motion-reduce:animate-none" />
      <span className="relative inline-flex h-2.5 w-2.5 rounded-full border-2 border-[var(--base-app)] bg-emerald-400" />
    </span>
  );
  if (isCharacter(profile.avatar)) {
    // A drawn character sits on a soft tile in a pale shade of the bot's color.
    return (
      <span aria-hidden className={`relative inline-flex shrink-0 ${className}`} style={{ width: size, height: size }}>
        <span
          className="absolute inset-0 overflow-hidden"
          style={{
            borderRadius: Math.max(5, Math.round(size * 0.3)),
            background: `linear-gradient(160deg, color-mix(in srgb, ${color.from} 32%, white), color-mix(in srgb, ${color.from} 55%, white))`,
            boxShadow: glow ? `0 0 0 1px rgba(0,0,0,0.25) inset, 0 12px 40px ${color.glow}` : '0 0 0 1px rgba(0,0,0,0.22) inset',
          }}
        >
          <svg viewBox="0 0 40 40" width="100%" height="100%" className="block">{CHARACTERS[profile.avatar].art}</svg>
        </span>
        {dot}
      </span>
    );
  }
  const Icon = AVATAR_ICONS[profile.avatar as BotIcon] ?? Sparkles;
  return (
    <span
      aria-hidden
      className={`relative inline-flex shrink-0 items-center justify-center rounded-full text-white ${className}`}
      style={{
        width: size, height: size,
        background: `linear-gradient(140deg, ${color.from}, ${color.to})`,
        boxShadow: glow ? `0 0 0 1px rgba(255,255,255,0.12) inset, 0 12px 40px ${color.glow}` : '0 0 0 1px rgba(255,255,255,0.1) inset',
      }}
    >
      <Icon size={Math.round(size * 0.52)} strokeWidth={size >= 40 ? 1.6 : 2} />
      {dot}
    </span>
  );
}
