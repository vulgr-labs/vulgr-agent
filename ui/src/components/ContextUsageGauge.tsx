import { formatTokens } from '../utils/formatTokens.js';
import React, { useState, useEffect, useRef, useMemo } from 'react';
import type { ChatAgentId } from '../types/warp.js';
import type { ChatMessage } from '../types/warp.js';

export interface ContextUsageGaugeProps {
  agent: ChatAgentId;
  model?: string;
  messages: ChatMessage[];
  cwd: string;
  isTr: boolean;
  onRunCompact?: () => void;
}

/** Determines model/agent maximum context window */
export function getMaxContextTokens(agent: ChatAgentId, model?: string): number {
  const m = (model || '').toLowerCase();

  if (m.includes('1m') || m.includes('argon') || m.includes('terra') || m.includes('sol-1m')) {
    return 1_000_000;
  }

  switch (agent) {
    case 'agy':
    case 'gemini':
      return 1_000_000;
    case 'claude':
      if (m.includes('opus') || m.includes('fable')) return 1_000_000;
      return 200_000;
    case 'codex':
      if (m.includes('mini') || m.includes('fast')) return 128_000;
      if (m.includes('terra') || m.includes('sol')) return 1_000_000;
      return 200_000;
    case 'cursor':
      if (m.includes('1m')) return 1_000_000;
      return 200_000;
    case 'opencode':
      return 128_000;
    case 'custom':
      return 128_000;
    default:
      return 200_000;
  }
}

/** Estimates current context consumption in tokens based on conversation */
export function estimateContextTokens(messages: ChatMessage[]): number {
  if (!messages || messages.length === 0) return 0;

  const latestWithTokens = [...messages].reverse().find(
    (m) => m.kind === 'assistant' && typeof m.tokensUsed === 'number' && m.tokensUsed > 0
  );

  let totalChars = 0;
  for (const m of messages) {
    if (m.text) totalChars += m.text.length;
    if (m.activity) {
      for (const act of m.activity) {
        if (act.output) totalChars += act.output.length;
      }
    }
  }
  const estimatedChars = Math.round(totalChars / 3.8);

  if (latestWithTokens?.tokensUsed) {
    return Math.max(latestWithTokens.tokensUsed, estimatedChars);
  }
  return estimatedChars;
}

/**
 * Codex / CLI style segmented meter bar.
 * Clean, borderless discrete tick blocks.
 */
export const SegmentedMeter: React.FC<{
  percent: number;
  segments?: number;
  direction?: 'used' | 'remaining';
  className?: string;
}> = ({ percent, segments = 16, direction = 'used', className = '' }) => {
  const clamped = Math.max(0, Math.min(100, percent));
  const activeCount = Math.round((clamped / 100) * segments);

  return (
    <div
      role="progressbar"
      aria-valuenow={clamped}
      aria-valuemin={0}
      aria-valuemax={100}
      className={`flex items-center gap-[2.5px] w-full select-none ${className}`}
    >
      {Array.from({ length: segments }).map((_, i) => {
        const isActive = i < activeCount;
        let activeClass = 'bg-zinc-200';

        if (direction === 'used') {
          // Higher fullness = warning/danger
          if (clamped >= 85) {
            activeClass = 'bg-rose-400';
          } else if (clamped >= 65) {
            activeClass = 'bg-amber-400';
          } else {
            activeClass = 'bg-zinc-200';
          }
        } else {
          // Remaining quota: lower = warning/danger
          if (clamped < 15) {
            activeClass = 'bg-rose-400';
          } else if (clamped < 35) {
            activeClass = 'bg-amber-400';
          } else {
            activeClass = 'bg-zinc-300';
          }
        }

        return (
          <span
            key={i}
            className={`h-1.5 flex-1 rounded-[0.5px] transition-colors duration-150 ${
              isActive ? activeClass : 'bg-fg/10'
            }`}
          />
        );
      })}
    </div>
  );
};

