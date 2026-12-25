import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion, type Transition, type Variants } from 'motion/react';
import { Check, ChevronRight } from 'lucide-react';
import type { IssueLabel, RepositoryPull } from '../../../src/types/subchat.js';
import { workflowFailed } from '../../../src/types/subchat.js';
import { Markdown } from '../zeron/Markdown.js';
import { LANE_COLORS, laneStyle } from './GitParts.js';
import { ToolButton } from './ToolParts.js';

/*
 * What the Repository page's lists are made of. Each is a line running down the left with its rows
 * hanging off it; a row that is looked at unfolds into a card where it stands.
 */

/** Where the main line stands, and how far apart the others beside it. */
export const TRUNK = 84;
export const STEP = 26;
/** Room over the first row, for the heading. */
export const HEAD = 52;
/** Height of a row, which is also the head of its card. */
export const CARD_ROW = 64;
/** The card's edge stands this far to the left of the face. */
export const CARD_EDGE = 15;
export const FACE = 34;

export const UNFOLD: Transition = { type: 'spring', duration: 0.5, bounce: 0.14 };
export const LINES: Variants = { shown: { transition: { staggerChildren: 0.055, delayChildren: 0.06 } } };
export const LINE: Variants = { hidden: { opacity: 0, y: 10 }, shown: { opacity: 1, y: 0, transition: { type: 'spring', duration: 0.45, bounce: 0.1 } } };
export const CARD_RULE = 'border-t border-fg/[0.08]';

export const primaryButton = 'border-transparent bg-[#3b6fe6] text-white hover:bg-[#2f61d6] hover:text-white dark:border-transparent dark:bg-[#3b6fe6] dark:hover:bg-[#2f61d6]';
/** Asks to be pressed without shouting; its colour is the `--lane` it stands in. */
export const tintedButton = 'border-[color-mix(in_srgb,var(--lane)_30%,transparent)] bg-[color-mix(in_srgb,var(--lane)_16%,transparent)] text-[color-mix(in_srgb,var(--lane)_65%,var(--fg-overlay))] hover:bg-[color-mix(in_srgb,var(--lane)_26%,transparent)] hover:text-[color-mix(in_srgb,var(--lane)_50%,var(--fg-overlay))] dark:border-[color-mix(in_srgb,var(--lane)_30%,transparent)] dark:bg-[color-mix(in_srgb,var(--lane)_16%,transparent)] dark:hover:bg-[color-mix(in_srgb,var(--lane)_26%,transparent)]';
export const cardFrame = (open: boolean) => `rounded-[14px] border pr-[11px] text-[13px] transition-[background-color,border-color,box-shadow,left,opacity] duration-300 ease-out ${
  open
    ? 'border-[color-mix(in_srgb,var(--lane)_55%,transparent)] bg-[color-mix(in_srgb,var(--fg-overlay)_4%,var(--popover))] shadow-[0_18px_50px_-12px_rgb(0_0_0/0.45),0_4px_14px_-4px_rgb(0_0_0/0.25)] light:bg-popover light:shadow-[0_18px_50px_-14px_rgb(0_0_0/0.22),0_3px_10px_-4px_rgb(0_0_0/0.1)]'
    : 'border-transparent hover:bg-fg/[0.03]'
}`;

export const clock = (date: Date, tr: boolean) => date.toLocaleTimeString(tr ? 'tr' : 'en', { hour: '2-digit', minute: '2-digit', hour12: false });

/** The time today, the day before that, and the month in another year. */
export function moment(at: string | undefined, now: Date, tr: boolean): string {
  const date = new Date(at ?? '');
  if (Number.isNaN(date.getTime())) return '';
  if (date.toDateString() === now.toDateString()) return clock(date, tr);
  const sameYear = date.getFullYear() === now.getFullYear();
  return date.toLocaleDateString(tr ? 'tr' : 'en', sameYear ? { day: 'numeric', month: 'short' } : { month: 'short', year: 'numeric' });
}

