import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'motion/react';
import { Ban, Bot, CalendarClock, Check, ChevronRight, Circle, Clock, ExternalLink, GitBranch, GitCommitHorizontal, Play, X } from 'lucide-react';
import type { WorkflowJob, WorkflowRun } from '../../../src/types/subchat.js';
import { BranchChip } from './GitParts.js';
import {
  barScale, CARD_ROW, CARD_RULE, CardWaiting, cutBar, Fact, FACE, HEAD, LINE, LINES, type Lane, outsideCard, primaryButton, RailCard, RailEmpty, rowTimes, RUN_COLORS, type RunState, runState,
  STEP, took, TRUNK, type ColorsFor, Unfold, useFoldKey, useNow, useWidth,
} from './RepositoryParts.js';
import { ToolButton, ToolError, ToolIconButton } from './ToolParts.js';
import { subchatError } from './subchatCopy.js';

/*
 * The project's CI runs on the lines of the branches they ran for, newest first. A run unfolds into
 * its jobs drawn over time: when each began, what it spent its time on and where it broke.
 */

/** A running job's steps are looked at this often. */
const JOBS_EVERY_MS = 10_000;

export const stateWord = (state: RunState, tr: boolean) => ({
  passed: tr ? 'Geçti' : 'Passed', failed: tr ? 'Başarısız' : 'Failed', running: tr ? 'Çalışıyor' : 'Running', waiting: tr ? 'Sırada' : 'Queued', stopped: tr ? 'Durduruldu' : 'Stopped',
})[state];

/** What GitHub calls the ways to end that are neither passing nor failing. */
function endWord(conclusion: string | null, state: RunState, tr: boolean): string {
  const words: Record<string, [string, string]> = {
    cancelled: ['İptal edildi', 'Cancelled'], skipped: ['Atlandı', 'Skipped'], neutral: ['Nötr', 'Neutral'], stale: ['Eskidi', 'Stale'],
    timed_out: ['Zaman aşımı', 'Timed out'], startup_failure: ['Başlayamadı', 'Didn’t start'], action_required: ['Onay bekliyor', 'Needs approval'],
  };
  return words[conclusion ?? '']?.[tr ? 0 : 1] ?? stateWord(state, tr);
}

const eventWord = (event: string, tr: boolean) => ({
  push: tr ? 'Push' : 'Push', pull_request: 'Pull request', pull_request_target: 'Pull request', schedule: tr ? 'Zamanlanmış' : 'Schedule',
  workflow_dispatch: tr ? 'Elle başlatıldı' : 'Started by hand', release: tr ? 'Sürüm' : 'Release', merge_group: tr ? 'Birleştirme sırası' : 'Merge queue',
} as Record<string, string>)[event] ?? event.replaceAll('_', ' ');

/** How long a run took, or has been at it. */
export const runTime = (run: WorkflowRun, now: number) => Math.max(0, (run.conclusion ? Date.parse(run.updatedAt) : now) - Date.parse(run.startedAt));

const glyph = (state: RunState) => state === 'passed' ? Check : state === 'failed' ? X : state === 'stopped' ? Ban : state === 'running' ? Play : Circle;

/** The run's face: a disc in the colour of how it went, with a light going round while it works. */
function StateDisc({ state, label }: { state: RunState; label: string }) {
  const Icon = glyph(state);
  const color = RUN_COLORS[state];
  return (
    <span role="img" aria-label={label} title={label} className="relative flex flex-shrink-0 items-center justify-center rounded-full" style={{ width: FACE, height: FACE, color, background: `color-mix(in srgb, ${color} 16%, var(--popover))` }}>
      {state === 'running' ? (
        <>
          <svg viewBox="0 0 34 34" className="absolute inset-0 animate-spin [animation-duration:1.4s] motion-reduce:animate-none" fill="none" stroke="currentColor" strokeWidth={2.25} strokeLinecap="round" aria-hidden>
            <circle cx={17} cy={17} r={15.5} strokeOpacity={0.25} /><path d="M17 1.5 A15.5 15.5 0 0 1 32.5 17" />
          </svg>
          <span className="size-2 rounded-full bg-current" />
        </>
      ) : <Icon size={16} strokeWidth={state === 'waiting' ? 2 : 2.75} strokeDasharray={state === 'waiting' ? '4 3' : undefined} />}
    </span>
  );
}

