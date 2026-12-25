import React, { useState } from 'react';
import { CircleCheck, CircleX, GitBranch } from 'lucide-react';
import type { PullChecks } from '../../../src/types/subchat.js';

/* What the pull request screens share: a colour for each branch, people, and how the checks went. */

/** One for each line beside the base branch; no red, which stands for something failing. */
export const LANE_COLORS = ['#5b8def', '#3fa37a', '#b660cf', '#c97f22', '#7467ee', '#0f9fa8'];
export const laneStyle = (color?: string) => (color ? { '--lane': color } : {}) as React.CSSProperties;

/** A branch's name in its colour; without one it is quiet, as for the base branch. */
export const BranchChip: React.FC<{ name: string; color?: string; icon?: boolean; className?: string }> = ({ name, color, icon, className = '' }) => (
  <span
    title={name}
    style={laneStyle(color)}
    className={`inline-flex h-[22px] min-w-0 max-w-[260px] items-center gap-1.5 rounded-[7px] px-1.5 text-[12px] leading-none ${
      color
        ? 'bg-[color-mix(in_srgb,var(--lane)_15%,transparent)] text-[color-mix(in_srgb,var(--lane)_70%,var(--fg-overlay))]'
        : 'bg-fg/[0.07] text-zinc-300'
    } ${className}`}
  >
    {icon && <GitBranch size={13} className="flex-shrink-0" aria-hidden />}
    <span className="truncate">{name}</span>
  </span>
);

/** Someone's picture, or their first letter where there is none. */
export const Person: React.FC<{ name: string; src?: string; size: number; className?: string; style?: React.CSSProperties }> = ({ name, src, size, className = '', style }) => {
  const [broken, setBroken] = useState<string>();
  return (
    <span
      title={name || undefined}
      style={{ width: size, height: size, fontSize: Math.max(9.5, Math.round(size * 0.42)), ...style }}
      className={`flex flex-shrink-0 select-none items-center justify-center overflow-hidden rounded-full bg-[color-mix(in_srgb,var(--fg-overlay)_12%,var(--popover))] font-medium text-zinc-200 ${className}`}
    >
      {src && broken !== src
        ? <img src={src} alt="" draggable={false} referrerPolicy="no-referrer" onError={() => setBroken(src)} className="h-full w-full object-cover" />
        : (name.trim()[0] ?? '?').toLocaleUpperCase()}
    </span>
  );
};

/** How a pull request's checks are doing: a bar while they run, then one line. Nothing without checks. */
export const ChecksNote: React.FC<{ checks?: PullChecks; tr: boolean }> = ({ checks, tr }) => {
  if (!checks?.total) return null;
  const { total, done, failed } = checks;
  const text = failed
    ? tr ? `${failed} kontrol başarısız` : `${failed} ${failed === 1 ? 'check' : 'checks'} failed`
    : done < total
      ? tr ? `Kontroller ${done}/${total}` : `Checking ${done}/${total}`
      : tr ? 'Kontroller geçti' : 'Checks passed';
  return (
    <span className="flex flex-shrink-0 items-center gap-2 text-[12px] tabular-nums text-zinc-400">
      {done < total ? (
        <span className="h-1 w-14 overflow-hidden rounded-full bg-fg/[0.1]" role="progressbar" aria-label={text} aria-valuenow={done} aria-valuemin={0} aria-valuemax={total}>
          <span
            className={`block h-full rounded-full transition-[width] duration-500 ${failed ? 'bg-red-500' : 'bg-[linear-gradient(90deg,#d9603b,#e9a04f)]'}`}
            style={{ width: `${Math.max(8, (done / total) * 100)}%` }}
          />
        </span>
      ) : failed ? (
        <CircleX size={15} className="text-red-400 light:text-red-600" aria-hidden />
      ) : (
        <CircleCheck size={15} className="text-emerald-400 light:text-emerald-600" aria-hidden />
      )}
      {text}
    </span>
  );
};

/** What to know before merging: checks that failed or still run. Ends in a space, for the question after it. */
export const mergeAdvice = (checks: PullChecks | undefined, tr: boolean): string =>
  checks?.failed
    ? tr ? `${checks.failed} kontrol başarısız. ` : `${checks.failed} ${checks.failed === 1 ? 'check' : 'checks'} failed. `
    : checks && checks.done < checks.total
      ? tr ? 'Kontroller hâlâ sürüyor. ' : 'Checks are still running. '
      : '';
