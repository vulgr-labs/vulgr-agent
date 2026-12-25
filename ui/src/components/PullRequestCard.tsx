import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion, type Transition, type Variants } from 'motion/react';
import { Bot, Check, ChevronRight, Diff, ExternalLink, FileDiff, GitBranch, GitCommitHorizontal, GitMerge, ListChecks, UserRound } from 'lucide-react';
import { toast } from 'sonner';
import { Spinner } from '@/components/ui/spinner.js';
import type { PullChecks, PullDetail, RepositoryPull } from '../../../src/types/subchat.js';
import { Markdown } from '../zeron/Markdown.js';
import { parseGitDiff } from './DiffViewer.js';
import { ChecksNote, laneStyle, mergeAdvice, Person } from './GitParts.js';
import { ToolButton, ToolError, ToolIconButton } from './ToolParts.js';
import { subchatError } from './subchatCopy.js';

/*
 * A pull request in the timeline: one line while it waits, and a card in the same place once it is
 * being looked at. The face, the title and the button stay where they are; the rest unfolds under them.
 */

export interface PullState {
  detail?: PullDetail;
  error?: string;
}

/** Height of the line, which is also the head of the card. */
export const PULL_ROW = 64;
/** The card's edge stands this far to the left of the face. */
export const CARD_EDGE = 15;
const FACE = 34;
const MOST_FILES = 4;
const BAR = 88;

const UNFOLD: Transition = { type: 'spring', duration: 0.5, bounce: 0.14 };
const LINES: Variants = { shown: { transition: { staggerChildren: 0.055, delayChildren: 0.06 } } };
const LINE: Variants = { hidden: { opacity: 0, y: 10 }, shown: { opacity: 1, y: 0, transition: { type: 'spring', duration: 0.45, bounce: 0.1 } } };

/** "1h ago" */
function since(at: string | undefined, tr: boolean): string {
  const minutes = Math.round((Date.now() - Date.parse(at ?? '')) / 60_000);
  if (!Number.isFinite(minutes)) return '';
  const say = new Intl.RelativeTimeFormat(tr ? 'tr' : 'en', { style: 'narrow', numeric: 'auto' });
  if (minutes < 60) return say.format(-Math.max(minutes, 1), 'minute');
  return minutes < 48 * 60 ? say.format(-Math.round(minutes / 60), 'hour') : say.format(-Math.round(minutes / 1440), 'day');
}