const StateDot: React.FC<{ state: RunState }> = ({ state }) => {
  const Icon = glyph(state);
  return state === 'running'
    ? <span className="flex size-[15px] flex-shrink-0 items-center justify-center" aria-hidden><span className="size-2 animate-pulse rounded-full motion-reduce:animate-none" style={{ background: RUN_COLORS.running }} /></span>
    : <Icon size={15} strokeWidth={2.5} className="flex-shrink-0" style={{ color: RUN_COLORS[state] }} aria-hidden />;
};

/** Marks on the time scale: round numbers, four at most. */
function ticks(length: number): number[] {
  const steps = [5, 10, 15, 30, 60, 120, 300, 600, 900, 1800, 3600, 7200, 21600].map((s) => s * 1000);
  const step = steps.find((s) => length / s <= 4.2) ?? length / 4;
  return Array.from({ length: Math.floor((length * 0.97) / step) }, (_, i) => step * (i + 1));
}

/** One job on the time scale, each step a stretch of it. Under the pointer a step says what it was. */
function JobRow({ job, from, length, marks, now, delay, tr, fixes, onFix }: { job: WorkflowJob; from: number; length: number; marks: number[]; now: number; delay: number; tr: boolean; /** One of the jobs has a button at its end. */ fixes: boolean; onFix?: () => void }) {
  const [open, setOpen] = useState(false);
  const [over, setOver] = useState<number | null>(null);
  const state = runState(job.status, job.conclusion);
  const start = job.startedAt ? Date.parse(job.startedAt) : undefined;
  const end = job.completedAt ? Date.parse(job.completedAt) : job.conclusion ? start : now;
  const at = (time: number) => Math.min(100, Math.max(0, ((time - from) / length) * 100));
  const steps = job.steps.flatMap((step, i) => {
    const began = step.startedAt ? Date.parse(step.startedAt) : undefined;
    if (began === undefined) return [];
    const ended = step.completedAt ? Date.parse(step.completedAt) : step.conclusion ? began : now;
    return [{ i, step, began, ended, state: runState(step.status, step.conclusion) }];
  });
  const shown = over === null ? undefined : steps.find((step) => step.i === over);
  const time = start !== undefined && end !== undefined && state !== 'waiting' ? took(end - start, tr) : '';
  return (
    <li>
      <div className="group/job relative flex items-center gap-3">
        <button
          type="button"
          aria-expanded={open}
          disabled={!job.steps.length}
          onClick={() => setOpen(!open)}
          className="-mx-2 flex min-h-[38px] min-w-0 flex-1 items-center gap-3 rounded-[8px] px-2 text-left outline-none transition-colors enabled:hover:bg-fg/[0.05] focus-visible:bg-fg/[0.05]"
        >
          <span className="flex w-[34%] max-w-[230px] flex-shrink-0 items-center gap-2">
            <StateDot state={state} />
            <span className="min-w-0 flex-1">
              <span className="block truncate text-zinc-100" title={job.name}>{job.name}</span>
              {!!job.failedSteps.length && <span className="block truncate text-[12px] leading-4 text-red-400 light:text-red-600" title={job.failedSteps.join(', ')}>{job.failedSteps.join(', ')}</span>}
            </span>
          </span>
          <span className="relative h-[38px] min-w-0 flex-1" onPointerLeave={() => setOver(null)}>
            {marks.map((mark) => <span key={mark} className="absolute inset-y-0 w-px bg-fg/[0.07]" style={{ left: (mark / length) * 100 + '%' }} aria-hidden />)}
            {start !== undefined && end !== undefined && (
              <motion.span
                className="absolute inset-y-0 origin-left"
                style={{ left: 0, right: 0 }}
                initial={{ clipPath: 'inset(0 100% 0 0)' }}
                animate={{ clipPath: 'inset(-12px -80px -12px -80px)' }}
                transition={{ duration: 0.7, ease: [0.2, 0.8, 0.3, 1], delay }}
              >
                {/* All of it first, so what lies between the steps shows too. */}
                <span className="absolute top-1/2 h-2 -translate-y-1/2 rounded-[4px]" style={{ left: at(start) + '%', width: `max(3px, ${at(end) - at(start)}%)`, background: `color-mix(in srgb, ${RUN_COLORS[state]} ${steps.length ? 28 : 100}%, transparent)` }} />
                {steps.map(({ i, began, ended, state: how }) => (
                  // As tall as the row, so a short step can be pointed at.
                  <span key={i} className="absolute inset-y-0 flex items-center" style={{ left: at(began) + '%', width: `max(3px, ${at(ended) - at(began)}%)` }} onPointerEnter={() => setOver(i)}>
                    <span className={`h-2 w-full rounded-[3px] shadow-[1px_0_0_var(--popover),-1px_0_0_var(--popover)] transition-transform duration-150 ${over === i ? 'scale-y-150' : ''} ${how === 'running' ? 'ci-busy' : ''}`} style={{ background: RUN_COLORS[how === 'stopped' ? 'stopped' : how] }} />
                  </span>
                ))}
              </motion.span>
            )}
            {shown && (
              <span
                className="pointer-events-none absolute bottom-[31px] z-10 flex max-w-[260px] items-center gap-1.5 whitespace-nowrap rounded-[8px] border border-fg/[0.1] bg-[color-mix(in_srgb,var(--fg-overlay)_9%,var(--popover))] px-2 py-1 text-[12px] leading-4 text-zinc-200 shadow-lg"
                style={at(shown.began) > 60 ? { right: 100 - at(shown.ended) + '%' } : { left: at(shown.began) + '%' }}
              >
                <StateDot state={shown.state} /><span className="truncate">{shown.step.name}</span><span className="tabular-nums text-zinc-400">{took(shown.ended - shown.began, tr)}</span>
              </span>
            )}
          </span>
          <span className="w-[76px] flex-shrink-0 text-right tabular-nums text-zinc-400">{time || <span className="text-[12px]">{endWord(job.conclusion, state, tr)}</span>}</span>
          <ChevronRight size={14} className={`flex-shrink-0 text-zinc-500 transition-transform duration-200 ${open ? 'rotate-90' : ''} ${job.steps.length ? '' : 'invisible'}`} aria-hidden />
        </button>
        {/* The same room in each row, as they share one scale. */}
        {fixes && <span className="flex w-7 flex-shrink-0 justify-center">{onFix && <ToolIconButton label={tr ? `${job.name} işini ajana düzelttir` : `Have an agent fix ${job.name}`} onClick={onFix}><Bot size={15} /></ToolIconButton>}</span>}
      </div>
      <Unfold open={open}>
        <ol className="mb-2 ml-[7px] max-h-[272px] overflow-y-auto overscroll-contain border-l border-fg/[0.1] py-1 pl-4">
          {job.steps.map((step, i) => {
            const how = runState(step.status, step.conclusion);
            const began = step.startedAt && Date.parse(step.startedAt);
            const ended = step.completedAt ? Date.parse(step.completedAt) : now;
            return (
              <li key={i} className="flex h-[26px] items-center gap-2 pr-2">
                <StateDot state={how} />
                <span className={`min-w-0 flex-1 truncate ${how === 'failed' ? 'text-red-400 light:text-red-600' : how === 'passed' || how === 'running' ? 'text-zinc-300' : 'text-zinc-500'}`} title={step.name}>{step.name}</span>
                <span className="text-[12px] tabular-nums text-zinc-500">{how === 'stopped' || how === 'waiting' ? endWord(step.conclusion, how, tr) : began ? took(ended - began, tr) : ''}</span>
              </li>
            );
          })}
        </ol>
      </Unfold>
    </li>
  );
}

