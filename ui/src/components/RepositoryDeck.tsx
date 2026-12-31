import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { motion } from 'motion/react';
import { CircleDot, GitFork, GitPullRequest, Workflow } from 'lucide-react';
import type { PullChecks, RepositoryIssue, RepositoryPull, WorkflowRun } from '../../../src/types/subchat.js';
import { laneStyle, Person } from './GitParts.js';
import { barScale, cutBar, RUN_COLORS, runState, took, TRUNK, useWidth } from './RepositoryParts.js';
import { LinearMark, type Linear, linearGroups, StateRing } from './LinearTimeline.js';
import { runTime, stateWord } from './RunTimeline.js';
import type { Worktree } from './WorktreeTimeline.js';

/*
 * The parts of the Repository page as five live pictures of themselves: the pull requests leaving the
 * base branch, the worktrees running beside it, the last runs as bars, the issues on a line of time, the Linear work by state. The one
 * that is shown is joined by a line to the list under it.
 */

export type Section = 'pulls' | 'worktrees' | 'workflows' | 'issues' | 'linear';
export const SECTIONS: Section[] = ['pulls', 'worktrees', 'workflows', 'issues', 'linear'];
const ACCENT: Record<Section, string> = { pulls: '#5b8def', worktrees: '#c97f22', workflows: '#b660cf', issues: '#3fa37a', linear: '#7467ee' };
const ICON: Record<Section, React.ReactNode> = { pulls: <GitPullRequest />, worktrees: <GitFork />, workflows: <Workflow />, issues: <CircleDot />, linear: <LinearMark /> };
export const sectionName = (section: Section, tr: boolean) =>
  ({ pulls: tr ? 'Pull request’ler' : 'Pull requests', worktrees: tr ? 'Worktree’ler' : 'Worktrees', workflows: 'CI/CD', issues: tr ? 'Issue’lar' : 'Issues', linear: 'Linear' })[section];

/** What the pointer is over in a picture: it says so, and opens it. */
interface Peek { text: string }
type Look = (peek: Peek | null) => void;

const ART = 52;
const MOST_FACES = 6;
const MOST_BARS = 24;

function PullsArt({ pulls, checks, colorOf, look, onPick }: { pulls: RepositoryPull[]; checks: Record<string, PullChecks>; colorOf: (pull: RepositoryPull, i: number) => string; look: Look; onPick: (pull: RepositoryPull) => void }) {
  const host = useRef<HTMLDivElement>(null);
  const width = useWidth(host);
  const shown = pulls.slice(-Math.min(MOST_FACES, Math.max(2, Math.floor((width - 26) / 36))));
  const at = (i: number) => 32 + i * 36;
  return (
    <div ref={host} className="relative h-full">
      <svg width="100%" height={ART} className="absolute inset-0" fill="none" strokeWidth={2} strokeLinecap="round">
        <path d={`M1 ${ART - 6} H${Math.max(width - 6, 0)}`} className="stroke-fg/25" />
        <circle cx={width - 5} cy={ART - 6} r={3.5} className="fill-fg/45" />
        {shown.map((pull, i) => {
          const state = pull.sha ? checks[pull.sha] : undefined;
          return <path key={pull.number} d={`M${at(i) - 30} ${ART - 6} C${at(i) - 14} ${ART - 6} ${at(i)} ${ART - 8} ${at(i)} 28`} stroke={colorOf(pull, i)} strokeDasharray={state && state.done < state.total ? '4 5' : undefined} className={state && state.done < state.total ? 'git-lane-flows' : ''} />;
        })}
      </svg>
      {shown.map((pull, i) => {
        const failed = pull.sha && checks[pull.sha]?.failed;
        return (
          <span key={pull.number} className="absolute flex h-[34px] w-9 -translate-x-1/2 items-start justify-center pt-0.5" style={{ left: at(i), top: 0 }} onPointerEnter={() => look({ text: pull.title })} onPointerLeave={() => look(null)} onClick={() => onPick(pull)}>
            <span className="relative rounded-full bg-popover p-[2px] transition-transform duration-200 hover:-translate-y-0.5" style={{ boxShadow: `0 0 0 2px ${colorOf(pull, i)}` }}>
              <Person name={pull.author ?? '?'} src={pull.avatar} size={22} />
              {!!failed && <span className="absolute -right-1 -top-1 size-2.5 rounded-full border-2 border-popover" style={{ background: RUN_COLORS.failed }} />}
            </span>
          </span>
        );
      })}
    </div>
  );
}