/** The time beside each row, left out while it stays the same. */
export const rowTimes = (list: Array<string | undefined>, now: Date, tr: boolean) =>
  list.map((at) => moment(at, now, tr)).map((text, i, all) => (text === all[i - 1] ? '' : text));

/** "1h ago" */
export function since(at: string | undefined, tr: boolean): string {
  const minutes = Math.round((Date.now() - Date.parse(at ?? '')) / 60_000);
  if (!Number.isFinite(minutes)) return '';
  const say = new Intl.RelativeTimeFormat(tr ? 'tr' : 'en', { style: 'narrow', numeric: 'auto' });
  if (minutes < 60) return say.format(-Math.max(minutes, 1), 'minute');
  return minutes < 48 * 60 ? say.format(-Math.round(minutes / 60), 'hour') : say.format(-Math.round(minutes / 1440), 'day');
}

/** How long something took: "6m 40s", without the seconds from an hour on. */
export function took(ms: number, tr: boolean): string {
  const seconds = Math.max(0, Math.round(ms / 1000));
  const [h, m, s] = tr ? [' sa', ' dk', ' sn'] : ['h', 'm', 's'];
  if (seconds < 60) return seconds + s;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return seconds % 60 ? `${minutes}${m} ${seconds % 60}${s}` : minutes + m;
  return minutes % 60 ? `${Math.floor(minutes / 60)}${h} ${minutes % 60}${m}` : Math.floor(minutes / 60) + h;
}

/** Now, looked at again every so often. */
export function useNow(every: number, active = true): Date {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    if (!active) return;
    setNow(new Date());
    const timer = window.setInterval(() => setNow(new Date()), every);
    return () => window.clearInterval(timer);
  }, [active, every]);
  return now;
}

export function useWidth(ref: React.RefObject<HTMLElement | null>): number {
  const [width, setWidth] = useState(0);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => setWidth(el.clientWidth);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [ref]);
  return width;
}

export type ColorsFor = (keys: string[]) => Map<string, string>;
/** Keeps every branch in the colour it first had, in each of the lists, also when the ones before it go. */
export function useColors(): ColorsFor {
  const given = useRef(new Map<string, string>());
  return useRef<ColorsFor>((keys) => {
    const taken = new Set<string>();
    const colors = new Map<string, string>();
    for (const key of keys) {
      const color = given.current.get(key);
      if (color && !taken.has(color)) taken.add(color), colors.set(key, color);
    }
    for (const key of keys) {
      if (colors.has(key)) continue;
      const color = LANE_COLORS.find((candidate) => !taken.has(candidate)) ?? LANE_COLORS[0];
      taken.add(color);
      colors.set(key, color);
      if (!given.current.has(key)) given.current.set(key, color);
    }
    return colors;
  }).current;
}

/** What each pull request's line goes by: its branch, or its number where the base or another one has that name. */
export function pullKeys(pulls: RepositoryPull[], base: string): string[] {
  const keys: string[] = [];
  for (const { branch, number } of pulls) keys.push(branch !== base && !keys.includes(branch) ? branch : '#' + number);
  return keys;
}

/** Escape folds the open card; the page closes with the next one. */
export function useFoldKey(open: boolean, fold: () => void) {
  const latest = useRef(fold);
  latest.current = fold;
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || document.querySelector('[data-row-menu], [data-asking], [role="dialog"]')) return;
      e.preventDefault();
      e.stopPropagation();
      latest.current();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [open]);
}

/** Scrolls the page just far enough for all between `top` and `foot` (from the top of `host`) to be seen, its top first. */
export function scrollToSee(host: HTMLElement | null, top: number, foot: number, still: boolean | null) {
  const scroller = host?.closest<HTMLElement>('.overflow-y-auto');
  if (!host || !scroller) return;
  const seen = scroller.getBoundingClientRect().top - host.getBoundingClientRect().top;
  const by = Math.min(Math.max(foot - (seen + scroller.clientHeight), 0), Math.max(top - 12 - seen, 0)) || Math.min(top - 12 - seen, 0);
  if (by) scroller.scrollBy({ top: by, behavior: still ? 'auto' : 'smooth' });
}

