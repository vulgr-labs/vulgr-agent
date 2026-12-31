import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { AgentActivity } from '../../../src/types/index.js';
import { ChatText } from '../components/ChatContent.js';
import { ShimmerLabel } from '../components/micro/ThinkingMark.js';
import type { ChatMessage, FileEdit } from '../types/warp.js';
import { FileDiff, editStats } from './FileDiff.js';

// Palette and motion from the "AI Thinking Chat" design (claude.ai/design).
const ACCENT = '#D72323';
const GREEN = '#3fb36b';
const RED = '#f87171';
const CARD = 'var(--base-raised)';
const RAIL = 'var(--color-zinc-800)';
const EASE_OUT = 'cubic-bezier(0.23,1,0.32,1)';
const EASE_BACK = 'cubic-bezier(0.34,1.56,0.64,1)';

const STYLE = `
@keyframes tc-sweep { from { background-position: 130% 0; } to { background-position: -30% 0; } }
@keyframes tc-spin { to { transform: rotate(360deg); } }
@keyframes tc-burst { from { r: 10; opacity: .8; } to { r: 20; opacity: 0; } }
@keyframes tc-pop { 0% { transform: scale(.6); } 100% { transform: scale(1); } }
@keyframes tc-caret { 50% { opacity: 0; } }
`;

interface ToolCallProps {
  call: ChatMessage; // kind === 'tool_use'
  result?: ChatMessage; // kind === 'tool_result'
}

export interface ToolTraceStep {
  call: ChatMessage;
  result?: ChatMessage;
  durationMs?: number;
}

export function activityTraceSteps(activities: Array<AgentActivity & { durationMs?: number }>, running: boolean): ToolTraceStep[] {
  return activities.map((activity) => ({
    durationMs: activity.durationMs,
    call: { id: activity.id, kind: 'tool_use', text: '', timestamp: '', toolName: activity.tool, toolInput: activity.input },
    result: running && activity.status === 'running' ? undefined : {
      id: activity.id + '-result', kind: 'tool_result', timestamp: '', toolUseId: activity.id,
      text: activity.output ?? '', isError: activity.status === 'error',
    },
  }));
}

/** Short "verb + target" summary shown on the row. */
function summarize(name?: string, input?: string): { verb: string; target: string } {
  const t = input || '';
  switch (name) {
    case 'Bash':
      return { verb: 'Ran', target: t };
    case 'Read':
      return { verb: 'Read', target: t };
    case 'Edit':
    case 'MultiEdit':
    case 'NotebookEdit':
      return { verb: 'Edited', target: t };
    case 'Write':
      return { verb: 'Wrote', target: t };
    case 'Glob':
    case 'Grep':
      return { verb: 'Searched', target: t };
    case 'WebFetch':
    case 'WebSearch':
      return { verb: 'Fetched', target: t };
    case 'TodoWrite':
      return { verb: 'Updated todos', target: '' };
    case 'Log':
      return { verb: 'Output', target: t };
    default:
      return { verb: name || 'Tool', target: t };
  }
}

/** Present-tense verb for the running row. */
function liveVerb(name?: string): string {
  switch (name) {
    case 'Bash':
      return 'Running';
    case 'Read':
      return 'Reading';
    case 'Edit':
    case 'MultiEdit':
    case 'NotebookEdit':
      return 'Editing';
    case 'Write':
      return 'Writing';
    case 'Glob':
    case 'Grep':
      return 'Searching';
    case 'WebFetch':
    case 'WebSearch':
      return 'Fetching';
    default:
      return summarize(name).verb;
  }
}

const fmtMs = (ms: number) => (ms < 10000 ? `${Math.round(ms)} ms` : `${(ms / 1000).toFixed(1)} s`);