function RunDetails({ run, jobs, tr, canDelegate, onFix, onOpen }: { run: WorkflowRun; jobs: WorkflowJob[]; tr: boolean; canDelegate: boolean; onFix: (job?: WorkflowJob) => void; onOpen: (url: string) => void }) {
  const live = !run.conclusion;
  const now = useNow(1000, live).getTime();
  const times = jobs.flatMap((job) => [job.startedAt, job.completedAt]).flatMap((at) => (at ? [Date.parse(at)] : []));
  const from = Math.min(Date.parse(run.startedAt), ...times);
  const to = live ? now : times.length ? Math.max(...times) : Date.parse(run.updatedAt);
  const length = Math.max(to - from, 1000);
  const state = runState(run.status, run.conclusion);
  const marks = ticks(length);
  const fixes = canDelegate && jobs.some((job) => runState(job.status, job.conclusion) === 'failed');
  return (
    <motion.div variants={LINES} initial="hidden" animate="shown">
      {jobs.length ? (
        <motion.div variants={LINE} className="relative pb-1.5">
          <div className="flex h-5 items-center gap-3 text-[12px] tabular-nums text-zinc-500" aria-hidden>
            <span className="w-[34%] max-w-[230px] flex-shrink-0" />
            <span className="relative h-full min-w-0 flex-1">
              {marks.map((mark) => <span key={mark} className="absolute -translate-x-1/2 whitespace-nowrap" style={{ left: (mark / length) * 100 + '%' }}>{took(mark, tr)}</span>)}
            </span>
            <span className="w-[76px] flex-shrink-0" /><span className="w-[14px] flex-shrink-0" />
            {fixes && <span className="w-7 flex-shrink-0" />}
          </div>
          <ul aria-label={tr ? 'İşler' : 'Jobs'}>
            {jobs.map((job, i) => (
              <JobRow key={job.id} job={job} from={from} length={length} marks={marks} now={now} fixes={fixes} delay={0.1 + Math.min(i, 8) * 0.07} tr={tr}
                onFix={canDelegate && runState(job.status, job.conclusion) === 'failed' ? () => onFix(job) : undefined} />
            ))}
          </ul>
        </motion.div>
      ) : <motion.p variants={LINE} className="pb-3 text-zinc-500">{live ? (tr ? 'İşler birazdan başlayacak.' : 'Its jobs start in a moment.') : (tr ? 'Bu çalıştırmada iş yok.' : 'This run has no jobs.')}</motion.p>}
      <motion.dl variants={LINE} className={`${CARD_RULE} grid grid-cols-2 gap-x-6 py-2`}>
        <Fact label={tr ? 'Dal' : 'Branch'} icon={<GitBranch className="text-[#5b8def]" />} title={run.branch ?? ''}>{run.branch ?? '-'}</Fact>
        <Fact label={tr ? 'Süre' : 'Time'} icon={<Clock className="text-zinc-500" />}>{took(live ? now - from : to - from, tr)}</Fact>
        <Fact label={tr ? 'Başlatan' : 'Trigger'} icon={<CalendarClock className="text-zinc-500" />}>{eventWord(run.event, tr)}{run.attempt > 1 ? (tr ? `, ${run.attempt}. deneme` : `, attempt ${run.attempt}`) : ''}</Fact>
        <Fact label="Commit" icon={<GitCommitHorizontal className="text-zinc-500" />}>{run.sha.slice(0, 7)}</Fact>
      </motion.dl>
      <motion.div variants={LINE} className="flex items-center gap-2 pb-4 pt-1.5">
        {canDelegate && state === 'failed' && <ToolButton onClick={() => onFix()} className={`h-8 px-3.5 ${primaryButton}`}><Bot />{tr ? 'Ajana düzelttir' : 'Fix with an agent'}</ToolButton>}
        <ToolButton onClick={() => onOpen(run.url)} className="h-8 px-3.5"><ExternalLink />{tr ? 'GitHub’da aç' : 'Open on GitHub'}</ToolButton>
      </motion.div>
    </motion.div>
  );
}