/** As tall as what is in it, and gliding there when that changes. */
export function Unfold({ open, onHeight, children }: { open: boolean; onHeight?: (height: number) => void; children: React.ReactNode }) {
  const inner = useRef<HTMLDivElement>(null);
  const [height, setHeight] = useState<number>();
  const [kept, setKept] = useState(open);
  const still = useReducedMotion();
  if (open && !kept) setKept(true);
  useLayoutEffect(() => {
    const el = inner.current;
    if (!el) return;
    const measure = () => setHeight(el.offsetHeight);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [kept]);
  useEffect(() => { onHeight?.(open ? height ?? 0 : 0); }, [height, onHeight, open]);
  return (
    <motion.div
      className="overflow-hidden"
      initial={false}
      animate={{ height: open ? height ?? 0 : 0 }}
      transition={still ? { duration: 0 } : open ? UNFOLD : { type: 'spring', duration: 0.38, bounce: 0 }}
      onAnimationComplete={() => { if (!open) setKept(false); }}
    >
      {kept && <div ref={inner} className={`transition-opacity duration-150 ${open ? '' : 'opacity-0'}`}>{children}</div>}
    </motion.div>
  );
}

export const Fact: React.FC<{ label: string; icon: React.ReactNode; title?: string; children: React.ReactNode }> = ({ label, icon, title, children }) => (
  <div className="flex h-7 min-w-0 items-center">
    <dt className="w-[86px] flex-shrink-0 text-zinc-500">{label}</dt>
    <dd className="flex min-w-0 items-center gap-2 tabular-nums text-zinc-100 [&>svg]:size-[15px] [&>svg]:flex-shrink-0" title={title}>{icon}<span className="min-w-0 truncate">{children}</span></dd>
  </div>
);

/** How a description starts, and all of it when asked for. */
export function Description({ body, summary, tr }: { body: string; summary: string; tr: boolean }) {
  const [whole, setWhole] = useState(false);
  return (
    <>
      {whole
        ? <div className="max-h-52 select-text overflow-y-auto overscroll-contain pr-2"><Markdown>{body}</Markdown></div>
        : <p className="line-clamp-3 select-text leading-[20px] text-zinc-300">{summary || (tr ? 'Açıklamada düz yazı yok.' : 'The description has no plain text.')}</p>}
      {(body.length > summary.length + 40 || summary.length > 260) && (
        <button type="button" onClick={() => setWhole(!whole)} className="mt-1 text-[12px] text-zinc-500 outline-none hover:text-zinc-200 focus-visible:underline">
          {whole ? (tr ? 'Kısalt' : 'Show less') : (tr ? 'Tümünü oku' : 'Read all')}
        </button>
      )}
    </>
  );
}

const bones = 'animate-pulse motion-reduce:animate-none [&_span]:block [&_span]:rounded-full [&_span]:bg-fg/[0.08]';
/** Stands in for a card's contents while they are fetched. */
export const CardWaiting: React.FC<{ label: string }> = ({ label }) => (
  <div role="status" aria-label={label} className={`${bones} space-y-3 pb-5 [&>span]:h-2.5`}>
    <span className="w-[82%]" /><span className="w-[58%]" /><span className="!mt-7 w-[44%]" /><span className="w-[52%]" /><span className="!mt-7 w-[70%]" /><span className="w-[64%]" />
  </div>
);
/** Stands in for the rows of a list. */
export const RowsWaiting: React.FC<{ label: string }> = ({ label }) => (
  <div role="status" aria-label={label} className={`${bones} pt-[52px]`}>
    {[62, 48, 70, 40].map((width, i) => (
      <div key={width} className="flex items-center gap-3" style={{ height: CARD_ROW, paddingLeft: TRUNK + 60, opacity: 1 - i * 0.22 }}>
        <span className="flex-shrink-0" style={{ width: FACE, height: FACE }} />
        <div className="flex-1 space-y-2.5"><span className="h-2.5" style={{ width: width + '%' }} /><span className="h-2" style={{ width: width * 0.6 + '%' }} /></div>
      </div>
    ))}
  </div>
);

/** What a list has when it has nothing: a stop on the line, and why. */
export const RailEmpty: React.FC<{ title: string; hint?: string; children?: React.ReactNode }> = ({ title, hint, children }) => (
  <div className="git-enter relative flex items-center" style={{ minHeight: CARD_ROW, paddingLeft: TRUNK + 60 }}>
    <span className="absolute h-[34px] w-0.5 -translate-x-1/2 bg-gradient-to-b from-fg/40 to-transparent" style={{ left: TRUNK, top: -2 }} aria-hidden />
    <div className="min-w-0 flex-1">
      <p className="text-zinc-300">{title}</p>
      {hint && <p className="mt-0.5 text-[12px] text-zinc-500">{hint}</p>}
    </div>
    {children}
  </div>
);

/** A label in its owner's colour: a dot beside the name, as that colour can be any. */
export const LabelChip: React.FC<{ label: IssueLabel }> = ({ label }) => (
  <span title={label.name} className="inline-flex h-[22px] min-w-0 max-w-[150px] items-center gap-1.5 rounded-full border border-fg/[0.1] px-2 text-[12px] leading-none text-zinc-300">
    <span className="size-2 flex-shrink-0 rounded-full bg-fg/30 ring-1 ring-fg/20" style={{ background: label.color }} aria-hidden />
    <span className="truncate">{label.name}</span>
  </span>
);

/** The first labels, and how many more there are. */
export const Labels: React.FC<{ labels: IssueLabel[]; most: number }> = ({ labels, most }) => (
  <>
    {labels.slice(0, most).map((label) => <LabelChip key={label.name} label={label} />)}
    {labels.length > most && <span className="text-[12px] tabular-nums text-zinc-500" title={labels.slice(most).map((label) => label.name).join(', ')}>+{labels.length - most}</span>}
  </>
);

/** How a run, a job or a step went, whichever of GitHub's many words it used. */
export type RunState = 'passed' | 'failed' | 'running' | 'waiting' | 'stopped';
export function runState(status: string, conclusion: string | null): RunState {
  if (conclusion === 'success') return 'passed';
  if (workflowFailed(conclusion) || conclusion === 'action_required') return 'failed';
  if (conclusion) return 'stopped';
  return status === 'in_progress' ? 'running' : 'waiting';
}
export const RUN_COLORS: Record<RunState, string> = {
  passed: '#2fae86', failed: '#e0484a', running: '#cc8a28',
  waiting: 'color-mix(in srgb, var(--fg-overlay) 30%, transparent)', stopped: 'color-mix(in srgb, var(--fg-overlay) 38%, transparent)',
};

/**
 * How long a full bar stands for. One run that took far longer than the rest would flatten them all, so
 * past two and a half times the usual it is cut; `cutBar` shows that on the bar.
 */
export function barScale(times: number[]): number {
  const sorted = times.filter((time) => time > 0).sort((a, b) => a - b);
  if (!sorted.length) return 1;
  return Math.min(sorted[sorted.length - 1], sorted[Math.floor((sorted.length - 1) / 2)] * 2.5);
}
/** A slit near the end of a bar that is longer than it could be drawn. */
export const cutBar = (to: 'top' | 'left'): React.CSSProperties => ({ maskImage: `linear-gradient(to ${to}, #000 calc(100% - 9px), transparent calc(100% - 9px), transparent calc(100% - 6px), #000 calc(100% - 6px))` });

export interface Lane {
  key: string;
  /** None for the main line. */
  color?: string;
  x: number;
  /** The rows it runs between; from the top and to the end where they are left out. */
  first?: number;
  last?: number;
}
const MAIN_LINE = 'color-mix(in srgb, var(--fg-overlay) 60%, var(--popover))';
export const lineColor = (color?: string) => color ?? MAIN_LINE;

/** The lines that pass a row; they grow with it. Their edges cover what runs across behind them. */
export const Rails: React.FC<{ lanes: Lane[]; row: number }> = ({ lanes, row }) => (
  <>
    {lanes.map(({ key, color, x, first = -1, last = Infinity }) => row >= first && row <= last && first !== last && (
      <span
        key={key}
        aria-hidden
        className="absolute w-2 -translate-x-1/2 border-x-[3px] border-popover bg-clip-padding"
        style={{ left: x, backgroundColor: lineColor(color), top: row === first ? CARD_ROW / 2 : 0, ...(row === last ? { height: CARD_ROW / 2 } : { bottom: 0 }) }}
      />
    ))}
  </>
);

/**
 * A row that hangs off a line and unfolds into a card. The face, the title and the button stay where
 * they are; `note` gives way to `openNote`, and `children` come out under them.
 */
export function RailCard({ id, x, left, color, stop, time, row, lanes, open, aside, face, title, note, openNote, side, urgent, tr, onToggle, onNear, children }: {
  id: string;
  /** Where its stop is, and where its face stands. */
  x: number;
  left: number;
  /** The colour of its line; none on the main one. */
  color?: string;
  /** The colour of its stop, where that says something of its own. */
  stop?: string;
  time: string;
  row: number;
  lanes: Lane[];
  open: boolean;
  /** Another one is open. */
  aside: boolean;
  face: React.ReactNode;
  title: string;
  note: React.ReactNode;
  openNote: React.ReactNode;
  side?: React.ReactNode;
  /** Something is wrong here, so its button always shows. */
  urgent?: boolean;
  tr: boolean;
  onToggle: () => void;
  onNear?: () => void;
  children: React.ReactNode;
}) {
  const host = useRef<HTMLLIElement>(null);
  const [height, setHeight] = useState(0);
  const still = useReducedMotion();
  useEffect(() => {
    if (open && height) scrollToSee(host.current, 0, CARD_ROW + height + 16, still);
  }, [height, open, still]);
  const width = left - CARD_EDGE - x - 8;
  const line = lineColor(color);
  const across = `M0 4 H${width}`;
  return (
    <li ref={host} className="git-enter relative" style={{ paddingLeft: left - CARD_EDGE, animationDelay: `${60 + Math.min(row, 10) * 30}ms`, ...laneStyle(color ?? '#5b8def') }}>
      <svg width={width} height={8} className="pointer-events-none absolute" style={{ left: x + 8, top: CARD_ROW / 2 - 4 }} fill="none" stroke={line} aria-hidden>
        <path d={across} strokeWidth={open ? 2.25 : 1.5} strokeOpacity={open ? 0.95 : aside ? 0.15 : 0.4} className="git-line" />
        {open && <path d={across} pathLength={1} strokeWidth={4} strokeLinecap="round" className="git-pulse" />}
      </svg>
      <Rails lanes={lanes} row={row} />
      <span className="absolute left-0 flex w-[58px] items-center justify-end text-right text-[12px] tabular-nums text-zinc-500" style={{ height: CARD_ROW }}>{time}</span>
      <span className="absolute size-[11px] -translate-x-1/2 -translate-y-1/2 rounded-full border-[2.25px] bg-popover shadow-[0_0_0_4px_var(--popover)]" style={{ left: x, top: CARD_ROW / 2, borderColor: stop ?? line }} aria-hidden />
      <article className={`group/card relative -mr-3 ${cardFrame(open)} ${aside ? 'opacity-45' : ''}`}>
        <span className="absolute size-[10px] -translate-x-1/2 -translate-y-1/2 rounded-full border-[1.75px] bg-popover transition-[border-color] duration-300" style={{ left: -0.5, top: CARD_ROW / 2 - 1, borderColor: open ? line : `color-mix(in srgb, ${line} 60%, var(--popover))` }} aria-hidden />
        <header onPointerEnter={onNear} onClick={onToggle} className="flex cursor-default items-center gap-3" style={{ height: CARD_ROW - 2, paddingLeft: CARD_EDGE - 1 }}>
          {face}
          <div className="min-w-0 flex-1">
            <h3 className="truncate text-[13px] font-medium text-zinc-100" title={title}>{title}</h3>
            {/* Both lines stand in one place, and one gives way to the other. */}
            <div className="mt-0.5 grid text-[12px] text-zinc-500 [&>div]:col-start-1 [&>div]:row-start-1 [&>div]:flex [&>div]:min-w-0 [&>div]:items-center [&>div]:gap-2 [&>div]:truncate [&>div]:transition-[opacity,transform] [&>div]:duration-300">
              <div className={open ? '-translate-y-1 opacity-0' : ''} aria-hidden={open}>{note}</div>
              <div className={open ? '' : 'translate-y-1 opacity-0'} aria-hidden={!open}>{openNote}</div>
            </div>
          </div>
          {side && <span className={`flex flex-shrink-0 items-center gap-2 transition-opacity duration-200 ${open ? 'pointer-events-none opacity-0' : ''}`}>{side}</span>}
          <ToolButton
            aria-expanded={open}
            aria-controls={id}
            onFocus={onNear}
            onClick={(e) => { e.stopPropagation(); onToggle(); }}
            style={laneStyle('#5b8def')}
            className={`min-w-[70px] transition-[color,background-color,border-color,opacity] duration-200 ${open ? '' : urgent ? tintedButton : 'opacity-0 focus-visible:opacity-100 group-hover/card:opacity-100'}`}
          >
            {open ? (tr ? 'Kapat' : 'Close') : (tr ? 'İncele' : 'Review')}
          </ToolButton>
        </header>
        <div id={id} style={{ paddingLeft: CARD_EDGE - 1 + FACE + 12 }}>
          <Unfold open={open} onHeight={setHeight}>
            {/* Room for focus rings, which the unfolding part would cut off. */}
            <div className="-ml-3 pl-3 pr-1">{children}</div>
          </Unfold>
        </div>
      </article>
    </li>
  );
}

/** A click beside the open card folds it. */
export const outsideCard = (e: React.MouseEvent) => !(e.target as Element).closest('article, button, a, input');

export const Added = ({ n }: { n: number }) => <span className="text-emerald-400 light:text-emerald-700">+{n}</span>;
export const Removed = ({ n }: { n: number }) => <span className="text-red-400 light:text-red-600">−{n}</span>;

const BAR = 88;
/** Added and removed lines as two strokes; the longest stands for the one with the most changes. */
export function ChangeBar({ add, del, most, delay = 0, width = BAR }: { add: number; del: number; most: number; delay?: number; width?: number }) {
  const total = add + del;
  const length = total ? Math.max(10, width * Math.sqrt(total / Math.max(most, 1))) : 0;
  const red = del ? (add ? Math.min(Math.max(5, (length * del) / total), length - 5) : length) : 0;
  const stroke = 'block h-[5px] origin-left rounded-full';
  return (
    <span className="flex flex-shrink-0 items-center gap-[3px]" style={{ width: width + 3 }} aria-hidden>
      {add > 0 && <motion.span className={`${stroke} bg-[#45a86c]`} style={{ width: length - red }} initial={{ scaleX: 0 }} animate={{ scaleX: 1 }} transition={{ type: 'spring', duration: 0.6, bounce: 0.1, delay }} />}
      {del > 0 && <motion.span className={`${stroke} bg-[#dc6240]`} style={{ width: red }} initial={{ scaleX: 0 }} animate={{ scaleX: 1 }} transition={{ type: 'spring', duration: 0.4, bounce: 0.1, delay: delay + 0.18 }} />}
    </span>
  );
}

const MOST_FILES = 4;
/** The files that changed most, each opening its own changes; the rest are counted. */
export function FileChanges({ files, total, tr, onRead }: { files: Array<{ file: string; additions: number; deletions: number }>; total: number; tr: boolean; onRead: (file?: string) => void }) {
  // One file more than there is room for is shown rather than counted.
  const shown = files.length <= MOST_FILES + 1 ? files : files.slice(0, MOST_FILES);
  const most = files[0] ? files[0].additions + files[0].deletions : 0;
  const rest = total - shown.length;
  return (
    <ul className={`${CARD_RULE} py-1.5`} aria-label={tr ? 'Değişen dosyalar' : 'Changed files'}>
      {shown.map(({ file, additions, deletions }, i) => (
        <li key={file}>
          <button type="button" onClick={() => onRead(file)} title={file} className="-mx-2 flex h-[30px] w-[calc(100%+16px)] items-center gap-3 rounded-[8px] px-2 text-left text-zinc-100 outline-none transition-colors hover:bg-fg/[0.05] focus-visible:bg-fg/[0.05]">
            {/* From the right, so a long path loses its start and keeps the name. */}
            <span className="min-w-0 flex-1 truncate text-left" dir="rtl"><bdi>{file}</bdi></span>
            <ChangeBar add={additions} del={deletions} most={most} delay={0.14 + i * 0.06} />
            <span className="w-11 flex-shrink-0 text-right tabular-nums"><Added n={additions} /></span>
            <span className="w-10 flex-shrink-0 text-right tabular-nums"><Removed n={deletions} /></span>
          </button>
        </li>
      ))}
      {rest > 0 && (
        <li>
          <button type="button" onClick={() => onRead()} className="-mx-2 flex h-[30px] items-center gap-1 rounded-[8px] px-2 text-zinc-500 outline-none transition-colors hover:bg-fg/[0.05] hover:text-zinc-200 focus-visible:bg-fg/[0.05]">
            {shown.length ? (tr ? `${rest} dosya daha` : `${rest} more ${rest === 1 ? 'file' : 'files'}`) : (tr ? `${rest} dosya` : `${rest} ${rest === 1 ? 'file' : 'files'}`)}<ChevronRight size={14} />
          </button>
        </li>
      )}
      {!shown.length && rest <= 0 && <li className="flex h-[30px] items-center text-zinc-500">{tr ? 'Dosya değiştirmiyor' : 'Changes no files'}</li>}
    </ul>
  );
}

/**
 * A card's last line, where a question takes the place of the buttons. Escape takes the question back
 * first; the card (which looks for `data-asking`) and then the page come after it.
 */
export function StepLine({ step, asking, locked, onBack, children }: { step: string; asking: boolean; /** Under way or done, so there is no going back. */ locked: boolean; onBack: () => void; children: React.ReactNode }) {
  const latest = useRef({ locked, onBack });
  latest.current = { locked, onBack };
  useEffect(() => {
    if (!asking) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      e.stopPropagation();
      if (!latest.current.locked) latest.current.onBack();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [asking]);
  return (
    <div className="relative" data-asking={asking ? '' : undefined}>
      <AnimatePresence mode="popLayout" initial={false}>
        <motion.div
          key={step}
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -6, transition: { duration: 0.1 } }}
          transition={{ type: 'spring', duration: 0.35, bounce: 0.1 }}
          className="flex w-full min-w-0 items-end gap-2"
        >
          {children}
        </motion.div>
      </AnimatePresence>
    </div>
  );
}

/** That it went well, where the buttons were. */
export const DoneNote: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <span role="status" className="flex h-8 items-center gap-2.5 text-zinc-100">
    <motion.span initial={{ scale: 0 }} animate={{ scale: 1 }} transition={{ type: 'spring', duration: 0.5, bounce: 0.45 }} className="flex size-5 items-center justify-center rounded-full bg-[#45a86c] text-white">
      <Check size={13} strokeWidth={3} />
    </motion.span>
    {children}
  </span>
);
