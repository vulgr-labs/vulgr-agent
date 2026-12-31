/**
 * The lines that say what an agent is doing or did: a small lattice of dots that
 * moves with the kind of work, the words, and how long it took. The same pill
 * holds the live state and the settled one, so nothing jumps when work ends.
 */
import React, { useEffect, useState } from 'react';
import { ChevronRight } from 'lucide-react';
import { ShimmerLabel } from './ThinkingMark.js';

export type Doing = 'think' | 'write' | 'tools';

const CYCLE = 1.6;
/** When each of the nine dots lights up, in steps; null stays dim. */
const WAVES: Record<Doing, { cells: Array<number | null>; step: number }> = {
  think: { cells: [2, 1, 2, 1, 0, 1, 2, 1, 2], step: 0.2 }, // out from the middle
  write: { cells: [0, 1, 2, 2, 3, 4, 4, 5, 6], step: 0.16 }, // along the lines
  tools: { cells: [0, 1, 2, 7, null, 3, 6, 5, 4], step: 0.2 }, // round the edge
};
const WARM = ['#ffb37a', '#ff8a5c', '#f4573f', '#e23a30', '#c92a2a'];
const DONE = '#3fb36b';
const FAILED = '#f87171';

const STYLE = `
@keyframes work-dot { 0%, 70%, 100% { opacity: .22; transform: scale(.72); } 22% { opacity: 1; transform: scale(1.08); } }
@keyframes work-sweep { from { background-position: 160% 0; } to { background-position: -60% 0; } }
@keyframes work-halo { 0%, 100% { opacity: .25; transform: scale(1); } 50% { opacity: .6; transform: scale(1.5); } }
@media (prefers-reduced-motion: reduce) { .work-anim { animation: none !important; } }
`;

/** Nine dots that move while something is going on or lie at rest; a tick or a cross once it is over. */
export const DotMark: React.FC<{ state: Doing | 'rest' | 'done' | 'error'; cell?: number }> = ({ state, cell = 3.5 }) => {
  const size = cell * 4;
  if (state === 'done' || state === 'error') {
    const color = state === 'done' ? DONE : FAILED;
    return (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" className="flex-none transition-[opacity,scale] duration-300 starting:opacity-0 starting:scale-50" aria-hidden="true">
        <circle cx="12" cy="12" r="12" fill={color} fillOpacity="0.18" />
        <path d={state === 'done' ? 'M7 12.4l3.4 3.4 6.6-7' : 'M8 8l8 8M16 8l-8 8'} stroke={color} strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    );
  }
  const wave = state === 'rest' ? null : WAVES[state];
  return (
    <span className="flex-none grid grid-cols-3" style={{ gap: cell * 0.5 }} aria-hidden="true">
      <style href="vulgr-work-line" precedence="default">{STYLE}</style>
      {Array.from({ length: 9 }, (_, i) => {
        const at = wave?.cells[i];
        return (
          <span
            key={i}
            className="work-anim block rounded-full transition-[background-color,opacity] duration-500"
            style={{
              width: cell,
              height: cell,
              backgroundColor: WARM[Math.floor(i / 3) + (i % 3)],
              opacity: wave ? 0.4 : i === 4 ? 1 : i % 2 ? 0.75 : 0.4,
              // A negative delay starts every dot mid-wave instead of waiting for its first turn.
              animation: wave && at != null ? `work-dot ${CYCLE}s ease-in-out ${(at * wave.step - CYCLE).toFixed(2)}s infinite` : undefined,
            }}
          />
        );
      })}
    </span>
  );
};

/** How long something took, in whole seconds: "8s", "1m 5s". */
export function tookText(secs: number, isTr: boolean): string {
  const total = Math.max(1, Math.round(secs));
  const m = Math.floor(total / 60);
  const rest = `${total % 60}${isTr ? ' sn' : 's'}`;
  return m ? `${m}${isTr ? ' dk' : 'm'} ${rest}` : rest;
}

/** Seconds since `running` turned on; keeps the last value once it is off. */
export function useSeconds(running: boolean): number {
  const [secs, setSecs] = useState(0);
  useEffect(() => {
    if (!running) return undefined;
    const startedAt = Date.now();
    setSecs(0);
    const id = setInterval(() => setSecs(Math.floor((Date.now() - startedAt) / 1000)), 250);
    return () => clearInterval(id);
  }, [running]);
  return secs;
}

