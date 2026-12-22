/**
 * Pieces of the "Team Chat Transcript" design: the agents orbiting the Vulgr mark
 * (with a build ring while tasks run), a live tool row that folds to a chip, a
 * two-line thought ticker, the plan card whose task chips tick off, and event pills.
 */
import React, { useEffect, useId, useRef, useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { AgentLogo } from '../AgentLogo.js';
import { toChatAttachments, ChatImageGrid, ChatAttachmentPicker, ChatAttachmentStatus, DraftAttachments, useChatAttachments } from '../ChatImages.js';
import { ChatText } from '../ChatContent.js';
import { ShimmerLabel, ThinkingMark } from './ThinkingMark.js';
import { useI18n } from '../../i18n/index.js';
import { Button } from '../ui/button.js';

export const TEAM_GREEN = '#3fb36b';
export const TEAM_RED = '#D72323';
export const LINE = '#26262a';
const SOFT = '#c4c4c8';
const MUTE = '#5a5a60';

/** Each agent's name color in the team view. */
const AGENT_TINT: Record<string, string> = {
  claude: '#e0896a',
  codex: '#9ad7c3',
  agy: '#7b93ff',
  cursor: '#e8e8ec',
  opencode: '#c4c4c8',
  gemini: '#5f9bff',
  custom: '#34d399',
};
export const agentTint = (id?: string) => (id && AGENT_TINT[id]) || SOFT;

const hexToRgb = (h: string) => {
  const n = parseInt(h.slice(1), 16);
  return [n >> 16, (n >> 8) & 255, n & 255];
};
export const mixA = (h: string, a: number) => `rgba(${hexToRgb(h).join(',')},${Math.min(1, Math.max(0, a))})`;
const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
const prog = (t: number, a: number, b: number) => clamp((t - a) / (b - a), 0, 1);
const bump = (p: number) => Math.sin(Math.PI * clamp(p, 0, 1));
const eo = (p: number) => 1 - Math.pow(1 - clamp(p, 0, 1), 3);
const eio = (p: number) => (p < 0.5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2);
const eob = (p: number) => {
  const c1 = 1.70158;
  const x = clamp(p, 0, 1) - 1;
  return 1 + (c1 + 1) * x * x * x + c1 * x * x;
};

/** Seconds on the page clock, re-rendering every frame while `active`. */
export function useClock(active: boolean): number {
  const reduce = useReducedMotion();
  const [t, setT] = useState(() => performance.now() / 1000);
  useEffect(() => {
    if (!active || reduce) return undefined;
    let raf = 0;
    const tick = (now: number) => {
      setT(now / 1000);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [active, reduce]);
  return t;
}

/** Wall-clock seconds between `live` turning on and off (null for runs we never saw live). */
export function useLiveDuration(live: boolean): number | null {
  const start = useRef<number | null>(live ? Date.now() : null);
  const [end, setEnd] = useState<number | null>(null);
  useEffect(() => {
    if (live) {
      if (start.current == null || end != null) start.current = Date.now();
      setEnd(null);
    } else if (start.current != null) setEnd(Date.now());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [live]);
  if (start.current == null) return null;
  return ((end ?? Date.now()) - start.current) / 1000;
}

export const Spinner: React.FC<{ size?: number; color: string }> = ({ size = 14, color }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" className="flex-none animate-spin [animation-duration:0.7s]" aria-hidden="true">
    <circle cx="12" cy="12" r="9" fill="none" stroke="#34343a" strokeWidth="2.6" />
    <path d="M12 3a9 9 0 0 1 9 9" fill="none" stroke={color} strokeWidth="2.6" strokeLinecap="round" />
  </svg>
);

/** Green check that pops in with a ring burst. */
export const CheckDot: React.FC<{ size?: number; burst?: boolean }> = ({ size = 14, burst = true }) => (
  <motion.svg
    width={size}
    height={size}
    viewBox="0 0 24 24"
    className="flex-none overflow-visible"
    initial={burst ? { scale: 0.5 } : false}
    animate={{ scale: 1 }}
    transition={{ type: 'spring', stiffness: 500, damping: 14 }}
    aria-hidden="true"
  >
    {burst && (
      <motion.circle
        cx="12"
        cy="12"
        fill="none"
        stroke={TEAM_GREEN}
        strokeWidth="1.5"
        initial={{ r: 10, opacity: 0.7 }}
        animate={{ r: 20, opacity: 0 }}
        transition={{ duration: 0.6, ease: 'easeOut' }}
      />
    )}
    <circle cx="12" cy="12" r="10" fill={TEAM_GREEN} fillOpacity="0.18" />
    <motion.path
      d="M7.5 12.3l3 3 6-6.3"
      fill="none"
      stroke={TEAM_GREEN}
      strokeWidth="2.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      initial={burst ? { pathLength: 0 } : false}
      animate={{ pathLength: 1 }}
      transition={{ duration: 0.35, ease: 'easeOut' }}
    />
  </motion.svg>
);

/** Content that rolls up and blurs out when its id changes. */
export const Roll: React.FC<{ id: string; children: React.ReactNode; className?: string; center?: boolean }> = ({
  id,
  children,
  className = '',
  center,
}) => (
  <div className={`relative overflow-hidden flex-1 min-w-0 ${className}`}>
    <AnimatePresence initial={false} mode="popLayout">
      <motion.div
        key={id}
        className={`flex items-center h-full whitespace-nowrap ${center ? 'justify-center' : ''}`}
        initial={{ y: '80%', opacity: 0, filter: 'blur(4px)' }}
        animate={{ y: 0, opacity: 1, filter: 'blur(0px)' }}
        exit={{ y: '-80%', opacity: 0, filter: 'blur(4px)' }}
        transition={{ duration: 0.45, ease: [0.65, 0, 0.35, 1] }}
      >
        {children}
      </motion.div>
    </AnimatePresence>
  </div>
);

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
const MC = [911.3, 566.7];

/** The Vulgr mark assembling itself: the pieces drop in one by one, squash on landing, then clear. */
export const BuildMark: React.FC<{ size?: number; color?: string }> = ({ size = 16, color = TEAM_RED }) => {
  const T = useClock(true);
  const c = (T * 0.85) % 1;
  const out = prog(c, 0.82, 1);
  return (
    <svg
      width={size}
      height={size}
      viewBox={`${MC[0] - 1100} ${MC[1] - 1100} 2200 2200`}
      className="flex-none overflow-visible"
      style={{ filter: `drop-shadow(0 0 ${size * 0.25}px ${mixA(color, 0.6)})` }}
      aria-hidden="true"
    >
      {PIECES.map((pc, i) => {
        const q = prog(c, i * 0.16, i * 0.16 + 0.26);
        const e = eob(q);
        const land = bump(prog(c, i * 0.16 + 0.22, i * 0.16 + 0.34));
        return (
          <path
            key={i}
            d={pc.d}
            fill={land > 0.1 ? '#ff8f85' : color}
            opacity={clamp(q * 4, 0, 1) * (1 - out)}
            transform={`translate(0 ${-900 * (1 - e) + 300 * out}) translate(${pc.c[0]} ${pc.c[1]}) scale(${1 + 0.12 * land}, ${
              1 - 0.12 * land
            }) translate(${-pc.c[0]} ${-pc.c[1]})`}
          />
        );
      })}
    </svg>
  );
};

/**
 * The agents on a dashed ellipse around the Vulgr mark; the orbit turns so the
 * agent at work sits in front. While tasks are built, beams run from that agent
 * into the mark, a ring around it fills per finished task and shards fly off.
 */
export const TeamOrbit: React.FC<{
  agents: string[];
  active?: string;
  running: boolean;
  building: boolean;
  done: number;
  total: number;
  label: React.ReactNode;
  labelKey: string;
  height?: number;
}> = ({ agents, active, running, building, done, total, label, labelKey, height = 176 }) => {
  const reduce = useReducedMotion();
  const boxRef = useRef<HTMLDivElement>(null);
  const [W, setW] = useState(720);
  useEffect(() => {
    const el = boxRef.current;
    if (!el) return undefined;
    const ro = new ResizeObserver(() => setW(el.clientWidth));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const n = Math.max(1, agents.length);
  const idx = Math.max(0, active ? agents.indexOf(active) : 0);
  const T = useClock(true);
  // Rotation that puts `idx` in front, eased the short way round.
  const rot = useRef({ from: -idx / n, to: -idx / n, at: 0 });
  const off = rot.current.to + idx / n;
  if (Math.abs(off - Math.round(off)) > 1e-6) {
    const now = performance.now() / 1000;
    const cur = rot.current.from + (rot.current.to - rot.current.from) * eio(prog(now, rot.current.at, rot.current.at + 0.9));
    let to = -idx / n;
    to += Math.round(cur - to);
    rot.current = { from: cur, to, at: now };
  }
  const r = rot.current.from + (rot.current.to - rot.current.from) * eio(reduce ? 1 : prog(T, rot.current.at, rot.current.at + 0.9));

  // Shards and a bump on the mark each time a task finishes; a green ring when the team is done.
  const hits = useRef<number[]>([]);
  const lastDone = useRef(done);
  if (done > lastDone.current) hits.current = [...hits.current, T].slice(-6);
  lastDone.current = done;
  const sawRun = useRef(running);
  if (running) sawRun.current = true;
  const finAt = useRef<number | null>(null);
  if (!running && sawRun.current && finAt.current == null) finAt.current = T;
  if (running) finAt.current = null;
  const fin = !running ? 1 : 0;
  const hit = Math.max(0, ...hits.current.map((h) => bump(prog(T, h, h + 0.3))));

  const H = height;
  const CX = W / 2;
  const CY = H * 0.41;
  const RX = Math.min(W * 0.3, 280);
  const RY = H * 0.3;
  const R0 = H * 0.19;
  const circ = 2 * Math.PI * R0;
  const pos = (i: number) => {
    const a = Math.PI / 2 + 2 * Math.PI * (i / n + r) + (running && !reduce ? Math.sin(T * 0.8) * 0.06 : 0);
    return { x: CX + Math.cos(a) * RX, y: CY + Math.sin(a) * RY, f: Math.sin(a) * 0.5 + 0.5 };
  };
  const pa = pos(idx);
  const glow = fin ? TEAM_GREEN : building ? TEAM_RED : '#ffffff';
  const ring = finAt.current != null ? prog(T, finAt.current + 0.1, finAt.current + 1) : 0;
  const avatar = Math.round(H * 0.2);

  return (
    <div
      ref={boxRef}
      className="relative overflow-hidden border-b"
      style={{
        height: H,
        borderColor: LINE,
        background: `radial-gradient(40% 70% at 50% 45%, ${mixA(glow, building ? 0.1 : 0.05)}, transparent 75%)`,
        transition: 'background 600ms',
      }}
      aria-hidden="true"
    >
      <svg width={W} height={H} className="absolute inset-0">
        <ellipse cx={CX} cy={CY} rx={RX} ry={RY} fill="none" stroke={LINE} strokeWidth="1.2" strokeDasharray="3 7" />
        <g style={{ opacity: building ? 1 : 0, transition: 'opacity 500ms' }}>
          {[0, 1].map((k) => (
            <ellipse
              key={k}
              cx={CX}
              cy={CY}
              rx={RX * (0.55 + 0.25 * k)}
              ry={RY * (0.55 + 0.25 * k)}
              fill="none"
              stroke={TEAM_RED}
              strokeOpacity="0.25"
              strokeDasharray="40 260"
              strokeDashoffset={-T * (120 + 80 * k) * (k ? -1 : 1)}
            />
          ))}
        </g>
        {total > 0 && (building || fin > 0) && (
          <g>
            <circle cx={CX} cy={CY} r={R0} fill="none" stroke={LINE} strokeWidth="2.5" />
            <circle
              cx={CX}
              cy={CY}
              r={R0}
              fill="none"
              stroke={done >= total ? TEAM_GREEN : TEAM_RED}
              strokeWidth="2.5"
              strokeLinecap="round"
              strokeDasharray={circ}
              strokeDashoffset={circ * (1 - done / total)}
              transform={`rotate(-90 ${CX} ${CY})`}
              style={{ transition: 'stroke-dashoffset 500ms ease', filter: `drop-shadow(0 0 4px ${done >= total ? TEAM_GREEN : TEAM_RED})` }}
            />
            {Array.from({ length: total }, (_, i) => {
              const a = -Math.PI / 2 + (i / total) * Math.PI * 2;
              return (
                <circle
                  key={i}
                  cx={CX + Math.cos(a) * (R0 + 8)}
                  cy={CY + Math.sin(a) * (R0 + 8)}
                  r={i < done ? 2.2 : 1.6}
                  fill={i < done ? TEAM_GREEN : '#3a3a40'}
                />
              );
            })}
          </g>
        )}
      </svg>

      <div
        className="absolute z-[2] flex items-center justify-center"
        style={{ left: CX, top: CY, transform: `translate(-50%, -50%) scale(${1 + 0.1 * hit})` }}
      >
        {ring > 0 && ring < 1 && (
          <span
            className="absolute rounded-full border-2"
            style={{
              borderColor: TEAM_GREEN,
              width: 400 * eo(ring),
              height: 400 * eo(ring),
              opacity: 0.6 * (1 - ring),
            }}
          />
        )}
        <ThinkingMark working={running} size={Math.round(H * 0.2)} accent={TEAM_RED} />
      </div>

      {agents.map((a, i) => {
        const p = pos(i);
        const on = running && i === idx;
        return (
          <div
            key={a + i}
            className="absolute"
            style={{
              left: p.x,
              top: p.y,
              zIndex: p.f > 0.5 ? 3 : 1,
              opacity: 0.4 + 0.6 * p.f,
              transform: `translate(-50%, -50%) scale(${0.7 + 0.36 * p.f})`,
            }}
          >
            <span
              className="absolute -inset-5 rounded-full transition-opacity duration-500"
              style={{
                background: `radial-gradient(circle, ${mixA(a === 'cursor' ? '#ffffff' : TEAM_RED, 0.28)}, transparent 70%)`,
                opacity: on ? 1 : 0,
              }}
            />
            <span
              className="relative block"
              style={{
                borderRadius: avatar * 0.26,
                boxShadow: on ? `0 0 0 2.5px ${mixA('#ffffff', 0.15 + 0.15 * Math.sin(T * 6))}` : 'none',
              }}
            >
              <AgentLogo id={a} name={a} size={avatar} />
            </span>
            {fin > 0 && (
              <span className="absolute -right-1.5 -bottom-1.5 rounded-full bg-base-raised p-[2px]">
                <CheckDot size={13} burst={finAt.current != null} />
              </span>
            )}
          </div>
        );
      })}

      {building &&
        !reduce &&
        [0, 1, 2, 3, 4, 5].map((k) => {
          const ph = (T * 1.4 + k / 6) % 1;
          const q = eio(ph);
          const mx = (pa.x + CX) / 2;
          const my = Math.min(pa.y, CY) - 30;
          const x = (1 - q) * (1 - q) * pa.x + 2 * (1 - q) * q * mx + q * q * CX;
          const y = (1 - q) * (1 - q) * pa.y + 2 * (1 - q) * q * my + q * q * CY;
          return (
            <span
              key={k}
              className="absolute z-[4] w-[5px] h-[5px] rounded-full"
              style={{ left: x - 2.5, top: y - 2.5, background: TEAM_RED, boxShadow: `0 0 8px ${TEAM_RED}`, opacity: bump(ph) }}
            />
          );
        })}
      {hits.current.map((h, i) => {
        const p = prog(T, h, h + 0.6);
        if (p <= 0 || p >= 1) return null;
        return [0, 1, 2, 3, 4].map((j) => {
          const a = i * 0.7 + j * 1.256;
          const rr = R0 + 6 + 40 * eo(p);
          return (
            <span
              key={`${h}-${j}`}
              className="absolute z-[4] w-[3px] h-[3px] rounded-full"
              style={{
                left: CX + Math.cos(a) * rr - 1.5,
                top: CY + Math.sin(a) * rr * 0.8 - 1.5,
                background: j % 2 ? TEAM_GREEN : '#fff',
                opacity: 1 - p,
              }}
            />
          );
        });
      })}

      <div className="absolute inset-x-0 flex h-6 text-[12.5px]" style={{ top: H - 30 }}>
        <Roll id={labelKey} center className="h-6">
          {label}
        </Roll>
      </div>
    </div>
  );
};

/** A turn's tool calls as one live stacked row with a counter, folding to a "Ran N steps" chip. */
export const ToolsRow: React.FC<{
  steps: Array<{ id: string; text: string; status: 'running' | 'done' | 'error' }>;
  live: boolean;
  isTr: boolean;
  open: boolean;
  onToggle: () => void;
}> = ({ steps, live, isTr, open, onToggle }) => {
  const secs = useLiveDuration(live);
  const doneN = steps.filter((s) => s.status !== 'running').length;
  const current = [...steps].reverse().find((s) => s.status === 'running') ?? steps[steps.length - 1];
  const failed = steps.some((s) => s.status === 'error');
  if (!live) {
    return (
      <motion.button
        type="button"
        onClick={onToggle}
        initial={{ opacity: 0, scale: 0.9 }}
        animate={{ opacity: 1, scale: 1 }}
        transition={{ type: 'spring', stiffness: 420, damping: 20 }}
        style={{ transformOrigin: 'left center', boxShadow: `inset 0 0 0 1px ${LINE}` }}
        className="self-start flex items-center gap-2 h-8 px-3 rounded-[10px] bg-base-inset hover:bg-base-raised transition-colors"
        aria-expanded={open}
      >
        <CheckDot size={14} />
        <span className="text-[12px] text-[#c4c4c8]">
          {isTr ? `${steps.length} adım çalıştırıldı` : `Ran ${steps.length} ${steps.length === 1 ? 'step' : 'steps'}`}
          {failed && <span className="text-red-300/90">{isTr ? ' · hata var' : ' · with errors'}</span>}
        </span>
        {secs != null && <span className="font-mono text-[11px] text-[#5a5a60]">{secs.toFixed(1)}s</span>}
        <svg
          width="11"
          height="11"
          viewBox="0 0 24 24"
          fill="none"
          stroke={MUTE}
          strokeWidth="2.4"
          strokeLinecap="round"
          strokeLinejoin="round"
          className="transition-transform"
          style={{ transform: open ? 'rotate(90deg)' : 'none' }}
        >
          <path d="M9 6l6 6-6 6" />
        </svg>
      </motion.button>
    );
  }
  return (
    <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} className="relative h-[52px] flex-none">
      {[2, 1].map((k) => (
        <div
          key={k}
          className="absolute h-10 rounded-xl bg-base-inset"
          style={{ left: 9 * k, right: 9 * k, top: 5 * k, boxShadow: `inset 0 0 0 1px ${LINE}`, opacity: 0.7 - 0.2 * k }}
        />
      ))}
      <div
        className="absolute inset-x-0 top-0 h-10 rounded-xl overflow-hidden flex items-center gap-3 px-3.5"
        style={{ background: '#161213', boxShadow: `inset 0 0 0 1px ${mixA(TEAM_RED, 0.55)}` }}
      >
        <Spinner size={15} color={TEAM_RED} />
        <Roll id={current?.id ?? 'none'} className="h-10">
          <span className="font-mono text-[12px] text-[#ececee] truncate">{current?.text}</span>
        </Roll>
        <span className="font-mono text-[11.5px] flex-none" style={{ color: TEAM_RED }}>
          {doneN}/{steps.length}
        </span>
        <div
          className="absolute left-0 bottom-0 h-[2px] transition-[width] duration-500"
          style={{
            width: `${(100 * doneN) / Math.max(1, steps.length)}%`,
            background: TEAM_RED,
            boxShadow: `0 0 10px ${TEAM_RED}`,
          }}
        />
      </div>
    </motion.div>
  );
};

/** Reasoning as a two-line ticker of its latest steps, folding to one summary line. */
export const ThoughtTicker: React.FC<{
  steps: string[];
  live: boolean;
  who?: string;
  isTr: boolean;
  open: boolean;
  onToggle: () => void;
}> = ({ steps, live, who, isTr, open, onToggle }) => {
  const secs = useLiveDuration(live);
  const summary = steps[steps.length - 1];
  const tail = steps.slice(-2);
  return (
    <div className="flex flex-col gap-1.5">
      <button
        type="button"
        onClick={onToggle}
        className="self-start flex items-center gap-2 h-6 text-[12.5px] min-w-0 max-w-full"
        aria-expanded={open}
      >
        {live ? <Spinner size={13} color={SOFT} /> : <CheckDot size={14} burst={false} />}
        {live ? (
          <ShimmerLabel text={isTr ? 'Düşünüyor' : 'Thinking'} base="#8a8a90" dots={false} />
        ) : (
          <span className="text-[#c4c4c8] flex-none">
            {isTr ? 'Düşündü' : 'Thought'}
            {secs != null ? (isTr ? ` · ${Math.max(1, Math.round(secs))} sn` : ` for ${Math.max(1, Math.round(secs))}s`) : ''}
          </span>
        )}
        {who && <span className="text-[#5a5a60] flex-none">· {who}</span>}
        <svg
          width="12"
          height="12"
          viewBox="0 0 24 24"
          fill="none"
          stroke={MUTE}
          strokeWidth="2.4"
          strokeLinecap="round"
          strokeLinejoin="round"
          className="flex-none transition-transform duration-300"
          style={{ transform: live || open ? 'none' : 'rotate(-90deg)' }}
        >
          <path d="M6 9l6 6 6-6" />
        </svg>
        {!live && !open && summary && (
          <motion.span initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="text-[#8a8a90] truncate">
            — {summary}
          </motion.span>
        )}
      </button>
      <AnimatePresence initial={false}>
        {live && tail.length > 0 && (
          <motion.div
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: 44, opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.4, ease: [0.65, 0, 0.35, 1] }}
            className="ml-[6px] pl-4 border-l-2 overflow-hidden flex flex-col justify-end [mask-image:linear-gradient(to_bottom,transparent_0,#000_60%)]"
            style={{ borderColor: LINE }}
          >
            <AnimatePresence initial={false} mode="popLayout">
              {tail.map((s, i) => (
                <motion.div
                  key={`${steps.length - tail.length + i}`}
                  layout
                  initial={{ opacity: 0, y: 12 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -12 }}
                  transition={{ duration: 0.35 }}
                  className="h-[22px] leading-[22px] text-[12.5px] truncate"
                  style={{ color: i === tail.length - 1 ? SOFT : MUTE }}
                >
                  {s}
                </motion.div>
              ))}
            </AnimatePresence>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};

export type TaskChipState = 'pending' | 'active' | 'done';

const PLAN_STYLE = `
@keyframes vulgr-stripes { from { background-position: 0 0; } to { background-position: 28px 0; } }
@keyframes vulgr-fill { 0% { width: 0%; opacity: 1; } 80% { width: 92%; opacity: 1; } 100% { width: 100%; opacity: 0; } }
`;

/**
 * The plan as a card of task chips: while tasks are built its border runs a red
 * arc and the active chip is striped with a filling bar; done chips turn green.
 */
export const PlanCard: React.FC<{
  tasks: Array<{ id: string; title: string; agent: string; agentName: string; state: TaskChipState }>;
  building: boolean;
  isTr: boolean;
}> = ({ tasks, building, isTr }) => {
  const doneN = tasks.filter((t) => t.state === 'done').length;
  const all = tasks.length > 0 && doneN === tasks.length;
  const owners = Array.from(new Set(tasks.map((t) => t.agent)));
  return (
    <motion.div
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0, boxShadow: building ? `0 0 30px ${mixA(TEAM_RED, 0.12)}` : '0 0 0 rgba(0,0,0,0)' }}
      className="relative rounded-2xl p-[1.5px] overflow-hidden ml-9"
      style={{ background: LINE }}
    >
      <style>{PLAN_STYLE}</style>
      <div
        className="absolute left-1/2 top-1/2 w-[200%] aspect-square -translate-x-1/2 -translate-y-1/2 animate-spin [animation-duration:2.2s] transition-opacity duration-500"
        style={{
          background: `conic-gradient(from 0deg, transparent 0deg, transparent 230deg, ${TEAM_RED} 300deg, transparent 360deg)`,
          opacity: building ? 1 : 0,
        }}
      />
      <div className="relative rounded-[14.5px] bg-base-inset p-3 flex flex-col gap-2.5">
        <div className="flex items-center gap-2 h-6 text-[12.5px]">
          {building ? (
            <span className="flex items-center gap-2">
              <BuildMark size={15} />
              <ShimmerLabel text={isTr ? 'Yapılıyor' : 'Building'} base={SOFT} dots={false} />
            </span>
          ) : (
            <span className="text-[#ececee] font-medium">{all ? (isTr ? 'Tamamlandı' : 'Built') : 'Plan'}</span>
          )}
          <span className="text-[#8a8a90]">
            · {tasks.length} {isTr ? 'görev' : tasks.length === 1 ? 'task' : 'tasks'} →
          </span>
          <span className="flex -space-x-1">
            {owners.map((a) => (
              <AgentLogo key={a} id={a} name={a} size={16} />
            ))}
          </span>
          <div className="w-24 h-[5px] rounded-full bg-[#26262a] overflow-hidden ml-1">
            <div
              className="h-full rounded-full transition-[width,background] duration-500"
              style={{ width: `${(100 * doneN) / Math.max(1, tasks.length)}%`, background: all ? TEAM_GREEN : TEAM_RED }}
            />
          </div>
          <span className="font-mono text-[11px] text-[#5a5a60]">
            {doneN}/{tasks.length}
          </span>
        </div>
        <div className="grid grid-cols-2 gap-2">
          {tasks.map((t, i) => {
            const act = t.state === 'active';
            const dn = t.state === 'done';
            return (
              <motion.div
                key={t.id}
                initial={{ opacity: 0, scale: 0.85 }}
                animate={{ opacity: 1, scale: 1 }}
                transition={{ type: 'spring', stiffness: 420, damping: 22, delay: i * 0.05 }}
                className="relative overflow-hidden h-9 rounded-[10px] flex items-center gap-2 px-2.5 min-w-0 transition-[box-shadow,background-color] duration-300"
                style={{
                  backgroundColor: dn ? mixA(TEAM_GREEN, 0.06) : 'var(--base-raised)',
                  backgroundImage: act
                    ? `repeating-linear-gradient(-45deg, ${mixA(TEAM_RED, 0.13)} 0 10px, ${mixA(TEAM_RED, 0.04)} 10px 20px)`
                    : 'none',
                  backgroundSize: '28px 28px',
                  animation: act ? 'vulgr-stripes 0.7s linear infinite' : 'none',
                  boxShadow: `inset 0 0 0 1px ${act ? mixA(TEAM_RED, 0.6) : dn ? mixA(TEAM_GREEN, 0.3) : '#2a2a2f'}${
                    act ? `, 0 0 14px ${mixA(TEAM_RED, 0.22)}` : ''
                  }`,
                }}
                title={`${t.title} · ${t.agentName}`}
              >
                {act && (
                  <div
                    className="absolute left-0 bottom-0 h-[2px] [animation:vulgr-fill_6s_ease-out_infinite]"
                    style={{ background: TEAM_RED, boxShadow: `0 0 8px ${TEAM_RED}` }}
                  />
                )}
                <span className="w-4 flex justify-center flex-none">
                  {dn ? (
                    <CheckDot size={15} />
                  ) : act ? (
                    <Spinner size={13} color={TEAM_RED} />
                  ) : (
                    <span className="w-2.5 h-2.5 rounded-full shadow-[inset_0_0_0_1.5px_#3a3a40]" />
                  )}
                </span>
                <span className={`flex-1 truncate text-[12px] ${dn ? 'text-[#8a8a90]' : 'text-[#ececee]'}`}>{t.title}</span>
                {owners.length > 1 && <AgentLogo id={t.agent} name={t.agentName} size={16} />}
              </motion.div>
            );
          })}
        </div>
      </div>
    </motion.div>
  );
};

/** A small centered pill for things that happen around the agents (a background task, a tool card). */
export const EventPill: React.FC<{ text: React.ReactNode; detail?: string; error?: boolean }> = ({ text, detail, error }) => (
  <motion.div
    initial={{ opacity: 0, scale: 0.85 }}
    animate={{ opacity: 1, scale: 1 }}
    transition={{ type: 'spring', stiffness: 420, damping: 20 }}
    className="self-center max-w-full flex items-center gap-2 min-h-8 py-1 px-3.5 rounded-full bg-base-elevated"
    style={{ boxShadow: `inset 0 0 0 1px ${error ? mixA(TEAM_RED, 0.4) : LINE}` }}
  >
    {error ? (
      <span
        className="w-3.5 h-3.5 rounded-full flex items-center justify-center text-[9px] font-bold flex-none"
        style={{ background: mixA(TEAM_RED, 0.2), color: '#ff8f85' }}
      >
        !
      </span>
    ) : (
      <CheckDot size={14} burst={false} />
    )}
    <span className={`text-[12px] min-w-0 ${error ? 'text-red-300/90' : 'text-[#c4c4c8]'}`}>{text}</span>
    {detail && <span className="font-mono text-[11px] text-[#8a8a90] truncate">{detail}</span>}
  </motion.div>
);

/* ---------- Shared session and team UI ---------- */

export type CollabRole = 'host' | 'editor' | 'viewer';
export type CollabMode = 'shared-tree' | 'session-branch';
type GateAction = 'run-agent' | 'open-branch' | 'add-seat';
type Limits = { seats: number; hostAgentMinutes: number };

interface Participant {
  userId: number;
  login: string;
  role: CollabRole;
  inviteExpiresAt?: number;
}

export interface CollabEvent {
  seq: number;
  createdAt?: number;
  clientId: string;
  authorUserId: number;
  kind: 'message' | 'file-change';
  role?: 'user' | 'agent';
  agent?: string;
  text?: string;
  images?: import('../../../../src/types/parallelSession.js').ChatAttachment[];
  path?: string;
  change?: 'added' | 'modified' | 'deleted';
}

/** What the sync server says about the team. The UI never works this out for itself. */
export interface TeamStatus {
  teamId: string;
  planName: string;
  status: 'active' | 'expired' | 'none';
  expiresAt: number | null;
  limits: { seats: number | null; hostAgentMinutes: number | null };
  usage: Limits;
  gates: Partial<Record<GateAction, { allowed: boolean; reason?: string }>>;
  /** Present without a Vulgr Team plan: sessions run on these limits (Free, or Pro with no time limit). */
  free?: { seats: number; minutes: number | null };
}

/** A session opened without Vulgr Team: when it stops taking work (null: never, Pro) and how many people fit. */
export interface FreeSessionLimits {
  endsAt: number | null;
  seats: number;
  minutes: number | null;
}

export interface SharedSessionSummary {
  sessionId: string;
  teamId: string;
  mode: CollabMode;
  projectName?: string;
  createdAt?: number;
  updatedAt?: number;
  participants: Participant[];
}

export const teamSessionFolderKey = (sessionId: string) => `vulgr.teamSessionFolder.${sessionId}`;

export interface CollabState {
  sessionId: string | null;
  mode: CollabMode | null;
  workCwd: string | null;
  repoRoot: string | null;
  projectName: string | null;
  participants: Participant[];
  /** Null while unknown: not in a session, or the server hasn't said. */
  role: CollabRole | null;
  team: TeamStatus | null;
  teamError: string | null;
  /** The current session's free limits; null for a Vulgr Team session or no session. */
  sessionLimits: FreeSessionLimits | null;
  /** The signed-in GitHub login. */
  login: string | null;
  /** True while following someone else's session rather than hosting one here. */
  joined: boolean;
  /** Sessions other people host that the caller was invited to. */
  invitations: SharedSessionSummary[];
  joinedSessions: SharedSessionSummary[];
  hostedSessions: SharedSessionSummary[];
  refresh: () => void;
}

const CHAT_REFRESH_MS = 2_000;

/** Calls back with each new batch of a session's events, in order, starting from the first. */
export function useSessionEventFeed(sessionId: string | null, onEvents: (events: CollabEvent[]) => void | Promise<void>) {
  const callback = useRef(onEvents);
  callback.current = onEvents;
  useEffect(() => {
    if (!sessionId) return undefined;
    let stale = false;
    let busy = false;
    let lastSeq = 0;
    const poll = async () => {
      if (busy) return;
      busy = true;
      try {
        const more: CollabEvent[] | undefined = await window.warpApi?.getSessionEvents?.(sessionId, lastSeq);
        if (!stale && more?.length) {
          lastSeq = more[more.length - 1].seq;
          await callback.current(more);
        }
      } catch {
        // Offline for a moment: the next poll picks up from the same place.
      } finally {
        busy = false;
      }
    };
    void poll();
    const timer = setInterval(() => void poll(), CHAT_REFRESH_MS);
    return () => {
      stale = true;
      clearInterval(timer);
    };
  }, [sessionId]);
}

const SESSION_REFRESH_MS = 3_000;
const TEAM_REFRESH_MS = 15_000;

/** The open shared session, the caller's role in it, and the team's plan. Anything missing stays null, which hides the controls. */
type LocalWorkSession = { sessionId: string; mode: CollabMode; cwd: string; repoRoot: string };

export function useCollab(): CollabState {
  const [work, setWork] = useState<LocalWorkSession | null>(null);
  const [joined, setJoined] = useState<Pick<SharedSessionSummary, 'sessionId' | 'mode' | 'projectName'> | null>(null);
  const [sessions, setSessions] = useState<SharedSessionSummary[]>([]);
  const [shared, setShared] = useState<{ sessionId: string; participants: Participant[]; limits?: FreeSessionLimits } | null>(null);
  const [login, setLogin] = useState<string | null>(null);
  const [plan, setPlan] = useState<{ login: string; status: TeamStatus } | null>(null);
  const [planError, setPlanError] = useState<{ login: string; message: string } | null>(null);
  const [tick, setTick] = useState(0);

  useEffect(() => {
    const api = window.warpApi;
    void api?.getWorkSession?.().then(setWork).catch(() => setWork(null));
    void api?.getJoinedSession?.().then(setJoined).catch(() => setJoined(null));
    const offJoined = api?.onJoinedSessionChanged?.(setJoined);
    void api?.getAuthUser?.().then((u: { login: string } | null) => setLogin(u?.login ?? null)).catch(() => setLogin(null));
    const offWork = api?.onWorkSessionChanged?.(({ session }: { session: LocalWorkSession | null }) => setWork(session));
    const offAuth = api?.onAuthChanged?.((u: { login: string } | null) => setLogin(u?.login ?? null));
    return () => {
      offWork?.();
      offJoined?.();
      offAuth?.();
    };
  }, []);

  const sessionId = work?.sessionId ?? joined?.sessionId ?? null;
  const following = !work && !!joined;
  const team = plan?.login === login ? plan.status : null;
  const teamError = planError?.login === login ? planError.message : null;
  useEffect(() => {
    if (!login) {
      setShared(null);
      setSessions([]);
      setPlan(null);
      setPlanError(null);
      return;
    }
    let stale = false;
    let readingSessions = false;
    let readingTeam = false;
    const api = window.warpApi;
    const pollSessions = async () => {
      if (readingSessions) return;
      readingSessions = true;
      try {
        if (sessionId) {
          const current = await api?.getSharedSession?.(sessionId);
          if (!stale && current) setShared({ sessionId, participants: current.participants, limits: current.limits });
        } else {
          const list: SharedSessionSummary[] | undefined = await api?.listSharedSessions?.();
          if (!stale && list) setSessions(list);
        }
      } catch (err) {
        if (!stale && following && String(err).includes('no such session')) void api?.leaveSharedSession?.();
      } finally {
        readingSessions = false;
      }
    };
    const pollTeam = async () => {
      if (readingTeam) return;
      readingTeam = true;
      try {
        const status: TeamStatus | undefined = await api?.getTeamStatus?.();
        if (!stale && status) {
          setPlan({ login, status });
          setPlanError(null);
        }
      } catch (error) {
        if (!stale) setPlanError({ login, message: error instanceof Error ? error.message.replace(/^Error invoking remote method '[^']+': (?:\w+Error: |Error: )?/, '') : String(error) });
      } finally {
        readingTeam = false;
      }
    };
    void pollSessions();
    void pollTeam();
    const sessionTimer = setInterval(() => void pollSessions(), SESSION_REFRESH_MS);
    const teamTimer = setInterval(() => void pollTeam(), TEAM_REFRESH_MS);
    window.addEventListener('online', pollTeam);
    window.addEventListener('focus', pollTeam);
    return () => {
      stale = true;
      clearInterval(sessionTimer);
      clearInterval(teamTimer);
      window.removeEventListener('online', pollTeam);
      window.removeEventListener('focus', pollTeam);
    };
  }, [sessionId, following, login, tick]);

  const participants = shared?.sessionId === sessionId ? shared.participants : [];
  const me = login?.toLowerCase();
  const membership = (s: SharedSessionSummary) => s.participants.find((p) => p.login.toLowerCase() === me && p.role !== 'host');
  return {
    sessionId,
    mode: work?.mode ?? joined?.mode ?? null,
    workCwd: work?.cwd ?? null,
    repoRoot: work?.repoRoot ?? null,
    projectName: joined?.projectName ?? null,
    participants,
    role: participants.find((p) => p.login.toLowerCase() === me && p.inviteExpiresAt === undefined)?.role ?? null,
    team,
    teamError,
    sessionLimits: (shared?.sessionId === sessionId && shared.limits) || null,
    login,
    joined: following,
    invitations: sessions.filter((s) => membership(s)?.inviteExpiresAt !== undefined),
    hostedSessions: sessions.filter((s) => s.participants.some((person) => person.role === 'host' && person.login.toLowerCase() === me)),
    joinedSessions: sessions.filter((s) => {
      const member = membership(s);
      return member && member.inviteExpiresAt === undefined;
    }),
    refresh: () => setTick((n) => n + 1),
  };
}

const SectionTitle: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <div className="text-[10.5px] font-medium uppercase tracking-wide text-zinc-500 mb-1.5">{children}</div>
);

const Meter: React.FC<{ label: string; value: string; used: number; total: number | null }> = ({ label, value, used, total }) => (
  <div>
    <div className="flex justify-between text-[11.5px] text-zinc-400 mb-1">
      <span>{label}</span>
      <span className="font-mono">{value}</span>
    </div>
    {total !== null && <div className="h-1 rounded-full bg-fg/[0.08] overflow-hidden">
      <div className="h-full bg-zinc-400" style={{ width: `${total > 0 ? Math.min(100, (used / total) * 100) : 100}%` }} />
    </div>}
  </div>
);

/** The server's answer for a free session limit, in words; null for any other error. */
export function freeLimitText(error: unknown, isTr: boolean): string | null {
  const text = error instanceof Error ? error.message : String(error);
  if (text.includes('session-time-limit')) {
    return isTr
      ? 'Ücretsiz oturum süresi (10 dk) doldu. Oturumu okumaya devam edebilirsin; Pro\'da oturumların süre sınırı yok.'
      : 'This free session reached its 10 minutes. You can still read it; Pro sessions have no time limit.';
  }
  if (text.includes('seat-limit')) {
    return isTr
      ? 'Oturum dolu. Pro oturumlarına 5 kişi sığar, daha büyük takımlar için Vulgr Team var.'
      : 'This session is full. Pro sessions fit 5 people; larger teams use Vulgr Team.';
  }
  return null;
}

/** One line under a free session: time left and seats, or that its time is up. */
export const FreeSessionNote: React.FC<{ limits: FreeSessionLimits | null }> = ({ limits }) => {
  const { lang } = useI18n();
  const isTr = lang === 'tr';
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!limits) return undefined;
    const timer = setInterval(() => setNow(Date.now()), 15_000);
    return () => clearInterval(timer);
  }, [limits]);
  if (!limits) return null;
  if (limits.endsAt === null) {
    const pro = isTr ? `Pro oturumu · süre sınırı yok · ${limits.seats} kişi.` : `Pro session · no time limit · ${limits.seats} people.`;
    return <div role="status" className="text-[11px] leading-snug text-zinc-500">{pro}</div>;
  }
  const left = Math.max(0, Math.ceil((limits.endsAt - now) / 60_000));
  const text = left === 0
    ? freeLimitText('session-time-limit', isTr)
    : isTr
      ? `Ücretsiz oturum · ${left} dk kaldı · ${limits.seats} kişi. Pro'da süre sınırı yok ve 5 kişi sığar.`
      : `Free session · ${left} min left · ${limits.seats} people. Pro has no time limit and fits 5 people.`;
  return <div role="status" className="text-[11px] leading-snug text-zinc-500">{text}</div>;
};

/** The fee wall is drawn only when the server has denied an action. */
const TeamPaywall: React.FC<{ team: TeamStatus | null; action: GateAction }> = ({ team, action }) => {
  const { t, lang } = useI18n();
  const c = t.squad.collab;
  const gate = team?.gates[action];
  if (!gate || gate.allowed) return null;
  const reasons: Record<string, string> = {
    'no-team-entitlement': c.noEntitlement,
    'entitlement-expired': c.entitlementExpired,
    'concurrent-session-limit': c.concurrentLimit,
    'host-agent-minutes-exhausted': c.minutesExhausted,
    'session-branch-limit': c.branchLimit,
    'seat-limit': c.seatLimit,
    'session-time-limit': freeLimitText('session-time-limit', lang === 'tr') ?? c.blocked,
  };
  return (
    <div className="rounded-lg border border-amber-500/20 bg-amber-500/[0.05] px-2.5 py-2 text-[11.5px]">
      <div className="font-medium text-amber-200">{c.paywallTitle}</div>
      <div className="text-zinc-400 mt-0.5">{(gate.reason && reasons[gate.reason]) || c.blocked}</div>
    </div>
  );
};

const inputClass = 'flex-1 min-w-0 rounded-md bg-fg/[0.04] border border-fg/10 px-2 py-1 text-[12px] text-zinc-200 outline-none focus:border-fg/25';
const buttonClass = 'rounded-md border border-fg/10 px-2 py-1 text-[11.5px] text-zinc-300 hover:bg-fg/[0.06] disabled:opacity-40';
const SESSION_HISTORY_PREVIEW = 5;
const sessionDate = (session: SharedSessionSummary) => session.createdAt ?? session.updatedAt;

const SharedChat: React.FC<{ collab: CollabState; canWrite: boolean; onError: (message: string) => void }> = ({ collab, canWrite, onError }) => {
  const { t, lang } = useI18n();
  const c = t.squad.collab;
  const isTr = lang === 'tr';
  const { sessionId, participants, refresh } = collab;
  const [events, setEvents] = useState<CollabEvent[]>([]);
  const [draft, setDraft] = useState('');
  const { attachments, setAttachments, addFiles, onPaste, onDragOver, onDrop, attachmentError, preparingAttachments } = useChatAttachments();

  useEffect(() => { setEvents([]); setAttachments([]); }, [sessionId, setAttachments]);
  useSessionEventFeed(sessionId, (more) => {
    // Someone new is talking: fetch the list now, so they don't show as a bare id.
    if (more.some((e) => !participants.some((p) => p.userId === e.authorUserId))) refresh();
    // What we sent ourselves is already listed, and comes back here too.
    setEvents((old) => {
      const known = new Set(old.map((e) => e.seq));
      return [...old, ...more.filter((e) => !known.has(e.seq))].sort((a, b) => a.seq - b.seq);
    });
  });

  const send = async () => {
    const text = draft.trim();
    if ((!text && !attachments.length) || !sessionId || preparingAttachments) return;
    try {
      const images = attachments.length ? toChatAttachments(attachments) : undefined;
      const event: CollabEvent = await window.warpApi.postSessionEvent(sessionId, { kind: 'message', clientId: crypto.randomUUID(), role: 'user', text, images });
      setDraft('');
      setAttachments((current) => current === attachments ? [] : current);
      setEvents((old) => (old.some((e) => e.seq === event.seq) ? old : [...old, event]));
    } catch (err) {
      onError(err instanceof Error ? err.message : String(err));
    }
  };

  const author = (e: CollabEvent) => e.agent ?? participants.find((p) => p.userId === e.authorUserId)?.login ?? `#${e.authorUserId}`;
  return (
    <section onPaste={canWrite ? onPaste : undefined} onDragOver={canWrite ? onDragOver : undefined} onDrop={canWrite ? onDrop : undefined}>
      <SectionTitle>{c.chat}</SectionTitle>
      <div className="max-h-64 overflow-y-auto space-y-1.5 rounded-lg border border-fg/[0.06] p-2 text-[12px]">
        {events.length === 0 && <div className="text-zinc-600">{c.chatEmpty}</div>}
        {events.map((e) =>
          e.kind === 'message' ? (
            <div key={e.seq} className="break-words">
              <span className="font-medium text-zinc-300">{author(e)}</span> <span className="text-zinc-400 whitespace-pre-wrap"><ChatText text={e.text ?? ''} /></span>
              <ChatImageGrid images={e.images} alt={isTr ? 'Sohbet görseli' : 'Chat image'} />
            </div>
          ) : (
            <div key={e.seq} className="font-mono text-[10.5px] text-zinc-500 break-all">
              {author(e)} · {e.change ? c[e.change] : ''} · {e.path}
            </div>
          )
        )}
      </div>
      {canWrite ? (
        <form
          className="flex flex-wrap gap-1.5 mt-1.5"
          onSubmit={(e) => {
            e.preventDefault();
            void send();
          }}
        >
          {attachments.length > 0 && <div className="basis-full"><DraftAttachments attachments={attachments} remove={(id) => setAttachments((current) => current.filter((image) => image.id !== id))} isTr={isTr} /></div>}
          {(attachmentError || preparingAttachments) && <div className="basis-full"><ChatAttachmentStatus error={attachmentError} preparing={preparingAttachments} isTr={isTr} /></div>}
          <ChatAttachmentPicker addFiles={addFiles} isTr={isTr} iconSize={14}
            className={`${buttonClass} inline-flex cursor-pointer items-center focus-within:ring-1`} />
          <input className={inputClass} value={draft} onChange={(e) => setDraft(e.target.value)} placeholder={c.chatPlaceholder} />
          <button type="submit" className={buttonClass} disabled={preparingAttachments || (!draft.trim() && !attachments.length)}>
            {c.send}
          </button>
        </form>
      ) : (
        <div className="mt-1.5 text-[11px] text-zinc-500">{c.readOnly}</div>
      )}
    </section>
  );
};

/** Shared chat, participants, the work mode and the host's quota. */
export const SessionCollabPanel: React.FC<{ collab: CollabState; cwd?: string; className?: string; showChat?: boolean }> = ({ collab, cwd, className = '', showChat = true }) => {
  const { t, lang } = useI18n();
  const c = t.squad.collab;
  const { sessionId, mode, participants, role, team, teamError, login, joined, invitations, joinedSessions, hostedSessions, refresh } = collab;
  const [choice, setChoice] = useState<CollabMode>('shared-tree');
  const [error, setError] = useState<string | null>(null);
  const [starting, setStarting] = useState(false);
  const [historyExpanded, setHistoryExpanded] = useState(false);
  const historyId = useId();
  const historyList = useRef<HTMLUListElement>(null);
  const shownMode = mode ?? choice;
  // Starting a session makes the caller its host. A shared-tree session needs an agent slot, a branch needs a branch slot.
  const startAction: GateAction = choice === 'session-branch' ? 'open-branch' : 'run-agent';
  const canStart = !sessionId && !!team?.gates[startAction]?.allowed;

  useEffect(() => {
    if (sessionId) setHistoryExpanded(false);
  }, [sessionId]);

  const start = async () => {
    setError(null);
    setStarting(true);
    try {
      const res = await window.warpApi?.openWorkSession?.({ teamId: team?.teamId, mode: choice, cwd });
      if (res?.error) setError(freeLimitText(res.error, lang === 'tr') ?? c.actionFailed(res.error));
      refresh();
    } catch (err) {
      setError(freeLimitText(err, lang === 'tr') ?? c.actionFailed(err instanceof Error ? err.message : String(err)));
    } finally {
      setStarting(false);
    }
  };
  const leave = async () => {
    setError(null);
    const res = await (joined ? window.warpApi?.leaveSharedSession?.() : window.warpApi?.closeWorkSession?.());
    if (res?.error) setError(freeLimitText(res.error, lang === 'tr') ?? c.actionFailed(res.error));
    refresh();
  };
  const join = async (id: string, hosted = false) => {
    setError(null);
    setStarting(true);
    try {
      const api = window.warpApi;
      const savedFolder = hosted ? localStorage.getItem(teamSessionFolderKey(id)) : null;
      const validSavedFolder = savedFolder && !(await api?.getChatFolderError?.(savedFolder)) ? savedFolder : undefined;
      const res = hosted
        ? await api?.openWorkSession?.({ sessionId: id, cwd: validSavedFolder || cwd })
        : await api?.joinSharedSession?.(id);
      if (res?.error) setError(freeLimitText(res.error, lang === 'tr') ?? c.actionFailed(res.error));
      refresh();
    } catch (err) {
      setError(freeLimitText(err, lang === 'tr') ?? c.actionFailed(err instanceof Error ? err.message : String(err)));
    } finally {
      setStarting(false);
    }
  };
  const day = new Intl.DateTimeFormat(lang, { day: 'numeric', month: 'short' });
  const time = new Intl.DateTimeFormat(lang, { hour: 'numeric', minute: '2-digit' });
  const fullDate = new Intl.DateTimeFormat(lang, { dateStyle: 'medium', timeStyle: 'short' });
  const history = [
    ...hostedSessions.map((session) => ({ session, hosted: true })),
    ...joinedSessions.map((session) => ({ session, hosted: false })),
  ].sort((a, b) => (sessionDate(b.session) ?? 0) - (sessionDate(a.session) ?? 0));
  const hiddenSessions = history.length - SESSION_HISTORY_PREVIEW;
  const visibleHistory = historyExpanded ? history : history.slice(0, SESSION_HISTORY_PREVIEW);

  const renderSession = (session: SharedSessionSummary, hosted: boolean, action: string) => {
    const host = session.participants.find((p) => p.role === 'host')?.login ?? session.teamId;
    const title = [session.projectName, host].filter(Boolean).join(' · ');
    const timestamp = sessionDate(session);
    return (
      <li key={session.sessionId} className="flex min-h-10 items-center justify-between gap-2 text-[12px]">
        <div className="min-w-0">
          <div className="truncate text-zinc-300" title={title}>{title}</div>
          {timestamp != null && (
            <time className="block truncate text-[10px] tabular-nums text-zinc-500" dateTime={new Date(timestamp).toISOString()} title={fullDate.format(timestamp)}>
              {day.format(timestamp)} · {time.format(timestamp)}
            </time>
          )}
        </div>
        <Button type="button" variant="ghost" size="xs" className="text-zinc-400" disabled={starting} onClick={() => void join(session.sessionId, hosted)}>
          {action}
        </Button>
      </li>
    );
  };

  return (
    <div className={`space-y-4 ${className}`}>
      {teamError ? (
        <div role="status" className="space-y-1 rounded-lg border border-line px-2.5 py-2 text-[11.5px] text-zinc-300">
          <div>{lang === 'tr' ? 'Sync sunucusundan plan bilgisi alınamadı.' : 'Could not refresh the plan from the sync server.'}</div>
          <div className="break-words text-zinc-400">{teamError}</div>
          <button className={buttonClass} type="button" onClick={refresh}>{lang === 'tr' ? 'Tekrar dene' : 'Retry'}</button>
        </div>
      ) : !team && (
        <div role="status" className="text-[11.5px] text-zinc-400">
          {login ? (lang === 'tr' ? 'Plan bilgisi yükleniyor…' : 'Loading team plan…') : (lang === 'tr' ? 'GitHub ile giriş yap.' : 'Sign in with GitHub.')}
        </div>
      )}
      <section>
        <SectionTitle>{c.workMode}</SectionTitle>
        <div className="space-y-1">
          {([['shared-tree', c.modeShared], ['session-branch', c.modeBranch]] as const).map(([value, label]) => (
            <label key={value} className="flex items-center gap-2 text-[12px] text-zinc-300">
              <input
                type="radio"
                name="collab-mode"
                checked={shownMode === value}
                disabled={!!sessionId || starting}
                onChange={() => setChoice(value)}
              />
              {label}
            </label>
          ))}
        </div>
        {!sessionId && (
          <div className="mt-2 space-y-2">
            <TeamPaywall team={team} action={startAction} />
            {canStart && (
              <Button type="button" size="sm" className="w-full" disabled={starting} onClick={() => void start()}>
                {c.start}
              </Button>
            )}
          </div>
        )}
      </section>

      {!sessionId && invitations.length > 0 && (
        <section>
          <SectionTitle>{c.invitations}</SectionTitle>
          <ul>{invitations.map((session) => renderSession(session, false, c.join))}</ul>
        </section>
      )}

      {!sessionId && history.length > 0 && (
        <section>
          <SectionTitle>{c.sessionHistory}</SectionTitle>
          <ul id={historyId} ref={historyList} className="session-history-scroll max-h-[12.5rem] overflow-y-auto overscroll-contain pr-1">
            {visibleHistory.map(({ session, hosted }) => renderSession(session, hosted, hosted ? c.reopen : c.rejoin))}
          </ul>
          {hiddenSessions > 0 && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="mt-1 w-full text-zinc-400"
              aria-controls={historyId}
              aria-expanded={historyExpanded}
              onClick={() => {
                if (historyExpanded && historyList.current) historyList.current.scrollTop = 0;
                setHistoryExpanded(!historyExpanded);
              }}
            >
              {historyExpanded ? c.collapseHistory : c.showMoreSessions(hiddenSessions)}
              <ChevronDown className={`size-3 ${historyExpanded ? 'rotate-180' : ''}`} aria-hidden="true" />
            </Button>
          )}
        </section>
      )}

      {sessionId && (
        <>
          {showChat && <SharedChat collab={collab} canWrite={role === 'host' || role === 'editor'} onError={(m) => setError(freeLimitText(m, lang === 'tr') ?? c.actionFailed(m))} />}
          <FreeSessionNote limits={collab.sessionLimits} />
          <section>
            <SectionTitle>{c.participants}</SectionTitle>
            <ul className="space-y-1">
              {participants.filter((p) => p.inviteExpiresAt === undefined).map((p) => (
                <li key={p.userId} className="flex justify-between text-[12px]">
                  <span className="text-zinc-300 truncate">{p.login}</span>
                  <span className="text-zinc-500">{c[p.role]}</span>
                </li>
              ))}
            </ul>
          </section>
          <button type="button" className={buttonClass} onClick={() => void leave()}>
            {c.leave}
          </button>
        </>
      )}

      {error && <div className="text-[11.5px] text-red-300 break-words">{error}</div>}
    </div>
  );
};

/** Invites, roles, seats and the plan. Only the host can change who is in the session, as on the server. */
export const TeamArea: React.FC<{ collab: CollabState; className?: string }> = ({ collab, className = '' }) => {
  const { t, lang } = useI18n();
  const c = t.squad.collab;
  const { sessionId, participants, role, team, refresh, sessionLimits } = collab;
  const [login, setLogin] = useState('');
  const [inviteRole, setInviteRole] = useState<'editor' | 'viewer'>('editor');
  const [error, setError] = useState<string | null>(null);
  const isHost = role === 'host';

  const act = async (call: () => Promise<unknown>) => {
    setError(null);
    try {
      await call();
      refresh();
      return true;
    } catch (err) {
      setError(freeLimitText(err, lang === 'tr') ?? c.actionFailed(err instanceof Error ? err.message : String(err)));
      return false;
    }
  };
  const invite = async () => {
    const name = login.trim();
    if (name && (await act(() => window.warpApi.inviteSessionParticipant(sessionId, name, inviteRole)))) setLogin('');
  };

  return (
    <div className={`space-y-3 ${className}`}>
      {sessionId && <FreeSessionNote limits={sessionLimits} />}
      {team && (
        <details className="group border-t border-line pt-2">
          <summary className="flex min-h-8 cursor-pointer list-none items-center gap-2 rounded-md px-1 text-[12px] hover:bg-fg/[0.05] [&::-webkit-details-marker]:hidden">
            <span className="shrink-0 font-medium text-zinc-200">{c.teamTitle}</span>
            <span className="min-w-0 flex-1 truncate text-right text-zinc-400" title={team.planName}>{team.planName || c.none}</span>
            {team.status !== 'none' && <span className="shrink-0 text-zinc-500">· {c[team.status]}</span>}
            <ChevronDown className="size-3 shrink-0 text-zinc-500 group-open:rotate-180" aria-hidden="true" />
          </summary>
          <div className="space-y-2 px-1 pt-2">
            {team.expiresAt != null && (
              <div className="text-[11px] text-zinc-500">{c.expires(new Date(team.expiresAt).toLocaleDateString(lang))}</div>
            )}
            <Meter
              label={c.hostQuota}
              value={team.limits.hostAgentMinutes === null ? c.unlimited : c.quotaValue(team.usage.hostAgentMinutes, team.limits.hostAgentMinutes)}
              used={team.usage.hostAgentMinutes}
              total={team.limits.hostAgentMinutes}
            />
            <Meter
              label={c.seats}
              value={team.limits.seats === null ? `${team.usage.seats} / ∞` : c.seatsValue(team.usage.seats, team.limits.seats)}
              used={team.usage.seats}
              total={team.limits.seats}
            />
          </div>
        </details>
      )}

      {isHost && sessionId && (
        <section>
          <SectionTitle>{c.participants}</SectionTitle>
          <ul className="space-y-1 mb-2">
            {participants.map((p) => (
              <li key={p.userId} className="flex items-center gap-1.5 text-[12px]">
                <span className="flex-1 min-w-0 truncate text-zinc-300">{p.login}</span>
                {p.inviteExpiresAt !== undefined && <span className="text-zinc-500">{lang === 'tr' ? 'Davet bekliyor' : 'Invited'}</span>}
                {p.role === 'host' ? (
                  <span className="text-zinc-500">{c.host}</span>
                ) : (
                  <>
                    <select
                      className="bg-transparent text-[11.5px] text-zinc-400"
                      value={p.role}
                      onChange={(e) => void act(() => window.warpApi.setSessionParticipant(sessionId, p.userId, p.login, e.target.value))}
                    >
                      <option value="editor">{c.editor}</option>
                      <option value="viewer">{c.viewer}</option>
                    </select>
                    <button type="button" className={buttonClass} onClick={() => void act(() => window.warpApi.setSessionParticipant(sessionId, p.userId, p.login, null))}>
                      {c.remove}
                    </button>
                  </>
                )}
              </li>
            ))}
          </ul>
          {team?.status === 'active' ? (
            <form
              className="flex gap-1.5"
              onSubmit={(e) => {
                e.preventDefault();
                void invite();
              }}
            >
              <input className={inputClass} value={login} onChange={(e) => setLogin(e.target.value)} placeholder={c.invitePlaceholder} />
              <select className="bg-transparent text-[11.5px] text-zinc-400" value={inviteRole} onChange={(e) => setInviteRole(e.target.value as 'editor' | 'viewer')}>
                <option value="editor">{c.editor}</option>
                <option value="viewer">{c.viewer}</option>
              </select>
              <button type="submit" className={buttonClass} disabled={!login.trim()}>
                {c.invite}
              </button>
            </form>
          ) : (
            <TeamPaywall team={team} action="add-seat" />
          )}
        </section>
      )}
      {error && <div className="text-[11.5px] text-red-300 break-words">{error}</div>}
    </div>
  );
};
