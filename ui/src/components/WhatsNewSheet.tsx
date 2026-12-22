import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ArrowUpRight, ChevronLeft, ChevronRight, X } from 'lucide-react';
import { useI18n } from '../i18n/index.js';
import { notesUpTo, noteFromRelease, type ReleaseNote, type Text, type WhatsNewAction } from '../whatsNew.js';
import { DRAG, NO_DRAG } from './WindowChrome.js';

/**
 * Release notes as a quiet full-window page: one release at a time in a single column, stepped
 * through with the arrows (or ← →), each line tagged New, Improved or Fixed.
 */
export const WhatsNewSheet: React.FC<{
  version: string;
  onClose: () => void;
  onAction: (to: WhatsNewAction) => void;
}> = ({ version, onClose, onAction }) => {
  const { lang } = useI18n();
  const isTr = lang === 'tr';
  const tx = (t: Text) => (isTr ? t.tr : t.en);
  // This version's own notes, or (when the app has none for it) the ones from its GitHub release.
  const local = notesUpTo(version);
  const hasOwn = local[0]?.version === version;
  const [remote, setRemote] = useState<ReleaseNote | null | 'loading'>(hasOwn ? null : 'loading');
  useEffect(() => {
    if (hasOwn) return;
    let live = true;
    void Promise.resolve(window.warpApi?.getReleaseNotes?.(version))
      .then((lines: string[] | null | undefined) => live && setRemote(lines?.length ? noteFromRelease(version, lines) : null))
      .catch(() => live && setRemote(null));
    return () => {
      live = false;
    };
  }, [version, hasOwn]);
  const notes = remote && remote !== 'loading' ? [remote, ...local] : local;
  const [index, setIndex] = useState(0);
  const note = notes[index];
  const bodyRef = useRef<HTMLDivElement>(null);

  // Takes the keyboard: focus moves in, Escape closes it and nothing behind it.
  const sheetRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  const lastRef = useRef(0);
  lastRef.current = notes.length - 1;
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    sheetRef.current?.focus({ preventScroll: true });
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
        // Left goes to a newer release, right to an older one, as the arrows on the page do.
        e.preventDefault();
        e.stopImmediatePropagation();
        setIndex((i) => Math.max(0, Math.min(lastRef.current, i + (e.key === 'ArrowRight' ? 1 : -1))));
        return;
      }
      if (e.key !== 'Escape') return;
      e.preventDefault();
      e.stopImmediatePropagation();
      closeRef.current();
    };
    window.addEventListener('keydown', onKey, true);
    return () => {
      window.removeEventListener('keydown', onKey, true);
      previous?.focus?.({ preventScroll: true });
    };
  }, []);

  // In a block: scrollTo returns a promise now, and React would call an effect's return value on cleanup.
  useEffect(() => {
    void bodyRef.current?.scrollTo({ top: 0 });
  }, [index]);

  if (!note) {
    if (remote !== 'loading') return null;
    return createPortal(
      <div className="fixed inset-0 z-[80] flex items-center justify-center bg-shell font-sans text-[13px] text-zinc-500 animate-overlay-in" style={NO_DRAG}>
        {isTr ? 'Sürüm notları yükleniyor…' : 'Loading release notes…'}
      </div>,
      document.body
    );
  }
  const date = new Intl.DateTimeFormat(isTr ? 'tr-TR' : 'en-US', { day: 'numeric', month: 'long', year: 'numeric' }).format(
    new Date(`${note.date}T12:00:00`)
  );
  const labels = { new: isTr ? 'Yeni' : 'New', improved: isTr ? 'İyileştirildi' : 'Improved', fixed: isTr ? 'Düzeltildi' : 'Fixed' };
  const ROW = 'grid grid-cols-[96px_1fr] gap-x-4 py-4 max-[560px]:grid-cols-1 max-[560px]:gap-y-1';
  const tag = (label: string, lit?: boolean) => (
    <span className={`pt-[3px] font-mono text-[10.5px] uppercase tracking-[0.06em] ${lit ? 'text-signal' : 'text-zinc-600'}`}>{label}</span>
  );
  const step = 'w-7 h-7 flex items-center justify-center rounded-md text-zinc-500 enabled:hover:text-zinc-100 enabled:hover:bg-fg/[0.06] disabled:opacity-30 transition-colors';

  return createPortal(
    <div
      ref={bodyRef}
      className="fixed inset-0 z-[80] overflow-y-auto overscroll-contain [scrollbar-gutter:stable] bg-shell font-sans animate-overlay-in"
      style={NO_DRAG}
    >
      <div className="fixed inset-x-0 top-0 h-10" style={DRAG} />
      <button
        type="button"
        onClick={onClose}
        aria-label={isTr ? 'Kapat' : 'Close'}
        style={NO_DRAG}
        className="fixed top-2 right-3 z-10 w-7 h-7 flex items-center justify-center rounded-md text-zinc-500 hover:text-zinc-100 hover:bg-fg/[0.06] transition-colors"
      >
        <X size={15} />
      </button>

      <div
        ref={sheetRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-label={isTr ? 'Sürüm notları' : 'Release notes'}
        className="mx-auto w-[min(600px,88vw)] pt-[14vh] pb-16 outline-none"
      >
        <div className="flex items-center gap-1 -ml-2 font-mono text-[12px] text-zinc-500">
          <button
            type="button"
            onClick={() => setIndex((i) => i - 1)}
            disabled={index === 0}
            aria-label={isTr ? 'Daha yeni sürüm' : 'Newer release'}
            className={step}
          >
            <ChevronLeft size={15} />
          </button>
          <button
            type="button"
            onClick={() => setIndex((i) => i + 1)}
            disabled={index === notes.length - 1}
            aria-label={isTr ? 'Daha eski sürüm' : 'Older release'}
            className={step}
          >
            <ChevronRight size={15} />
          </button>
          <span className="ml-2 text-zinc-300">{note.version}</span>
          <span className="ml-2 font-sans text-[12.5px]">{date}</span>
        </div>

        <div key={note.version} className="animate-overlay-in">
          <h2 className="mt-5 text-[28px] leading-[1.2] font-medium tracking-[-0.02em] text-zinc-100 text-balance">{tx(note.title)}</h2>
          {note.summary && <p className="mt-3 text-[14px] leading-relaxed text-zinc-500">{tx(note.summary)}</p>}

          <ul className="mt-9 divide-y divide-line border-y border-line">
            {note.highlights.map((h, i) => (
              <li key={i} className={ROW}>
                {tag(labels[h.kind], h.kind === 'new')}
                <div className="min-w-0">
                  <h3 className="text-[14px] text-zinc-100">{tx(h.title)}</h3>
                  <p className="mt-1 text-[13px] leading-[1.6] text-zinc-500 select-text">{tx(h.body)}</p>
                  {h.action && (
                    <button
                      type="button"
                      onClick={() => onAction(h.action!.to)}
                      className="mt-2 inline-flex items-center gap-1 text-[13px] text-zinc-300 hover:text-white transition-colors"
                    >
                      {tx(h.action.label)}
                      <ArrowUpRight size={13} />
                    </button>
                  )}
                </div>
              </li>
            ))}
            {(note.fixes ?? []).map((f, i) => (
              <li key={i} className={ROW}>
                {tag(labels.fixed)}
                <p className="text-[13px] leading-[1.6] text-zinc-400 select-text">{tx(f)}</p>
              </li>
            ))}
          </ul>
        </div>

        <button
          type="button"
          onClick={() => void window.warpApi?.openUpdateRelease?.()}
          className="mt-6 inline-flex items-center gap-1 text-[12.5px] text-zinc-600 hover:text-zinc-200 transition-colors"
        >
          {isTr ? 'GitHub’da tüm sürümler' : 'All releases on GitHub'}
          <ArrowUpRight size={13} />
        </button>
      </div>
    </div>,
    document.body
  );
};
