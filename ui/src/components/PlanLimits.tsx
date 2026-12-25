import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { RefreshCw, RotateCcw } from 'lucide-react';
import { CHAT_AGENT_IDS, agentLabel, type ChatAgentId } from '../../../src/types/agents.js';
import { AgentMark } from './AgentLogo.js';

interface LimitBucket {
  window: '5h' | 'weekly';
  remainingPercent: number; // 0 to 100
  usedPercent: number;      // 0 to 100
  resetTime?: string;
}

interface AgentCliLimits {
  agent: string;
  groupName: string;
  /** Missing when the CLI doesn't report that window (Cursor reports none). */
  fiveHour?: LimitBucket;
  weekly?: LimitBucket;
  /** Subscription plan, when the CLI tells it. */
  plan?: string;
}

const RING = 2 * Math.PI * 7;
const PANEL_WIDTH = 264;
const EDGE = 8;

/** These write their numbers down during every run, so reading them is cheap; the others have to be asked. */
const REPORTED: ChatAgentId[] = ['claude', 'codex'];
/** Antigravity has a quota per model family; families that share one come back as the same group. */
const AGY_FAMILIES = ['gemini', 'claude', 'gpt'];
/** These never tell numbers; they share one line at the end. */
const SILENT: ChatAgentId[] = ['cursor', 'opencode', 'gemini', 'custom'];

async function readLimits(agent: ChatAgentId, force: boolean): Promise<AgentCliLimits[]> {
  const models = agent === 'agy' ? AGY_FAMILIES : [undefined];
  const found: Array<AgentCliLimits | null | undefined> = await Promise.all(
    models.map(async (model) => window.warpApi?.getAgentLimits?.(agent, model, force).catch(() => null))
  );
  return [...new Map(found.flatMap((l) => (l ? [[l.groupName, l] as const] : []))).values()];
}

const isMetered = (entry: AgentCliLimits) => !!(entry.fiveHour || entry.weekly);

