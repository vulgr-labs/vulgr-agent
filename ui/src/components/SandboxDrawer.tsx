import React, { useState, useEffect } from 'react';
import { Check, GitFork, GitMerge, Terminal, Trash2 } from 'lucide-react';
import { ScrollArea } from '@/components/ui/scroll-area.js';
import { Sheet, SheetContent } from '@/components/ui/sheet.js';
import { Spinner } from '@/components/ui/spinner.js';
import { DiffViewer } from './DiffViewer.js';
import { ToolBar, ToolButton, ToolEmpty, ToolError, ToolHeader, ToolTabs } from './ToolParts.js';
import type { SandboxSession, SandboxMergeResult } from '../types/warp.js';
import { useI18n } from '../i18n/index.js';
import { ipcErrorText } from '../utils/ipcError.js';

interface SandboxDrawerProps {
  cwd: string;
  revision: number;
  isOpen: boolean;
  onClose: () => void;
  onOpenTerminalInSandbox: (worktreePath: string) => void;
  onRefreshDiff?: () => void;
  /** The worktree to show first: the one the open chat works in. */
  current?: string;
  /** An agent is at work in that folder, so it must not be merged away or thrown out now. */
  isBusy?: (worktreePath: string) => boolean;
  /** The worktree's folder is gone, after a merge or when it was thrown out. */
  onRemoved?: (worktreePath: string) => void;
}