const MOST_TRACKS = 4;
/** Each worktree as a track that leaves the main line and runs beside it up to now. */
function WorktreesArt({ trees, colorOf, tr, look, onPick }: { trees: Worktree[]; colorOf: (tree: Worktree) => string; tr: boolean; look: Look; onPick: (tree: Worktree) => void }) {
  const host = useRef<HTMLDivElement>(null);
  const width = useWidth(host);
  // The oldest leaves first and lies the furthest out.
  const shown = trees.slice(0, MOST_TRACKS).reverse();
  const floor = ART - 6;
  const track = (i: number) => floor - (shown.length - i) * 11;
  const leaves = (i: number) => 4 + i * Math.min(22, Math.max(0, (width - 60) / MOST_TRACKS));
  return (
    <div ref={host} className="relative h-full">
      <svg width="100%" height={ART} className="absolute inset-0" fill="none" strokeWidth={2} strokeLinecap="round">
        <path d={`M1 ${floor} H${Math.max(width - 6, 0)}`} className="stroke-fg/25" />
        <circle cx={width - 5} cy={floor} r={3.5} className="fill-fg/45" />
        {width > 0 && shown.map((tree, i) => (
          <g key={tree.path} stroke={colorOf(tree)}>
            <path d={`M${leaves(i)} ${floor} C${leaves(i) + 13} ${floor} ${leaves(i) + 9} ${track(i)} ${leaves(i) + 22} ${track(i)} H${width - 9}`} strokeDasharray={tree.running ? '5 6' : undefined} className={tree.running ? 'git-lane-flows' : ''} />
            <circle cx={width - 5} cy={track(i)} r={3} fill={tree.fresh ? colorOf(tree) : 'var(--popover)'} />
          </g>
        ))}
      </svg>
      {shown.map((tree, i) => (
        <span key={tree.path} className="absolute right-0 h-[11px]" style={{ left: leaves(i) + 12, top: track(i) - 5.5 }}
          onPointerEnter={() => look({ text: tree.name + (tree.changes.length ? ` +${tree.additions} −${tree.deletions}` : tr ? ', değişiklik yok' : ', no changes') })} onPointerLeave={() => look(null)} onClick={() => onPick(tree)} />
      ))}
    </div>
  );
}

function RunsArt({ runs, tr, look, onPick }: { runs: WorkflowRun[]; tr: boolean; look: Look; onPick: (run: WorkflowRun) => void }) {
  const now = Date.now();
  const shown = runs.slice(0, MOST_BARS).reverse();
  const scale = barScale(shown.map((run) => runTime(run, now)));
  return (
    <div className="relative flex h-full items-end overflow-hidden border-b border-fg/[0.14]">
      {shown.map((run, i) => {
        const state = runState(run.status, run.conclusion);
        const time = runTime(run, now);
        return (
          // As tall as the picture, so a short bar can be pointed at.
          <span key={run.id + ':' + run.attempt} className="group/bar flex h-full min-w-[5px] max-w-[15px] flex-1 items-end pr-[2px]"
            onPointerEnter={() => look({ text: `#${run.number} ${stateWord(state, tr)}${state === 'waiting' ? '' : `, ${took(time, tr)}`}` })} onPointerLeave={() => look(null)} onClick={() => onPick(run)}>
            <motion.span
              className={`block w-full rounded-t-[4px] transition-[filter] group-hover/bar:brightness-125 ${state === 'running' ? 'ci-busy' : ''}`}
              style={{ background: RUN_COLORS[state], ...(time > scale ? cutBar('top') : {}) }}
              initial={{ height: 0 }} animate={{ height: Math.max(5, Math.min(1, time / scale) * (ART - 6)) }}
              transition={{ type: 'spring', duration: 0.6, bounce: 0.15, delay: 0.1 + i * 0.018 }}
            />
          </span>
        );
      })}
    </div>
  );
}

