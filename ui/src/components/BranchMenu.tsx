import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Check, GitBranch, GitBranchPlus, GitPullRequest, Loader2, Plus, Search, Users, X } from 'lucide-react';
import { toast } from 'sonner';
import { useI18n } from '../i18n/index.js';
import { MENU_ICON, MENU_ROW, MenuLine } from './FloatingMenu.js';

interface WorkSession {
  mode: 'shared-tree' | 'session-branch';
  branch: string | null;
  cwd: string;
}

interface BranchPanelProps {
  cwd?: string;
  /** After a switch, so the app refreshes branch and changes. */
  onSwitched: () => void;
  onOpenPullRequest?: () => void;
  onClose: () => void;
}

/** The branches to switch to, a new one under a typed name, and the session's own actions. */
export const BranchPanel: React.FC<BranchPanelProps> = ({ cwd, onSwitched, onOpenPullRequest, onClose }) => {
  const { t } = useI18n();
  const b = t.branches;
  const [branches, setBranches] = useState<{ name: string; current: boolean }[] | null>(null);
  const [query, setQuery] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [active, setActive] = useState(-1);
  const [session, setSession] = useState<WorkSession | null>(null);

  useEffect(() => {
    window.warpApi?.listBranches?.(cwd).then(setBranches).catch(() => setBranches([]));
    window.warpApi?.getWorkSession?.().then(setSession).catch(() => setSession(null));
  }, []);

  const name = query.trim();
  const shown = useMemo(
    () => (branches ?? []).filter((x) => !name || x.name.toLowerCase().includes(name.toLowerCase())),
    [branches, name]
  );
  const canCreate = !!name && !(branches ?? []).some((x) => x.name === name);
  // Rows: matching branches, then "create" when the name is new.
  const rows = [...shown.map((x) => ({ kind: 'branch' as const, name: x.name, current: x.current })), ...(canCreate ? [{ kind: 'create' as const, name, current: false }] : [])];

  const go = async (target: string, create: boolean) => {
    if (busy) return;
    setBusy(target);
    const res = await window.warpApi?.switchBranch?.({ name: target, create, cwd }).catch((err: any) => ({ success: false, error: String(err) }));
    setBusy(null);
    if (!res?.success) {
      toast.error(b.failed(res?.error ?? ''));
      return;
    }
    toast.success(create ? b.created(target) : b.switched(target));
    onClose();
    onSwitched();
  };

  const startSession = async (mode: 'shared-tree' | 'session-branch') => {
    if (busy) return;
    setBusy(mode);
    const res = await window.warpApi?.openWorkSession?.({ mode }).catch((err: any) => ({ error: String(err) }));
    setBusy(null);
    if (!res?.session) return void toast.error(b.sessionFailed(res?.error ?? ''));
    onClose();
    onSwitched();
  };

  const closeSession = async (discard = false) => {
    if (busy) return;
    setBusy('close-session');
    const res = await window.warpApi?.closeWorkSession?.({ discard }).catch((err: any) => ({ error: String(err) }));
    setBusy(null);
    if (res?.error === 'dirty') {
      toast.error(b.sessionDirty, { action: { label: b.discard, onClick: () => void closeSession(true) } });
      return;
    }
    if (res?.error) return void toast.error(b.sessionFailed(res.error));
    if (res?.keptBranch) toast.info(b.branchKept(res.keptBranch));
    onClose();
    onSwitched();
  };

  // A session-branch worktree stays on its branch until the session closes.
  const locked = !!session?.branch;

  const spinner = <Loader2 size={15} className="flex-shrink-0 animate-spin text-zinc-500" />;

  return (
    <>
      {!locked && (
        <>
          <label className="flex h-[32px] cursor-text items-center gap-2.5 px-2">
            <Search size={15} className="flex-shrink-0 text-zinc-500" />
            <input
              autoFocus
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setActive(e.target.value.trim() ? 0 : -1);
              }}
              onKeyDown={(e) => {
                if (e.key === 'Escape') onClose();
                if (e.key === 'ArrowDown') {
                  e.preventDefault();
                  setActive((i) => Math.min(i + 1, rows.length - 1));
                }
                if (e.key === 'ArrowUp') {
                  e.preventDefault();
                  setActive((i) => Math.max(i - 1, 0));
                }
                if (e.key === 'Enter') {
                  // The menu may stand inside a form.
                  e.preventDefault();
                  if (rows[active]) void go(rows[active].name, rows[active].kind === 'create');
                }
              }}
              placeholder={b.search}
              aria-label={b.search}
              className="min-w-0 flex-1 bg-transparent text-zinc-100 outline-none placeholder:text-zinc-500"
            />
          </label>
          <MenuLine />
          <ul className="max-h-64 overflow-y-auto" onMouseLeave={() => setActive(name ? 0 : -1)}>
            {branches === null ? (
              <li className="flex h-[32px] items-center px-2">{spinner}</li>
            ) : rows.length === 0 ? (
              <li className="flex h-[32px] items-center px-2 text-zinc-500">{b.empty}</li>
            ) : (
              rows.map((row, i) => (
                <li key={`${row.kind}-${row.name}`}>
                  <button
                    type="button"
                    onMouseEnter={() => setActive(i)}
                    onClick={() => void go(row.name, row.kind === 'create')}
                    disabled={row.current}
                    title={row.name}
                    className={`${MENU_ROW} disabled:cursor-default ${i === active ? 'bg-fg/[0.08]' : ''}`}
                  >
                    {busy === row.name ? spinner : row.kind === 'create' ? <Plus size={15} className={MENU_ICON} /> : <GitBranch size={15} className={MENU_ICON} />}
                    <span className="min-w-0 flex-1 truncate">{row.kind === 'create' ? b.create(row.name) : row.name}</span>
                    {row.current && <Check size={15} className="flex-shrink-0 text-signal" />}
                  </button>
                </li>
              ))
            )}
          </ul>
          <MenuLine />
        </>
      )}
      {session ? (
        <div className="flex h-[32px] items-center gap-2.5 px-2 text-zinc-200">
          <Users size={15} className={MENU_ICON} />
          <span className="min-w-0 flex-1 truncate" title={session.cwd}>
            {b.sessionOn(session.branch ?? session.mode)}
          </span>
          <button
            type="button"
            onClick={() => void closeSession()}
            title={b.closeSession}
            aria-label={b.closeSession}
            className="-mr-1 flex h-6 w-6 flex-shrink-0 items-center justify-center rounded-[6px] text-zinc-400 hover:bg-fg/[0.08] hover:text-zinc-100"
          >
            {busy === 'close-session' ? spinner : <X size={14} />}
          </button>
        </div>
      ) : (
        (['shared-tree', 'session-branch'] as const).map((mode) => {
          const Icon = mode === 'shared-tree' ? Users : GitBranchPlus;
          const label = mode === 'shared-tree' ? b.sharedTree : b.sessionBranch;
          return (
            <button key={mode} type="button" onClick={() => void startSession(mode)} title={label} className={MENU_ROW}>
              {busy === mode ? spinner : <Icon size={15} className={MENU_ICON} />}
              <span className="min-w-0 flex-1 truncate">{label}</span>
            </button>
          );
        })
      )}
      {onOpenPullRequest && (
        <>
          <MenuLine />
          <button
            type="button"
            onClick={() => {
              onClose();
              onOpenPullRequest();
            }}
            title={t.pr.openHint}
            className={MENU_ROW}
          >
            <GitPullRequest size={15} className={MENU_ICON} />
            <span className="min-w-0 flex-1 truncate">{t.pr.open}</span>
          </button>
        </>
      )}
    </>
  );
};