export const ContextUsageGauge: React.FC<ContextUsageGaugeProps> = ({
  agent,
  model,
  messages,
  isTr,
  onRunCompact,
}) => {
  const [open, setOpen] = useState(false);
  const leaveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => { if (leaveTimerRef.current) clearTimeout(leaveTimerRef.current); }, []);

  const contextTokens = useMemo(() => estimateContextTokens(messages), [messages]);
  const maxContextTokens = useMemo(() => getMaxContextTokens(agent, model), [agent, model]);
  const ratio = Math.max(0, Math.min(1, maxContextTokens > 0 ? contextTokens / maxContextTokens : 0));
  const percent = Math.round(ratio * 100);
  const ringTone = percent >= 85 ? 'text-rose-400' : percent >= 65 ? 'text-amber-400' : 'text-zinc-400';

  const handleMouseEnter = () => {
    if (leaveTimerRef.current) clearTimeout(leaveTimerRef.current);
    setOpen(true);
  };

  const handleMouseLeave = () => {
    leaveTimerRef.current = setTimeout(() => {
      setOpen(false);
    }, 150);
  };

  const radius = 6.5;
  const circumference = 2 * Math.PI * radius;
  // A sliver stays visible on an empty chat so the ring reads as a meter.
  const dashOffset = circumference * (1 - Math.max(ratio, 0.02));

  return (
    <div className="relative flex items-center justify-center" onMouseEnter={handleMouseEnter} onMouseLeave={handleMouseLeave}>
      <button
        type="button"
        aria-expanded={open}
        onClick={handleMouseEnter}
        onKeyDown={(e) => { if (e.key === 'Escape') setOpen(false); }}
        aria-label={
          isTr
            ? `Context doluluğu: %${percent}`
            : `Context fullness: ${percent}%`
        }
        className="h-8 flex items-center gap-2 px-2 rounded-full text-zinc-400 hover:text-zinc-100 hover:bg-fg/[0.06] transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-fg/20"
      >
        <svg width="16" height="16" viewBox="0 0 16 16" className="-rotate-90" aria-hidden="true">
          <circle cx="8" cy="8" r={radius} fill="none" stroke="currentColor" strokeWidth="1.75" className="text-fg/[0.18]" />
          <circle
            cx="8"
            cy="8"
            r={radius}
            fill="none"
            stroke="currentColor"
            strokeWidth="1.75"
            strokeLinecap="round"
            strokeDasharray={circumference}
            strokeDashoffset={dashOffset}
            className={`${ringTone} transition-[stroke-dashoffset] duration-300 ease-out`}
          />
        </svg>
        {percent >= 50 && <span className={`text-[11px] tabular-nums ${ringTone}`}>{percent}%</span>}
      </button>

      {/* Popover Card - Minimalist Codex Terminal Status Readout */}
      {open && (
        <div
          role="region"
          aria-label={isTr ? 'Context penceresi' : 'Context window'}
          onMouseEnter={handleMouseEnter}
          onMouseLeave={handleMouseLeave}
          className="absolute bottom-full right-0 mb-2 w-64 max-h-[min(65vh,28rem)] overflow-y-auto rounded-lg border border-fg/10 bg-base-elevated p-3 shadow-xl backdrop-blur-md z-50 animate-in fade-in zoom-in-95 duration-100 text-[11px]"
        >
          {/* Context Window Section */}
          <div className="space-y-2">
            <div className="flex items-center justify-between text-zinc-400">
              <span className="text-zinc-200 font-medium">
                {isTr ? 'Context penceresi' : 'Context window'}
              </span>
              <span
                className={`text-[11px] tabular-nums ${
                  percent >= 85 ? 'text-rose-400' : percent >= 65 ? 'text-amber-400' : 'text-zinc-400'
                }`}
              >
                %{percent}
              </span>
            </div>

            <SegmentedMeter percent={percent} segments={16} direction="used" />

            <div className="flex items-center justify-between text-[10px] text-zinc-500 tabular-nums">
              <span>{formatTokens(contextTokens)} tok</span>
              <span>{formatTokens(maxContextTokens)} maks</span>
            </div>

            {percent >= 70 && onRunCompact && (
              <div className="flex items-center justify-between pt-1 text-[10px]">
                <span className="text-amber-400/90">{isTr ? 'Bellek alanı kritik' : 'Context full'}</span>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onRunCompact();
                  }}
                  className="text-zinc-300 hover:text-zinc-50 underline cursor-pointer"
                >
                  /compact
                </button>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
