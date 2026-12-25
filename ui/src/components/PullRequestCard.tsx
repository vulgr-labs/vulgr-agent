import React, { useMemo, useRef, useState } from 'react';
import { motion } from 'motion/react';
import { Bot, Diff, ExternalLink, FileDiff, GitBranch, GitCommitHorizontal, GitMerge, ListChecks, UserRound } from 'lucide-react';
import { toast } from 'sonner';
import { Spinner } from '@/components/ui/spinner.js';
import type { PullChecks, PullDetail, RepositoryPull } from '../../../src/types/subchat.js';
import { parseGitDiff } from './DiffViewer.js';
import { ChecksNote, laneStyle, mergeAdvice, Person } from './GitParts.js';
import { Added, CARD_EDGE, CARD_ROW, CARD_RULE, CardWaiting, Description, DoneNote, Fact, FACE, FileChanges, LINE, LINES, primaryButton, Removed, since, StepLine, tintedButton, Unfold } from './RepositoryParts.js';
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

  const again = () => {
    setStep('choose');
    requestAnimationFrame(() => back.current?.focus());
  };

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
    <StepLine step={step} asking={step !== 'choose'} locked={busy || step === 'done'} onBack={again}>
      {step === 'done' ? (
        <DoneNote>{tr ? `${base} dalına birleşti` : `Merged into ${base}`}</DoneNote>
      ) : step === 'merge' ? (
        <div role="alertdialog" aria-label={tr ? 'Birleştirmeyi onayla' : 'Confirm the merge'} className="flex w-full min-w-0 items-center gap-2">
          <span className="min-w-0 flex-1 text-zinc-300">{mergeAdvice(checks, tr)}{tr ? `Tek commit olarak ${base} dalına birleşsin mi?` : `Squash and merge into ${base}?`}</span>
          <ToolButton autoFocus disabled={busy} onClick={() => void accept()} className={`h-8 px-3.5 ${primaryButton}`}>{busy ? <Spinner /> : <GitMerge />}{tr ? 'Birleştir' : 'Merge'}</ToolButton>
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
          <ToolButton disabled={busy || !note.trim()} onClick={() => void send()} className={`h-8 px-3.5 ${primaryButton}`}>{busy && <Spinner />}{tr ? 'Gönder' : 'Send'}</ToolButton>
          <ToolButton disabled={busy} onClick={() => setStep('choose')} className="h-8 px-3.5">{tr ? 'Vazgeç' : 'Cancel'}</ToolButton>
        </>
      ) : (
        <>
          <ToolButton disabled={!!blocked || !pull.sha} onClick={() => setStep('merge')} className={`h-8 px-3.5 ${primaryButton}`}>{tr ? 'Kabul et' : 'Accept'}</ToolButton>
          <ToolButton ref={back} onClick={() => setStep('back')} className="h-8 px-3.5">{tr ? 'Geri gönder' : 'Send back'}</ToolButton>
          <span className="ml-auto flex h-8 items-center gap-0.5 text-zinc-400">
            <ToolIconButton label={tr ? 'Değişiklikleri satır satır gör' : 'See the changes line by line'} onClick={onRead}><FileDiff size={15} /></ToolIconButton>
            {canDelegate && <ToolIconButton label={tr ? 'Yorumları ve düşen kontrolleri ajana düzelttir' : 'Have an agent fix the comments and failing checks'} onClick={onFix}><Bot size={15} /></ToolIconButton>}
            <ToolIconButton label={tr ? 'GitHub’da aç' : 'Open on GitHub'} onClick={() => onOpen(pull.url)}><ExternalLink size={14} /></ToolIconButton>
          </span>
        </>
      )}
    </StepLine>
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
  const files = useMemo(() => parseGitDiff(detail.diff ?? '').map(({ filename, additions, deletions }) => ({ file: filename, additions, deletions })).sort((a, b) => b.additions + b.deletions - a.additions - a.deletions), [detail.diff]);
  const { pull, summary, body, reviewers } = detail;
  const blocked = pull.draft
    ? tr ? 'Taslak; önce GitHub’da incelemeye açılmalı.' : 'A draft: it has to be marked ready on GitHub first.'
    : detail.mergeable === false
      ? tr ? `${base} ile çakışıyor; önce çakışmalar çözülmeli.` : `It conflicts with ${base}; those have to be solved first.`
      : '';

  return (
    <motion.div variants={LINES} initial="hidden" animate="shown">
      {body && (
        <motion.div variants={LINE} className="pb-3">
          <Description body={body} summary={summary} tr={tr} />
        </motion.div>
      )}
      <motion.div variants={LINE}><FileChanges files={files} total={Math.max(detail.files, files.length)} tr={tr} onRead={onRead} /></motion.div>
      <motion.dl variants={LINE} className={`${CARD_RULE} grid grid-cols-2 gap-x-6 py-2`}>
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
      <span className={`absolute size-[10px] -translate-x-1/2 -translate-y-1/2 rounded-full border-[1.75px] bg-popover transition-[border-color,opacity] duration-300 ${aside ? 'opacity-0' : ''}`} style={{ left: -0.5, top: CARD_ROW / 2 - 1, borderColor: open ? color : `color-mix(in srgb, ${color} 60%, var(--popover))` }} aria-hidden />
      <header onPointerEnter={onNear} onClick={onToggle} className="flex cursor-default items-center gap-3" style={{ height: CARD_ROW - 2, paddingLeft: CARD_EDGE - 1 }}>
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
          className={`min-w-[70px] transition-colors duration-300 ${open || quiet ? '' : tintedButton}`}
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
                : <CardWaiting label={tr ? 'Pull request yükleniyor' : 'Loading the pull request'} />}
          </div>
        </Unfold>
      </div>
    </article>
  );
}