/** The branch as a button; clicking it opens the branches. */
export const BranchMenu: React.FC<Omit<BranchPanelProps, 'onClose'> & {
  branch: string;
  isDirty: boolean;
  title: string;
  /** Opens below the branch, from its right edge, instead of above it. */
  below?: boolean;
  /** The trigger's own look: size, height and colors. */
  className: string;
}> = ({ branch, isDirty, title, below, className, ...panel }) => {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const boxRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => {
      if (!boxRef.current?.contains(e.target as Node)) setOpen(false);
    };
    window.addEventListener('mousedown', close);
    return () => window.removeEventListener('mousedown', close);
  }, [open]);

  return (
    <div ref={boxRef} className="relative min-w-0">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        title={`${title} · ${t.branches.hint}`}
        aria-expanded={open}
        className={`flex max-w-full items-center gap-1.5 rounded-md transition-colors hover:bg-fg/[0.06] ${className}`}
      >
        <GitBranch size={12} className="flex-shrink-0" />
        <span className="min-w-0 max-w-48 truncate">{branch}</span>
        {isDirty && <span className="w-1 h-1 flex-shrink-0 rounded-full bg-amber-400" />}
      </button>
      {open && (
        <div
          className={`floating-menu absolute z-50 w-[280px] select-none font-sans text-[13px] ${
            below ? 'top-full right-0 mt-1.5' : 'bottom-full left-0 mb-1.5'
          }`}
        >
          <BranchPanel {...panel} onClose={() => setOpen(false)} />
        </div>
      )}
    </div>
  );
};