/** As tall as what is in it, and gliding there when that changes. */
function Unfold({ open, onHeight, children }: { open: boolean; onHeight: (height: number) => void; children: React.ReactNode }) {
  const inner = useRef<HTMLDivElement>(null);
  const [height, setHeight] = useState<number>();
  const [kept, setKept] = useState(open);
  const still = useReducedMotion();
  if (open && !kept) setKept(true);
  useLayoutEffect(() => {
    const el = inner.current;
    if (!el) return;
    const measure = () => setHeight(el.offsetHeight);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [kept]);
  useEffect(() => { onHeight(open ? height ?? 0 : 0); }, [height, onHeight, open]);
  return (
    <motion.div
      className="overflow-hidden"
      initial={false}
      animate={{ height: open ? height ?? 0 : 0 }}
      transition={still ? { duration: 0 } : open ? UNFOLD : { type: 'spring', duration: 0.38, bounce: 0 }}
      onAnimationComplete={() => { if (!open) setKept(false); }}
    >
      {kept && <div ref={inner} className={`transition-opacity duration-150 ${open ? '' : 'opacity-0'}`}>{children}</div>}
    </motion.div>
  );
}

/** Added and removed lines as two strokes; the longest stands for the file that changed most. */
function ChangeBar({ add, del, most, delay }: { add: number; del: number; most: number; delay: number }) {
  const total = add + del;
  const length = total ? Math.max(10, BAR * Math.sqrt(total / Math.max(most, 1))) : 0;
  const red = del ? (add ? Math.min(Math.max(5, (length * del) / total), length - 5) : length) : 0;
  const stroke = 'block h-[5px] origin-left rounded-full';
  return (
    <span className="flex flex-shrink-0 items-center gap-[3px]" style={{ width: BAR + 3 }} aria-hidden>
      {add > 0 && <motion.span className={`${stroke} bg-[#45a86c]`} style={{ width: length - red }} initial={{ scaleX: 0 }} animate={{ scaleX: 1 }} transition={{ type: 'spring', duration: 0.6, bounce: 0.1, delay }} />}
      {del > 0 && <motion.span className={`${stroke} bg-[#dc6240]`} style={{ width: red }} initial={{ scaleX: 0 }} animate={{ scaleX: 1 }} transition={{ type: 'spring', duration: 0.4, bounce: 0.1, delay: delay + 0.18 }} />}
    </span>
  );
}

const Added = ({ n }: { n: number }) => <span className="text-emerald-400 light:text-emerald-700">+{n}</span>;
const Removed = ({ n }: { n: number }) => <span className="text-red-400 light:text-red-600">−{n}</span>;

const Fact: React.FC<{ label: string; icon: React.ReactNode; title?: string; children: React.ReactNode }> = ({ label, icon, title, children }) => (
  <div className="flex h-7 min-w-0 items-center">
    <dt className="w-[86px] flex-shrink-0 text-zinc-500">{label}</dt>
    <dd className="flex min-w-0 items-center gap-2 tabular-nums text-zinc-100 [&>svg]:size-[15px] [&>svg]:flex-shrink-0" title={title}>{icon}<span className="min-w-0 truncate">{children}</span></dd>
  </div>
);

const primary = 'border-transparent bg-[#3b6fe6] text-white hover:bg-[#2f61d6] hover:text-white dark:border-transparent dark:bg-[#3b6fe6] dark:hover:bg-[#2f61d6]';

/** The last line of the card: accept or send back, each asked about in the same place. */
function Decision({ pull, base, checks, blocked, tr, canDelegate, onMerge, onMerged, onSendBack, onRead, onFix, onOpen }: {
  pull: RepositoryPull;
  base: string;
  checks?: PullChecks;
  /** Why it can't be merged now. */
  blocked: string;
  tr: boolean;
  canDelegate: boolean;
  onMerge: () => Promise<void>;
  onMerged: () => void;
  onSendBack: (note: string) => Promise<void>;
  onRead: () => void;
  onFix: () => void;
  onOpen: (url: string) => void;
}) {
  const [step, setStep] = useState<'choose' | 'merge' | 'back' | 'done'>('choose');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const back = useRef<HTMLButtonElement>(null);

  // Escape takes back the question first; the card (which looks for `data-asking`) and then the window come after it.
  useEffect(() => {
    if (step === 'choose') return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      e.stopPropagation();
      if (busy || step === 'done') return;
      setStep('choose');
      requestAnimationFrame(() => back.current?.focus());
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [busy, step]);

  const accept = async () => {
    setBusy(true);
    try {
      await onMerge();
      setStep('done');
      window.setTimeout(onMerged, 1150);
    } catch (err) {
      toast.error(subchatError(err, tr));
      setStep('choose');
    } finally {
      setBusy(false);
    }
  };
  const send = async () => {
    if (!note.trim() || busy) return;
    setBusy(true);
    try {
      await onSendBack(note.trim());
    } catch (err) {
      toast.error(subchatError(err, tr));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="relative" data-asking={step === 'choose' ? undefined : ''}>
      <AnimatePresence mode="popLayout" initial={false}>
        <motion.div
          key={step}
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -6, transition: { duration: 0.1 } }}
          transition={{ type: 'spring', duration: 0.35, bounce: 0.1 }}
          className="flex w-full min-w-0 items-end gap-2"
        >
          {step === 'done' ? (
            <span role="status" className="flex h-8 items-center gap-2.5 text-zinc-100">
              <motion.span initial={{ scale: 0 }} animate={{ scale: 1 }} transition={{ type: 'spring', duration: 0.5, bounce: 0.45 }} className="flex size-5 items-center justify-center rounded-full bg-[#45a86c] text-white">
                <Check size={13} strokeWidth={3} />
              </motion.span>
              {tr ? `${base} dalına birleşti` : `Merged into ${base}`}
            </span>
          ) : step === 'merge' ? (
            <div role="alertdialog" aria-label={tr ? 'Birleştirmeyi onayla' : 'Confirm the merge'} className="flex w-full min-w-0 items-center gap-2">
              <span className="min-w-0 flex-1 text-zinc-300">{mergeAdvice(checks, tr)}{tr ? `Tek commit olarak ${base} dalına birleşsin mi?` : `Squash and merge into ${base}?`}</span>
              <ToolButton autoFocus disabled={busy} onClick={() => void accept()} className={`h-8 px-3.5 ${primary}`}>{busy ? <Spinner /> : <GitMerge />}{tr ? 'Birleştir' : 'Merge'}</ToolButton>
              <ToolButton disabled={busy} onClick={() => setStep('choose')} className="h-8 px-3.5">{tr ? 'Vazgeç' : 'Cancel'}</ToolButton>
            </div>
          ) : step === 'back' ? (
            <>
              <textarea
                autoFocus
                rows={1}
                value={note}
                maxLength={10_000}
                disabled={busy}
                onChange={(e) => setNote(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key !== 'Enter' || e.shiftKey || e.nativeEvent.isComposing) return;
                  e.preventDefault();
                  void send();
                }}
                placeholder={tr ? 'Ne değişmeli?' : 'What should change?'}
                aria-label={tr ? 'Geri gönderme notu' : 'Note to send back'}
                className="block max-h-32 min-h-8 min-w-0 flex-1 resize-none rounded-[8px] border border-[#5b8def] bg-fg/[0.03] px-2.5 py-[5.5px] text-[13px] leading-[19px] text-zinc-100 shadow-[0_0_0_3px_rgb(91_141_239/0.18)] outline-none [field-sizing:content] placeholder:text-zinc-500"
              />
              <ToolButton disabled={busy || !note.trim()} onClick={() => void send()} className={`h-8 px-3.5 ${primary}`}>{busy && <Spinner />}{tr ? 'Gönder' : 'Send'}</ToolButton>
              <ToolButton disabled={busy} onClick={() => setStep('choose')} className="h-8 px-3.5">{tr ? 'Vazgeç' : 'Cancel'}</ToolButton>
            </>
          ) : (
            <>
              <ToolButton disabled={!!blocked || !pull.sha} onClick={() => setStep('merge')} className={`h-8 px-3.5 ${primary}`}>{tr ? 'Kabul et' : 'Accept'}</ToolButton>
              <ToolButton ref={back} onClick={() => setStep('back')} className="h-8 px-3.5">{tr ? 'Geri gönder' : 'Send back'}</ToolButton>
              <span className="ml-auto flex h-8 items-center gap-0.5 text-zinc-400">
                <ToolIconButton label={tr ? 'Değişiklikleri satır satır gör' : 'See the changes line by line'} onClick={onRead}><FileDiff size={15} /></ToolIconButton>
                {canDelegate && <ToolIconButton label={tr ? 'Yorumları ve düşen kontrolleri ajana düzelttir' : 'Have an agent fix the comments and failing checks'} onClick={onFix}><Bot size={15} /></ToolIconButton>}
                <ToolIconButton label={tr ? 'GitHub’da aç' : 'Open on GitHub'} onClick={() => onOpen(pull.url)}><ExternalLink size={14} /></ToolIconButton>
              </span>
            </>
          )}
        </motion.div>
      </AnimatePresence>
    </div>
  );
}

