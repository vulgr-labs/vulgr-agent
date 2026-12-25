import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion, type Transition } from 'motion/react';
import { ArrowDown, ArrowUp, CloudOff, ExternalLink, GitMerge, Plus } from 'lucide-react';
import type { ActivityCommit, PullChecks, RepositoryActivity, RepositoryPull } from '../../../src/types/subchat.js';
import { BranchChip, LANE_COLORS, Person, laneStyle } from './GitParts.js';
import { PullRequestCard, PULL_ROW as PULL, type PullState } from './PullRequestCard.js';
import { ToolButton } from './ToolParts.js';

/*
 * The project's branches as lines. Above "now" are the pull requests, each a stop still ahead on the
 * base branch, with a dashed line down to the branch it brings in. Below is what happened, newest
 * first, every commit on its branch's line. The rows have fixed heights, so the lines behind them can
 * be worked out without measuring. A pull request that is opened lies over the rows, which fade behind it.
 */

/** Where the base branch stands, and how far apart the others beside it. */
const TRUNK = 84;
const STEP = 26;
const HEAD = 52;
const NOW = 44;
const ROW = 54;
const BEND = 10;
/** Room kept free around a face or a dot on a line. */
const GAP = 16;
const MOST_ROWS = 40;
/** How much is left of what isn't being looked at. */
const DIM = 0.28;
const GLIDE: Transition = { type: 'spring', duration: 0.55, bounce: 0.1 };

interface Lane {
  key: string;
  /** The branch it follows; none for one this computer doesn't have. */
  branch?: string;
  color: string;
  x: number;
  pull?: number;
}

const clock = (date: Date, tr: boolean) => date.toLocaleTimeString(tr ? 'tr' : 'en', { hour: '2-digit', minute: '2-digit', hour12: false });
/** The time today, the day before that, and the month in another year. */
function moment(at: string | undefined, now: Date, tr: boolean): string {
  const date = new Date(at ?? '');
  if (Number.isNaN(date.getTime())) return '';
  if (date.toDateString() === now.toDateString()) return clock(date, tr);
  const sameYear = date.getFullYear() === now.getFullYear();
  return date.toLocaleDateString(tr ? 'tr' : 'en', sameYear ? { day: 'numeric', month: 'short' } : { month: 'short', year: 'numeric' });
}

/** Keeps every line in the colour it first had, also when the ones before it go. */
function useColors() {
  const given = useRef(new Map<string, string>());
  return (keys: string[]) => {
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
      given.current.set(key, color);
    }
    return colors;
  };
}