/** How long until a window starts over ("2h 14m", "3d 4h"), and the exact moment. */
function resetLabel(iso: string | undefined, tr: boolean): { short: string; full: string } | null {
  const at = iso ? new Date(iso) : null;
  if (!at || !(at.getTime() > Date.now())) return null;
  const minutes = Math.ceil((at.getTime() - Date.now()) / 60_000);
  const [d, h, m] = [Math.floor(minutes / 1440), Math.floor(minutes / 60) % 24, minutes % 60];
  const [day, hour, minute] = tr ? [' g', ' sa', ' dk'] : ['d', 'h', 'm'];
  const parts = d ? [`${d}${day}`, h && `${h}${hour}`] : [h && `${h}${hour}`, m && `${m}${minute}`];
  const exact = at.toLocaleString(tr ? 'tr-TR' : 'en-US', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
  return { short: parts.filter(Boolean).join(' '), full: tr ? `Sıfırlanma: ${exact}` : `Resets ${exact}` };
}

/** One plan window: what's left, a thin bar, and how long until it starts over. */
const LimitCell: React.FC<{ label: string; bucket?: LimitBucket; tr: boolean }> = ({ label, bucket, tr }) => {
  if (!bucket) return <div />;
  const left = Math.max(0, Math.min(100, bucket.remainingPercent));
  const reset = resetLabel(bucket.resetTime, tr);
  const [text, fill] = left <= 15 ? ['text-rose-400', 'bg-rose-400'] : left <= 35 ? ['text-amber-400', 'bg-amber-400'] : ['text-zinc-100', 'bg-sky-500'];
  return (
    <div className="min-w-0 tabular-nums" title={reset?.full}>
      <div className="flex items-baseline justify-between text-[11px] leading-4">
        <span className="text-zinc-500">{label}</span>
        <span className={`text-[12px] font-medium ${text}`}>{tr ? `%${left}` : `${left}%`}</span>
      </div>
      <div
        role="progressbar"
        aria-label={label}
        aria-valuenow={left}
        aria-valuemin={0}
        aria-valuemax={100}
        className="mt-1 h-[3px] overflow-hidden rounded-full bg-fg/[0.1]"
      >
        <div className={`h-full rounded-full transition-[width] duration-500 ease-out motion-reduce:transition-none ${fill}`} style={{ width: `${left}%` }} />
      </div>
      {reset && (
        <div className="mt-1 flex items-center gap-1 whitespace-nowrap text-[10.5px] leading-[14px] text-zinc-500">
          <RotateCcw size={9} aria-hidden />
          {reset.short}
        </div>
      )}
    </div>
  );
};

/** Both windows of a plan side by side. */
const LimitPair: React.FC<{ entry: AgentCliLimits; tr: boolean }> = ({ entry, tr }) => (
  <div className="mt-1.5 grid grid-cols-2 gap-x-5">
    <LimitCell label={tr ? '5 saat' : '5 hours'} bucket={entry.fiveHour} tr={tr} />
    <LimitCell label={tr ? 'Hafta' : 'Week'} bucket={entry.weekly} tr={tr} />
  </div>
);

/**
 * The plans of every connected agent. The ring shows the window closest to its limit;
 * pointing at it (or pressing it) lists what each agent has left.
 */
export const PlanLimits: React.FC<{ tr: boolean }> = ({ tr }) => {
  const [agents, setAgents] = useState<ChatAgentId[]>([]);
  /** No entry: still asking. */
  const [limits, setLimits] = useState<Partial<Record<ChatAgentId, AgentCliLimits[]>>>({});
  const [refreshing, setRefreshing] = useState(false);
  const [spot, setSpot] = useState<{ left: number; bottom: number } | null>(null);
  const button = useRef<HTMLButtonElement>(null);
  const leaveTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  const read = useCallback(
    (list: ChatAgentId[], force = false) =>
      Promise.all(
        list.map(async (agent) => {
          const found = await readLimits(agent, force);
          setLimits((prev) => ({ ...prev, [agent]: found }));
        })
      ),
    []
  );
  const refresh = useCallback(async (force = false) => {
    const available: Record<string, boolean> | null | undefined = await window.warpApi?.getAvailableAgents?.().catch(() => null);
    if (!available) return;
    const connected = CHAT_AGENT_IDS.filter((id) => available[id]);
    setAgents(connected);
    await read(connected, force);
  }, [read]);

  useEffect(() => {
    void refresh();
    const onUsage = () => void read(REPORTED);
    const off = window.warpApi?.onUsageUpdated?.(onUsage);
    window.addEventListener('vulgr:runs-changed', onUsage);
    return () => {
      off?.();
      window.removeEventListener('vulgr:runs-changed', onUsage);
      clearTimeout(leaveTimer.current);
    };
  }, [refresh, read]);

  const open = spot !== null;
  const show = () => {
    clearTimeout(leaveTimer.current);
    if (open || !button.current) return;
    const box = button.current.getBoundingClientRect();
    // It grows upwards, so numbers that arrive late never cover the ring.
    setSpot({
      left: Math.max(EDGE, Math.min(box.right - PANEL_WIDTH, window.innerWidth - PANEL_WIDTH - EDGE)),
      bottom: window.innerHeight - box.top + 4,
    });
    void refresh();
  };
  const hide = () => {
    clearTimeout(leaveTimer.current);
    setSpot(null);
  };
  useEffect(() => {
    if (!open) return;
    window.addEventListener('resize', hide);
    window.addEventListener('blur', hide);
    return () => {
      window.removeEventListener('resize', hide);
      window.removeEventListener('blur', hide);
    };
  }, [open]);

  if (agents.length === 0) return null;

  const used = Math.max(
    0,
    ...agents.flatMap((agent) => limits[agent] ?? []).flatMap((l) => [l.fiveHour?.usedPercent ?? 0, l.weekly?.usedPercent ?? 0])
  );
  const title = tr ? 'Kalan kullanım' : 'Usage left';

  const silent = agents.filter((agent) => SILENT.includes(agent) && !limits[agent]?.some(isMetered));

  return (
    <span
      className="flex-shrink-0"
      onMouseEnter={show}
      onMouseLeave={() => { leaveTimer.current = setTimeout(hide, 150); }}
      onBlur={hide}
      onKeyDown={(e) => {
        if (e.key !== 'Escape' || !open) return;
        e.stopPropagation();
        hide();
      }}
    >
      <button
        ref={button}
        type="button"
        onClick={show}
        aria-expanded={open}
        aria-label={tr ? `${title}. En dolu sınır: %${used}` : `${title}. Fullest limit: ${used}%`}
        className={`w-7 h-7 flex items-center justify-center rounded-md transition-colors ${open ? 'bg-fg/[0.06]' : 'hover:bg-fg/[0.05]'}`}
      >
        <svg width="18" height="18" viewBox="0 0 18 18" fill="none" strokeWidth="2" className="-rotate-90" aria-hidden>
          <circle cx="9" cy="9" r="7" stroke="currentColor" className="text-fg/[0.16]" />
          {used > 0 && (
            <circle
              cx="9"
              cy="9"
              r="7"
              stroke="currentColor"
              strokeLinecap="round"
              strokeDasharray={`${(used / 100) * RING} ${RING}`}
              className={used >= 85 ? 'text-rose-400' : used >= 65 ? 'text-amber-400' : 'text-sky-500'}
            />
          )}
        </svg>
      </button>
      {spot && createPortal(
        <div
          role="region"
          aria-label={title}
          onMouseDown={(e) => e.preventDefault()}
          style={{ ...spot, width: PANEL_WIDTH, maxHeight: `calc(100vh - ${spot.bottom + EDGE}px)` }}
          className="floating-menu fixed z-[100] overflow-y-auto animate-menu-in origin-bottom-right select-none font-sans"
        >
          <div className="flex h-7 items-center justify-between pl-2.5 pr-1 text-[12px] text-zinc-500">
            {title}
            <button
              type="button"
              onClick={() => {
                setRefreshing(true);
                void refresh(true).finally(() => setRefreshing(false));
              }}
              disabled={refreshing}
              title={tr ? 'Yenile' : 'Refresh'}
              aria-label={tr ? 'Yenile' : 'Refresh'}
              className="w-6 h-6 flex items-center justify-center rounded-md hover:text-zinc-200 hover:bg-fg/[0.08] transition-colors disabled:opacity-40"
            >
              <RefreshCw size={11} className={refreshing ? 'animate-spin' : ''} aria-hidden />
            </button>
          </div>
          <ul className="space-y-4 px-2.5 pb-2.5 pt-1">
            {agents.filter((agent) => !silent.includes(agent)).map((agent) => {
              const name = agentLabel(agent);
              const metered = limits[agent]?.filter(isMetered) ?? [];
              return (
                <li key={agent}>
                  <div className="flex items-center gap-2 text-[12.5px] leading-[18px]">
                    <AgentMark id={agent} name={name} size={14} />
                    <span className="min-w-0 truncate font-medium text-zinc-100">{name}</span>
                    {metered.length === 0 && (
                      <span className="ml-auto flex-shrink-0 text-[11px] text-zinc-500">
                        {!limits[agent] ? (tr ? 'Sorgulanıyor…' : 'Checking…') : agent === 'agy' ? (tr ? 'Alınamadı' : 'Unavailable') : tr ? 'Henüz veri yok' : 'No data yet'}
                      </span>
                    )}
                  </div>
                  {metered.map((entry) => (
                    <div key={entry.groupName} className="[&+&]:mt-3">
                      {agent === 'agy' && (
                        <div className="mt-1 truncate text-[11px] leading-4 text-zinc-400">{entry.groupName.replace(/\s*models?$/i, '').replace(/ and /i, ', ')}</div>
                      )}
                      <LimitPair entry={entry} tr={tr} />
                    </div>
                  ))}
                </li>
              );
            })}
          </ul>
          {silent.length > 0 && (
            <div className="mx-2.5 flex items-center gap-3 border-t border-fg/[0.07] py-2 text-[11px] text-zinc-500">
              <span className="flex min-w-0 flex-1 flex-wrap items-center gap-x-3 gap-y-1">
                {silent.map((agent) => (
                  <span key={agent} className="flex items-center gap-1.5">
                    <AgentMark id={agent} name={agentLabel(agent)} size={11} className="opacity-60" />
                    {agentLabel(agent)}
                  </span>
                ))}
              </span>
              <span className="flex-shrink-0">{tr ? 'Kota bilgisi yok' : 'No quota info'}</span>
            </div>
          )}
        </div>,
        document.body
      )}
    </span>
  );
};
