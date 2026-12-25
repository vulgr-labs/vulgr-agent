import React, { useState, useEffect } from 'react';
import { GitBranchIcon, GitMergeIcon, Trash2Icon, TerminalIcon, CheckIcon, AlertTriangleIcon } from 'lucide-react';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert.js';
import { Badge } from '@/components/ui/badge.js';
import { Button } from '@/components/ui/button.js';
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from '@/components/ui/empty.js';
import { ScrollArea } from '@/components/ui/scroll-area.js';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet.js';
import { Spinner } from '@/components/ui/spinner.js';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group.js';
import { DiffViewer } from './DiffViewer.js';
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

  return (
    <Sheet open={isOpen} onOpenChange={(open) => { if (!open) onClose(); }}>
      <SheetContent side="right" className="w-full gap-0 p-0 data-[side=right]:sm:max-w-2xl">
        <SheetHeader className="border-b pr-12">
          <div className="flex flex-wrap items-center gap-2">
            <Badge>
              <GitBranchIcon data-icon="inline-start" />
              {t.modals.sandbox.badge}
            </Badge>
            <Badge variant="secondary">{t.modals.sandbox.active(sandboxes.length)}</Badge>
          </div>
          <SheetTitle>{t.modals.sandbox.title}</SheetTitle>
          <SheetDescription>{t.modals.sandbox.description}</SheetDescription>
        </SheetHeader>

        {sandboxes.length > 0 ? (
          <div className="border-b px-4 py-3">
            <ToggleGroup
              value={selectedId ? [selectedId] : []}
              onValueChange={(value) => {
                if (merging || discarding) return;
                const next = value[0];
                if (next) {
                  setSelectedId(next);
                  setMergeResult(null);
                }
              }}
              spacing={2}
              className="flex-wrap"
            >
              {sandboxes.map((sandbox) => (
                <ToggleGroupItem key={sandbox.id} value={sandbox.id} className="max-w-48 font-mono">
                  <GitBranchIcon data-icon="inline-start" />
                  <span className="truncate">{sandbox.branchName}</span>
                </ToggleGroupItem>
              ))}
            </ToggleGroup>
          </div>
        ) : (
          <Empty className="m-4">
            <EmptyHeader>
              <EmptyMedia variant="icon">
                <GitBranchIcon />
              </EmptyMedia>
              <EmptyTitle>{t.modals.sandbox.emptyTitle}</EmptyTitle>
              <EmptyDescription>
                {t.modals.sandbox.emptyHint}
              </EmptyDescription>
            </EmptyHeader>
          </Empty>
        )}

        {mergeResult && (
          <div className="px-4 pt-4">
            <Alert variant={mergeResult.success ? 'default' : 'destructive'}>
              {mergeResult.success ? <CheckIcon /> : <AlertTriangleIcon />}
              <AlertTitle>{mergeResult.success && applyOnly
                ? (tr ? 'Değişiklikler uygulandı' : 'Changes applied')
                : mergeResult.success ? t.modals.sandbox.mergedCleanly : t.modals.sandbox.mergeFailed}</AlertTitle>
              <AlertDescription>
                {mergeResult.success
                  ? applyOnly
                    ? (tr ? 'Commit & Push menüsünden bu değişiklikleri gönderebilirsin.' : 'Use Commit & Push to publish these changes.')
                    : t.modals.sandbox.branchUpdated(mergeResult.mergedCommit?.substring(0, 7) ?? '')
                  : mergeResult.conflict
                    ? t.modals.sandbox.conflict(mergeResult.conflictFiles?.join(', ') ?? '')
                    : mergeResult.error || t.modals.sandbox.mergeFailed}
              </AlertDescription>
            </Alert>
          </div>
        )}

        {selectedSandbox && (
          <div className="flex min-h-0 flex-1 flex-col gap-3 p-4">
            <div className="flex items-center justify-between gap-2 rounded-lg bg-muted px-3 py-2 font-mono text-xs">
              <span className="truncate text-muted-foreground">
                {t.modals.sandbox.path} <span className="text-foreground">{selectedSandbox.worktreePath}</span>
              </span>
              <Badge variant="outline">
                {t.modals.sandbox.files(filesChanged.length)}
              </Badge>
            </div>

            <ScrollArea className="min-h-0 flex-1 rounded-lg ring-1 ring-foreground/10">
              {diffError ? <p role="alert" className="p-3 text-sm text-destructive">{diffError}</p> : diff.trim().length > 0 ? (
                <DiffViewer diff={diff} />
              ) : (
                <Empty className="border-0">
                  <EmptyHeader>
                    <EmptyTitle>{t.modals.sandbox.noChanges}</EmptyTitle>
                    <EmptyDescription>{t.modals.sandbox.noChangesHint}</EmptyDescription>
                  </EmptyHeader>
                </Empty>
              )}
            </ScrollArea>
          </div>
        )}

        {selectedSandbox && (
          <SheetFooter className="border-t sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-center gap-2">
              <Button variant="outline" onClick={() => onOpenTerminalInSandbox(selectedSandbox.worktreePath)}>
                <TerminalIcon data-icon="inline-start" />
                {t.modals.sandbox.openTerminal}
              </Button>
              <Button variant="destructive" disabled={discarding || merging} onClick={handleDiscard}>
                {discarding ? <Spinner data-icon="inline-start" /> : <Trash2Icon data-icon="inline-start" />}
                {discarding ? t.modals.sandbox.discarding : confirmDiscard ? (tr ? 'Emin misin? Dalı ve işi siler' : 'Sure? Deletes the branch and its work') : t.modals.sandbox.discard}
              </Button>
            </div>
            <Button disabled={merging || discarding || !!diffError || (applyOnly && (!diff.trim() || !!mergeResult?.success))} onClick={handleMerge}>
              {merging ? <Spinner data-icon="inline-start" /> : <GitMergeIcon data-icon="inline-start" />}
              {applyOnly ? (tr ? 'Çalışma alanına uygula' : 'Apply to workspace') : merging ? t.modals.sandbox.merging : t.modals.sandbox.merge}
            </Button>
          </SheetFooter>
        )}
      </SheetContent>
    </Sheet>
  );
};
