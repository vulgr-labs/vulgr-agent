import { useEffect, useState, type ReactNode } from 'react';
import { ArrowLeft, Bell, Bot, CircleAlert, CircleCheck, CircleStop, FolderOpen, LoaderCircle, Smartphone, Timer } from 'lucide-react';
import type { AutomationRun } from '../../../src/engine/automations.js';
import type { SubchatProfile } from '../../../src/types/subchat.js';
import { Button } from '@/components/ui/button.js';
import { AutomationsPanel } from './AutomationsPanel.js';
import { BotsPanel } from './BotsPanel.js';
import { PhonePanel } from './PhonePanel.js';
import { PageEmpty, PageGroup, PageRow } from './PageParts.js';
import { SIDEBAR_WIDTH } from './SidebarParts.js';
import { CHROME_ROW, DRAG, NO_DRAG, isMacWindow } from './WindowChrome.js';

export interface PendingApproval {
  requestId: string;
  agent: string;
  tool: string;
  description: string;
  at: number;
}

export type HubSection = 'inbox' | 'automations' | 'bots' | 'phone';

/** Approvals waiting and automation runs, kept live for the sidebar row and the page. */
export function useAutomationActivity() {
  const [approvals, setApprovals] = useState<PendingApproval[]>([]);
  const [runs, setRuns] = useState<AutomationRun[]>([]);
  useEffect(() => {
    const api = window.warpApi;
    if (!api?.listApprovals) return;
    let active = true;
    void api.listApprovals().then((list: PendingApproval[]) => { if (active) setApprovals(list); });
    void api.getAutomations().then((data: { runs: AutomationRun[] }) => { if (active) setRuns(data.runs); });
    const offApprovals = api.onApprovalsChanged((list: PendingApproval[]) => setApprovals(list));
    const offRuns = api.onAutomationRuns((next: AutomationRun[]) => setRuns(next));
    return () => { active = false; offApprovals(); offRuns(); };
  }, []);
  return { approvals, runs, running: runs.filter((run) => run.status === 'running').length };
}

const time = (at: number) => new Date(at).toLocaleString(undefined, { dateStyle: 'short', timeStyle: 'short' });

function ApprovalRow({ approval, tr }: { approval: PendingApproval; tr: boolean }) {
  const [busy, setBusy] = useState(false);
  const answer = (allow: boolean) => {
    setBusy(true);
    void window.warpApi.answerApproval(approval.requestId, allow);
  };
  return (
    <PageRow
      label={<><span className="capitalize">{approval.agent}</span> <span className="text-zinc-500">·</span> <span className="font-mono text-[12px]">{approval.tool || (tr ? 'araç' : 'tool')}</span></>}
      hint={approval.description
        ? <span className="line-clamp-3 whitespace-pre-wrap break-words font-mono text-[11.5px] text-zinc-400">{approval.description}</span>
        : time(approval.at)}
    >
      <Button type="button" size="sm" variant="ghost" disabled={busy} onClick={() => answer(false)}>{tr ? 'Reddet' : 'Deny'}</Button>
      <Button type="button" size="sm" disabled={busy} onClick={() => answer(true)}>{tr ? 'İzin ver' : 'Allow'}</Button>
    </PageRow>
  );
}

function RunRow({ run, tr }: { run: AutomationRun; tr: boolean }) {
  const icon = run.status === 'running' ? <LoaderCircle size={14} className="animate-spin motion-reduce:animate-none" />
    : run.status === 'done' ? <CircleCheck size={14} className="text-emerald-400" />
      : <CircleAlert size={14} className={run.status === 'error' ? 'text-red-400' : ''} />;
  const detail = run.error || run.text;
  return (
    <PageRow
      icon={icon}
      label={<>{run.name} <span className="text-zinc-500">· {run.subject}</span></>}
      hint={<>
        <span>{time(run.startedAt)}</span>
        {detail && <span className={`mt-1 line-clamp-3 block whitespace-pre-wrap break-words ${run.error ? 'text-red-400' : 'text-zinc-400'}`}>{detail}</span>}
      </>}
    >
      {run.status === 'running' && (
        <Button type="button" size="sm" variant="ghost" onClick={() => void window.warpApi.stopAutomationRun(run.id)}><CircleStop size={13} />{tr ? 'Durdur' : 'Stop'}</Button>
      )}
      {run.worktree && run.status !== 'running' && (
        <Button type="button" size="sm" variant="ghost" title={run.worktree} onClick={() => void window.warpApi.openPath(run.worktree!)}><FolderOpen size={13} />Worktree</Button>
      )}
    </PageRow>
  );
}

