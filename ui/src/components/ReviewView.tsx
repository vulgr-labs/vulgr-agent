import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Check, ChevronDown, ChevronsUpDown, MoreHorizontal, Search, X } from 'lucide-react';
import { fileDiffText, parseGitDiff, type DiffFile } from './DiffViewer.js';
import { CommitBox } from './CommitBox.js';
import { useI18n } from '../i18n/index.js';

/*
 * Full-width review of the working tree: changed files and the commit on the left, the
 * selected file's diff on the right. Less-used actions sit in a menu above each side.
 * It covers the area under a column's header (the terminals, or the chat), which stay
 * mounted below it.
 */

interface ReviewViewProps {
  diff: string;
  branch: string | null;
  cwd?: string;
  onClose: () => void;
  onRefresh?: () => void;
  onRevertFile?: (file: string) => void;
  onRevertAll?: () => void;
  onCommitted?: () => void;
  onReviewWithAgent?: () => void;
  /** Opens the file in the editor. */
  onEditFile?: (file: string) => void;
}

const STATUS: Record<DiffFile['status'], { label: string; tone: string; tr: string; en: string }> = {
  M: { label: 'M', tone: 'text-amber-400/70', tr: 'Değişti', en: 'Modified' },
  A: { label: 'A', tone: 'text-emerald-400/70', tr: 'Eklendi', en: 'Added' },
  D: { label: 'D', tone: 'text-red-400/70', tr: 'Silindi', en: 'Deleted' },
  R: { label: 'R', tone: 'text-sky-400/70', tr: 'Yeniden adlandırıldı', en: 'Renamed' },
};

const splitPath = (p: string) => {
  const i = p.lastIndexOf('/');
  return i < 0 ? { dir: '', name: p } : { dir: p.slice(0, i), name: p.slice(i + 1) };
};

const iconBtn =
  'w-7 h-7 flex items-center justify-center rounded-md text-zinc-500 hover:text-zinc-100 hover:bg-fg/[0.06] transition-colors';

type MenuItem = { label: string; run: () => void; danger?: boolean; on?: boolean; disabled?: boolean };

/** A plain list of actions behind a ⋯ button. */
const ActionMenu: React.FC<{ label: string; items: MenuItem[] }> = ({ label, items }) => {
  const [open, setOpen] = useState(false);
  return (
    <div className="relative">
      <button type="button" onClick={() => setOpen((v) => !v)} className={iconBtn} title={label} aria-label={label} aria-expanded={open}>
        <MoreHorizontal size={15} />
      </button>
      {open && (
        <>
          <div className="fixed inset-0 z-40" onClick={() => setOpen(false)} />
          <div role="menu" className="absolute right-0 top-full mt-1.5 z-50 min-w-[200px] rounded-xl border border-fg/10 bg-base-elevated shadow-[0_18px_40px_-12px_rgba(0,0,0,0.8)] p-1.5">
            {items.map((item) => (
              <button
                key={item.label}
                type="button"
                role="menuitem"
                disabled={item.disabled}
                onClick={() => {
                  setOpen(false);
                  item.run();
                }}
                className={`w-full h-8 flex items-center justify-between gap-3 px-2 rounded-md text-left text-[13px] whitespace-nowrap transition-colors disabled:opacity-40 enabled:hover:bg-fg/[0.06] ${
                  item.danger ? 'text-red-300' : 'text-zinc-200'
                }`}
              >
                {item.label}
                {item.on && <Check size={13} className="text-zinc-300" />}
              </button>
            ))}
          </div>
        </>
      )}
    </div>
  );
};

/** "+12 −3", leaving out a side that is zero. */
const Counts: React.FC<{ add: number; del: number }> = ({ add, del }) => (
  <span className="flex-shrink-0 font-mono text-[11px] tabular-nums">
    {add > 0 && <span className="text-emerald-400/80">+{add}</span>}
    {add > 0 && del > 0 && ' '}
    {del > 0 && <span className="text-red-400/80">−{del}</span>}
  </span>
);