function IssuesArt({ issues, look, onPick }: { issues: RepositoryIssue[]; look: Look; onPick: (issue: RepositoryIssue) => void }) {
  const now = Date.now();
  const born = issues.map((issue) => Date.parse(issue.createdAt));
  const first = Math.min(...born, now - 1);
  return (
    <div className="relative h-full">
      <span className="absolute inset-x-0 top-1/2 h-0.5 -translate-y-1/2 rounded-full bg-[linear-gradient(to_right,transparent,color-mix(in_srgb,var(--fg-overlay)_26%,transparent)_24px)]" />
      <span className="absolute right-0 top-1/2 size-[7px] -translate-y-1/2 rounded-full bg-fg/45" />
      {issues.map((issue, i) => {
        const size = 11 + Math.min(issue.comments, 9);
        const color = issue.labels.find((label) => label.color)?.color ?? ACCENT.issues;
        return (
          <motion.span
            key={issue.number} className="absolute top-1/2 flex size-6 items-center justify-center"
            style={{ left: `calc(${((born[i] - first) / (now - first)) * 88 + 2}% - 6px)`, marginTop: -12 }}
            initial={{ scale: 0 }} animate={{ scale: 1 }} transition={{ type: 'spring', duration: 0.5, bounce: 0.35, delay: 0.12 + i * 0.03 }}
            onPointerEnter={() => look({ text: issue.title })} onPointerLeave={() => look(null)} onClick={() => onPick(issue)}
          >
            <span className="rounded-full shadow-[0_0_0_2px_var(--popover)] transition-transform duration-200 hover:scale-125" style={{ width: size, height: size, background: `color-mix(in srgb, ${color} 82%, var(--fg-overlay))` }} />
          </motion.span>
        );
      })}
    </div>
  );
}

function LinearArt({ linear, look }: { linear: Linear; look: Look }) {
  const groups = linear.status?.connected ? linearGroups(linear.issues ?? []) : [];
  if (!groups.length) {
    return (
      <div className="flex h-full items-center gap-1 overflow-hidden opacity-60 @3xl:gap-3 [&>svg]:size-[17px] @3xl:[&>svg]:size-[21px]">
        {[{ type: 'backlog', done: 0 }, { type: 'unstarted', done: 0 }, { type: 'started', done: 0.4 }, { type: 'started', done: 0.75 }].map((group, i) => <StateRing key={i} group={{ ...group, color: ACCENT.linear }} size={21} />)}
      </div>
    );
  }
  return (
    <div className="flex h-full items-center gap-2 overflow-hidden @3xl:gap-4">
      {groups.slice(0, 4).reverse().map((group) => (
        <span key={group.type + group.state} className="flex items-center gap-1.5 text-zinc-300 [&>svg]:size-[17px] @3xl:[&>svg]:size-[21px]" onPointerEnter={() => look({ text: `${group.state}: ${group.issues.length}` })} onPointerLeave={() => look(null)}>
          <StateRing group={group} size={21} /><span className="hidden tabular-nums @3xl:inline">{group.issues.length}</span>
        </span>
      ))}
    </div>
  );
}

export interface Tile {
  id: Section;
  count?: string;
  /** What the number stands for, for those who can't see the picture. */
  countLabel?: string;
  note: string;
  tone?: 'bad' | 'busy';
}