function Inbox({ approvals, runs, tr }: { approvals: PendingApproval[]; runs: AutomationRun[]; tr: boolean }) {
  const running = runs.filter((run) => run.status === 'running');
  const finished = runs.filter((run) => run.status !== 'running').slice(0, 15);
  return (
    <>
      <PageGroup title={tr ? 'Onay bekleyenler' : 'Waiting for approval'} hint={tr ? 'Ajanlar bir araç kullanmak için izin istediğinde burada çıkar.' : 'Shows up here when an agent asks permission to use a tool.'}>
        {approvals.map((approval) => <ApprovalRow key={approval.requestId} approval={approval} tr={tr} />)}
        {!approvals.length && <PageEmpty>{tr ? 'Şu an seni bekleyen bir şey yok.' : 'Nothing is waiting on you.'}</PageEmpty>}
      </PageGroup>
      {!!running.length && (
        <PageGroup title={tr ? 'Çalışıyor' : 'Running'}>
          {running.map((run) => <RunRow key={run.id} run={run} tr={tr} />)}
        </PageGroup>
      )}
      <PageGroup title={tr ? 'Son biten işler' : 'Recently finished'} hint={tr ? 'Otomasyonların ve bot’ların sonuçları. Her biri kendi worktree’sinde kalır.' : 'Results from automations and bots. Each stays in its own worktree.'}>
        {finished.map((run) => <RunRow key={run.id} run={run} tr={tr} />)}
        {!finished.length && <PageEmpty>{tr ? 'Henüz biten iş yok.' : 'Nothing has finished yet.'}</PageEmpty>}
      </PageGroup>
    </>
  );
}

/** Work that runs without you, as a full-window page shaped like Settings. */
export function AutomationHub({ open, onOpenChange, cwd, profiles, tr, section, onSection, onOpenPlan }: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  cwd: string;
  profiles: SubchatProfile[];
  tr: boolean;
  section: HubSection;
  onSection: (section: HubSection) => void;
  onOpenPlan?: () => void;
}) {
  const { approvals, runs } = useAutomationActivity();
  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !document.querySelector('[role="listbox"]')) onOpenChange(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onOpenChange]);
  if (!open) return null;

  const nav: Array<{ id: HubSection; icon: ReactNode; label: string; badge?: number }> = [
    { id: 'inbox', icon: <Bell size={14} />, label: tr ? 'Seni bekleyenler' : 'Needs you', badge: approvals.length },
    { id: 'automations', icon: <Timer size={14} />, label: tr ? 'Otomasyonlar' : 'Automations' },
    { id: 'bots', icon: <Bot size={14} />, label: tr ? 'Bot’lar' : 'Bots' },
    { id: 'phone', icon: <Smartphone size={14} />, label: tr ? 'Telefon' : 'Phone' },
  ];
  const current = nav.find((item) => item.id === section) ?? nav[0];
  const project = cwd.split(/[\\/]/).filter(Boolean).pop();

  return (
    <div className="fixed inset-0 z-[45] flex bg-shell animate-overlay-in">
      <aside className="flex flex-shrink-0 flex-col" style={{ width: SIDEBAR_WIDTH }}>
        <div className={`${CHROME_ROW} flex items-center ${isMacWindow() ? 'pl-[76px]' : 'pl-2'}`} style={DRAG}>
          <button
            style={NO_DRAG}
            onClick={() => onOpenChange(false)}
            className="flex h-7 items-center gap-1.5 rounded-md px-2 text-[13px] text-zinc-400 transition-colors hover:bg-fg/[0.06] hover:text-zinc-100"
          >
            <ArrowLeft size={14} />
            {tr ? 'Geri' : 'Back'}
          </button>
        </div>
        <nav className="min-h-0 flex-1 overflow-y-auto px-2 pt-1" aria-label={tr ? 'Otomasyon' : 'Automation'}>
          {nav.map((item) => (
            <button
              key={item.id}
              onClick={() => onSection(item.id)}
              aria-current={item.id === current.id ? 'page' : undefined}
              className={`mb-0.5 flex h-8 w-full items-center gap-2.5 rounded-lg px-2.5 text-left text-[13px] transition-colors ${
                item.id === current.id ? 'bg-fg/[0.07] text-zinc-100' : 'text-zinc-400 hover:bg-fg/[0.04] hover:text-zinc-200'
              }`}
            >
              <span className="flex w-4 justify-center text-zinc-500">{item.icon}</span>
              <span className="min-w-0 flex-1 truncate">{item.label}</span>
              {!!item.badge && <span className="text-[11px] tabular-nums text-zinc-300">{item.badge}</span>}
            </button>
          ))}
        </nav>
      </aside>

      <div className="flex min-w-0 flex-1 p-2 pl-0">
        <div className="app-panel">
          <header className={`${CHROME_ROW} flex items-center justify-between gap-3 border-b border-line px-4`} style={DRAG}>
            <h2 className="truncate text-[13px] font-medium text-zinc-200">{current.label}</h2>
            {project && <span className="truncate text-[12px] text-zinc-500" title={cwd}>{project}</span>}
          </header>
          <div className="min-h-0 min-w-0 flex-1 overflow-y-auto [scrollbar-gutter:stable]">
            <div className="mx-auto max-w-[660px] px-8 py-7">
              {current.id === 'inbox' && <Inbox approvals={approvals} runs={runs} tr={tr} />}
              {current.id === 'automations' && <AutomationsPanel cwd={cwd} profiles={profiles} tr={tr} />}
              {current.id === 'bots' && <BotsPanel cwd={cwd} tr={tr} onOpenPlan={onOpenPlan} />}
              {current.id === 'phone' && <PhonePanel tr={tr} onOpenPlan={onOpenPlan} />}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