function useWidth(ref: React.RefObject<HTMLElement | null>): number {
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

/** How a commit stands: merged, pushed, only here, and so on. */
function CommitState({ commit, tr }: { commit: ActivityCommit; tr: boolean }) {
  const [icon, text] =
    commit.kind === 'start' ? [<Plus size={14} key="i" />, tr ? 'Açıldı' : 'Started']
      : commit.kind === 'sync' ? [<ArrowDown size={14} key="i" />, tr ? 'Güncellendi' : 'Pulled']
        : commit.kind === 'merge' ? [<GitMerge size={14} key="i" />, (tr ? 'Birleşti' : 'Merged') + (commit.pull ? ` #${commit.pull}` : '')]
          : commit.pushed === true ? [<ArrowUp size={14} key="i" />, tr ? 'Gönderildi' : 'Pushed']
            : commit.pushed === false ? [<CloudOff size={14} key="i" />, tr ? 'Gönderilmedi' : 'Not pushed'] : [null, ''];
  if (!icon) return null;
  return (
    <span className="flex w-[104px] flex-shrink-0 items-center gap-2 text-[12px] text-zinc-500">
      {icon}{text}
    </span>
  );
}

export function PullRequestTimeline({ activity, pulls, problem, checks, repository, open, states, sentBack, tr, canDelegate, onOpenPull, onNear, onRetry, onMerge, onMerged, onSendBack, onRead, onFix, onOpen, onCreate }: {
  activity: RepositoryActivity;
  pulls: RepositoryPull[];
  /** Why the pull requests can't be shown. */
  problem?: string;
  checks: Record<string, PullChecks>;
  /** owner/name on GitHub, when there is one. */
  repository?: string;
  /** The pull request whose card is open. */
  open: number | null;
  /** What has been read of each pull request so far. */
  states: Record<number, PullState>;
  sentBack: (pull: RepositoryPull) => boolean;
  tr: boolean;
  canDelegate: boolean;
  onOpenPull: (pull: RepositoryPull | null) => void;
  onNear: (pull: RepositoryPull) => void;
  onRetry: (pull: RepositoryPull) => void;
  onMerge: (pull: RepositoryPull) => Promise<void>;
  onMerged: (pull: RepositoryPull) => void;
  onSendBack: (pull: RepositoryPull, note: string) => Promise<void>;
  onRead: (pull: RepositoryPull, file?: string) => void;
  onFix: (pull: RepositoryPull) => void;
  onOpen: (url: string) => void;
  /** Opens a pull request for the branch that is checked out; absent when there is nothing to open one for. */
  onCreate?: () => void;
}) {
  const host = useRef<HTMLDivElement>(null);
  const width = useWidth(host);
  const still = useReducedMotion();
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 20_000);
    return () => window.clearInterval(timer);
  }, []);

  const base = activity.base ?? 'main';
  const colorsFor = useColors();

  const { lanes, rows } = useMemo(() => {
    const known = new Set(activity.branches.map((branch) => branch.name));
    const list: Array<Omit<Lane, 'color' | 'x'>> = [];
    // A pull request from someone's fork can come from a branch called like the base.
    for (const pull of pulls) {
      const branch = pull.branch !== base && known.has(pull.branch) && !list.some((lane) => lane.branch === pull.branch) ? pull.branch : undefined;
      list.push({ key: branch ?? '#' + pull.number, pull: pull.number, branch });
    }
    for (const { name } of activity.branches) if (name !== base && !list.some((lane) => lane.branch === name)) list.push({ key: name, branch: name });
    const lanes: Lane[] = list.slice(0, LANE_COLORS.length).map((lane, i) => ({ ...lane, color: '', x: TRUNK + STEP * (i + 1) }));
    const colors = colorsFor(lanes.map((lane) => lane.key));
    for (const lane of lanes) lane.color = colors.get(lane.key)!;
    const shown = new Set([base, ...lanes.flatMap((lane) => lane.branch ?? [])]);
    return { lanes, rows: activity.commits.filter((commit) => shown.has(commit.branch)).slice(0, MOST_ROWS) };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- colorsFor only reads what it gave out before
  }, [activity, base, pulls]);

  // The one that is open, or was last: it stays above the rows until it has folded.
  const [raised, setRaised] = useState(open);
  if (open !== null && raised !== open) setRaised(open);
  /** Merged a moment ago; its line runs into the base branch before it goes. */
  const [landed, setLanded] = useState<number | null>(null);
  // Everything comes in one after the other when the window opens, and at once later on.
  const [entering, setEntering] = useState(true);
  const drawn = width > 0;
  useEffect(() => {
    if (!drawn) return;
    const timer = window.setTimeout(() => setEntering(false), 1200);
    return () => window.clearTimeout(timer);
  }, [drawn]);

  const textX = TRUNK + STEP * Math.max(lanes.length, 2) + 40;
  const pullRows = Math.max(pulls.length, 1);
  const pullY = (i: number) => HEAD + i * PULL + PULL / 2;
  const nowY = HEAD + pullRows * PULL + NOW / 2;
  const rowsTop = HEAD + pullRows * PULL + NOW;
  const rowY = (i: number) => rowsTop + i * ROW + ROW / 2;
  const height = rowsTop + rows.length * ROW + 12;
  const laneOf = new Map(lanes.flatMap((lane) => (lane.branch ? [[lane.branch, lane] as const] : [])));
  const colorOf = (pull: RepositoryPull, i: number) => lanes.find((lane) => lane.pull === pull.number)?.color ?? LANE_COLORS[i % LANE_COLORS.length];
  const openAt = pulls.findIndex((pull) => pull.number === open);
  const looking = openAt >= 0;

  // The whole card is brought into view as it unfolds; a mark at its foot makes the room to scroll to.
  const [foot, setFoot] = useState(0);
  const cardTop = looking ? HEAD + openAt * PULL : 0;
  const cardFoot = looking && foot ? cardTop + PULL + foot + 24 : 0;
  useEffect(() => {
    const scroller = host.current?.closest<HTMLElement>('.overflow-y-auto');
    if (!scroller || !cardFoot) return;
    const top = scroller.getBoundingClientRect().top - host.current!.getBoundingClientRect().top;
    const by = Math.min(Math.max(cardFoot - (top + scroller.clientHeight), 0), Math.max(cardTop - 12 - top, 0)) || Math.min(cardTop - 12 - top, 0);
    if (by) scroller.scrollBy({ top: by, behavior: still ? 'auto' : 'smooth' });
  }, [cardFoot, cardTop, still]);

  // Escape folds the card first; the window closes with the next one.
  useEffect(() => {
    if (!looking) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || landed !== null || document.querySelector('[data-row-menu], [data-asking]')) return;
      e.preventDefault();
      e.stopPropagation();
      onOpenPull(null);
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [landed, looking, onOpenPull]);

  const running = (pull: RepositoryPull) => {
    const state = pull.sha ? checks[pull.sha] : undefined;
    return !!state && state.done < state.total;
  };

  const lines = lanes.map((lane) => {
    const { x } = lane;
    const at = rows.flatMap((commit, i) => (lane.branch && commit.branch === lane.branch ? [i] : []));
    const first = at.length ? rowY(at[0]) : height;
    const pullAt = lane.pull === undefined ? -1 : pulls.findIndex((pull) => pull.number === lane.pull);
    let ahead = '';
    if (pullAt >= 0) {
      const from = pullY(pullAt);
      const turn = from + PULL / 2;
      ahead = `M${TRUNK} ${from + 9} V${turn - BEND} Q${TRUNK} ${turn} ${TRUNK + BEND} ${turn} H${x - BEND} Q${x} ${turn} ${x} ${turn + BEND} V${at.length ? first - GAP : height}`;
    }
    let past = '';
    if (at.length) {
      const last = at[at.length - 1];
      const listed = activity.commits.filter((commit) => commit.branch === lane.branch).length;
      const leaves = activity.branches.find((branch) => branch.name === lane.branch)?.whole && at.length === listed;
      const turn = rowY(last) + ROW / 2;
      past = `M${x} ${pullAt >= 0 ? first : nowY} V${leaves ? `${turn - BEND} Q${x} ${turn} ${x - BEND} ${turn} H${TRUNK + BEND} Q${TRUNK} ${turn} ${TRUNK} ${turn + BEND}` : height}`;
    }
    return { lane, ahead, past, flows: pullAt >= 0 && running(pulls[pullAt]) };
  });

  /** The time beside each row, left out while it stays the same. */
  const times = (list: Array<string | undefined>) => list.map((at) => moment(at, now, tr)).map((text, i, all) => (text === all[i - 1] ? '' : text));
  const pullTimes = times(pulls.map((pull) => pull.createdAt ?? pull.updatedAt));
  const rowTimes = times(rows.map((commit) => commit.at));
  const stamp = (text: string) => <span className="absolute left-0 w-[58px] text-right text-[12px] tabular-nums text-zinc-500">{text}</span>;
  const dim = (aside: boolean) => (looking && aside ? DIM : 1);
  const enter = (i: number): React.CSSProperties => ({ animationDelay: entering ? `${120 + Math.min(i, 12) * 32}ms` : '0ms' });

  return (
    // A click beside the card folds it.
    <div ref={host} className="relative" style={{ height }} onClick={(e) => { if (looking && landed === null && !(e.target as Element).closest('article, button, a')) onOpenPull(null); }}>
      {drawn && (
        <>
          <svg width={width} height={height} className="git-lanes pointer-events-none absolute inset-0" fill="none" strokeWidth={2} aria-hidden>
            <defs>
              <linearGradient id="git-now" gradientUnits="userSpaceOnUse" x1={TRUNK} x2={width} y1="0" y2="0">
                <stop offset="0" stopColor={LANE_COLORS[0]} stopOpacity="0.8" />
                <stop offset="1" stopColor={LANE_COLORS[0]} stopOpacity="0" />
              </linearGradient>
            </defs>
            <g className="git-line" style={{ opacity: dim(true), transform: `translateY(${nowY}px)` }}>
              <path d={`M${TRUNK - 14} 0 H${width}`} stroke="url(#git-now)" strokeWidth={1.5} />
              <circle cx={TRUNK - 16} cy={0} r={3} fill={LANE_COLORS[0]} />
            </g>
            <g className="git-line" style={{ opacity: dim(true) }}>
              <path d={`M${TRUNK} ${HEAD - 12} V${nowY}`} className="git-line stroke-fg/20" strokeDasharray="5 6" />
              <path d={`M${TRUNK} ${nowY} V${height}`} className="git-line stroke-fg/70" />
            </g>
            <AnimatePresence>
              {pulls.map((pull, i) => {
                const active = pull.number === open;
                const across = `M${TRUNK + 11} ${pullY(i)} H${textX - (looking && !active ? 34 : 20)}`;
                return (
                  <motion.g key={pull.number} stroke={colorOf(pull, i)} initial={{ opacity: 0 }} animate={{ opacity: dim(!active) }} exit={{ opacity: 0 }} transition={{ duration: 0.3 }}>
                    <path d={across} strokeOpacity={active ? 0.95 : 0.4} strokeWidth={active ? 2.25 : 1.5} className="git-line" />
                    {active && landed !== pull.number && <path key="out" d={across} pathLength={1} strokeWidth={4} strokeLinecap="round" className="git-pulse" />}
                    {landed === pull.number && <path key="home" d={across} pathLength={1} strokeWidth={4} strokeLinecap="round" className="git-pulse git-pulse-home" />}
                  </motion.g>
                );
              })}
            </AnimatePresence>
            <AnimatePresence>
              {lines.map(({ lane, ahead, past, flows }) => (
                <motion.g key={lane.key} stroke={lane.color} initial={{ opacity: 0 }} animate={{ opacity: dim(lane.pull === undefined || lane.pull !== open) }} exit={{ opacity: 0 }} transition={{ duration: 0.3 }}>
                  {/* First in the window's own colour and wider, so a line passes over the ones it crosses. */}
                  {ahead && <path d={ahead} stroke="var(--popover)" strokeWidth={8} className="git-line" />}
                  {ahead && <path d={ahead} strokeDasharray="5 6" className={`git-line ${flows ? 'git-lane-flows' : ''}`} />}
                  {past && <path d={past} stroke="var(--popover)" strokeWidth={8} className="git-line" />}
                  {past && <path d={past} className="git-line" />}
                  {past && lane.pull === undefined && <circle cx={lane.x} cy={nowY} r={4.5} fill={lane.color} stroke="var(--popover)" strokeWidth={3} paintOrder="stroke" className="git-line" />}
                </motion.g>
              ))}
            </AnimatePresence>
            <AnimatePresence>
              {pulls.map((pull, i) => (
                <motion.g key={pull.number} stroke={colorOf(pull, i)} fill="var(--popover)" initial={{ opacity: 0 }} animate={{ opacity: dim(pull.number !== open) }} exit={{ opacity: 0 }} transition={{ duration: 0.3 }}>
                  <circle cx={TRUNK} cy={pullY(i)} r={9} stroke="none" className="git-line" />
                  {landed === pull.number && <circle cx={TRUNK} cy={pullY(i)} r={5.5} fill="none" className="git-ripple" />}
                  <circle cx={TRUNK} cy={pullY(i)} r={5.5} strokeWidth={2.25} fill={landed === pull.number ? colorOf(pull, i) : undefined} className="git-line" />
                </motion.g>
              ))}
            </AnimatePresence>
          </svg>

          <div className="git-line absolute inset-x-0 top-0 flex items-center" style={{ height: HEAD - 12, paddingLeft: textX }}>
            <span className="absolute -translate-x-1/2" style={{ left: TRUNK }}>
              <BranchChip name={base} icon className="!max-w-[132px] border border-fg/[0.1] bg-[color-mix(in_srgb,var(--fg-overlay)_6%,var(--popover))]" />
            </span>
            <span className="flex min-w-0 flex-1 items-center gap-2 text-zinc-100">
              <span className="truncate">{tr ? 'Pull request’ler' : 'Pull requests'}</span>
              {!!pulls.length && (
                <span className="relative flex h-5 min-w-5 items-center justify-center overflow-hidden rounded-full px-1.5 text-[12px] tabular-nums bg-[color-mix(in_srgb,var(--lane)_16%,transparent)] text-[color-mix(in_srgb,var(--lane)_70%,var(--fg-overlay))]" style={laneStyle(LANE_COLORS[0])}>
                  <AnimatePresence mode="popLayout" initial={false}>
                    <motion.span key={pulls.length} initial={{ y: 14, opacity: 0 }} animate={{ y: 0, opacity: 1 }} exit={{ y: -14, opacity: 0 }} transition={GLIDE}>{pulls.length}</motion.span>
                  </AnimatePresence>
                </span>
              )}
            </span>
            {onCreate && <ToolButton onClick={onCreate}><Plus />{tr ? 'Pull request aç' : 'New pull request'}</ToolButton>}
          </div>

          {!pulls.length && (
            <div className="git-enter absolute inset-x-0 flex flex-col justify-center" style={{ top: HEAD, height: PULL, paddingLeft: textX }}>
              <p className="truncate text-zinc-300" title={problem}>{problem || (tr ? 'Açık pull request yok' : 'No open pull requests')}</p>
              {!problem && (
                <p className="mt-0.5 truncate text-[12px] text-zinc-500">
                  {onCreate
                    ? tr ? `${activity.current} dalındaki işin hazırsa buradan aç` : `Open one when your work on ${activity.current} is ready`
                    : tr ? 'Kendi dalında çalışırken buradan açabilirsin' : 'Open one from here while you work on a branch of your own'}
                </p>
              )}
            </div>
          )}
          <ul aria-label={tr ? 'Açık pull request’ler' : 'Open pull requests'}>
            <AnimatePresence>
              {pulls.map((pull, i) => {
                const active = pull.number === open;
                const y = i * PULL;
                return (
                  <motion.li
                    key={pull.number}
                    className="absolute inset-x-0"
                    style={{ top: HEAD, height: PULL, zIndex: active ? 20 : raised === pull.number ? 10 : 1 }}
                    initial={{ opacity: 0, y: still ? y : y + 14 }}
                    animate={{ opacity: looking && !active ? 0.4 : 1, y }}
                    exit={{ opacity: 0, x: -36, scale: 0.96, transition: { duration: 0.32, ease: [0.4, 0, 0.6, 1] } }}
                    transition={still ? { duration: 0 } : { ...GLIDE, delay: entering && !looking ? 0.08 + Math.min(i, 8) * 0.07 : 0 }}
                  >
                    <span className="absolute inset-y-0 left-0 flex items-center">{stamp(pullTimes[i])}</span>
                    <PullRequestCard
                      pull={pull} base={pull.base ?? base} color={colorOf(pull, i)} left={textX} open={active} aside={looking && !active} sentBack={sentBack(pull)}
                      checks={pull.sha ? checks[pull.sha] : undefined} state={states[pull.number]} tr={tr} canDelegate={canDelegate}
                      onToggle={() => { if (landed === null) onOpenPull(active ? null : pull); }}
                      onNear={() => onNear(pull)}
                      onRetry={() => onRetry(pull)}
                      onHeight={active ? setFoot : ignore}
                      onMerge={async () => { await onMerge(pull); setLanded(pull.number); }}
                      onMerged={() => { setLanded(null); onMerged(pull); }}
                      onSendBack={(note) => onSendBack(pull, note)}
                      onRead={(file) => onRead(pull, file)}
                      onFix={() => onFix(pull)}
                      onOpen={onOpen}
                    />
                  </motion.li>
                );
              })}
            </AnimatePresence>
          </ul>
          {cardFoot > 0 && <span className="pointer-events-none absolute left-0 h-px w-px" style={{ top: cardFoot }} aria-hidden />}

          <span className="git-line absolute left-0 top-0 flex w-[62px] justify-end" style={{ transform: `translateY(calc(${nowY}px - 50%))`, opacity: dim(true) }}>
            <span className="rounded-[7px] bg-[color-mix(in_srgb,var(--lane)_16%,transparent)] px-1.5 py-0.5 text-[12px] tabular-nums text-[color-mix(in_srgb,var(--lane)_70%,var(--fg-overlay))]" style={laneStyle(LANE_COLORS[0])}>
              {clock(now, tr)}
            </span>
          </span>

          <ul aria-label={tr ? 'Son olanlar' : 'Recent activity'}>
            {rows.map((commit, i) => {
              const lane = laneOf.get(commit.branch);
              const x = lane?.x ?? TRUNK;
              const quiet = commit.kind === 'start' || commit.kind === 'sync';
              const worktree = commit.kind === 'start' && activity.branches.find((branch) => branch.name === commit.branch)?.worktree;
              const title = commit.kind === 'start' ? (tr ? 'Yeni dal' : 'New branch')
                : commit.kind === 'sync' ? (tr ? `${base} ile güncellendi` : `Caught up with ${base}`) : commit.title;
              const url = repository && commit.pushed && commit.kind !== 'start' ? `https://github.com/${repository}/commit/${commit.sha}` : undefined;
              return (
                <li key={commit.sha + commit.branch} className="git-line absolute inset-x-0 top-0" style={{ transform: `translateY(${rowsTop + i * ROW}px)`, opacity: dim(true) }}>
                  <div className="git-enter git-line relative flex items-center gap-3" style={{ height: ROW, paddingLeft: textX, ...enter(i + pulls.length) }}>
                    {stamp(rowTimes[i])}
                    {quiet
                      ? <span className="git-line absolute h-[11px] w-[11px] -translate-x-1/2 rounded-full border-[2.25px] border-[color:var(--lane)] bg-popover shadow-[0_0_0_4px_var(--popover)]" style={{ left: x, ...laneStyle(lane?.color) }} aria-hidden />
                      : (
                        <span className="git-line absolute -translate-x-1/2 rounded-full bg-popover p-[2px] shadow-[0_0_0_2px_var(--ring-of),0_0_0_5px_var(--popover)]" style={{ left: x, '--ring-of': lane?.color ?? 'color-mix(in srgb, var(--fg-overlay) 70%, var(--popover))' } as React.CSSProperties}>
                          <Person name={commit.author} src={commit.avatar} size={20} />
                        </span>
                      )}
                    <div className="min-w-0 flex-1">
                      {url ? (
                        <button type="button" onClick={() => onOpen(url)} title={commit.title} className="group/commit flex max-w-full items-center gap-1.5 text-left text-zinc-100 outline-none hover:underline focus-visible:underline">
                          <span className="truncate">{title}</span>
                          <ExternalLink size={12} className="flex-shrink-0 text-zinc-500 opacity-0 group-hover/commit:opacity-100 group-focus-visible/commit:opacity-100" aria-hidden />
                        </button>
                      ) : <p className={`truncate ${quiet ? 'text-zinc-400' : 'text-zinc-100'}`} title={title}>{title}</p>}
                      <p className="mt-0.5 flex min-w-0 items-center gap-2 text-[12px] text-zinc-500">
                        {commit.author && <span className="max-w-[45%] flex-shrink-0 truncate">{commit.author}</span>}
                        <BranchChip name={commit.branch} color={lane?.color} />
                        {worktree && <span className="flex-shrink-0">worktree</span>}
                      </p>
                    </div>
                    <CommitState commit={commit} tr={tr} />
                  </div>
                </li>
              );
            })}
          </ul>
        </>
      )}
    </div>
  );
}

const ignore = () => {};