function Contents({ detail, base, checks, tr, onRead, ...decision }: {
  detail: PullDetail;
  base: string;
  checks?: PullChecks;
  tr: boolean;
  canDelegate: boolean;
  onMerge: () => Promise<void>;
  onMerged: () => void;
  onSendBack: (note: string) => Promise<void>;
  onRead: (file?: string) => void;
  onFix: () => void;
  onOpen: (url: string) => void;
}) {
  const [whole, setWhole] = useState(false);
  const files = useMemo(() => parseGitDiff(detail.diff ?? '').sort((a, b) => b.additions + b.deletions - a.additions - a.deletions), [detail.diff]);
  // One file more than there is room for is shown rather than counted.
  const shown = files.length <= MOST_FILES + 1 ? files : files.slice(0, MOST_FILES);
  const most = files[0] ? files[0].additions + files[0].deletions : 0;
  const rest = Math.max(detail.files, files.length) - shown.length;
  const { pull, summary, body, reviewers } = detail;
  const blocked = pull.draft
    ? tr ? 'Taslak; önce GitHub’da incelemeye açılmalı.' : 'A draft: it has to be marked ready on GitHub first.'
    : detail.mergeable === false
      ? tr ? `${base} ile çakışıyor; önce çakışmalar çözülmeli.` : `It conflicts with ${base}; those have to be solved first.`
      : '';
  const rule = 'border-t border-fg/[0.08]';

  return (
    <motion.div variants={LINES} initial="hidden" animate="shown">
      {body && (
        <motion.div variants={LINE} className="pb-3">
          {whole
            ? <div className="max-h-52 select-text overflow-y-auto overscroll-contain pr-2"><Markdown>{body}</Markdown></div>
            : <p className="line-clamp-3 select-text leading-[20px] text-zinc-300">{summary || (tr ? 'Açıklamada düz yazı yok.' : 'The description has no plain text.')}</p>}
          {(body.length > summary.length + 40 || summary.length > 260) && (
            <button type="button" onClick={() => setWhole(!whole)} className="mt-1 text-[12px] text-zinc-500 outline-none hover:text-zinc-200 focus-visible:underline">
              {whole ? (tr ? 'Kısalt' : 'Show less') : (tr ? 'Tümünü oku' : 'Read all')}
            </button>
          )}
        </motion.div>
      )}
      <motion.ul variants={LINE} className={`${rule} py-1.5`} aria-label={tr ? 'Değişen dosyalar' : 'Changed files'}>
        {shown.map((file, i) => (
          <li key={file.filename}>
            <button type="button" onClick={() => onRead(file.filename)} title={file.filename} className="-mx-2 flex h-[30px] w-[calc(100%+16px)] items-center gap-3 rounded-[8px] px-2 text-left text-zinc-100 outline-none transition-colors hover:bg-fg/[0.05] focus-visible:bg-fg/[0.05]">
              {/* From the right, so a long path loses its start and keeps the name. */}
              <span className="min-w-0 flex-1 truncate text-left" dir="rtl"><bdi>{file.filename}</bdi></span>
              <ChangeBar add={file.additions} del={file.deletions} most={most} delay={0.14 + i * 0.06} />
              <span className="w-11 flex-shrink-0 text-right tabular-nums"><Added n={file.additions} /></span>
              <span className="w-10 flex-shrink-0 text-right tabular-nums"><Removed n={file.deletions} /></span>
            </button>
          </li>
        ))}
        {rest > 0 && (
          <li>
            <button type="button" onClick={() => onRead()} className="-mx-2 flex h-[30px] items-center gap-1 rounded-[8px] px-2 text-zinc-500 outline-none transition-colors hover:bg-fg/[0.05] hover:text-zinc-200 focus-visible:bg-fg/[0.05]">
              {shown.length ? (tr ? `${rest} dosya daha` : `${rest} more ${rest === 1 ? 'file' : 'files'}`) : (tr ? `${rest} dosya` : `${rest} ${rest === 1 ? 'file' : 'files'}`)}<ChevronRight size={14} />
            </button>
          </li>
        )}
        {!shown.length && rest <= 0 && <li className="flex h-[30px] items-center text-zinc-500">{tr ? 'Dosya değiştirmiyor' : 'Changes no files'}</li>}
      </motion.ul>
      <motion.dl variants={LINE} className={`${rule} grid grid-cols-2 gap-x-6 py-2`}>
        <Fact label={tr ? 'Kontroller' : 'Checks'} icon={<ListChecks className={!checks?.total ? 'text-zinc-500' : checks.failed ? 'text-red-400 light:text-red-600' : checks.done < checks.total ? 'text-amber-400 light:text-amber-600' : 'text-emerald-400 light:text-emerald-600'} />}>
          {!checks?.total ? (tr ? 'Yok' : 'None') : checks.failed
            ? `${checks.done - checks.failed}/${checks.total} · ${tr ? `${checks.failed} başarısız` : `${checks.failed} failed`}`
            : `${checks.done}/${checks.total}`}
        </Fact>
        {reviewers.length
          ? <Fact label={tr ? 'Ekip' : 'Team'} icon={<UserRound className="text-[#5b8def]" />} title={reviewers.join(', ')}>{reviewers.join(', ')}</Fact>
          : <Fact label={tr ? 'Dal' : 'Branch'} icon={<GitBranch className="text-[#5b8def]" />} title={pull.branch}>{pull.branch}</Fact>}
        <Fact label={tr ? 'Commit’ler' : 'Commits'} icon={<GitCommitHorizontal className="text-zinc-500" />}>{detail.commits}</Fact>
        <Fact label={tr ? 'Satırlar' : 'Lines'} icon={<Diff className="text-zinc-500" />}><Added n={detail.additions} /> <Removed n={detail.deletions} /></Fact>
      </motion.dl>
      {blocked && <motion.p variants={LINE} className="pb-2 text-[12px] text-amber-300 light:text-amber-800">{blocked}</motion.p>}
      <motion.div variants={LINE} className="pb-4 pt-1.5">
        <Decision pull={pull} base={base} checks={checks} blocked={blocked} tr={tr} onRead={() => onRead()} {...decision} />
      </motion.div>
    </motion.div>
  );
}