export const ReviewView: React.FC<ReviewViewProps> = ({
  diff,
  branch,
  cwd,
  onClose,
  onRefresh,
  onRevertFile,
  onRevertAll,
  onCommitted,
  onReviewWithAgent,
  onEditFile,
}) => {
  const { t, lang } = useI18n();
  const isTr = lang === 'tr';
  const files = useMemo(() => parseGitDiff(diff), [diff]);
  const [selected, setSelected] = useState<string | null>(null);
  const [filter, setFilter] = useState('');
  const [foldedDirs, setFoldedDirs] = useState<Set<string>>(new Set());
  const [wrap, setWrap] = useState(false);
  const [copied, setCopied] = useState(false);
  const [commitOpen, setCommitOpen] = useState(false);
  const diffScroll = useRef<HTMLDivElement>(null);

  const totals = useMemo(
    () => files.reduce((a, f) => ({ add: a.add + f.additions, del: a.del + f.deletions }), { add: 0, del: 0 }),
    [files]
  );

  const q = filter.trim().toLowerCase();
  const shown = useMemo(() => (q ? files.filter((f) => f.filename.toLowerCase().includes(q)) : files), [files, q]);

  // Folders in path order, each with its files; a flat list of folders reads faster than a deep tree.
  const groups = useMemo(() => {
    const map = new Map<string, DiffFile[]>();
    for (const f of shown) {
      const { dir } = splitPath(f.filename);
      if (!map.has(dir)) map.set(dir, []);
      map.get(dir)!.push(f);
    }
    return [...map.entries()].sort(([a], [b]) => a.localeCompare(b));
  }, [shown]);
  const order = useMemo(() => groups.flatMap(([, fs]) => fs), [groups]);

  // Keep the selection when the diff refreshes; fall back to the first file.
  useEffect(() => {
    if (!order.length) return setSelected(null);
    if (!selected || !order.some((f) => f.filename === selected)) setSelected(order[0].filename);
  }, [order, selected]);

  const index = order.findIndex((f) => f.filename === selected);
  const file = index >= 0 ? order[index] : null;
  const go = (step: number) => {
    if (!order.length) return;
    const next = order[(Math.max(index, 0) + step + order.length) % order.length];
    setSelected(next.filename);
  };

  useEffect(() => {
    diffScroll.current?.scrollTo({ top: 0 });
    setCopied(false);
  }, [selected]);

  // j / k step through files, Esc closes; not while typing.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      if (el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.isContentEditable)) return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === 'Escape') {
        if (commitOpen) setCommitOpen(false);
        else onClose();
      } else if (e.key === 'j') go(1);
      else if (e.key === 'k') go(-1);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const copy = () => {
    if (!file) return;
    navigator.clipboard.writeText(fileDiffText(file));
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  const closeButton = (
    <button type="button" onClick={onClose} className={iconBtn} title={isTr ? 'Kapat (Esc)' : 'Close (Esc)'} aria-label={isTr ? 'Kapat' : 'Close'}>
      <X size={15} />
    </button>
  );
  const listMenu: MenuItem[] = [
    ...(onReviewWithAgent ? [{ label: isTr ? 'Ajana incelet' : 'Ask an agent to review', run: onReviewWithAgent }] : []),
    ...(onRefresh ? [{ label: isTr ? 'Yenile' : 'Refresh', run: onRefresh }] : []),
    ...(onRevertAll ? [{ label: t.dock.discardAll, run: onRevertAll, danger: true }] : []),
  ];
  const fileMenu: MenuItem[] = file
    ? [
        { label: isTr ? 'Satırları kaydır' : 'Wrap lines', run: () => setWrap((v) => !v), on: wrap },
        { label: copied ? (isTr ? 'Kopyalandı' : 'Copied') : t.workspace.copyDiff, run: copy },
        ...(onEditFile && file.status !== 'D' ? [{ label: isTr ? 'Dosyayı düzenle' : 'Edit file', run: () => onEditFile(file.filename) }] : []),
        ...(onRevertFile ? [{ label: t.workspace.revertFile, run: () => onRevertFile(file.filename), danger: true }] : []),
      ]
    : [];

  return (
    // z-30: above the terminal's command dock (z-20), which comes later in the DOM.
    <div className="absolute inset-0 z-30 flex bg-base-app animate-overlay-in">
      {files.length === 0 ? (
        <div className="relative flex-1 flex flex-col items-center justify-center text-center px-6">
          <div className="absolute top-1.5 right-3">{closeButton}</div>
          <p className="text-[14px] text-zinc-300">{t.workspace.treeClean}</p>
          <p className="mt-1 text-[13px] text-zinc-500 max-w-xs">{t.workspace.treeCleanHint}</p>
        </div>
      ) : (
        <>
          {/* What changed, and committing it */}
          <aside className="relative w-[264px] flex-shrink-0 flex flex-col border-r border-line">
            <div className="h-10 flex-shrink-0 flex items-center justify-between gap-2 pl-3.5 pr-1.5">
              <span className="flex items-baseline gap-2 min-w-0 text-[13px] text-zinc-200">
                <span className="truncate">{isTr ? `${files.length} dosya` : `${files.length} ${files.length === 1 ? 'file' : 'files'}`}</span>
                <Counts add={totals.add} del={totals.del} />
              </span>
              {listMenu.length > 0 && <ActionMenu label={isTr ? 'Diğer' : 'More'} items={listMenu} />}
            </div>
            <label className="mx-2 h-8 flex-shrink-0 flex items-center gap-2 px-1.5 rounded-lg cursor-text hover:bg-fg/[0.05] focus-within:bg-fg/[0.05] transition-colors">
              <Search size={13} className="text-zinc-500 flex-shrink-0" />
              <input
                value={filter}
                onChange={(e) => setFilter(e.target.value)}
                placeholder={isTr ? 'Filtrele' : 'Filter'}
                aria-label={isTr ? 'Dosya filtrele' : 'Filter files'}
                className="flex-1 min-w-0 bg-transparent text-[13px] text-zinc-200 placeholder:text-zinc-600 outline-none"
              />
            </label>
            <div className="flex-1 min-h-0 overflow-y-auto px-2 pt-2 pb-2" role="listbox" aria-label={isTr ? 'Değişen dosyalar' : 'Changed files'}>
              {groups.map(([dir, fs]) => {
                const folded = !q && foldedDirs.has(dir);
                return (
                  <div key={dir || '.'} className="mb-2">
                    {dir && (
                      <button
                        type="button"
                        onClick={() =>
                          setFoldedDirs((prev) => {
                            const next = new Set(prev);
                            if (next.has(dir)) next.delete(dir);
                            else next.add(dir);
                            return next;
                          })
                        }
                        aria-expanded={!folded}
                        className="group w-full h-6 flex items-center justify-between gap-1 px-1.5 text-left font-mono text-[11px] text-zinc-600 hover:text-zinc-300 transition-colors"
                        title={dir}
                      >
                        <span className="min-w-0 truncate" dir="rtl">
                          <bdi>{dir}</bdi>
                        </span>
                        <ChevronDown size={11} className={`flex-shrink-0 transition-transform duration-150 group-hover:opacity-100 ${folded ? '-rotate-90' : 'opacity-0'}`} />
                      </button>
                    )}
                    {!folded &&
                      fs.map((f) => {
                        const active = f.filename === selected;
                        const st = STATUS[f.status ?? 'M'];
                        return (
                          <button
                            key={f.filename}
                            type="button"
                            role="option"
                            aria-selected={active}
                            onClick={() => setSelected(f.filename)}
                            title={`${f.filename} · ${isTr ? st.tr : st.en}`}
                            className={`w-full h-7 flex items-center gap-2 px-1.5 rounded-md text-left text-[13px] transition-colors ${
                              active ? 'bg-fg/[0.07] text-zinc-100' : 'text-zinc-400 hover:bg-fg/[0.04] hover:text-zinc-200'
                            }`}
                          >
                            <span className={`truncate flex-1 ${f.status === 'D' ? 'line-through decoration-zinc-600' : ''}`}>{splitPath(f.filename).name}</span>
                            {f.status !== 'M' && f.status && <span className={`flex-shrink-0 font-mono text-[10px] ${st.tone}`}>{st.label}</span>}
                            <Counts add={f.additions} del={f.deletions} />
                          </button>
                        );
                      })}
                  </div>
                );
              })}
              {!order.length && <p className="px-1.5 py-4 text-[12px] text-zinc-600">{isTr ? 'Eşleşen dosya yok' : 'No matching files'}</p>}
            </div>
            <div className="relative flex-shrink-0 p-2">
              <button
                type="button"
                onClick={() => setCommitOpen((v) => !v)}
                aria-expanded={commitOpen}
                title={t.dock.commitPushHint}
                className="w-full h-8 rounded-lg bg-zinc-100 text-zinc-900 text-[13px] font-medium hover:bg-zinc-200 transition-colors"
              >
                {t.dock.commitPush}
              </button>
              {commitOpen && (
                <>
                  <div className="fixed inset-0 z-40" onClick={() => setCommitOpen(false)} />
                  <div className="absolute left-2 bottom-full mb-1 z-50 w-[420px] rounded-xl border border-fg/10 bg-base-elevated shadow-[0_18px_40px_-12px_rgba(0,0,0,0.8)] p-3.5">
                    <CommitBox
                      cwd={cwd}
                      autoFocus
                      compact
                      branch={branch}
                      fileCount={files.length}
                      onDone={() => {
                        setCommitOpen(false);
                        onCommitted?.();
                      }}
                    />
                  </div>
                </>
              )}
            </div>
          </aside>

          {/* The selected file's diff */}
          <section className="flex-1 min-w-0 flex flex-col">
            {file && (
              <>
                <div className="h-10 flex-shrink-0 flex items-center justify-between gap-3 pl-4 pr-1.5 border-b border-line">
                  <div className="flex items-center gap-3 min-w-0">
                    <span className="min-w-0 truncate font-mono text-[12px]" dir="rtl" title={file.filename}>
                      {/* rtl so a long folder truncates at its start, keeping the name */}
                      <bdi>
                        {splitPath(file.filename).dir && <span className="text-zinc-600">{splitPath(file.filename).dir}/</span>}
                        <span className="text-zinc-100">{splitPath(file.filename).name}</span>
                      </bdi>
                    </span>
                    {file.status === 'R' && <span className="flex-shrink-0 font-mono text-[11px] text-zinc-600 truncate">← {file.oldPath}</span>}
                    <Counts add={file.additions} del={file.deletions} />
                  </div>
                  <div className="flex items-center gap-1 flex-shrink-0">
                    <span className="mr-2 font-mono text-[11px] tabular-nums text-zinc-600" title={isTr ? 'J ve K ile gezin' : 'Move with J and K'}>
                      {index + 1}/{order.length}
                    </span>
                    <ActionMenu label={isTr ? 'Dosya işlemleri' : 'File actions'} items={fileMenu} />
                    {closeButton}
                  </div>
                </div>
                <div ref={diffScroll} className="flex-1 min-h-0 overflow-auto font-mono text-[12px] leading-5 select-text">
                  <div className={`py-2 ${wrap ? '' : 'w-max min-w-full'}`}>
                    {file.hunks.map((h, hi) => (
                      <div key={hi} className={hi > 0 ? 'mt-3' : ''}>
                        <div
                          className="flex items-center h-7 text-[11px] text-zinc-600"
                          title={h.unmodifiedBefore ? t.workspace.unmodifiedLines(h.unmodifiedBefore) : undefined}
                        >
                          <span className="w-[92px] flex-shrink-0 flex items-center justify-end gap-1 pr-3 select-none">
                            {h.unmodifiedBefore ? (
                              <>
                                <ChevronsUpDown size={11} />
                                {h.unmodifiedBefore}
                              </>
                            ) : null}
                          </span>
                          <span className="pl-5 truncate">{h.header.replace(/^@@[^@]*@@\s?/, '') || h.header}</span>
                        </div>
                        {h.lines.map((l, li) => {
                          const add = l.type === 'add';
                          const del = l.type === 'del';
                          return (
                            <div key={li} className={`flex ${add ? 'bg-emerald-500/[0.07]' : del ? 'bg-red-500/[0.07]' : ''}`}>
                              <span className="w-[92px] flex-shrink-0 flex select-none tabular-nums text-[11px] text-zinc-700">
                                <span className="w-1/2 text-right">{l.oldNum ?? ''}</span>
                                <span className="w-1/2 pr-3 text-right">{l.newNum ?? ''}</span>
                              </span>
                              <span className={`w-5 flex-shrink-0 text-center select-none ${add ? 'text-emerald-400/80' : del ? 'text-red-400/80' : ''}`}>
                                {add ? '+' : del ? '−' : ''}
                              </span>
                              <span
                                className={`flex-1 pr-6 ${wrap ? 'whitespace-pre-wrap break-all' : 'whitespace-pre'} ${
                                  add ? 'text-zinc-100' : del ? 'text-zinc-400' : 'text-zinc-500'
                                }`}
                              >
                                {l.text || ' '}
                              </span>
                            </div>
                          );
                        })}
                      </div>
                    ))}
                    {file.hunks.length === 0 && (
                      <p className="px-4 py-6 text-[13px] text-zinc-500 font-sans">
                        {isTr ? 'Bu dosyada gösterilecek satır yok (ikili dosya ya da sadece izin değişikliği).' : 'No lines to show (a binary file or a mode change only).'}
                      </p>
                    )}
                  </div>
                </div>
              </>
            )}
          </section>
        </>
      )}
    </div>
  );
};
