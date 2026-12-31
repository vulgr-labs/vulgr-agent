/**
 * Vulgr's three-piece logo as a live "thinking" avatar, from the AI Thinking Chat
 * design: the pieces turn in 120° steps while a run thinks, snap together and
 * flash when it settles, then fold into a green check.
 *
 * Exported Components:
 * - `ThinkingMark`: Animated SVG mark of Vulgr's 3-piece geometry that rotates during thought,
 *   settles on completion, and morphs into a checkmark when `morph=true`.
 * - `ShimmerLabel`: Shimmering gradient text label with animated trailing dots.
 *
 * Animation & Reduced-Motion Behavior:
 * - `ThinkingMark`: Uses requestAnimationFrame to calculate eased rotational steps (`thetaAt`)
 *   and settlement bounce. When `useReducedMotion()` is active, RAF loop is stopped,
 *   rotation/spread remain at 0, and the settled state is applied without rotational transitions.
 * - `ShimmerLabel`: CSS text sheen and CSS dots pseudo-element animations. Respects reduced
 *   motion via `motion-reduce:[animation:none]` and `motion-reduce:after:[animation:none]`.
 *
 * ClaudeChatView Consumption:
 * - `ThinkingMark`: Consumed in the assistant streaming avatar, `TeamOrbit` center stage,
 *   and collapsed `TeamDrawer` header.
 * - `ShimmerLabel`: Consumed in `ThinkingBlock` label ("Thinking..."), `RunStatus` label,
 *   and `TeamDrawer` transition status ("Handing off", "Assembling team", live agent verbs).
 */
import React, { useEffect, useRef, useState } from 'react';
import { useReducedMotion } from 'motion/react';

const PIECES = [
  {
    d: 'M698.476 1C833.96 1 918.639 147.667 850.896 265L589.79 717.25C522.048 834.583 352.691 834.583 284.948 717.25L23.8418 265C-43.9004 147.667 40.7779 1 176.263 1H698.476Z',
    c: [437, 300],
  },
  {
    d: 'M1645.48 0C1780.96 0 1865.64 146.667 1797.9 264L1536.79 716.25C1469.05 833.583 1299.69 833.583 1231.95 716.25L970.842 264C903.1 146.667 987.778 0 1123.26 0H1645.48Z',
    c: [1384, 300],
  },
  {
    d: 'M1139.83 836C1290.72 836 1385.02 999.333 1309.58 1130L1083.11 1522.25C1007.67 1652.92 819.068 1652.92 743.628 1522.25L517.162 1130C441.722 999.333 536.023 836 686.903 836H1139.83Z',
    c: [913, 1100],
  },
];
const C = [911.3, 566.7];
const STEP = 1.45;
const TURN = 0.95;
const SETTLE = 2; // seconds of animation after thinking ends

const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
const prog = (T: number, a: number, b: number) => clamp((T - a) / (b - a), 0, 1);
const bump = (p: number) => Math.sin(Math.PI * clamp(p, 0, 1));
const eo = (p: number) => 1 - Math.pow(1 - clamp(p, 0, 1), 3);
const ei = (p: number) => Math.pow(clamp(p, 0, 1), 3);
const eib = (p: number) => {
  const c2 = 1.70158 * 1.525;
  const x = clamp(p, 0, 1);
  return x < 0.5
    ? (Math.pow(2 * x, 2) * ((c2 + 1) * 2 * x - c2)) / 2
    : (Math.pow(2 * x - 2, 2) * ((c2 + 1) * (x * 2 - 2) + c2) + 2) / 2;
};
const hexToRgb = (h: string) => {
  const n = parseInt(h.slice(1), 16);
  return [n >> 16, (n >> 8) & 255, n & 255];
};
const mix = (a: string, b: string, t: number) => {
  const A = hexToRgb(a);
  const B = hexToRgb(b);
  return `rgb(${A.map((v, i) => Math.round(v + (B[i] - v) * t)).join(',')})`;
};

/** Rotation of the pieces t seconds into thinking: one eased 120° turn per step. */
const thetaAt = (t: number) => {
  if (t < 0.2) return { theta: 0, spread: 0 };
  const j = Math.floor((t - 0.2) / STEP);
  const p = prog(t - 0.2 - j * STEP, 0, TURN);
  return { theta: 120 * (j + eib(p)), spread: 0.28 * bump(p) };
};

export interface ThinkingMarkProps {
  working: boolean;
  size?: number;
  accent?: string;
  doneColor?: string;
  /** Fold into a check once settled; false keeps the logo. */
  morph?: boolean;
}