export function RunTimeline({ runs, base, cwd, repository, open, colorsFor, tr, canDelegate, onOpenRun, onFix, onOpen }: {
  runs: WorkflowRun[];
  base: string;
  cwd: string;
  repository: string;
  /** The run whose card is open. */
  open: number | null;
  colorsFor: ColorsFor;
  tr: boolean;
  canDelegate: boolean;
  onOpenRun: (id: number | null) => void;
  onFix: (run: WorkflowRun, job?: WorkflowJob) => void;
  onOpen: (url: string) => void;
}) {
  const host = useRef<HTMLDivElement>(null);
  const width = useWidth(host);
  const now = useNow(runs.some((run) => !run.conclusion) ? 1000 : 20_000);
  useFoldKey(open !== null, () => onOpenRun(null));

  const narrow = width > 0 && width < 700;
  const { lanes, laneOf, left } = useMemo(() => {
    const step = narrow ? 16 : STEP;
    const names = [...new Set(runs.map((run) => run.branch))].filter((name): name is string => !!name && name !== base);
    const own = names.slice(0, names.length > (narrow ? 3 : 5) ? (narrow ? 2 : 4) : 5);
    const colors = colorsFor(own);
    const rows = (of: (branch: string | null) => boolean) => runs.flatMap((run, i) => (of(run.branch) ? [i] : []));
    const lanes: Lane[] = [{ key: ' ', x: TRUNK }, ...own.map((name, i) => {
      const at = rows((branch) => branch === name);
      return { key: name, color: colors.get(name), x: TRUNK + step * (i + 1), first: at[0], last: at[at.length - 1] };
    })];
    // Branches past the last colour share one quiet line.
    const rest = rows((branch) => !!branch && branch !== base && !own.includes(branch));
    if (rest.length) lanes.push({ key: '…', color: 'color-mix(in srgb, var(--fg-overlay) 32%, var(--popover))', x: TRUNK + step * (own.length + 1), first: rest[0], last: rest[rest.length - 1] });
    const laneOf = (branch: string | null) => lanes.find((lane) => lane.key === branch) ?? (branch && branch !== base ? lanes[lanes.length - 1] : lanes[0]);
    return { lanes, laneOf, left: TRUNK + step * Math.max(lanes.length - 1, 1) + 40 };
  }, [base, colorsFor, narrow, runs]);

  // What was read of each run; asked for once the pointer is near, and again while it works.
  const [jobs, setJobs] = useState<Record<string, { jobs?: WorkflowJob[]; error?: string }>>({});
  const asked = useRef(new Set<string>());
  const keyOf = (run: WorkflowRun) => `${run.id}:${run.attempt}`;
  const read = useCallback((run: WorkflowRun, again = false) => {
    const key = `${run.id}:${run.attempt}`;
    const version = `${key}:${run.status}`;
    if (!again && asked.current.has(version)) return;
    asked.current.add(version);
    void window.warpApi.getWorkflowJobs({ cwd, repository, runId: run.id, attempt: run.attempt })
      .then((items: WorkflowJob[]) => setJobs((all) => ({ ...all, [key]: { jobs: items } })))
      .catch((err: unknown) => {
        asked.current.delete(version);
        setJobs((all) => ({ ...all, [key]: { jobs: all[key]?.jobs, error: all[key]?.jobs ? undefined : subchatError(err, tr) } }));
      });
  }, [cwd, repository, tr]);
  const opened = runs.find((run) => run.id === open);
  useEffect(() => {
    if (!opened) return;
    read(opened);
    if (opened.conclusion) return;
    const timer = window.setInterval(() => read(opened, true), JOBS_EVERY_MS);
    return () => window.clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- a list that is fetched again brings the same run
  }, [opened?.id, opened?.attempt, opened?.status, opened?.conclusion, read]);

  const over = runs.filter((run) => run.conclusion === 'success' || runState(run.status, run.conclusion) === 'failed');
  const passed = over.filter((run) => run.conclusion === 'success');
  const usual = passed.length ? passed.reduce((sum, run) => sum + runTime(run, 0), 0) / passed.length : 0;
  const times = rowTimes(runs.map((run) => run.startedAt), now, tr);
  const scale = barScale(runs.map((run) => runTime(run, now.getTime())));

  return (
    <div ref={host} className="relative" onClick={(e) => { if (open !== null && outsideCard(e)) onOpenRun(null); }}>
      {width > 0 && (
        <>
          <div className="relative flex items-start" style={{ height: HEAD, paddingLeft: left }}>
            <span className="absolute bottom-0 w-0.5 -translate-x-1/2" style={{ left: TRUNK, top: 30, background: 'color-mix(in srgb, var(--fg-overlay) 60%, var(--popover))' }} aria-hidden />
            <span className="absolute top-[9px] -translate-x-1/2" style={{ left: TRUNK }}>
              <BranchChip name={base} icon className="!max-w-[132px] border border-fg/[0.1] bg-[color-mix(in_srgb,var(--fg-overlay)_6%,var(--popover))]" />
            </span>
            <span className="flex h-10 min-w-0 flex-1 items-center justify-between gap-3">
              <span className="truncate text-zinc-100">{tr ? 'Çalıştırmalar' : 'Runs'}</span>
              {!!over.length && (
                <span className="truncate text-[12px] tabular-nums text-zinc-500">
                  {tr ? `Biten ${over.length} çalıştırmadan ${passed.length} tanesi geçti` : `${passed.length} of ${over.length} finished runs passed`}
                  {usual > 0 && (tr ? `, ortalama ${took(usual, tr)}` : `, ${took(usual, tr)} on average`)}
                </span>
              )}
            </span>
          </div>
          {!runs.length && <RailEmpty title={tr ? 'Henüz çalıştırma yok' : 'No runs yet'} hint={tr ? 'Depoda bir GitHub Actions iş akışı olduğunda her push burada görünür.' : 'Once the repository has a GitHub Actions workflow, every push shows up here.'} />}
          <ul aria-label={tr ? 'CI çalıştırmaları' : 'CI runs'}>
            {runs.map((run, i) => {
              const lane = laneOf(run.branch);
              const state = runState(run.status, run.conclusion);
              const active = run.id === open;
              const known = jobs[keyOf(run)];
              const time = runTime(run, now.getTime());
              const who = run.author ?? '';
              const word = endWord(run.conclusion, state, tr);
              return (
                <RailCard
                  key={keyOf(run)} id={'run-' + run.id} x={lane.x} left={left} color={lane.color} time={times[i]} row={i} lanes={lanes}
                  open={active} aside={open !== null && !active} urgent={state === 'failed'} tr={tr}
                  face={<StateDisc state={state} label={word} />}
                  title={run.title}
                  note={<><span className="flex-shrink-0">{run.name} #{run.number}</span>{run.branch && <BranchChip name={run.branch} color={lane.key === '…' ? undefined : lane.color} />}{who && !narrow && <span className="truncate">{who}</span>}</>}
                  openNote={<span className="truncate">{word}{who && ` · ${who}`} · {run.name} #{run.number}</span>}
                  side={
                    <span className="flex items-center gap-2.5 text-[12px] text-zinc-400" title={word}>
                      {!narrow && <span className="flex w-[84px] justify-end" aria-hidden><span className={`h-1 rounded-full ${state === 'running' ? 'ci-busy' : ''}`} style={{ width: Math.max(4, Math.min(1, time / scale) * 84), background: RUN_COLORS[state], ...(time > scale ? cutBar('left') : {}) }} /></span>}
                      <span className="w-[76px] truncate text-right tabular-nums">{state === 'waiting' ? word : took(time, tr)}</span>
                    </span>
                  }
                  onToggle={() => onOpenRun(active ? null : run.id)} onNear={() => read(run)}
                >
                  {known?.jobs
                    ? <RunDetails run={run} jobs={known.jobs} tr={tr} canDelegate={canDelegate} onFix={(job) => onFix(run, job)} onOpen={onOpen} />
                    : known?.error
                      ? <div className="pb-4"><ToolError action={<ToolButton variant="ghost" onClick={() => read(run, true)}>{tr ? 'Yeniden dene' : 'Retry'}</ToolButton>}>{known.error}</ToolError></div>
                      : <CardWaiting label={tr ? 'İşler yükleniyor' : 'Loading its jobs'} />}
                </RailCard>
              );
            })}
          </ul>
          {!!runs.length && <span className="block w-0.5 -translate-x-1/2" style={{ marginLeft: TRUNK, height: CARD_ROW / 2, background: 'linear-gradient(to bottom, color-mix(in srgb, var(--fg-overlay) 60%, var(--popover)), transparent)' }} aria-hidden />}
        </>
      )}
    </div>
  );
}
