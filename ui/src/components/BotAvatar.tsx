import type { BotProfile } from '../../../src/engine/bot.js';
import { facePicture, faceTint } from './botFaces.js';

/** The bot's face on a rounded tile. `glow` adds a soft halo in the picture's color for the large, hero size. */
export function BotAvatar({ profile, size = 28, glow = false, pulse = false, className = '' }: {
  profile: Pick<BotProfile, 'avatar'>; size?: number; glow?: boolean; pulse?: boolean; className?: string;
}) {
  return (
    <span aria-hidden className={`relative inline-flex shrink-0 ${className}`} style={{ width: size, height: size }}>
      <img
        src={facePicture(profile.avatar)} alt="" draggable={false} decoding="async"
        className="h-full w-full object-cover"
        style={{
          borderRadius: Math.max(5, Math.round(size * 0.28)),
          boxShadow: glow ? `0 12px 40px color-mix(in srgb, ${faceTint(profile.avatar)} 35%, transparent)` : undefined,
        }}
      />
      {pulse && (
        <span className="absolute -bottom-0.5 -right-0.5 flex h-2.5 w-2.5">
          <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400/70 motion-reduce:animate-none" />
          <span className="relative inline-flex h-2.5 w-2.5 rounded-full border-2 border-[var(--base-app)] bg-emerald-400" />
        </span>
      )}
    </span>
  );
}
