import React, { useMemo, useState } from 'react';
import type { FileEdit } from '../types/warp.js';

export type DiffLine = { kind: 'same' | 'add' | 'del'; text: string };

// Above this many line pairs the LCS table gets expensive; such edits show as removed + added.
const LCS_MAX_CELLS = 250_000;

/** Line diff of two texts (longest common subsequence), unchanged lines included. */
export function lineDiff(before: string, after: string): DiffLine[] {
  const a = before ? before.split('\n') : [];
  const b = after ? after.split('\n') : [];
  if (a.length * b.length > LCS_MAX_CELLS) {
    return [...a.map((text) => ({ kind: 'del' as const, text })), ...b.map((text) => ({ kind: 'add' as const, text }))];
  }
  // lcs[i][j] = common lines between a[i..] and b[j..]
  const lcs = Array.from({ length: a.length + 1 }, () => new Uint32Array(b.length + 1));
  for (let i = a.length - 1; i >= 0; i--) {
    for (let j = b.length - 1; j >= 0; j--) {
      lcs[i][j] = a[i] === b[j] ? lcs[i + 1][j + 1] + 1 : Math.max(lcs[i + 1][j], lcs[i][j + 1]);
    }
  }
  const out: DiffLine[] = [];
  let i = 0;
  let j = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) {
      out.push({ kind: 'same', text: a[i] });
      i++;
      j++;
    } else if (lcs[i + 1][j] >= lcs[i][j + 1]) {
      out.push({ kind: 'del', text: a[i++] });
    } else {
      out.push({ kind: 'add', text: b[j++] });
    }
  }
  while (i < a.length) out.push({ kind: 'del', text: a[i++] });
  while (j < b.length) out.push({ kind: 'add', text: b[j++] });
  return out;
}

/** Lines added and removed across all of an edit's pieces. */
export function editStats(edit: FileEdit): { added: number; removed: number } {
  let added = 0;
  let removed = 0;
  for (const h of edit.hunks) {
    for (const l of lineDiff(h.before, h.after)) {
      if (l.kind === 'add') added++;
      else if (l.kind === 'del') removed++;
    }
  }
  return { added, removed };
}

const FOLDED_LINES = 14;

// Tints and text from the theme, so the card reads on dark and light themes alike.
const ROW: Record<DiffLine['kind'], string> = {
  same: 'text-zinc-500',
  add: 'bg-emerald-500/[0.12] text-zinc-100',
  del: 'bg-red-500/[0.12] text-zinc-100',
};
const SIGN_COLOR: Record<DiffLine['kind'], string> = { same: '', add: 'text-emerald-500', del: 'text-red-500' };
const SIGN: Record<DiffLine['kind'], string> = { same: ' ', add: '+', del: '−' };

/** One file's change as a diff card: path and +/− counts on top, the changed lines below (long ones fold). */
export const FileDiff: React.FC<{ edit: FileEdit; isTr?: boolean; onOpen?: (path: string) => void }> = ({
  edit,
  isTr = false,
  onOpen,
}) => {
  const [expanded, setExpanded] = useState(false);
  const pieces = useMemo(() => edit.hunks.map((h) => lineDiff(h.before, h.after)), [edit]);
  const { added, removed } = useMemo(() => {
    let add = 0;
    let del = 0;
    for (const p of pieces) for (const l of p) l.kind === 'add' ? add++ : l.kind === 'del' && del++;
    return { added: add, removed: del };
  }, [pieces]);
  const total = pieces.reduce((n, p) => n + p.length, 0) + Math.max(0, pieces.length - 1);
  const folded = !expanded && total > FOLDED_LINES;

  const name = edit.path.split(/[\\/]/).pop() || edit.path;
  const dir = edit.path.slice(0, edit.path.length - name.length);

  // Pieces in order, a gap row between them, cut at the fold.
  const rows: Array<DiffLine | 'gap'> = [];
  pieces.forEach((p, k) => {
    if (k > 0) rows.push('gap');
    rows.push(...p);
  });
  const shown = folded ? rows.slice(0, FOLDED_LINES) : rows;

  return (
    <div className="rounded-[10px] border border-fg/[0.08] bg-base-raised overflow-hidden">
      <div className="flex items-center gap-2 h-8 pl-3 pr-2 border-b border-fg/[0.05] text-[12px] min-w-0">
        <button
          type="button"
          onClick={() => onOpen?.(edit.path)}
          disabled={!onOpen}
          title={edit.path}
          className="min-w-0 flex items-baseline gap-1.5 text-left enabled:hover:underline decoration-zinc-600 underline-offset-2"
        >
          <span className="font-medium text-zinc-200 truncate">{name}</span>
          {dir && <span className="font-mono text-[10.5px] text-zinc-600 truncate">{dir}</span>}
        </button>
        {edit.created && (
          <span className="flex-none px-1.5 rounded-[4px] bg-emerald-500/10 text-[10.5px] text-emerald-300">
            {isTr ? 'yeni' : 'new'}
          </span>
        )}
        <span className="ml-auto flex-none font-mono text-[11px] tabular-nums">
          {added > 0 && <span className="text-emerald-500">+{added}</span>}
          {added > 0 && removed > 0 && ' '}
          {removed > 0 && <span className="text-red-500">−{removed}</span>}
        </span>
      </div>
      <div className="relative font-mono text-[11.5px] leading-[19px] overflow-x-auto">
        {shown.map((row, i) =>
          row === 'gap' ? (
            <div key={i} className="h-[19px] pl-3 text-zinc-700 select-none">⋯</div>
          ) : (
            <div key={i} className={`flex min-w-max ${ROW[row.kind]}`}>
              <span className={`w-6 flex-none text-center select-none ${SIGN_COLOR[row.kind]}`}>{SIGN[row.kind]}</span>
              <span className="whitespace-pre pr-4">{row.text || ' '}</span>
            </div>
          )
        )}
        {folded && <div className="pointer-events-none absolute inset-x-0 bottom-0 h-10 bg-gradient-to-t from-base-raised to-transparent" />}
      </div>
      {total > FOLDED_LINES && (
        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          className="w-full h-7 border-t border-fg/[0.05] text-[11px] text-zinc-500 hover:text-zinc-200 hover:bg-fg/[0.02] transition-colors"
        >
          {expanded
            ? isTr
              ? 'Daralt'
              : 'Collapse'
            : isTr
              ? `${total - FOLDED_LINES} satır daha`
              : `${total - FOLDED_LINES} more lines`}
        </button>
      )}
    </div>
  );
};
