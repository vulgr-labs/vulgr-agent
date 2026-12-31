import React from 'react';
import { Server } from 'lucide-react';
import claudeLogo from '../assets/agents/claude.svg';
import codexLogo from '../assets/agents/codex.svg';
import codexMark from '../assets/agents/codex-mark.svg';
import geminiLogo from '../assets/agents/gemini.svg';
import opencodeLogo from '../assets/agents/opencode.svg';
import antigravityLogo from '../assets/agents/antigravity.svg';
import cursorLogo from '../assets/agents/cursor.svg';

/** Each agent's own logo (via Lobe Icons), keyed by the installer's agent id. */
const LOGOS: Record<string, string> = {
  claude: claudeLogo,
  codex: codexLogo,
  opencode: opencodeLogo,
  agy: antigravityLogo,
  cursor: cursorLogo,
  gemini: geminiLogo,
};

/** White on transparent: turned dark on a light theme when there is no tile behind them. */
const WHITE_LOGOS = new Set(['opencode', 'cursor']);

/** The logo by itself, without the tile. */
export const AgentMark: React.FC<{ id: string; name: string; size: number; dim?: boolean; className?: string }> = ({ id, name, size, dim, className = '' }) => {
  const src = id === 'codex' ? codexMark : LOGOS[id];
  const look = `flex-shrink-0 transition-opacity ${dim ? 'opacity-35' : ''} ${className}`;
  if (!src) return <Server size={size} strokeWidth={1.75} className={`${look} text-zinc-400`} aria-label={name} />;
  return <img src={src} alt={name} draggable={false} className={`${look} ${WHITE_LOGOS.has(id) ? 'agent-mark-white' : ''}`} style={{ width: size, height: size }} />;
};

/** The logo on a dark rounded tile, like an app icon; the same in both themes. */
export const AgentLogo: React.FC<{ id: string; name: string; size: number; dim?: boolean; className?: string }> = ({
  id,
  name,
  size,
  dim,
  className = '',
}) => (
  <span
    className={`flex-shrink-0 flex items-center justify-center bg-[#18181b] border border-white/10 transition-opacity ${
      dim ? 'opacity-35' : ''
    } ${className}`}
    style={{ width: size, height: size, borderRadius: size * 0.26 }}
  >
    {id === 'custom' ? (
      <Server size={Math.max(10, Math.round(size * 0.58))} className="text-emerald-400" />
    ) : LOGOS[id] ? (
      <img src={LOGOS[id]} alt={name} draggable={false} style={{ width: size * 0.56, height: size * 0.56 }} />
    ) : (
      <span className="text-zinc-100 font-semibold" style={{ fontSize: size * 0.4 }}>
        {name[0]}
      </span>
    )}
  </span>
);