function DeckTile({ tile, active, tr, art, onSelect, tileRef, delay }: { tile: Tile; active: boolean; tr: boolean; art: (look: Look) => React.ReactNode; onSelect: () => void; tileRef: (el: HTMLElement | null) => void; delay: number }) {
  const [peek, setPeek] = useState<Peek | null>(null);
  return (
    <div
      ref={tileRef}
      style={{ ...laneStyle(ACCENT[tile.id]), animationDelay: delay + 'ms' }}
      className={`git-enter group/tile relative flex min-w-0 flex-1 flex-col rounded-[16px] border px-2.5 pb-3 pt-3 @3xl:px-3.5 transition-[border-color,background-color,box-shadow] duration-300 ${
        active
          ? 'border-[color-mix(in_srgb,var(--lane)_55%,transparent)] bg-[radial-gradient(110%_95%_at_50%_110%,color-mix(in_srgb,var(--lane)_20%,transparent),transparent_72%)] shadow-[0_14px_40px_-18px_var(--lane)]'
          : 'border-fg/[0.08] bg-fg/[0.02] hover:border-fg/[0.16] hover:bg-fg/[0.045]'
      }`}
    >
      {/* The whole tile is the button; what can be pointed at in the picture lies over it. */}
      <button type="button" onClick={onSelect} aria-current={active ? 'page' : undefined} aria-label={[sectionName(tile.id, tr), tile.countLabel, tile.note].filter(Boolean).join(', ')} className="absolute inset-0 rounded-[15px] outline-none focus-visible:ring-2 focus-visible:ring-ring/60" />
      <div className="pointer-events-none relative flex h-6 items-center gap-2" aria-hidden>
        <span className={`hidden transition-colors duration-300 @5xl:flex [&>svg]:size-4 ${active ? 'text-[color-mix(in_srgb,var(--lane)_80%,var(--fg-overlay))]' : 'text-zinc-400'}`}>{ICON[tile.id]}</span>
        <span className="min-w-0 flex-1 truncate text-[12px] font-medium text-zinc-100 @3xl:text-[13px]">{sectionName(tile.id, tr)}</span>
        {tile.count && <span className="hidden text-[17px] font-medium leading-none tabular-nums text-zinc-100 @2xl:inline">{tile.count}</span>}
      </div>
      <div className="pointer-events-none relative mt-2.5 [&_span]:pointer-events-auto" style={{ height: ART }} aria-hidden>{art(setPeek)}</div>
      <p className="pointer-events-none relative mt-2 flex h-4 min-w-0 items-center gap-1.5 text-[12px] leading-4 text-zinc-500" aria-hidden>
        {tile.tone && !peek && <span className={`size-1.5 flex-shrink-0 rounded-full ${tile.tone === 'busy' ? 'animate-pulse motion-reduce:animate-none' : ''}`} style={{ background: tile.tone === 'bad' ? RUN_COLORS.failed : RUN_COLORS.running }} />}
        {/* Where the name takes up the first line, the number stands here. */}
        {tile.count && !peek && <span className="font-medium tabular-nums text-zinc-200 @2xl:hidden">{tile.count}</span>}
        <span className={`truncate ${peek ? 'text-zinc-200' : ''}`}>{peek?.text ?? tile.note}</span>
      </p>
    </div>
  );
}

/** From a tile down to where the lists have their line, round two corners. */
function elbow(x: number, height: number, foot: number): string {
  const middle = height / 2;
  const turn = Math.min(10, Math.abs(x - TRUNK) / 2, middle);
  const side = x > TRUNK ? -1 : 1;
  return `M${x} 0 V${middle - turn} Q${x} ${middle} ${x + side * turn} ${middle} H${TRUNK - side * turn} Q${TRUNK} ${middle} ${TRUNK} ${middle + turn} V${height + foot}`;
}

const JOIN = 36;

