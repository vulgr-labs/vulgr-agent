import React, { useEffect, useRef, useState } from 'react';
import { ArrowRight, Plus, Trash2, X } from 'lucide-react';
import type { MemoryData } from '../types/warp.js';
import type { RunKind, RunRecord, RunSummary } from '../runHistory.js';
import { useI18n } from '../i18n/index.js';
import { CHROME_ROW, DRAG } from './WindowChrome.js';
import { VulgrBrand } from './VulgrMark.js';

const FLOWS: RunKind[] = ['duo', 'swarm', 'orchestra'];
const FLOW_NAMES: Record<RunKind, string> = { duo: 'Duo Loop', swarm: 'Agent Swarm', orchestra: 'Orchestrator' };
const OUTCOME_DOT: Record<string, string> = { success: 'bg-emerald-400', failed: 'bg-red-400', stopped: 'bg-zinc-500' };
const FLOW_KEY = 'vulgr.agentFlow';

const readFlow = (): RunKind => {
  try {
    const saved = localStorage.getItem(FLOW_KEY);
    if (FLOWS.includes(saved as RunKind)) return saved as RunKind;
  } catch {}
  return 'duo';
};

/** Rules and facts the agents get with every task. */
const MemoryPanel: React.FC<{
  memory: MemoryData | null | undefined;
  onAddRule?: (rule: string) => void;
  onRemoveRule?: (rule: string) => void;
  onAddFact?: (key: string, value: string) => void;
  onDeleteFact?: (key: string) => void;
}> = ({ memory, onAddRule, onRemoveRule, onAddFact, onDeleteFact }) => {
  const { t } = useI18n();
  const [rule, setRule] = useState('');
  const [factKey, setFactKey] = useState('');
  const [factValue, setFactValue] = useState('');
  const field =
    'min-w-0 h-8 rounded-lg bg-fg/[0.05] px-2.5 text-[12.5px] text-zinc-100 placeholder:text-zinc-600 outline-none focus:bg-fg/[0.08] transition-colors';
  const addButton =
    'w-8 h-8 flex-shrink-0 flex items-center justify-center rounded-lg bg-fg/[0.05] text-zinc-400 enabled:hover:text-zinc-100 enabled:hover:bg-fg/[0.1] disabled:opacity-40 transition-colors';
  const facts = Object.entries(memory?.facts ?? {});

  return (
    <div className="space-y-5">
      <p className="text-[12.5px] leading-relaxed text-zinc-500">{t.sidebar.memoryIntro}</p>

      <div>
        <div className="mb-1.5 text-[12px] text-zinc-400">{t.sidebar.rules}</div>
        <form
          className="flex gap-1.5"
          onSubmit={(e) => {
            e.preventDefault();
            if (!rule.trim()) return;
            onAddRule?.(rule.trim());
            setRule('');
          }}
        >
          <input value={rule} onChange={(e) => setRule(e.target.value)} placeholder={t.sidebar.rulePlaceholder} className={`${field} flex-1`} />
          <button type="submit" disabled={!rule.trim()} className={addButton} title={t.sidebar.addRule} aria-label={t.sidebar.addRule}>
            <Plus size={14} />
          </button>
        </form>
        <ul className="mt-1.5 divide-y divide-line">
          {(memory?.rules ?? []).map((r) => (
            <li key={r} className="group flex items-start gap-2 py-2 text-[12.5px] leading-relaxed text-zinc-300">
              <span className="flex-1 select-text">{r}</span>
              <button
                onClick={() => onRemoveRule?.(r)}
                className="mt-0.5 text-zinc-600 hover:text-red-400 opacity-0 group-hover:opacity-100 focus:opacity-100 transition-opacity"
                title={t.sidebar.deleteRule}
                aria-label={t.sidebar.deleteRule}
              >
                <Trash2 size={13} />
              </button>
            </li>
          ))}
        </ul>
      </div>

      <div>
        <div className="mb-1.5 text-[12px] text-zinc-400">{t.sidebar.facts}</div>
        <form
          className="flex gap-1.5"
          onSubmit={(e) => {
            e.preventDefault();
            if (!factKey.trim() || !factValue.trim()) return;
            onAddFact?.(factKey.trim(), factValue.trim());
            setFactKey('');
            setFactValue('');
          }}
        >
          <input value={factKey} onChange={(e) => setFactKey(e.target.value)} placeholder={t.sidebar.factKey} className={`${field} w-[38%]`} />
          <input value={factValue} onChange={(e) => setFactValue(e.target.value)} placeholder={t.sidebar.factValue} className={`${field} flex-1`} />
          <button type="submit" disabled={!factKey.trim() || !factValue.trim()} className={addButton} title={t.sidebar.addFact} aria-label={t.sidebar.addFact}>
            <Plus size={14} />
          </button>
        </form>
        <ul className="mt-1.5 divide-y divide-line">
          {facts.map(([key, fact]) => (
            <li key={key} className="group flex items-center gap-2 py-2 text-[12.5px]">
              <span className="min-w-0 flex-1 select-text truncate">
                <span className="text-zinc-500">{key}: </span>
                <span className="text-zinc-200">{fact.value}</span>
              </span>
              <button
                onClick={() => onDeleteFact?.(key)}
                className="text-zinc-600 hover:text-red-400 opacity-0 group-hover:opacity-100 focus:opacity-100 transition-opacity"
                title={t.sidebar.deleteFact}
                aria-label={t.sidebar.deleteFact}
              >
                <X size={13} />
              </button>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
};

/**
 * The Agents page: everything that runs more than one agent, so the terminal view stays a
 * terminal. Pick a flow, write the goal, press Enter: its dialog opens with the goal in it.
 * Drawn over the terminals, which stay mounted underneath (like Settings).
 */
export const AgentsView: React.FC<{
  cwd?: string;
  /** Traffic lights and view switch, when the sidebar is closed. */
  leading?: React.ReactNode;
  trailing?: React.ReactNode;
  /** Open a flow's dialog, with the goal typed so far. */
  onStartFlow: (kind: RunKind, goal: string) => void;
  onOpenTeam: () => void;
  onOpenHistory: () => void;
  onRerun: (run: RunRecord) => void;
  memory?: MemoryData | null;
  onAddMemoryRule?: (rule: string) => void;
  onRemoveMemoryRule?: (rule: string) => void;
  onAddMemoryFact?: (key: string, value: string) => void;
  onDeleteMemoryFact?: (key: string) => void;
}> = ({ cwd, leading, trailing, onStartFlow, onOpenTeam, onOpenHistory, onRerun, memory, onAddMemoryRule, onRemoveMemoryRule, onAddMemoryFact, onDeleteMemoryFact }) => {
  const { t } = useI18n();
  const a = t.agents;
  const [flow, setFlow] = useState<RunKind>(readFlow);
  const [goal, setGoal] = useState('');
  const [runs, setRuns] = useState<RunSummary[]>([]);
  const [memoryOpen, setMemoryOpen] = useState(false);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    let live = true;
    Promise.resolve(window.warpApi?.listRuns?.(cwd))
      .then((list: RunSummary[] | undefined) => live && setRuns((list ?? []).slice(0, 3)))
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [cwd]);

  const rerun = async (id: string) => {
    const run: RunRecord | null = await window.warpApi?.getRun?.(id);
    if (run) onRerun(run);
  };

  const choose = (next: RunKind) => {
    setFlow(next);
    try {
      localStorage.setItem(FLOW_KEY, next);
    } catch {}
    inputRef.current?.focus();
  };

  const hints: Record<RunKind, string> = { duo: t.sidebar.duoLoopHint, swarm: t.sidebar.agentSwarmHint, orchestra: t.sidebar.orchestratorHint };
  const link = 'text-[13px] text-zinc-500 hover:text-zinc-100 transition-colors';

  return (
    <div className="absolute inset-0 z-30 flex flex-col bg-base-app animate-overlay-in">
      <div className={`${CHROME_ROW} flex items-center justify-between gap-3 pr-3 ${leading ? '' : 'pl-3'}`} style={DRAG}>
        <div className="flex items-center gap-3 min-w-0">{leading}</div>
        {trailing}
      </div>

      <div className="flex-1 min-h-0 overflow-y-auto [scrollbar-gutter:stable]">
        <div className="mx-auto w-full max-w-[640px] px-8 pt-[13vh] pb-12">
          <VulgrBrand className="mb-9" />

          <div role="radiogroup" aria-label={a.pickFlow} className="flex flex-wrap items-center gap-x-5 gap-y-1">
            {FLOWS.map((kind) => (
              <button
                key={kind}
                type="button"
                role="radio"
                aria-checked={kind === flow}
                onClick={() => choose(kind)}
                className={`text-[13px] transition-colors ${kind === flow ? 'text-zinc-100' : 'text-zinc-500 hover:text-zinc-300'}`}
              >
                {FLOW_NAMES[kind]}
              </button>
            ))}
          </div>

          <textarea
            ref={inputRef}
            autoFocus
            rows={2}
            value={goal}
            onChange={(e) => setGoal(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                onStartFlow(flow, goal.trim());
              }
            }}
            placeholder={a.goalPlaceholder}
            aria-label={a.goalLabel}
            className="mt-5 w-full resize-none bg-transparent text-[15px] leading-6 text-zinc-100 placeholder:text-zinc-600 caret-signal outline-none select-text"
          />

          <div className="mt-3 flex items-baseline justify-between gap-6">
            <p className="min-w-0 text-[12.5px] leading-relaxed text-zinc-600">{hints[flow]}</p>
            <button
              type="button"
              onClick={() => onStartFlow(flow, goal.trim())}
              title={a.enterHint}
              className="group flex-shrink-0 inline-flex items-center gap-1.5 text-[13px] text-zinc-300 hover:text-white transition-colors"
            >
              {a.open}
              <ArrowRight size={14} className="transition-transform group-hover:translate-x-0.5" />
            </button>
          </div>

          <div className="mt-14 flex flex-wrap items-center gap-x-5 gap-y-1 border-t border-line pt-4">
            <button type="button" onClick={onOpenTeam} title={a.teamHint} className={link}>
              {t.squad.collab.teamTitle}
            </button>
            <button
              type="button"
              onClick={() => setMemoryOpen((v) => !v)}
              aria-expanded={memoryOpen}
              className={memoryOpen ? 'text-[13px] text-zinc-100' : link}
            >
              {a.memory}
            </button>
            <button type="button" onClick={onOpenHistory} className={link}>
              {a.allRuns}
            </button>
          </div>

          {memoryOpen && (
            <div className="mt-5 animate-overlay-in">
              <MemoryPanel
                memory={memory}
                onAddRule={onAddMemoryRule}
                onRemoveRule={onRemoveMemoryRule}
                onAddFact={onAddMemoryFact}
                onDeleteFact={onDeleteMemoryFact}
              />
            </div>
          )}

          {runs.length > 0 && (
            <ul className="mt-5">
              {runs.map((run) => (
                <li key={run.id}>
                  <button type="button" onClick={() => void rerun(run.id)} title={a.runAgain} className="group w-full h-8 flex items-center gap-2.5 text-left">
                    <span className={`w-1.5 h-1.5 flex-shrink-0 rounded-full ${OUTCOME_DOT[run.outcome] ?? 'bg-zinc-500'}`} />
                    <span className="min-w-0 flex-1 truncate text-[13px] text-zinc-400 group-hover:text-zinc-100 transition-colors">{run.goal}</span>
                    <span className="flex-shrink-0 text-[12px] text-zinc-600">{FLOW_NAMES[run.kind]}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </div>
  );
};
