import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'motion/react';
import { ArrowLeft, Check, Diff, FileDiff, FolderOpen, GitBranch, GitCommitHorizontal, GitFork, GitMerge, MessageSquare, Plus, Terminal, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { Spinner } from '@/components/ui/spinner.js';
import type { WorktreeStatus } from '../../../src/types/subchat.js';
import type { SandboxMergeResult } from '../types/warp.js';
import { useI18n } from '../i18n/index.js';
import { createWorktree } from '../utils/createWorktree.js';
import { ipcErrorText } from '../utils/ipcError.js';
import { isInside } from '../utils/worktree.js';
import { AgentMark } from './AgentLogo.js';
import { BranchChip } from './GitParts.js';
import {
  Added, CARD_ROW, CARD_RULE, ChangeBar, type ColorsFor, DoneNote, Fact, FACE, FileChanges, HEAD, type Lane, LINE, LINES, outsideCard, primaryButton, RailCard, RailEmpty, Removed, rowTimes, RowsWaiting, RUN_COLORS, since, StepLine, TRUNK, useFoldKey, useNow, useWidth,
} from './RepositoryParts.js';
import { ReviewView } from './ReviewView.js';
import { ToolButton, ToolEmpty, ToolError, ToolIconButton, toolField } from './ToolParts.js';

/*
 * The project's worktrees: copies of it on branches of their own, in which chats, agents and terminals
 * work without getting in each other's way. Each hangs off the branch it goes back into.
 */

const LANES: Lane[] = [{ key: 'base', x: TRUNK }];
const LEFT = TRUNK + 60;
/** How often the work in them is read again. */
const READ_EVERY_MS = 10_000;

/** Someone who works in a worktree. */
export interface Worker {
  path: string;
  title: string;
  agent?: string;
  running?: boolean;
  /** Set for a chat that can be opened. */
  chatId?: string;
}

export interface Worktree extends WorktreeStatus {
  name: string;
  additions: number;
  deletions: number;
  worker?: Worker;
  running: boolean;
  /** An agent has finished there, and it hasn't been looked at since. */
  fresh: boolean;
}

/** Made for a Subchat: its changes are taken over without the branch. */
const isSubchat = (tree: Pick<WorktreeStatus, 'id'>) => tree.id.startsWith('subchat-');
/** Its branch, without the app's own prefix. */
const branchOf = ({ id, branch }: WorktreeStatus) => (isSubchat({ id }) ? 'subchat-' + id.slice(8, 16) : branch.replace(/^(vulgr|warp)-agent\//, '') || id);
/** What it was made for, read back from its branch: without the letters that keep two of a name apart. */
function nameOf(tree: WorktreeStatus, tr: boolean): string {
  if (isSubchat(tree)) return 'Subchat';
  const words = branchOf(tree).replace(/-(?=[a-z]*\d)[a-z0-9]{4}$/, '').replace(/-+/g, ' ').trim();
  return words ? words[0].toLocaleUpperCase(tr ? 'tr' : 'en') + words.slice(1) : branchOf(tree);
}

/** The worktrees of the project in `cwd`, read again as long as they are on screen. */
export function useWorktrees({ cwd, tr, subchats, isBusy, unread, refresh }: { cwd: string; tr: boolean; subchats: Worker[]; isBusy: (path: string) => boolean; unread: string[]; refresh: number }) {
  const [read, setRead] = useState<{ trees: WorktreeStatus[]; chats: Worker[] } | null>(null);
  const [count, setCount] = useState(0);
  useEffect(() => {
    if (!cwd || !window.warpApi?.getWorktrees) return;
    let active = true;
    let reading = false;
    let got = false;
    const load = async () => {
      if (reading || (got && document.hidden)) return;
      reading = true;
      try {
        const [trees, chats]: [WorktreeStatus[], Array<{ id: string; title: string; cwd?: string; agents?: string[] }>] =
          await Promise.all([window.warpApi.getWorktrees(cwd), window.warpApi.listChats().catch(() => [])]);
        got = true;
        if (active) setRead({ trees, chats: chats.map((chat) => ({ path: chat.cwd ?? '', title: chat.title, agent: chat.agents?.[0], chatId: chat.id })) });
      } catch {
        if (active) setRead((before) => before ?? { trees: [], chats: [] });
      } finally {
        reading = false;
      }
    };
    void load();
    const timer = window.setInterval(() => void load(), READ_EVERY_MS);
    return () => { active = false; window.clearInterval(timer); };
  }, [count, cwd, refresh]);
  const again = useCallback(() => setCount((n) => n + 1), []);
  const trees = useMemo(() => read && read.trees.map((tree): Worktree => {
    const worker = subchats.find(({ path }) => path === tree.path) ?? read.chats.find(({ path }) => isInside(path, tree.path));
    return {
      ...tree, worker, name: worker?.title || nameOf(tree, tr),
      additions: tree.changes.reduce((sum, change) => sum + change.additions, 0),
      deletions: tree.changes.reduce((sum, change) => sum + change.deletions, 0),
      running: !!worker?.running || isBusy(tree.path), fresh: unread.includes(tree.id),
    };
  }), [isBusy, read, subchats, tr, unread]);
  return { trees, again };
}

/** Who works there: the agent's mark, or what the copy was made for. */
const Face: React.FC<{ tree: Worktree; size?: number }> = ({ tree, size = FACE }) => {
  const icon = Math.round(size * 0.47);
  return (
    <span className="relative flex flex-shrink-0 items-center justify-center rounded-full bg-fg/[0.05] text-zinc-300 ring-1 ring-fg/[0.1]" style={{ width: size, height: size }} aria-hidden>
      {tree.worker?.agent ? <AgentMark id={tree.worker.agent} name="" size={icon + 1} /> : /\/terminal-/.test(tree.branch) ? <Terminal size={icon} /> : <GitFork size={icon} />}
      {(tree.running || tree.fresh) && (
        <span className={`absolute -right-px -top-px size-2.5 rounded-full border-2 border-popover ${tree.running ? 'animate-pulse motion-reduce:animate-none' : ''}`} style={{ background: tree.running ? RUN_COLORS.running : '#5b8def' }} />
      )}
    </span>
  );
};

/** The last line of the card: take the work over or throw it out, each asked about in the same place. */
function Decision({ tree, cwd, tr, isBusy, onRead, onTerminal, onOpenChat, onGone, onApplied }: {
  tree: Worktree;
  cwd: string;
  tr: boolean;
  isBusy: (path: string) => boolean;
  onRead: () => void;
  onTerminal: () => void;
  onOpenChat?: (id: string) => void;
  /** Its folder no longer exists. `merged` says so in the card for a moment first. */
  onGone: (merged: boolean) => void;
  onApplied: () => void;
}) {
  const { t } = useI18n();
  const w = t.modals.sandbox;
  const [step, setStep] = useState<'choose' | 'take' | 'drop' | 'done' | 'applied'>('choose');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const first = useRef<HTMLButtonElement>(null);
  const again = () => {
    setStep('choose');
    requestAnimationFrame(() => first.current?.focus());
  };
  const into = tree.into ?? (tr ? 'proje' : 'the project');
  const apply = isSubchat(tree);
  const blocked = tree.running
    ? (tr ? 'Burada bir ajan çalışıyor. Bitince birleştirebilir ya da atabilirsin.' : 'An agent is at work here. Merge it or discard it once that is done.')
    : tree.nested
      ? (tr ? 'Bu worktree’nin içinde açılmış başka worktree’ler var. Önce onları birleştir ya da at.' : 'Other worktrees were made inside this one. Merge or discard those first.')
      : '';
  const errorText = (error: unknown) => {
    const text = typeof error === 'string' ? error : ipcErrorText(error);
    return text === 'nested-worktrees' ? (tr ? 'Önce içindeki worktree’leri birleştir ya da at.' : 'Merge or discard the worktrees inside it first.') : text;
  };
  const act = async (work: () => Promise<void>) => {
    setBusy(true);
    setProblem('');
    try {
      // The list is read every few seconds; one may have started since.
      if (isBusy(tree.path)) throw new Error(tr ? 'Burada bir ajan çalışıyor. Bitmesini bekle ya da durdur.' : 'An agent is at work here. Wait for it to finish or stop it.');
      await work();
    } catch (error) {
      setProblem(errorText(error) || w.mergeFailed);
      setStep('choose');
    } finally {
      setBusy(false);
    }
  };
  const take = () => act(async () => {
    const result: SandboxMergeResult = apply
      ? await window.warpApi.applySandbox({ cwd, worktreePath: tree.path })
      : await window.warpApi.mergeSandbox({ cwd, worktreePath: tree.path, branchName: tree.branch });
    if (!result.success) throw new Error(result.conflict
      ? `${w.conflict(result.conflictFiles?.join(', ') ?? '')}. ${tr ? `Projene dokunulmadı. Burada bir ajana ${into} dalını alıp çakışmayı çözdür, sonra yeniden birleştir.` : `Your project was left as it was. Have an agent here take in ${into} and settle the conflict, then merge again.`}`
      : result.error || w.mergeFailed);
    setStep(apply ? 'applied' : 'done');
    if (apply) onApplied();
    else onGone(true);
  });
  const drop = () => act(async () => {
    const gone: boolean = await window.warpApi.destroySandbox({ cwd, worktreePath: tree.path, branchName: tree.branch, force: true });
    if (!gone) throw new Error(tr ? 'Worktree kaldırılamadı. Ajan hâlâ çalışıyor olabilir.' : 'Could not remove the worktree. The agent may still be working.');
    toast.success(tr ? `${tree.name} atıldı` : `${tree.name} discarded`);
    onGone(false);
  });
  const cancel = <ToolButton disabled={busy} onClick={again} className="h-8 px-3.5">{tr ? 'Vazgeç' : 'Cancel'}</ToolButton>;

  return (
    <>
      {problem && <div className="pb-3"><ToolError>{problem}</ToolError></div>}
      {blocked && <p className="pb-2 text-[12px] text-amber-300 light:text-amber-800">{blocked}</p>}
      <StepLine step={step} asking={step === 'take' || step === 'drop' || step === 'done'} locked={busy || step === 'done'} onBack={again}>
        {step === 'done' ? (
          <DoneNote>{tr ? `${into} dalına birleşti` : `Merged into ${into}`}</DoneNote>
        ) : step === 'applied' ? (
          <span className="flex w-full min-w-0 items-center gap-2">
            <DoneNote>{tr ? 'Değişiklikler projende. Artık bu kopyayı atabilirsin.' : 'The changes are in your project. You can discard this copy now.'}</DoneNote>
            <ToolButton onClick={() => setStep('drop')} className="ml-auto h-8 px-3.5"><Trash2 />{w.discard}</ToolButton>
          </span>
        ) : step === 'take' ? (
          <div role="alertdialog" aria-label={tr ? 'Birleştirmeyi onayla' : 'Confirm the merge'} className="flex w-full min-w-0 items-center gap-2">
            <span className="min-w-0 flex-1 text-zinc-300">{apply
              ? (tr ? 'Değişiklikler projene uygulansın mı? Commit’lemek sana kalır.' : 'Apply the changes to your project? Committing them is up to you.')
              : (tr ? `${into} dalına birleşsin mi? Bu kopya sonra silinir.` : `Merge into ${into}? This copy goes away afterwards.`)}</span>
            <ToolButton autoFocus disabled={busy} onClick={() => void take()} className={`h-8 px-3.5 ${primaryButton}`}>{busy ? <Spinner /> : apply ? <Check /> : <GitMerge />}{apply ? (tr ? 'Uygula' : 'Apply') : (tr ? 'Birleştir' : 'Merge')}</ToolButton>
            {cancel}
          </div>
        ) : step === 'drop' ? (
          <div role="alertdialog" aria-label={tr ? 'Atmayı onayla' : 'Confirm discarding'} className="flex w-full min-w-0 items-center gap-2">
            <span className="min-w-0 flex-1 text-zinc-300">{tr ? 'Bu kopya, dalı ve içindeki iş silinsin mi? Geri alınamaz.' : 'Delete this copy, its branch and the work in it? This can’t be undone.'}</span>
            <ToolButton variant="destructive" autoFocus disabled={busy} onClick={() => void drop()} className="h-8 px-3.5">{busy ? <Spinner /> : <Trash2 />}{tr ? 'Sil' : 'Delete'}</ToolButton>
            {cancel}
          </div>
        ) : (
          <>
            <ToolButton ref={first} disabled={!!blocked || !(tree.commits || tree.changes.length)} onClick={() => setStep('take')} className={`h-8 px-3.5 ${primaryButton}`}>
              {apply ? <Check /> : <GitMerge />}{apply ? (tr ? 'Projeye uygula' : 'Apply to project') : (tr ? 'Birleştir' : 'Merge')}
            </ToolButton>
            <ToolButton disabled={!!blocked} onClick={() => setStep('drop')} className="h-8 px-3.5">{w.discard}</ToolButton>
            <span className="ml-auto flex h-8 items-center gap-0.5 text-zinc-400">
              {tree.worker?.chatId && onOpenChat && <ToolIconButton label={tr ? 'Sohbetini aç' : 'Open its chat'} onClick={() => onOpenChat(tree.worker!.chatId!)}><MessageSquare size={15} /></ToolIconButton>}
              <ToolIconButton label={w.openTerminal} onClick={onTerminal}><Terminal size={15} /></ToolIconButton>
              <ToolIconButton label={tr ? 'Klasörünü göster' : 'Show its folder'} onClick={() => void window.warpApi.openPath(tree.path)}><FolderOpen size={15} /></ToolIconButton>
              <ToolIconButton label={tr ? 'Değişiklikleri satır satır gör' : 'See the changes line by line'} disabled={!tree.changes.length} onClick={onRead}><FileDiff size={15} /></ToolIconButton>
            </span>
          </>
        )}
      </StepLine>
    </>
  );
}

/** The button that makes a worktree: it turns into a line that asks what for. */
function NewWorktree({ cwd, tr, onMade }: { cwd: string; tr: boolean; onMade: (path: string) => void }) {
  const [asking, setAsking] = useState(false);
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const make = async () => {
    if (!name.trim() || busy) return;
    setBusy(true);
    try {
      const made = await createWorktree(cwd, name.trim(), tr);
      setAsking(false);
      setName('');
      onMade(made.worktreePath);
    } catch (error) {
      toast.error(`${tr ? 'Worktree oluşturulamadı' : 'Could not create the worktree'}: ${ipcErrorText(error)}`);
    } finally {
      setBusy(false);
    }
  };
  if (!asking) return <ToolButton onClick={() => setAsking(true)}><Plus />{tr ? 'Yeni worktree' : 'New worktree'}</ToolButton>;
  return (
    <form data-asking className="flex min-w-0 items-center gap-2" onSubmit={(event) => { event.preventDefault(); void make(); }}
      onBlur={(event) => { if (!busy && !name && !event.currentTarget.contains(event.relatedTarget)) setAsking(false); }}
      onKeyDown={(event) => { if (event.key === 'Escape' && !busy) { event.stopPropagation(); setAsking(false); } }}>
      <input autoFocus value={name} maxLength={60} disabled={busy} onChange={(event) => setName(event.target.value)} placeholder={tr ? 'Ne için?' : 'What is it for?'} aria-label={tr ? 'Worktree adı' : 'Name of the worktree'} className={`${toolField} max-w-[220px]`} />
      <ToolButton type="submit" disabled={busy || !name.trim()} className={`h-8 px-3.5 ${primaryButton}`}>{busy && <Spinner />}{tr ? 'Aç' : 'Create'}</ToolButton>
    </form>
  );
}

export function WorktreeTimeline({ trees, cwd, base, open, colorsFor, tr, canCreate, isBusy, onOpenTree, onRead, onTerminal, onOpenChat, onGone, onApplied, onMade }: {
  trees: Worktree[] | null;
  /** The project's own folder. */
  cwd: string;
  base: string;
  /** The folder of the one whose card is open. */
  open: string | null;
  colorsFor: ColorsFor;
  tr: boolean;
  canCreate: boolean;
  isBusy: (path: string) => boolean;
  onOpenTree: (path: string | null) => void;
  onRead: (tree: Worktree, file?: string) => void;
  onTerminal: (path: string) => void;
  onOpenChat?: (id: string) => void;
  onGone: (path: string, merged: boolean) => void;
  onApplied: () => void;
  onMade: (path: string) => void;
}) {
  const { t } = useI18n();
  const w = t.modals.sandbox;
  const host = useRef<HTMLDivElement>(null);
  const width = useWidth(host);
  const now = useNow(20_000);
  useFoldKey(open !== null, () => onOpenTree(null));
  const narrow = width > 0 && width < 700;
  const all = trees ?? [];
  const colors = colorsFor(all.map((tree) => tree.branch));
  const times = rowTimes(all.map((tree) => tree.createdAt), now, tr);
  const most = Math.max(...all.map((tree) => tree.additions + tree.deletions), 1);

  return (
    <div ref={host} className="relative" onClick={(e) => { if (open !== null && outsideCard(e)) onOpenTree(null); }}>
      <div className="relative flex items-start" style={{ height: HEAD, paddingLeft: LEFT + FACE + 12 }}>
        <span className="absolute bottom-0 w-0.5 -translate-x-1/2" style={{ left: TRUNK, top: 30, background: 'color-mix(in srgb, var(--fg-overlay) 60%, var(--popover))' }} aria-hidden />
        <span className="absolute top-[9px] -translate-x-1/2" style={{ left: TRUNK }}>
          <BranchChip name={base} icon className="!max-w-[132px] border border-fg/[0.1] bg-[color-mix(in_srgb,var(--fg-overlay)_6%,var(--popover))]" />
        </span>
        <span className="flex h-10 min-w-0 flex-1 items-center justify-between gap-3">
          <span className="truncate text-zinc-100">{w.title}</span>
          {canCreate && <NewWorktree cwd={cwd} tr={tr} onMade={onMade} />}
        </span>
      </div>
      {!trees && <RowsWaiting label={tr ? 'Worktree’ler yükleniyor' : 'Loading the worktrees'} />}
      {trees && !trees.length && <RailEmpty title={w.emptyTitle} hint={w.emptyHint} />}
      <ul aria-label={w.title}>
        {all.map((tree, i) => {
          const active = tree.path === open;
          const files = tree.changes.length;
          const into = tree.into ?? base;
          return (
            <RailCard
              key={tree.path} id={'worktree-' + tree.id} x={TRUNK} left={LEFT} color={colors.get(tree.branch)} time={times[i]} row={i} lanes={LANES}
              open={active} aside={open !== null && !active} urgent={tree.fresh} tr={tr}
              face={<Face tree={tree} />}
              title={tree.name}
              note={
                <>
                  <BranchChip name={branchOf(tree)} color={colors.get(tree.branch)} className="!max-w-[180px]" />
                  <span className="truncate">{files ? (tr ? `${files} dosya değişti` : `${files} ${files === 1 ? 'file' : 'files'} changed`) : (tr ? 'Henüz değişiklik yok' : 'No changes yet')}</span>
                </>
              }
              openNote={<span className="truncate">{tr ? `${since(tree.createdAt, tr)} açıldı, ${into} dalına birleşir` : `Made ${since(tree.createdAt, tr)}, merges into ${into}`}</span>}
              side={
                <>
                  {tree.running && <span className="flex items-center gap-2 text-[12px] text-zinc-400"><span className="size-1.5 animate-pulse rounded-full motion-reduce:animate-none" style={{ background: RUN_COLORS.running }} aria-hidden />{!narrow && (tr ? 'Ajan çalışıyor' : 'Agent at work')}</span>}
                  {tree.fresh && !tree.running && !narrow && <span className="text-[12px] text-zinc-300">{tr ? 'Yeni sonuç' : 'New result'}</span>}
                  {files > 0 && (
                    <>
                      {!narrow && <span className="flex w-[63px] justify-end"><ChangeBar add={tree.additions} del={tree.deletions} most={most} width={60} delay={0.1 + i * 0.03} /></span>}
                      <span className="min-w-[72px] text-right text-[12px] tabular-nums"><Added n={tree.additions} /> <Removed n={tree.deletions} /></span>
                    </>
                  )}
                </>
              }
              onToggle={() => onOpenTree(active ? null : tree.path)}
            >
              <motion.div variants={LINES} initial="hidden" animate="shown">
                <motion.div variants={LINE}>
                  {files ? <FileChanges files={tree.changes} total={files} tr={tr} onRead={(file) => onRead(tree, file)} /> : <p className={`${CARD_RULE} py-3 text-zinc-500`}>{tr ? 'Burada henüz bir şey değişmedi.' : 'Nothing has changed here yet.'}</p>}
                </motion.div>
                <motion.dl variants={LINE} className={`${CARD_RULE} grid grid-cols-2 gap-x-6 py-2`}>
                  <Fact label={tr ? 'Dal' : 'Branch'} icon={<GitBranch style={{ color: colors.get(tree.branch) }} />} title={tree.branch}>{tree.branch}</Fact>
                  <Fact label={tr ? 'Hedef dal' : 'Merges into'} icon={<GitMerge className="text-zinc-500" />} title={into}>{into}</Fact>
                  <Fact label={tr ? 'Commit’ler' : 'Commits'} icon={<GitCommitHorizontal className="text-zinc-500" />}>{tree.commits}</Fact>
                  <Fact label={tr ? 'Satırlar' : 'Lines'} icon={<Diff className="text-zinc-500" />}><Added n={tree.additions} /> <Removed n={tree.deletions} /></Fact>
                </motion.dl>
                <motion.div variants={LINE} className="pb-4 pt-1.5">
                  <Decision tree={tree} cwd={cwd} tr={tr} isBusy={isBusy} onRead={() => onRead(tree)} onTerminal={() => onTerminal(tree.path)} onOpenChat={onOpenChat} onGone={(merged) => onGone(tree.path, merged)} onApplied={onApplied} />
                </motion.div>
              </motion.div>
            </RailCard>
          );
        })}
      </ul>
      {!!all.length && <span className="block w-0.5 -translate-x-1/2" style={{ marginLeft: TRUNK, height: CARD_ROW / 2, background: 'linear-gradient(to bottom, color-mix(in srgb, var(--fg-overlay) 60%, var(--popover)), transparent)' }} aria-hidden />}
    </div>
  );
}

/** What was done in one worktree, line by line, over the whole page. */
export function WorktreeReview({ tree, cwd, file, color, tr, onBack }: { tree: Worktree; cwd: string; file?: string; color?: string; tr: boolean; onBack: () => void }) {
  const [diff, setDiff] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [count, setCount] = useState(0);
  useEffect(() => {
    let active = true;
    setError('');
    window.warpApi.getSandboxDiff(tree.path, undefined, cwd)
      .then((result: { diff: string }) => { if (active) setDiff(result.diff || ''); })
      .catch((err: unknown) => { if (active) setError(ipcErrorText(err)); });
    return () => { active = false; };
  }, [count, cwd, tree.path]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || document.querySelector('[data-row-menu]')) return;
      e.preventDefault();
      e.stopPropagation();
      onBack();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [onBack]);
  return (
    <>
      <div className="flex flex-shrink-0 items-center gap-3 border-b border-fg/[0.08] py-3 pl-3 pr-4">
        <ToolIconButton label={tr ? 'Worktree’lere dön' : 'Back to the worktrees'} onClick={onBack}><ArrowLeft size={15} /></ToolIconButton>
        <Face tree={tree} size={32} />
        <div className="min-w-0 flex-1">
          <h2 className="truncate text-[15px] font-medium leading-5 text-zinc-100" title={tree.name}>{tree.name}</h2>
          <div className="mt-0.5 flex min-w-0 items-center gap-1.5 text-[12px] leading-4 text-zinc-500">
            <BranchChip name={branchOf(tree)} color={color} />
            {tree.into && <><span className="flex-shrink-0" aria-hidden>→</span><BranchChip name={tree.into} /></>}
          </div>
        </div>
        <span className="text-[12px] tabular-nums"><Added n={tree.additions} /> <Removed n={tree.deletions} /></span>
      </div>
      <div className="relative min-h-0 flex-1">
        {error ? <div className="p-4"><ToolError action={<ToolButton variant="ghost" onClick={() => setCount((n) => n + 1)}>{tr ? 'Yeniden dene' : 'Retry'}</ToolButton>}>{error}</ToolError></div>
          : diff === null ? <ToolEmpty title={tr ? 'Değişiklikler yükleniyor…' : 'Loading the changes…'} />
            : diff.trim() ? <ReviewView diff={diff} branch={tree.branch} startFile={file} readOnly onClose={onBack} />
              : <ToolEmpty title={tr ? 'Burada henüz bir şey değişmedi' : 'Nothing has changed here yet'} />}
      </div>
    </>
  );
}