export const SandboxDrawer: React.FC<SandboxDrawerProps> = ({
  cwd,
  revision,
  isOpen,
  onClose,
  onOpenTerminalInSandbox,
  onRefreshDiff,
  current,
  isBusy,
  onRemoved,
}) => {
  const { t, lang } = useI18n();
  const tr = lang === 'tr';
  const [sandboxes, setSandboxes] = useState<SandboxSession[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [diff, setDiff] = useState<string>('');
  const [filesChanged, setFilesChanged] = useState<string[]>([]);
  const [merging, setMerging] = useState(false);
  const [mergeResult, setMergeResult] = useState<SandboxMergeResult | null>(null);
  const [discarding, setDiscarding] = useState(false);
  /** Throwing out a worktree deletes work that is nowhere else, so its button asks once more. */
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const [diffError, setDiffError] = useState('');

  useEffect(() => {
    if (isOpen && cwd) void loadSandboxes();
  }, [isOpen, cwd, revision]);

  const loadSandboxes = async () => {
    if (window.warpApi?.listSandboxes) {
      try {
        const list: SandboxSession[] = await window.warpApi.listSandboxes(cwd);
        setSandboxes(list);
        setSelectedId((id) => list.some((s) => s.id === id) ? id : (list.find((s) => s.worktreePath === current) ?? list.at(-1))?.id ?? null);
      } catch (err) {
        console.error('Failed to load sandboxes:', err);
      }
    }
  };

  useEffect(() => {
    const own = isOpen && sandboxes.find((s) => s.worktreePath === current);
    if (own) setSelectedId(own.id);
  }, [isOpen, current]);
  useEffect(() => setConfirmDiscard(false), [isOpen, selectedId]);

  const selectedSandbox = sandboxes.find((s) => s.id === selectedId) || null;
  const sandboxPath = selectedSandbox?.worktreePath;
  const applyOnly = selectedSandbox?.id.startsWith('subchat-');

  useEffect(() => {
    setDiff('');
    setFilesChanged([]);
    setDiffError('');
    if (!isOpen || !sandboxPath || !cwd) return;
    let active = true;
    window.warpApi.getSandboxDiff(sandboxPath, undefined, cwd)
      .then((res: { diff: string; filesChanged: string[] }) => {
        if (!active) return;
        setDiff(res.diff || '');
        setFilesChanged(res.filesChanged || []);
      })
      .catch((error: Error) => { if (active) setDiffError(error.message); });
    return () => { active = false; };
  }, [isOpen, sandboxPath, cwd, revision]);

  const errorText = (error: unknown) => {
    const text = ipcErrorText(error);
    return text === 'nested-worktrees'
      ? (tr ? 'Bu worktree’nin içinde açılmış başka worktree’ler var. Önce onları birleştir ya da at.' : 'Other worktrees were made inside this one. Merge or discard those first.')
      : text;
  };

  const stillBusy = (sandbox: SandboxSession) => {
    if (!isBusy?.(sandbox.worktreePath)) return false;
    setMergeResult({ success: false, error: tr ? 'Bu worktree’de bir ajan hâlâ çalışıyor. Bitmesini bekle ya da durdur.' : 'An agent is still working in this worktree. Wait for it to finish or stop it.' });
    return true;
  };

  const handleMerge = async () => {
    if (!selectedSandbox || !window.warpApi?.mergeSandbox || stillBusy(selectedSandbox)) return;
    setMerging(true);
    setMergeResult(null);

    try {
      const worktreePath = selectedSandbox.worktreePath;
      const res: SandboxMergeResult = applyOnly
        ? await window.warpApi.applySandbox({ cwd, worktreePath })
        : await window.warpApi.mergeSandbox({ cwd, worktreePath, branchName: selectedSandbox.branchName });

      setMergeResult(res.error ? { ...res, error: errorText(res.error) } : res);
      if (res.success) {
        if (!applyOnly) onRemoved?.(worktreePath);
        onRefreshDiff?.();
        if (!applyOnly) await loadSandboxes();
      }
    } catch (err: any) {
      setMergeResult({
        success: false,
        error: errorText(err) || t.modals.sandbox.mergeFailed,
      });
    } finally {
      setMerging(false);
    }
  };

  const handleDiscard = async () => {
    if (!selectedSandbox || !window.warpApi?.destroySandbox || stillBusy(selectedSandbox)) return;
    if (!confirmDiscard) {
      setConfirmDiscard(true);
      return;
    }
    setConfirmDiscard(false);
    setDiscarding(true);

    try {
      const removed = await window.warpApi.destroySandbox({
        cwd,
        worktreePath: selectedSandbox.worktreePath,
        branchName: selectedSandbox.branchName,
        force: true,
      });
      if (!removed) throw new Error(tr ? 'Worktree kaldırılamadı. Ajan hâlâ çalışıyor olabilir.' : 'Could not remove the worktree. The agent may still be working.');
      onRemoved?.(selectedSandbox.worktreePath);
      await loadSandboxes();
      onRefreshDiff?.();
    } catch (err) {
      setMergeResult({ success: false, error: errorText(err) });
    } finally {
      setDiscarding(false);
    }
  };

  const w = t.modals.sandbox;
  const mergedText = !mergeResult?.success
    ? ''
    : applyOnly
      ? (tr ? 'Değişiklikler uygulandı. Commit & Push menüsünden gönderebilirsin.' : 'Changes applied. Use Commit & Push to publish them.')
      : `${w.mergedCleanly}. ${w.branchUpdated(mergeResult.mergedCommit?.substring(0, 7) ?? '')}`;

  return (
    <Sheet open={isOpen} onOpenChange={(open) => { if (!open) onClose(); }}>
      <SheetContent side="right" showCloseButton={false} className="w-full gap-0 p-0 text-[13px] data-[side=right]:sm:max-w-2xl">
        <ToolHeader icon={<GitFork />} title={w.title} detail={w.description} closeLabel={t.common.close} />

        <ToolBar>
          {sandboxes.length > 0 && (
            <ToolTabs
              label={w.title}
              value={selectedId}
              tabs={sandboxes.map((s) => ({ id: s.id, label: s.branchName.replace(/^vulgr-agent\//, ''), title: s.branchName }))}
              onChange={(id) => {
                if (merging || discarding) return;
                setSelectedId(id);
                setMergeResult(null);
              }}
            />
          )}
        </ToolBar>

        {mergeResult && (
          <div className="px-4 pt-4">
            {mergeResult.success ? (
              <div role="status" className="flex items-center gap-2.5 rounded-[10px] bg-emerald-500/[0.09] px-3 py-2.5 text-zinc-200">
                <Check size={15} className="flex-shrink-0 text-emerald-400" aria-hidden />
                <span className="min-w-0 flex-1">{mergedText}</span>
              </div>
            ) : (
              <ToolError>{mergeResult.conflict ? w.conflict(mergeResult.conflictFiles?.join(', ') ?? '') : mergeResult.error || w.mergeFailed}</ToolError>
            )}
          </div>
        )}

        {!selectedSandbox ? (
          <ToolEmpty icon={<GitFork />} title={w.emptyTitle} hint={w.emptyHint} />
        ) : (
          <>
            <div className="flex min-h-0 flex-1 flex-col gap-3 p-4">
              <div className="flex items-center justify-between gap-4 text-[12px] text-zinc-500">
                <span className="min-w-0 truncate" title={selectedSandbox.worktreePath}>{selectedSandbox.worktreePath}</span>
                <span className="flex-shrink-0 tabular-nums">{w.files(filesChanged.length)}</span>
              </div>
              <ScrollArea className="min-h-0 flex-1">
                {diffError ? <ToolError>{diffError}</ToolError>
                  : diff.trim().length > 0 ? <DiffViewer diff={diff} />
                    : <ToolEmpty title={w.noChanges} hint={w.noChangesHint} />}
              </ScrollArea>
            </div>
            <div className="flex flex-shrink-0 flex-wrap items-center gap-2 border-t border-fg/[0.08] px-4 py-3">
              <ToolButton onClick={() => onOpenTerminalInSandbox(selectedSandbox.worktreePath)}>
                <Terminal />{w.openTerminal}
              </ToolButton>
              <ToolButton variant="destructive" disabled={discarding || merging} onClick={handleDiscard}>
                {discarding ? <Spinner /> : <Trash2 />}
                {discarding ? w.discarding : confirmDiscard ? (tr ? 'Emin misin? Dalı ve işi siler' : 'Sure? Deletes the branch and its work') : w.discard}
              </ToolButton>
              <ToolButton variant="default" className="ml-auto" disabled={merging || discarding || !!diffError || (applyOnly && (!diff.trim() || !!mergeResult?.success))} onClick={handleMerge}>
                {merging ? <Spinner /> : <GitMerge />}
                {applyOnly ? (tr ? 'Çalışma alanına uygula' : 'Apply to workspace') : merging ? w.merging : w.merge}
              </ToolButton>
            </div>
          </>
        )}
      </SheetContent>
    </Sheet>
  );
};