const PILL = 'inline-flex items-center gap-2.5 h-9 pl-3 pr-3 max-w-full rounded-xl text-[13px] leading-5 tabular-nums';

/** What the agent is doing now: the dots move, a warm light passes behind the words. */
export const LivePill: React.FC<{ doing: Doing; label: string; secs: number; isTr: boolean }> = ({ doing, label, secs, isTr }) => (
  <div
    className={`${PILL} work-anim bg-base-raised`}
    style={{
      backgroundImage: 'linear-gradient(100deg, transparent 30%, rgba(244,87,63,0.13) 50%, transparent 70%)',
      backgroundSize: '220% 100%',
      animation: 'work-sweep 2.8s linear infinite',
      boxShadow: 'inset 0 0 0 1px rgba(244,87,63,0.2), 0 4px 20px -8px rgba(244,87,63,0.35)',
    }}
  >
    <DotMark state={doing} />
    <span key={label} className="transition-[opacity,filter] duration-300 starting:opacity-0 starting:blur-[3px]">
      <ShimmerLabel text={label} base="var(--color-zinc-400)" dots={false} seconds={2} />
    </span>
    {secs > 0 && <span className="text-zinc-500 transition-opacity duration-300 starting:opacity-0">{tookText(secs, isTr)}</span>}
  </div>
);

/** Finished work as one pill that opens what is behind it. */
export const FoldPill: React.FC<{
  open: boolean;
  onToggle: () => void;
  title: string;
  state: Doing | 'rest' | 'done';
  details?: string[];
  children: React.ReactNode;
}> = ({ open, onToggle, title, state, details = [], children }) => (
  <button
    type="button"
    onClick={onToggle}
    aria-expanded={open}
    title={title}
    className={`group/fold ${PILL} pr-2.5 bg-base-raised text-left text-zinc-400 shadow-[inset_0_0_0_1px_var(--color-zinc-800)] hover:shadow-[inset_0_0_0_1px_var(--color-zinc-700)] hover:bg-base-elevated transition-[background-color,box-shadow] duration-200`}
  >
    <DotMark state={state} />
    <span className="truncate">{children}</span>
    {details.map((d) => (
      <span key={d} className="flex-none flex items-center gap-2.5 text-[12px] text-zinc-500">
        <span className="w-px h-3 bg-zinc-800" aria-hidden="true" />
        {d}
      </span>
    ))}
    <ChevronRight
      size={13}
      className={`flex-none text-zinc-600 group-hover/fold:text-zinc-300 transition-[transform,color] duration-200 ${open ? 'rotate-90' : ''}`}
      aria-hidden="true"
    />
  </button>
);

/** The number in a pill, a step brighter than the words around it. */
export const Took: React.FC<{ children: React.ReactNode }> = ({ children }) => <span className="font-medium text-zinc-200">{children}</span>;

/** Thoughts on a thin rail, one node each. While `live`, the last one glows and the earlier ones fade. */
export const ThoughtRail: React.FC<{ steps: string[]; first?: number; live?: boolean }> = ({ steps, first = 0, live }) => (
  <div className="relative ml-[17px] flex flex-col gap-2">
    <span
      className="absolute left-0 top-[9px] bottom-[9px] w-px"
      style={{ background: live ? 'linear-gradient(transparent, rgba(244,87,63,0.55))' : 'var(--color-zinc-800)' }}
      aria-hidden="true"
    />
    {steps.map((step, i) => {
      const now = live && i === steps.length - 1;
      return (
        <div key={first + i} className="relative pl-5 transition-opacity duration-300 starting:opacity-0">
          <span className="absolute left-[-2px] top-[7px] w-[5px] h-[5px]" aria-hidden="true">
            {now && (
              <span className="work-anim absolute inset-[-3px] rounded-full" style={{ background: 'rgba(244,87,63,0.45)', filter: 'blur(2px)', animation: 'work-halo 1.6s ease-in-out infinite' }} />
            )}
            <span className="absolute inset-0 rounded-full transition-colors duration-300" style={{ background: now ? '#ff8a5c' : 'var(--color-zinc-700)' }} />
          </span>
          <div
            className={`text-[13px] transition-colors duration-300 ${
              live ? `truncate leading-[19px] ${now ? 'text-zinc-300' : 'text-zinc-600'}` : 'leading-[19px] text-zinc-500 whitespace-pre-wrap break-words'
            }`}
          >
            {step}
          </div>
        </div>
      );
    })}
  </div>
);