const Waiting = ({ tr }: { tr: boolean }) => (
  <div role="status" aria-label={tr ? 'Pull request yükleniyor' : 'Loading the pull request'} className="animate-pulse space-y-3 pb-5 motion-reduce:animate-none [&>span]:block [&>span]:h-2.5 [&>span]:rounded-full [&>span]:bg-fg/[0.08]">
    <span className="w-[82%]" /><span className="w-[58%]" /><span className="!mt-7 w-[44%]" /><span className="w-[52%]" /><span className="!mt-7 w-[70%]" /><span className="w-[64%]" />
  </div>
);

export function PullRequestCard({ pull, base, color, left, open, aside, sentBack, checks, state, tr, canDelegate, onToggle, onNear, onRetry, onHeight, onMerge, onMerged, onSendBack, onRead, onFix, onOpen }: {
  pull: RepositoryPull;
  base: string;
  color: string;
  /** Where the face stands. */
  left: number;
  open: boolean;
  /** Another one is open, over or beside it. */
  aside: boolean;
  /** It was returned with a note, and nothing new has been pushed since. */
  sentBack: boolean;
  checks?: PullChecks;
  state?: PullState;
  tr: boolean;
  canDelegate: boolean;
  onToggle: () => void;
  /** The pointer is over it, so it may be opened next. */
  onNear: () => void;
  onRetry: () => void;
  /** How tall the part under the line is going to be. */
  onHeight: (height: number) => void;
  onMerge: () => Promise<void>;
  onMerged: () => void;
  onSendBack: (note: string) => Promise<void>;
  onRead: (file?: string) => void;
  onFix: () => void;
  onOpen: (url: string) => void;
}) {
  const who = pull.author ?? (tr ? 'Biri' : 'Someone');
  const settled = !checks || (checks.done === checks.total && !checks.failed);
  const quiet = pull.draft || sentBack || !!(checks && checks.done < checks.total);
  const asks = pull.draft ? (tr ? `${who} hâlâ üzerinde çalışıyor` : `${who} is still working on this`)
    : sentBack ? (tr ? `Geri gönderildi, ${who} bekleniyor` : `Sent back, waiting for ${who}`)
      : tr ? `${who} bunu ${base} dalına eklemek istiyor` : `${who} wants to add this to ${base}`;
  const asked = since(pull.createdAt ?? pull.updatedAt, tr);
  const id = 'pull-' + pull.number;

  return (
    <article
      style={{ left: left - CARD_EDGE, ...laneStyle(color) }}
      className={`absolute -right-3 top-0 rounded-[14px] border pr-[11px] text-[13px] transition-[background-color,border-color,box-shadow,left] duration-300 ease-out ${
        open
          ? 'border-[color-mix(in_srgb,var(--lane)_55%,transparent)] bg-[color-mix(in_srgb,var(--fg-overlay)_4%,var(--popover))] shadow-[0_18px_50px_-12px_rgb(0_0_0/0.45),0_4px_14px_-4px_rgb(0_0_0/0.25)] light:bg-popover light:shadow-[0_18px_50px_-14px_rgb(0_0_0/0.22),0_3px_10px_-4px_rgb(0_0_0/0.1)]'
          : 'border-transparent hover:bg-fg/[0.03]'
      }`}
    >
      {/* Where its line arrives. */}
      <span className={`absolute size-[10px] -translate-x-1/2 -translate-y-1/2 rounded-full border-[1.75px] bg-popover transition-[border-color,opacity] duration-300 ${aside ? 'opacity-0' : ''}`} style={{ left: -0.5, top: PULL_ROW / 2 - 1, borderColor: open ? color : `color-mix(in srgb, ${color} 60%, var(--popover))` }} aria-hidden />
      <header onPointerEnter={onNear} onClick={onToggle} className="flex cursor-default items-center gap-3" style={{ height: PULL_ROW - 2, paddingLeft: CARD_EDGE - 1 }}>
        <Person name={who} src={pull.avatar} size={FACE} className="ring-1 ring-fg/[0.12] ring-offset-2 ring-offset-popover" />
        <div className="min-w-0 flex-1">
          <h3 className="truncate text-[13px] font-medium text-zinc-100" title={pull.title}>{pull.title}</h3>
          {/* Both lines stand in one place, and one gives way to the other. */}
          <div className="mt-0.5 grid text-[12px] text-zinc-500 [&>p]:col-start-1 [&>p]:row-start-1 [&>p]:truncate [&>p]:transition-[opacity,transform] [&>p]:duration-300">
            <p className={open ? '-translate-y-1 opacity-0' : ''} aria-hidden={open}>{asks}</p>
            <p className={open ? '' : 'translate-y-1 opacity-0'} aria-hidden={!open}>{tr ? `${who} ${asked} istedi` : `${who} asked ${asked}`} · #{pull.number}</p>
          </div>
        </div>
        <span className={`transition-opacity duration-200 ${open ? 'pointer-events-none opacity-0' : ''}`}>{!settled && <ChecksNote checks={checks} tr={tr} />}</span>
        <ToolButton
          aria-expanded={open}
          aria-controls={id}
          onFocus={onNear}
          onClick={(e) => { e.stopPropagation(); onToggle(); }}
          style={laneStyle('#5b8def')}
          className={`min-w-[70px] transition-colors duration-300 ${open || quiet ? '' : 'border-[color-mix(in_srgb,var(--lane)_30%,transparent)] bg-[color-mix(in_srgb,var(--lane)_16%,transparent)] text-[color-mix(in_srgb,var(--lane)_65%,var(--fg-overlay))] hover:bg-[color-mix(in_srgb,var(--lane)_26%,transparent)] hover:text-[color-mix(in_srgb,var(--lane)_50%,var(--fg-overlay))] dark:border-[color-mix(in_srgb,var(--lane)_30%,transparent)] dark:bg-[color-mix(in_srgb,var(--lane)_16%,transparent)] dark:hover:bg-[color-mix(in_srgb,var(--lane)_26%,transparent)]'}`}
        >
          {open ? (tr ? 'Kapat' : 'Close') : (tr ? 'İncele' : 'Review')}
        </ToolButton>
      </header>
      <div id={id} style={{ paddingLeft: CARD_EDGE - 1 + FACE + 12 }}>
        <Unfold open={open} onHeight={onHeight}>
          {/* Room for focus rings, which the unfolding part would cut off. */}
          <div className="-ml-3 pl-3 pr-1">
            {state?.detail
              ? <Contents detail={state.detail} base={base} checks={checks} tr={tr} canDelegate={canDelegate} onMerge={onMerge} onMerged={onMerged} onSendBack={onSendBack} onRead={onRead} onFix={onFix} onOpen={onOpen} />
              : state?.error
                ? <div className="pb-4"><ToolError action={<ToolButton variant="ghost" onClick={onRetry}>{tr ? 'Yeniden dene' : 'Retry'}</ToolButton>}>{state.error}</ToolError></div>
                : <Waiting tr={tr} />}
          </div>
        </Unfold>
      </div>
    </article>
  );
}