export const ThinkingMark: React.FC<ThinkingMarkProps> = ({
  working,
  size = 16,
  accent = '#D72323',
  doneColor = '#3fb36b',
  morph = true,
}) => {
  const reduce = useReducedMotion();
  // Marks for thinking we never saw (reloaded history) start fully settled.
  const startRef = useRef<number | null>(working ? performance.now() : null);
  const doneRef = useRef<{ at: number; theta: number } | null>(working ? null : { at: -Infinity, theta: 0 });
  const [, setFrame] = useState(0);

  if (working && doneRef.current) {
    startRef.current = performance.now();
    doneRef.current = null;
  } else if (!working && !doneRef.current) {
    const t = (performance.now() - (startRef.current ?? performance.now())) / 1000;
    doneRef.current = { at: performance.now(), theta: thetaAt(t).theta };
  }

  useEffect(() => {
    if (reduce) return undefined;
    let raf = 0;
    const tick = () => {
      setFrame((f) => (f + 1) % 1e6);
      const done = doneRef.current;
      if (!done || (performance.now() - done.at) / 1000 < SETTLE) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [working, reduce]);

  const now = performance.now();
  const T = (now - (startRef.current ?? now)) / 1000;
  const done = doneRef.current;
  const d = done ? (reduce ? SETTLE : (now - done.at) / 1000) : -1;

  let theta: number;
  let spread: number;
  if (!done) ({ theta, spread } = reduce ? { theta: 0, spread: 0 } : thetaAt(T));
  else {
    // Finish the turn in flight by easing to the nearest resting angle.
    const rest = Math.round(done.theta / 120) * 120;
    theta = done.theta + (rest - done.theta) * eo(prog(d, 0, 0.3));
    spread = 0;
  }
  const on = done ? 1 - prog(d, 0, 0.4) : prog(T, 0, 0.4);
  const popP = done ? prog(d, 0.2, 0.9) : 0;
  const k = 1 + 0.08 * on + spread - (done ? 0.12 * bump(prog(d, 0, 0.3)) : 0);
  const r = (theta * Math.PI) / 180;
  const cs = Math.cos(r);
  const sn = Math.sin(r);
  const pulse = Math.floor(Math.max(0, T) / 0.22) % 3;
  const flash = done && d > 0.2 ? 1 - eo(popP) : 0;
  const sc = (1 + 0.12 * bump(popP)) * (1 + 0.02 * Math.sin(T * 5) * on);
  const mP = morph && done ? prog(d, 0.85, 1.25) : 0;
  const mE = ei(mP);
  const chkP = morph && done ? eo(prog(d, 1.1, 1.5)) : 0;
  const chkPop = morph && done ? bump(prog(d, 1.35, 1.75)) : 0;
  const glowC = mP > 0.5 ? doneColor : accent;
  const glow = ((4 + 10 * on + 14 * bump(popP) + 16 * chkPop) * size) / 44;

  return (
    <svg
      width={size}
      height={size}
      viewBox={`${C[0] - 1150} ${C[1] - 1150} 2300 2300`}
      aria-hidden="true"
      className="flex-none"
      style={{
        overflow: 'visible',
        filter: `drop-shadow(0 0 ${glow.toFixed(2)}px ${glowC})`,
        transform: `scale(${sc * (1 + 0.15 * chkPop)})`,
      }}
    >
      <g opacity={1 - mP} transform={`rotate(${90 * mE} ${C[0]} ${C[1]})`}>
        {PIECES.map((pc, i) => {
          const vx = (pc.c[0] - C[0]) * k;
          const vy = (pc.c[1] - C[1]) * k;
          const x = C[0] + vx * cs - vy * sn;
          const y = C[1] + vx * sn + vy * cs;
          const lit = Math.max(on * (i === pulse ? 0.5 : 0), flash * 0.7);
          return (
            <path
              key={i}
              d={pc.d}
              fill={mix(accent, '#ffffff', lit)}
              transform={`translate(${C[0] + (x - C[0]) * (1 - mE)} ${C[1] + (y - C[1]) * (1 - mE)}) rotate(${theta}) scale(${
                (1 - 0.08 * spread) * (1 - 0.7 * mE)
              }) translate(${-pc.c[0]} ${-pc.c[1]})`}
            />
          );
        })}
      </g>
      {morph && chkP > 0 && (
        <path
          d={`M${C[0] - 620} ${C[1] + 20} L${C[0] - 180} ${C[1] + 440} L${C[0] + 680} ${C[1] - 460}`}
          pathLength={1}
          fill="none"
          stroke={doneColor}
          strokeWidth={300}
          strokeLinecap="round"
          strokeLinejoin="round"
          strokeDasharray="1"
          strokeDashoffset={1 - chkP}
        />
      )}
    </svg>
  );
};

const SHIMMER_STYLE = `
@keyframes vulgr-shimmer { from { background-position: 130% 0; } to { background-position: -30% 0; } }
@keyframes vulgr-dots { 0% { content: '.'; } 33% { content: '..'; } 66% { content: '...'; } }
`;

/** Grey label with a white sheen sweeping across it, followed by accent-colored dots. */
export const ShimmerLabel: React.FC<{ text: string; accent?: string; base?: string; dots?: boolean; seconds?: number }> = ({
  text,
  accent = '#D72323',
  base = 'var(--color-zinc-400)',
  dots = true,
  seconds = 1.25,
}) => (
  <span className="inline-flex items-baseline">
    <style>{SHIMMER_STYLE}</style>
    <span
      className="font-medium [animation:vulgr-shimmer_var(--shimmer)_linear_infinite] motion-reduce:[animation:none]"
      style={{
        ['--shimmer' as string]: `${seconds}s`,
        backgroundImage: `linear-gradient(90deg, ${base} 35%, var(--color-zinc-50) 50%, ${base} 65%)`,
        backgroundSize: '250% 100%',
        WebkitBackgroundClip: 'text',
        backgroundClip: 'text',
        color: 'transparent',
      }}
    >
      {text}
    </span>
    {dots && <span
      className="inline-block w-[1.4em] after:content-['...'] after:[animation:vulgr-dots_1s_steps(1)_infinite] motion-reduce:after:[animation:none]"
      style={{ color: accent }}
      aria-hidden="true"
    />}
  </span>
);