/** Spinning arc while running; a green check that pops in (with a burst ring) once done; a red cross on failure. */
const StepIcon: React.FC<{ state: 'running' | 'done' | 'error'; animate: boolean }> = ({ state, animate }) => {
  const [drawn, setDrawn] = useState(!animate);
  useEffect(() => {
    if (state === 'running' || drawn) return undefined;
    const id = requestAnimationFrame(() => setDrawn(true));
    return () => cancelAnimationFrame(id);
  }, [state, drawn]);
  return (
    <span className="relative z-[1] w-5 h-5 flex-none flex items-center justify-center rounded-full bg-base-inset">
      {state === 'running' ? (
        <svg width="14" height="14" viewBox="0 0 24 24" className="[animation:tc-spin_0.6s_linear_infinite]">
          <circle cx="12" cy="12" r="9" fill="none" style={{ stroke: 'var(--color-zinc-800)' }} strokeWidth="2.5" />
          <path d="M12 3a9 9 0 0 1 9 9" fill="none" stroke={ACCENT} strokeWidth="2.5" strokeLinecap="round" />
        </svg>
      ) : (
        <svg
          width="14"
          height="14"
          viewBox="0 0 24 24"
          style={{ overflow: 'visible', animation: animate ? `tc-pop 350ms ${EASE_BACK} both` : undefined }}
        >
          {animate && (
            <circle
              cx="12"
              cy="12"
              r="10"
              fill="none"
              stroke={state === 'error' ? RED : GREEN}
              strokeWidth="1.5"
              style={{ animation: `tc-burst 500ms ${EASE_OUT} both` }}
            />
          )}
          <circle cx="12" cy="12" r="10" fill={state === 'error' ? RED : GREEN} fillOpacity="0.16" />
          <path
            d={state === 'error' ? 'M8.5 8.5l7 7M15.5 8.5l-7 7' : 'M7.5 12.3l3 3 6-6.3'}
            fill="none"
            stroke={state === 'error' ? RED : GREEN}
            strokeWidth="2.4"
            strokeLinecap="round"
            strokeLinejoin="round"
            pathLength={1}
            strokeDasharray="1"
            strokeDashoffset={drawn ? 0 : 1}
            style={{ transition: `stroke-dashoffset 300ms ${EASE_OUT}` }}
          />
        </svg>
      )}
    </span>
  );
};

