import React, { useEffect, useState } from 'react';
import { ArrowLeft, Bot, ExternalLink, FileDiff, GitMerge, Text, X } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button.js';
import { DialogClose, DialogDescription, DialogTitle } from '@/components/ui/dialog.js';
import { Spinner } from '@/components/ui/spinner.js';
import type { PullChecks, RepositoryPull } from '../../../src/types/subchat.js';
import { Markdown } from '../zeron/Markdown.js';
import { BranchChip, ChecksNote, LANE_COLORS, mergeAdvice, Person } from './GitParts.js';
import type { PullState } from './PullRequestCard.js';
import { ReviewView } from './ReviewView.js';
import { ToolBar, ToolButton, ToolEmpty, ToolError, ToolIconButton, ToolTabs } from './ToolParts.js';
import { subchatError } from './subchatCopy.js';

/** One pull request inside the repository window: its diff and description, and merging it or handing it to an agent. */
export function PullRequestReview({ pull: listed, state, file, checks, tr, canDelegate, onRetry, onMerge, onFix, onOpen, onBack, onMerged }: {
  pull: RepositoryPull;
  state?: PullState;
  /** The file to begin with. */
  file?: string;
  checks?: PullChecks;
  tr: boolean;
  canDelegate: boolean;
  onRetry: (pull: RepositoryPull) => void;
  onMerge: (pull: RepositoryPull) => Promise<void>;
  onFix: (pull: RepositoryPull) => void;
  onOpen: (url: string) => void;
  onBack: () => void;
  onMerged: (pull: RepositoryPull) => void;
}) {
  const detail = state?.detail;
  const error = detail ? '' : state?.error;
  const [tab, setTab] = useState<'changes' | 'about'>('changes');
  const [asking, setAsking] = useState(false);
  const [merging, setMerging] = useState(false);
  const pull = detail?.pull ?? listed;
  const base = pull.base ?? 'main';
  const who = pull.author ?? (tr ? 'Biri' : 'Someone');

  // Escape goes back to the list first; the window closes with the next one.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || document.querySelector('[data-row-menu]')) return;
      e.preventDefault();
      e.stopPropagation();
      if (asking && !merging) setAsking(false);
      else if (!merging) onBack();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [asking, merging, onBack]);

  const merge = async () => {
    setMerging(true);
    try {
      await onMerge(pull);
      toast.success(tr ? `#${pull.number} ${base} dalına birleşti` : `#${pull.number} merged into ${base}`);
      onMerged(pull);
    } catch (err) {
      toast.error(subchatError(err, tr));
      setAsking(false);
    } finally {
      setMerging(false);
    }
  };

  const blocked = pull.draft
    ? tr ? 'Taslak; önce GitHub’da incelemeye açılmalı.' : 'A draft: it has to be marked ready on GitHub first.'
    : detail?.mergeable === false
      ? tr ? `${base} ile çakışıyor; önce çakışmalar çözülmeli.` : `It conflicts with ${base}; those have to be solved first.`
      : '';
  return (
    <>
      <div className="flex flex-shrink-0 items-center gap-3 py-3 pl-3 pr-3">
        <ToolIconButton label={tr ? 'Pull request’lere dön' : 'Back to pull requests'} onClick={onBack}><ArrowLeft size={15} /></ToolIconButton>
        <Person name={who} src={pull.avatar} size={32} className="ring-1 ring-fg/[0.12]" />
        <div className="min-w-0 flex-1">
          <DialogTitle className="truncate text-[15px] leading-5" title={pull.title}>{pull.title}</DialogTitle>
          <DialogDescription render={<div />} className="mt-0.5 flex min-w-0 items-center gap-1.5 text-[12px] leading-4 text-zinc-500">
            <span className="flex-shrink-0">#{pull.number} · {who}</span>
            <BranchChip name={pull.branch} color={LANE_COLORS[0]} />
            <span className="flex-shrink-0" aria-hidden>→</span>
            <BranchChip name={base} />
          </DialogDescription>
        </div>
        <ChecksNote checks={checks} tr={tr} />
        <ToolIconButton label={tr ? 'GitHub’da aç' : 'Open on GitHub'} onClick={() => onOpen(pull.url)}><ExternalLink size={14} /></ToolIconButton>
        <DialogClose render={<Button variant="ghost" size="icon-sm" title={tr ? 'Kapat' : 'Close'} aria-label={tr ? 'Kapat' : 'Close'} />}><X size={15} /></DialogClose>
      </div>
      <ToolBar>
        <ToolTabs
          label={tr ? 'Pull request görünümleri' : 'Pull request views'}
          value={tab}
          onChange={setTab}
          tabs={[
            { id: 'changes', label: tr ? 'Değişiklikler' : 'Changes', icon: <FileDiff /> },
            { id: 'about', label: tr ? 'Açıklama' : 'Description', icon: <Text /> },
          ]}
        />
        {asking ? (
          <div className="flex min-w-0 items-center gap-2" role="alertdialog" aria-label={tr ? 'Birleştirmeyi onayla' : 'Confirm the merge'}>
            <span className="min-w-0 truncate text-zinc-300">{mergeAdvice(checks, tr)}{tr ? `Tek commit olarak ${base} dalına birleşsin mi?` : `Squash and merge into ${base}?`}</span>
            <ToolButton variant="ghost" disabled={merging} onClick={() => setAsking(false)}>{tr ? 'Vazgeç' : 'Cancel'}</ToolButton>
            <ToolButton variant="default" autoFocus disabled={merging} onClick={() => void merge()}>
              {merging ? <Spinner /> : <GitMerge />}{tr ? 'Birleştir' : 'Merge'}
            </ToolButton>
          </div>
        ) : (
          <div className="flex min-w-0 items-center gap-2">
            {blocked && detail && <span className="min-w-0 truncate text-[12px] text-amber-300 light:text-amber-800" title={blocked}>{blocked}</span>}
            {canDelegate && (
              <ToolButton onClick={() => onFix(pull)} title={tr ? 'Review yorumlarını ve düşen kontrolleri ajana gönder' : 'Send review comments and failing checks to an agent'}>
                <Bot />{tr ? 'Ajana düzelttir' : 'Fix with an agent'}
              </ToolButton>
            )}
            <ToolButton variant="default" disabled={!detail || !!blocked || !pull.sha} onClick={() => setAsking(true)}><GitMerge />{tr ? 'Birleştir' : 'Merge'}</ToolButton>
          </div>
        )}
      </ToolBar>
      <div className="relative min-h-0 flex-1">
        {error ? (
          <div className="p-4"><ToolError action={<ToolButton variant="ghost" onClick={() => onRetry(listed)}>{tr ? 'Yeniden dene' : 'Retry'}</ToolButton>}>{error}</ToolError></div>
        ) : !detail ? (
          <ToolEmpty title={tr ? 'Pull request yükleniyor…' : 'Loading the pull request…'} />
        ) : tab === 'about' ? (
          <div className="absolute inset-0 select-text overflow-y-auto px-6 py-5">
            {detail.body ? <div className="mx-auto max-w-[720px]"><Markdown>{detail.body}</Markdown></div> : <ToolEmpty title={tr ? 'Açıklama yazılmamış' : 'No description'} />}
          </div>
        ) : detail.diff === null ? (
          <ToolEmpty title={tr ? 'Fark burada gösterilemeyecek kadar büyük' : 'The diff is too large to show here'}>
            <ToolButton onClick={() => onOpen(pull.url + '/files')}><ExternalLink />{tr ? 'GitHub’da aç' : 'Open on GitHub'}</ToolButton>
          </ToolEmpty>
        ) : detail.diff.trim() ? (
          <ReviewView diff={detail.diff} branch={pull.branch} startFile={file} readOnly onClose={onBack} />
        ) : (
          <ToolEmpty title={tr ? 'Bu pull request dosya değiştirmiyor' : 'This pull request changes no files'} />
        )}
      </div>
    </>
  );
}
