import React, { useRef, useState } from 'react';
import { GitBranch } from 'lucide-react';
import { toast } from 'sonner';
import { Spinner } from '@/components/ui/spinner.js';
import { useI18n } from '../i18n/index.js';

const IS_MAC = typeof navigator !== 'undefined' && /Mac/i.test(navigator.platform);
/** Git's convention for a summary line; past it the counter turns amber. */
const SUBJECT_MAX = 72;

export interface CommitOutcome {
  committed: boolean;
  pushed: boolean;
}

/** A message's first line and the rest, the way git reads it. */
const split = (message: string) => {
  const [first = '', ...rest] = message.split('\n');
  return { subject: first, body: rest.join('\n').replace(/^\n+/, '') };
};

/**
 * A commit message as a summary line and an optional description, written by
 * hand or by an AI agent from the changes, then committed, or committed and pushed.
 */
export const CommitBox: React.FC<{
  cwd?: string;
  initialMessage?: string;
  /** Called after a commit went through (pushed or not). */
  onDone?: (outcome: CommitOutcome) => void;
  autoFocus?: boolean;
  compact?: boolean;
  /** Shown above the fields, so it's clear where the commit goes. */
  branch?: string | null;
  fileCount?: number;
}> = ({ cwd, initialMessage = '', onDone, autoFocus, compact, branch, fileCount }) => {
  const { t, lang } = useI18n();
  const c = t.commit;
  const isTr = lang === 'tr';
  const [subject, setSubject] = useState(() => split(initialMessage).subject);
  const [body, setBody] = useState(() => split(initialMessage).body);
  const [writing, setWriting] = useState(false);
  const [busy, setBusy] = useState<'commit' | 'push' | null>(null);
  const [aiNote, setAiNote] = useState('');
  const subjectRef = useRef<HTMLInputElement>(null);

  const message = body.trim() ? `${subject.trim()}\n\n${body.trim()}` : subject.trim();
  const ready = !!subject.trim() && !writing && !busy;

  const writeWithAi = async () => {
    setWriting(true);
    setAiNote('');
    try {
      const res = await window.warpApi?.suggestCommitMessage?.({ cwd });
      if (res?.message) {
        const m = split(res.message);
        setSubject(m.subject);
        setBody(m.body);
        setAiNote(c.aiWrote(res.agent ?? 'AI'));
        requestAnimationFrame(() => subjectRef.current?.focus());
      } else if (res?.error === 'no-changes') toast.info(c.aiNoChanges);
      else if (res?.error === 'no-agent') toast.error(c.aiNoAgent);
      else toast.error(c.aiFailed(res?.detail ?? ''));
    } catch (err: any) {
      toast.error(c.aiFailed(err?.message ?? ''));
    } finally {
      setWriting(false);
    }
  };

  const commit = async (push: boolean) => {
    if (!ready) return;
    setBusy(push ? 'push' : 'commit');
    try {
      const res = await window.warpApi?.commitAndPush?.({ message, push, cwd });
      if (!res?.committed) {
        toast.error(c.commitFailed(res?.error ?? ''));
        return;
      }
      if (push && !res.pushed) toast.error(c.pushFailed(res.error ?? ''));
      else toast.success(push ? c.pushed : c.committed);
      setSubject('');
      setBody('');
      setAiNote('');
      onDone?.({ committed: true, pushed: !!res.pushed });
    } finally {
      setBusy(null);
    }
  };

  // ⌘↵ commits, ⌘⇧↵ commits and pushes, from either field.
  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
      e.preventDefault();
      void commit(e.shiftKey);
    }
  };

  const mod = IS_MAC ? '⌘' : 'Ctrl+';
  const over = subject.length > SUBJECT_MAX;

  return (
    <div className="flex flex-col gap-3 text-[12px]">
      {(branch || fileCount != null) && (
        <div className="flex items-center justify-between text-zinc-500">
          <span className="flex items-center gap-1.5">
            {isTr ? 'Commit hedefi' : 'Committing to'}
            {branch && (
              <span className="flex items-center gap-1 font-mono text-[11px] text-zinc-300">
                <GitBranch size={11} /> {branch}
              </span>
            )}
          </span>
          {fileCount != null && (
            <span className="tabular-nums">{isTr ? `${fileCount} dosya` : `${fileCount} ${fileCount === 1 ? 'file' : 'files'}`}</span>
          )}
        </div>
      )}

      {/* One field, two parts: the summary line and the description under it */}
      <div
        className={`rounded-lg bg-fg/[0.04] transition-colors focus-within:bg-fg/[0.06] ${writing ? 'opacity-60' : ''}`}
      >
        <div className="flex items-center gap-2 pr-3">
          <input
            ref={subjectRef}
            autoFocus={autoFocus}
            value={subject}
            onChange={(e) => {
              setSubject(e.target.value);
              setAiNote('');
            }}
            onKeyDown={onKeyDown}
            placeholder={isTr ? 'Özet' : 'Summary'}
            aria-label={isTr ? 'Commit özeti' : 'Commit summary'}
            disabled={writing}
            className="flex-1 min-w-0 h-9 px-3 bg-transparent text-[13px] text-zinc-100 placeholder:text-zinc-600 outline-none"
          />
          {subject.length > 50 && (
            <span className={`text-[11px] tabular-nums ${over ? 'text-amber-400' : 'text-zinc-600'}`} title={isTr ? 'Özet en fazla 72 karakter olmalı' : 'Keep the summary within 72 characters'}>
              {SUBJECT_MAX - subject.length}
            </span>
          )}
        </div>
        <div className="h-px bg-line mx-3" />
        <textarea
          value={body}
          rows={compact ? 3 : 4}
          onChange={(e) => {
            setBody(e.target.value);
            setAiNote('');
          }}
          onKeyDown={onKeyDown}
          placeholder={isTr ? 'Açıklama (isteğe bağlı)' : 'Description (optional)'}
          aria-label={isTr ? 'Commit açıklaması' : 'Commit description'}
          disabled={writing}
          className="block w-full resize-none px-3 py-2 bg-transparent text-[12px] leading-relaxed text-zinc-300 placeholder:text-zinc-600 outline-none"
        />
      </div>

      {aiNote && <p className="-mt-1 text-[11px] text-zinc-500">{aiNote}</p>}

      <div className="flex items-center gap-2">
        <button
          type="button"
          disabled={writing || !!busy}
          onClick={() => void writeWithAi()}
          title={c.aiHint}
          className="flex items-center gap-2 h-8 px-2 -ml-2 rounded-md text-zinc-400 hover:text-zinc-100 hover:bg-white/[0.05] transition-colors disabled:opacity-40 disabled:hover:bg-transparent"
        >
          {writing && <Spinner />}
          {writing ? c.aiWriting : isTr ? 'Mesajı yazdır' : 'Write message'}
        </button>
        <div className="ml-auto flex items-center gap-2">
          <button
            type="button"
            disabled={!ready}
            onClick={() => void commit(false)}
            title={`${mod}↵`}
            className="flex items-center gap-2 h-8 px-3 rounded-md text-zinc-300 hover:text-zinc-100 hover:bg-fg/[0.06] transition-colors disabled:opacity-40 disabled:hover:bg-transparent"
          >
            {busy === 'commit' && <Spinner />}
            {c.commit}
          </button>
          <button
            type="button"
            disabled={!ready}
            onClick={() => void commit(true)}
            title={`${mod}⇧↵`}
            className="btn-accent flex items-center gap-2 h-8 px-3 font-semibold disabled:opacity-40 disabled:cursor-not-allowed"
          >
            {busy === 'push' && <Spinner />}
            {c.commitPush}
          </button>
        </div>
      </div>

      {!compact && (
        <p className="-mt-1 text-right text-[11px] text-zinc-600">
          <kbd className="font-mono">{mod}↵</kbd> commit · <kbd className="font-mono">{mod}⇧↵</kbd> commit &amp; push
        </p>
      )}
    </div>
  );
};