/** One command card. `onDone` reports how long it ran (when we watched it). */
const ToolStep: React.FC<ToolTraceStep & { isTr?: boolean; onDone?: (ms: number) => void }> = ({ call, result, durationMs, isTr, onDone }) => {
  const { verb, target } = summarize(call.toolName, call.toolInput);
  const pending = !result;
  const isError = !!result?.isError;
  const edit = call.edit;
  const stats = useMemo(() => (edit ? editStats(edit) : null), [edit]);
  const hasDetail = !!(edit || result?.text || call.toolInput);

  // Only animate and time steps we watched run; reloaded history renders settled.
  const watchedRef = useRef(pending);
  const startedAtRef = useRef<number | null>(pending ? performance.now() : null);
  const [elapsedMs, setMs] = useState<number | null>(null);
  const ms = durationMs ?? elapsedMs;
  const [typed, setTyped] = useState(pending ? 0 : target.length);
  const [open, setOpen] = useState(false);
  const [progress, setProgress] = useState(false);

  useEffect(() => {
    if (!pending) {
      if (startedAtRef.current != null) {
        const took = performance.now() - startedAtRef.current;
        setMs(took);
        onDone?.(took);
      }
      return undefined;
    }
    const raf = requestAnimationFrame(() => setProgress(true));
    const id = setInterval(() => setMs(performance.now() - (startedAtRef.current ?? performance.now())), 50);
    return () => {
      cancelAnimationFrame(raf);
      clearInterval(id);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pending]);

  // Type the command in, like the design does when a card arrives.
  useEffect(() => {
    if (typed >= target.length) return undefined;
    const step = Math.max(1, Math.ceil(target.length / 18));
    const id = setTimeout(() => setTyped((n) => Math.min(target.length, n + step)), 18);
    return () => clearTimeout(id);
  }, [typed, target.length]);

  const expanded = open;
  const state = pending ? 'running' : isError ? 'error' : 'done';

  return (
    <div
      className="relative rounded-[10px] overflow-hidden origin-left [transition:opacity_400ms_cubic-bezier(0.23,1,0.32,1),transform_400ms_cubic-bezier(0.34,1.56,0.64,1),box-shadow_400ms_ease] starting:opacity-0 starting:translate-y-3 starting:scale-[0.97]"
      style={{
        backgroundColor: CARD,
        backgroundImage: pending ? `linear-gradient(100deg, transparent 30%, rgba(215,35,35,0.12) 50%, transparent 70%)` : 'none',
        backgroundSize: '250% 100%',
        animation: pending ? 'tc-sweep 1.4s linear infinite' : undefined,
        boxShadow: pending
          ? 'inset 0 0 0 1px rgba(215,35,35,0.42), 0 0 16px rgba(215,35,35,0.12)'
          : 'inset 0 0 0 1px rgba(255,255,255,0.06), 0 0 0 transparent',
      }}
    >
      <button
        type="button"
        aria-expanded={hasDetail ? expanded : undefined}
        onClick={() => hasDetail && setOpen((v) => !v)}
        className={`group/step w-full h-9 flex items-center gap-2.5 pl-1.5 pr-2.5 text-left min-w-0 ${
          hasDetail ? 'cursor-pointer' : 'cursor-default'
        }`}
      >
        <StepIcon state={state} animate={watchedRef.current} />
        <span className="flex-none text-[12.5px] font-medium" style={{ color: isError ? '#fca5a5' : 'var(--color-zinc-400)' }}>
          {pending ? <ShimmerLabel text={liveVerb(call.toolName)} base="var(--color-zinc-300)" dots={false} /> : verb}
        </span>
        <span
          className="flex-1 min-w-0 truncate font-mono text-[11.5px] transition-colors duration-300 group-hover/step:text-zinc-300"
          style={{ color: pending ? 'var(--color-zinc-200)' : 'var(--color-zinc-500)' }}
        >
          {target.slice(0, typed)}
          {pending && typed < target.length && (
            <span style={{ color: ACCENT, animation: 'tc-caret 0.8s steps(1) infinite' }}>▍</span>
          )}
        </span>
        {stats && !pending && (
          <span className="flex-none font-mono text-[11px] tabular-nums">
            {stats.added > 0 && <span className="text-emerald-400/90">+{stats.added}</span>}
            {stats.added > 0 && stats.removed > 0 && ' '}
            {stats.removed > 0 && <span className="text-red-400/90">−{stats.removed}</span>}
          </span>
        )}
        {ms != null && (
          <span
            className="flex-none min-w-[52px] text-right font-mono text-[11px] tabular-nums transition-colors duration-300"
            style={{ color: pending ? ACCENT : 'var(--color-zinc-600)' }}
          >
            {fmtMs(ms)}
          </span>
        )}
        <svg
          width="12"
          height="12"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.2"
          strokeLinecap="round"
          strokeLinejoin="round"
          className="flex-none text-zinc-600 transition-transform duration-300"
          style={{ transform: `rotate(${expanded ? 90 : 0}deg)`, opacity: hasDetail ? 1 : 0 }}
        >
          <path d="M9 6l6 6-6 6" />
        </svg>
      </button>

      <div
        className="grid transition-[grid-template-rows,opacity] duration-300"
        style={{
          gridTemplateRows: expanded ? '1fr' : '0fr',
          opacity: expanded ? 1 : 0,
          transitionTimingFunction: EASE_OUT,
        }}
      >
        <div className="min-h-0 overflow-hidden">
          {open && (
            <div className="pl-[38px] pr-2.5 pb-2.5 space-y-1.5">
              {edit && <FileDiff edit={edit} isTr={isTr} />}
              {call.toolInput && (
                <pre className="text-[11px] font-mono text-zinc-400 whitespace-pre-wrap break-words"><ChatText text={call.toolInput} /></pre>
              )}
              {result?.text && (!edit || isError) && (
                <pre
                  className={`text-[11px] font-mono whitespace-pre-wrap break-words max-h-64 overflow-y-auto rounded-md bg-black/40 border border-fg/[0.05] p-2 ${
                    isError ? 'text-red-300' : 'text-zinc-500'
                  }`}
                >
                  <ChatText text={result.text.length > 4000 ? result.text.slice(0, 4000) + '\n…' : result.text} />
                </pre>
              )}
            </div>
          )}
        </div>
      </div>

      {pending && (
        <div
          className="absolute left-0 bottom-0 h-[2px]"
          style={{
            width: progress ? '90%' : '0%',
            background: ACCENT,
            boxShadow: `0 0 10px ${ACCENT}`,
            transition: `width ${call.toolName === 'Bash' ? 6 : 2}s ${EASE_OUT}`,
          }}
        />
      )}
    </div>
  );
};

/**
 * A run of tool calls as stacked command cards (from the "AI Thinking Chat" design),
 * joined by a rail that fills red→green as they finish; once all are done the stack
 * folds into a one-line summary.
 */
export const ToolTrace: React.FC<{
  steps: ToolTraceStep[];
  isTr?: boolean;
  /** The agent's turn is still going: keep the cards out until the whole turn ends, then fold them all. */
  active?: boolean;
}> = ({ steps, isTr = false, active = false }) => {
  const stepsLive = steps.some((s) => !s.result);
  const live = stepsLive || active;
  const [userOpen, setUserOpen] = useState<boolean | null>(null);
  const [settled, setSettled] = useState(!live);
  const timesRef = useRef(new Map<string, number>());
  const [, bump] = useState(0);
  useEffect(() => {
    if (live) {
      setSettled(false);
      setUserOpen(null);
      return undefined;
    }
    // Let the last check pop before folding.
    const id = setTimeout(() => setSettled(true), 900);
    return () => clearTimeout(id);
  }, [live]);
  const open = userOpen ?? !settled;

  const n = steps.length;
  const done = steps.filter((s) => s.result).length;
  const failed = steps.filter((s) => s.result?.isError).length;
  const allBash = steps.every((s) => s.call.toolName === 'Bash');
  const totalMs = steps.reduce((sum, step) => sum + (step.durationMs ?? timesRef.current.get(step.call.id) ?? 0), 0);
  const label = allBash
    ? isTr
      ? `${n} komut çalıştırıldı`
      : `Ran ${n} command${n === 1 ? '' : 's'}`
    : isTr
    ? `${n} adım`
    : `${n} step${n === 1 ? '' : 's'}`;
  // The files this run changed, shown as diffs once the turn is over (failed edits changed nothing).
  // Several edits to one file in a run show as one card.
  const edits: FileEdit[] = [];
  for (const s of steps) {
    const e = s.call.edit;
    if (!e || !s.result || s.result.isError) continue;
    const same = edits.find((x) => x.path === e.path);
    if (same) Object.assign(same, { created: same.created || e.created, hunks: [...same.hunks, ...e.hunks] });
    else edits.push({ ...e, hunks: [...e.hunks] });
  }
  const railFill = n > 1 ? Math.min(1, Math.max(0, (done - (stepsLive ? 0.5 : 0)) / (n - 1))) : 0;

  return (
    <div className="px-0.5">
      <style href="vulgr-tool-trace" precedence="default">{STYLE}</style>
      <div
        inert={!open}
        className="grid transition-[grid-template-rows,opacity] duration-500"
        style={{ gridTemplateRows: open ? '1fr' : '0fr', opacity: open ? 1 : 0, transitionTimingFunction: EASE_OUT }}
      >
        <div className="min-h-0 overflow-hidden">
          <div className="relative flex flex-col gap-1.5 pl-0.5">
            {n > 1 && (
              <div
                className="absolute left-[17px] top-[18px] bottom-[18px] w-[2px] rounded-[1px]"
                style={{ background: RAIL }}
                aria-hidden="true"
              >
                <div
                  className="w-full rounded-[1px] transition-[height] duration-500"
                  style={{
                    height: `${railFill * 100}%`,
                    background: `linear-gradient(${ACCENT}, ${GREEN})`,
                    boxShadow: `0 0 8px ${ACCENT}`,
                    transitionTimingFunction: EASE_OUT,
                  }}
                />
              </div>
            )}
            {steps.map((s) => (
              <ToolStep
                key={s.call.id}
                call={s.call}
                result={s.result}
                durationMs={s.durationMs}
                isTr={isTr}
                onDone={(ms) => {
                  timesRef.current.set(s.call.id, ms);
                  bump((v) => v + 1);
                }}
              />
            ))}
          </div>
        </div>
      </div>
      {!live && (
        <div
          className="grid transition-[grid-template-rows,opacity] duration-500"
          style={{ gridTemplateRows: open ? '0fr' : '1fr', opacity: open ? 0 : 1, transitionTimingFunction: EASE_OUT }}
        >
          <div className="min-h-0 overflow-hidden">
            <button
              type="button"
              onClick={() => setUserOpen(true)}
              className="group/sum inline-flex items-center gap-2.5 h-8 pl-2.5 pr-3 rounded-[10px] border border-zinc-800 bg-base-raised hover:border-zinc-700 transition-colors max-w-full"
            >
              <svg width="13" height="13" viewBox="0 0 24 24" className="flex-none">
                <circle cx="12" cy="12" r="10" fill={failed ? RED : GREEN} fillOpacity="0.16" />
                <path
                  d={failed ? 'M8.5 8.5l7 7M15.5 8.5l-7 7' : 'M7.5 12.3l3 3 6-6.3'}
                  fill="none"
                  stroke={failed ? RED : GREEN}
                  strokeWidth="2.4"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
              <span className="text-[12px] font-medium text-zinc-300 truncate">{label}</span>
              {failed > 0 && <span className="text-[11.5px] text-red-400">· {isTr ? `${failed} hata` : `${failed} failed`}</span>}
              {totalMs > 0 && <span className="font-mono text-[11px] text-zinc-500">{fmtMs(totalMs)}</span>}
              <svg
                width="11"
                height="11"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.2"
                strokeLinecap="round"
                strokeLinejoin="round"
                className="flex-none text-zinc-600 group-hover/sum:text-zinc-300"
              >
                <path d="M9 6l6 6-6 6" />
              </svg>
            </button>
          </div>
        </div>
      )}
      {!live && edits.length > 0 && (
        <div className="mt-2 space-y-2">
          {edits.map((e, i) => (
            <FileDiff key={`${e.path}-${i}`} edit={e} isTr={isTr} />
          ))}
        </div>
      )}
      {!live && open && userOpen && (
        <button
          type="button"
          onClick={() => setUserOpen(false)}
          className="mt-1 ml-1 text-[11px] text-zinc-500 hover:text-zinc-300 transition-colors"
        >
          {isTr ? 'Daralt' : 'Collapse'}
        </button>
      )}
    </div>
  );
};

export const ToolCall: React.FC<ToolCallProps> = ({ call, result }) => <ToolTrace steps={[{ call, result }]} />;