export function RepositoryDeck({ section, tiles, pulls, trees, checks, runs, issues, linear, colorOf, treeColor, tr, onSection, onPull, onTree, onRun, onIssue }: {
  section: Section;
  tiles: Tile[];
  pulls: RepositoryPull[];
  trees: Worktree[];
  checks: Record<string, PullChecks>;
  runs: WorkflowRun[];
  issues: RepositoryIssue[];
  linear: Linear;
  colorOf: (pull: RepositoryPull, i: number) => string;
  treeColor: (tree: Worktree) => string;
  tr: boolean;
  onSection: (section: Section) => void;
  onPull: (pull: RepositoryPull) => void;
  onTree: (tree: Worktree) => void;
  onRun: (run: WorkflowRun) => void;
  onIssue: (issue: RepositoryIssue) => void;
}) {
  const host = useRef<HTMLDivElement>(null);
  const width = useWidth(host);
  const els = useRef<Partial<Record<Section, HTMLElement | null>>>({});
  const [x, setX] = useState<number | null>(null);
  useLayoutEffect(() => {
    const el = els.current[section];
    if (el) setX(el.offsetLeft + el.offsetWidth / 2);
  }, [section, width]);
  const art: Record<Section, (look: Look) => React.ReactNode> = {
    pulls: (look) => <PullsArt pulls={pulls} checks={checks} colorOf={colorOf} look={look} onPick={onPull} />,
    worktrees: (look) => <WorktreesArt trees={trees} colorOf={treeColor} tr={tr} look={look} onPick={onTree} />,
    workflows: (look) => <RunsArt runs={runs} tr={tr} look={look} onPick={onRun} />,
    issues: (look) => <IssuesArt issues={issues} look={look} onPick={onIssue} />,
    linear: (look) => <LinearArt linear={linear} look={look} />,
  };
  // The lists of branches begin with the base branch's name, a little lower.
  const path = x === null ? '' : elbow(x, JOIN, section === 'issues' || section === 'linear' ? 0 : 9);
  return (
    <div ref={host} className="relative">
      <nav aria-label={tr ? 'Depo' : 'Repository'} className="relative flex gap-1.5 @3xl:gap-2.5">
        {tiles.map((tile, i) => (
          <DeckTile key={tile.id} tile={tile} active={tile.id === section} tr={tr} art={art[tile.id]} delay={i * 45} onSelect={() => onSection(tile.id)} tileRef={(el) => { els.current[tile.id] = el; }} />
        ))}
      </nav>
      <svg width={width} height={JOIN} className="pointer-events-none block overflow-visible" fill="none" stroke={ACCENT[section]} strokeWidth={2} aria-hidden>
        {path && (
          <>
            <path d={path} className="git-line" strokeOpacity={0.75} />
            <path key={section} d={path} pathLength={1} strokeWidth={4} strokeLinecap="round" className="git-pulse" />
            <circle cx={x!} cy={0} r={4.5} fill="var(--popover)" className="git-line" />
          </>
        )}
      </svg>
    </div>
  );
}

/** The same choice in the page's header, once the pictures have been scrolled away. */
export function DeckTabs({ section, tiles, tr, onSection }: { section: Section; tiles: Tile[]; tr: boolean; onSection: (section: Section) => void }) {
  return (
    <motion.nav
      aria-label={tr ? 'Depo' : 'Repository'}
      initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 8, transition: { duration: 0.12 } }} transition={{ type: 'spring', duration: 0.35, bounce: 0.1 }}
      className="flex min-w-0 items-center gap-0.5 rounded-[10px] bg-fg/[0.05] p-0.5"
    >
      {tiles.map((tile) => {
        const active = tile.id === section;
        return (
          <button key={tile.id} type="button" aria-current={active ? 'page' : undefined} title={sectionName(tile.id, tr)} onClick={() => onSection(tile.id)} style={laneStyle(ACCENT[tile.id])}
            className={`relative flex h-[26px] items-center gap-1.5 rounded-[8px] px-2 text-[12px] outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring/60 [&>svg]:size-[14px] ${active ? 'text-zinc-100' : 'text-zinc-400 hover:text-zinc-200'}`}>
            {active && <motion.span layoutId="deck-tab" transition={{ type: 'spring', duration: 0.4, bounce: 0.12 }} className="absolute inset-0 rounded-[8px] bg-fg/[0.1]" aria-hidden />}
            <span className={`relative flex [&>svg]:size-[14px] ${active ? 'text-[color-mix(in_srgb,var(--lane)_80%,var(--fg-overlay))]' : ''}`}>{ICON[tile.id]}</span>
            <span className="relative hidden truncate @3xl:inline">{sectionName(tile.id, tr)}</span>
          </button>
        );
      })}
    </motion.nav>
  );
}

/** Whether the pictures have been scrolled out of sight. */
export function useScrolledPast(ref: React.RefObject<HTMLElement | null>, active: boolean): boolean {
  const [past, setPast] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el || !active) { setPast(false); return; }
    const observer = new IntersectionObserver(([entry]) => setPast(!entry.isIntersecting && entry.boundingClientRect.bottom <= (entry.rootBounds?.top ?? 0) + 40), { root: el.closest('.overflow-y-auto'), rootMargin: '-40px 0px 0px 0px' });
    observer.observe(el);
    return () => observer.disconnect();
  }, [active, ref]);
  return past;
}
