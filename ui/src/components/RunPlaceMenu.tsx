import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronDown, ChevronRight, GitBranch, Laptop, Split } from 'lucide-react';
import { BranchPanel } from './BranchMenu.js';
import { MENU_ICON, MENU_ROW, MenuLine, type MenuPlace, useMenuPlace } from './FloatingMenu.js';

interface RunPlaceMenuProps {
  isTr: boolean;
  cwd?: string;
  branch: string;
  isDirty: boolean;
  onSwitched: () => void;
  onOpenPullRequest?: () => void;
  worktree: boolean;
  /** Absent where a chat can't start in a worktree. */
  onWorktreeChange?: (on: boolean) => void;
}

/** Where a new chat works: this computer, on which branch, and whether in a worktree of its own. */
export const RunPlaceMenu: React.FC<RunPlaceMenuProps> = (props) => {
  const { isTr, worktree, isDirty, branch } = props;
  const [place, setPlace] = useState<MenuPlace | null>(null);
  const local = isTr ? 'Yerel' : 'Local';
  return (
    <>
      <button
        type="button"
        onClick={(e) => {
          const button = e.currentTarget;
          setPlace(place ? null : { row: button.getBoundingClientRect(), align: 'start', button });
        }}
        aria-haspopup="menu"
        aria-expanded={!!place}
        aria-label={isTr ? 'Sohbetin çalıştığı yer' : 'Where the chat runs'}
        title={`${local} · ${branch}${isDirty ? (isTr ? ' · commit edilmemiş değişiklik var' : ' · uncommitted changes') : ''}`}
        className={`flex h-7 flex-shrink-0 items-center gap-1.5 rounded-[8px] px-2 text-[var(--chat-ink)] transition-colors ${place ? 'bg-fg/[0.08]' : 'hover:bg-fg/[0.06]'}`}
      >
        {worktree ? <Split size={14} className="rotate-90" /> : <Laptop size={14} />}
        <span>{worktree ? 'Worktree' : local}</span>
        <ChevronDown size={12} className="text-[var(--chat-muted)]" />
      </button>
      {place && <Panel {...props} local={local} place={place} onClose={() => setPlace(null)} />}
    </>
  );
};

const Panel: React.FC<RunPlaceMenuProps & { local: string; place: MenuPlace; onClose: () => void }> = ({
  isTr, local, cwd, branch, onSwitched, onOpenPullRequest, worktree, onWorktreeChange, place, onClose,
}) => {
  const panel = useRef<HTMLDivElement>(null);
  const style = useMenuPlace(panel, place, onClose);
  const [branches, setBranches] = useState(false);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      e.stopPropagation();
      onClose();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [onClose]);

  return createPortal(
    <div ref={panel} role="menu" style={style} className="floating-menu fixed z-[100] w-[272px] animate-menu-in select-none font-sans text-[13px]">
      <div className="px-2 pt-1.5 pb-1 text-[12px] text-zinc-500">{isTr ? 'Çalıştığı yer' : 'Runs on'}</div>
      <button type="button" role="menuitemradio" aria-checked onClick={onClose} className={MENU_ROW}>
        <Laptop size={15} className={MENU_ICON} />
        <span className="flex-1">{local}</span>
        <Check size={15} className="flex-shrink-0 text-signal" />
      </button>
      <MenuLine />
      <div className="relative">
        <button type="button" role="menuitem" aria-haspopup="menu" aria-expanded={branches} onClick={() => setBranches((v) => !v)} className={`${MENU_ROW} ${branches ? 'bg-fg/[0.08]' : ''}`}>
          <GitBranch size={15} className={MENU_ICON} />
          <span className="flex-shrink-0">{isTr ? 'Dal' : 'Branch'}</span>
          <span className="min-w-0 flex-1 truncate text-right text-zinc-500">{branch}</span>
          <ChevronRight size={14} className="flex-shrink-0 text-zinc-500" />
        </button>
        {branches && (
          <Flyout>
            <BranchPanel cwd={cwd} onSwitched={onSwitched} onOpenPullRequest={onOpenPullRequest} onClose={onClose} />
          </Flyout>
        )}
      </div>
      {onWorktreeChange && (
        <button
          type="button"
          role="menuitemcheckbox"
          aria-checked={worktree}
          onClick={() => onWorktreeChange(!worktree)}
          title={isTr
            ? 'Sohbet, projenin son commit’inden ayrı bir kopyada ve kendi dalında çalışır; bitince birleştirirsin. Commit edilmemiş değişiklikler kopyaya geçmez.'
            : 'The chat works in a separate copy from the project’s last commit, on its own branch, and you merge it when done. Uncommitted changes don’t come along.'}
          className={MENU_ROW}
        >
          <Split size={15} className="flex-shrink-0 rotate-90 text-zinc-300" />
          <span className="flex-1">Worktree</span>
          <span className={`relative h-[18px] w-8 flex-shrink-0 rounded-full transition-colors ${worktree ? 'bg-signal' : 'bg-fg/[0.18]'}`} aria-hidden>
            <span className={`absolute left-[2px] top-[2px] h-[14px] w-[14px] rounded-full bg-white shadow transition-transform motion-reduce:transition-none ${worktree ? 'translate-x-[14px]' : ''}`} />
          </span>
        </button>
      )}
    </div>,
    document.body
  );
};

/** A second panel beside the row that opened it: on its right, on its left where there is no room, else over the menu. */
const Flyout: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const box = useRef<HTMLDivElement>(null);
  const [style, setStyle] = useState<React.CSSProperties>({ left: 0, top: 0, visibility: 'hidden' });
  useLayoutEffect(() => {
    const el = box.current;
    const row = el?.parentElement?.getBoundingClientRect();
    if (!el || !row) return;
    const place = () => {
      const [w, h] = [el.offsetWidth, el.offsetHeight];
      const right = row.right + 10;
      const left = row.left - 10 - w;
      const x = right + w <= window.innerWidth - 8 ? right : left >= 8 ? left : Math.max(8, window.innerWidth - 8 - w);
      const y = Math.max(8, Math.min(row.top - 5, window.innerHeight - 8 - h));
      setStyle({ left: x - row.left, top: y - row.top });
    };
    place();
    // The list of branches arrives a moment later and makes it taller.
    const watch = new ResizeObserver(place);
    watch.observe(el);
    return () => watch.disconnect();
  }, []);
  return (
    <div ref={box} style={style} className="floating-menu absolute z-10 w-[280px]">
      {children}
    </div>
  );
};
