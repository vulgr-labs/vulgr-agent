import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Bot, ChevronDown, MoreHorizontal, MoreVertical, Plus, Search, Trash2 } from 'lucide-react';
import type { BotProfile } from '../../../src/engine/bot.js';
import { BotAvatar } from './BotAvatar.js';

/** On-screen width of both sidebars (terminal and chat). */
export const SIDEBAR_WIDTH = 272;

/** The size of every sidebar row: links at the top, projects, chats, terminals and bots. */
export const SIDE_ROW = 'h-[34px] flex items-center rounded-[10px] text-[14px] transition-colors';

/** Sidebar text that is too long fades out at its end instead of breaking off in dots. */
export const FADE_END = 'overflow-hidden whitespace-nowrap [mask-image:linear-gradient(to_right,black_calc(100%-18px),transparent)]';

/** A folding section of a sidebar, under a small muted heading. `actions` stand at the end of the heading's row. */
export const SideSection: React.FC<{
  label: React.ReactNode;
  title?: string;
  open: boolean;
  onToggle: () => void;
  actions?: React.ReactNode;
  children: React.ReactNode;
}> = ({ label, title, open, onToggle, actions, children }) => (
  <section className="mt-[18px] first:mt-3">
    <div data-menu-row className="group/row h-[34px] flex items-center pr-1">
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={open}
        title={title}
        className="min-w-0 h-full flex items-center gap-1.5 pl-2.5 pr-1.5 text-[13px] text-zinc-500 hover:text-zinc-300 transition-colors"
      >
        <span className="truncate">{label}</span>
        <ChevronDown size={13} className={`flex-shrink-0 transition-transform duration-150 motion-reduce:transition-none ${open ? '' : '-rotate-90'}`} />
      </button>
      {actions && <span className="ml-auto flex flex-shrink-0 items-center">{actions}</span>}
    </div>
    <div
      className={`grid transition-[grid-template-rows,opacity] duration-200 ease-out motion-reduce:transition-none ${
        open ? 'grid-rows-[1fr] opacity-100' : 'grid-rows-[0fr] opacity-0'
      }`}
      inert={!open}
    >
      <div className="min-h-0 overflow-hidden">{children}</div>
    </div>
  </section>
);

export interface RowMenuItem {
  icon: React.ReactNode;
  label: string;
  hint?: string;
  run: () => void;
  danger?: boolean;
  disabled?: boolean;
  /** Something new behind it. */
  mark?: boolean;
}

const ROW_MENU_WIDTH = 232;
const ROW_MENU_ITEM = 28;

/**
 * A menu of a sidebar row, over the list: `toggle` goes on the button that opens it, `popup` anywhere
 * beside it. It ends where the row ends, or with `start` begins where the row begins.
 */
export function useRowMenu(groups: RowMenuItem[][], align: 'start' | 'end' = 'end') {
  const [style, setStyle] = useState<React.CSSProperties | null>(null);
  useEffect(() => {
    if (!style) return;
    const close = () => setStyle(null);
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && close();
    window.addEventListener('click', close);
    window.addEventListener('resize', close);
    window.addEventListener('scroll', close, true);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('click', close);
      window.removeEventListener('resize', close);
      window.removeEventListener('scroll', close, true);
      window.removeEventListener('keydown', onKey);
    };
  }, [style]);
  const shown = groups.filter((group) => group.length > 0);
  const toggle = (e: React.MouseEvent<HTMLElement>) => {
    e.stopPropagation();
    if (style) return setStyle(null);
    const row = (e.currentTarget.closest('[data-menu-row]') ?? e.currentTarget).getBoundingClientRect();
    const height = shown.flat().length * ROW_MENU_ITEM + shown.length * 9;
    const up = window.innerHeight - row.bottom < height + 8;
    setStyle({
      left: Math.max(8, Math.min(window.innerWidth - ROW_MENU_WIDTH - 8, align === 'start' ? row.left : row.right - ROW_MENU_WIDTH)),
      width: ROW_MENU_WIDTH,
      ...(up ? { bottom: window.innerHeight - row.top + 4 } : { top: row.bottom + 4 }),
    });
  };
  const popup = style && createPortal(
    <div role="menu" data-row-menu style={style} className="fixed z-[60] bg-base-elevated border border-fg/10 rounded-lg shadow-2xl p-1 text-[12.5px] text-zinc-300 font-sans">
      {shown.map((group, i) => (
        <React.Fragment key={i}>
          {i > 0 && <div className="my-1 border-t border-fg/[0.06]" />}
          {group.map((item) => (
            <button
              key={item.label}
              type="button"
              role="menuitem"
              disabled={item.disabled}
              onClick={item.run}
              title={item.hint}
              className={`w-full h-7 flex items-center gap-2 px-2 rounded-md text-left disabled:opacity-50 ${
                item.danger ? 'text-red-400 enabled:hover:bg-red-500/10 enabled:hover:text-red-300' : 'enabled:hover:bg-fg/[0.08] enabled:hover:text-white'
              }`}
            >
              <span className={`w-[14px] flex-shrink-0 flex justify-center ${item.danger ? '' : 'text-zinc-400'}`}>{item.icon}</span>
              <span className="truncate">{item.label}</span>
              {item.mark && <span className="ml-auto mr-1 w-1.5 h-1.5 flex-shrink-0 rounded-full bg-signal" aria-hidden />}
            </button>
          ))}
        </React.Fragment>
      ))}
    </div>,
    document.body
  );
  return { open: !!style, toggle, popup };
}

/** A small button at the end of a sidebar row, shown while the row (a `group/row`) is hovered. */
export const rowAction = (on = false) =>
  `w-6 h-6 flex-shrink-0 items-center justify-center rounded-md hover:bg-fg/[0.08] ${
    on ? 'flex text-zinc-100 bg-fg/[0.08]' : 'hidden group-hover/row:flex group-focus-within/row:flex text-zinc-400 hover:text-zinc-100'
  }`;

/** The three dots of a sidebar row, shown while the row is hovered, and their menu. */
export const RowMenu: React.FC<{ label: string; groups: RowMenuItem[][] }> = ({ label, groups }) => {
  const menu = useRowMenu(groups);
  return (
    <>
      <button type="button" onClick={menu.toggle} aria-haspopup="menu" aria-expanded={menu.open} title={label} aria-label={label} className={rowAction(menu.open)}>
        <MoreVertical size={14} />
      </button>
      {menu.popup}
    </>
  );
};

/** The last link at the top of a sidebar: what is needed less often, in a menu. */
export const MoreRow: React.FC<{ groups: RowMenuItem[][]; isTr: boolean }> = ({ groups, isTr }) => {
  const menu = useRowMenu(groups);
  return (
    <>
      <button
        type="button"
        onClick={menu.toggle}
        aria-haspopup="menu"
        aria-expanded={menu.open}
        className={`w-full ${SIDE_ROW} gap-3 pl-2.5 pr-1.5 text-left text-zinc-100 ${menu.open ? 'bg-fg/[0.06]' : 'hover:bg-fg/[0.06]'}`}
      >
        <span className="w-[18px] flex-shrink-0 flex justify-center text-zinc-200"><MoreHorizontal size={17} strokeWidth={1.75} /></span>
        {isTr ? 'Daha fazla' : 'More'}
      </button>
      {menu.popup}
    </>
  );
};

/** A shortcut as square key tiles: ⌘ ⇧ T on macOS, Ctrl Shift T elsewhere. */
export const KeyTiles: React.FC<{ combo: string }> = ({ combo }) => {
  const keys = combo.includes('+') ? combo.split('+') : Array.from(combo);
  return (
    <span className="flex items-center gap-[3px] flex-shrink-0" aria-hidden>
      {keys.map((key, i) => (
        <kbd
          key={i}
          className="min-w-[18px] h-[18px] px-[4px] flex items-center justify-center rounded-[5px] bg-fg/[0.08] font-sans text-[10px] leading-none text-zinc-400"
        >
          {key}
        </kbd>
      ))}
    </span>
  );
};

/** A row at the top of a sidebar: icon, label and an optional shortcut. */
export const NavRow: React.FC<{
  icon: React.ReactNode;
  label: string;
  combo?: string;
  title?: string;
  /** Things waiting on the user, as a count; `active` alone shows a quiet pulse (work under way). */
  badge?: number;
  active?: boolean;
  /** The page on screen is this one. */
  selected?: boolean;
  /** Room at the end for a button laid over the row. */
  endRoom?: boolean;
  onClick: () => void;
}> = ({ icon, label, combo, title, badge, active, selected, endRoom, onClick }) => (
  <button
    type="button"
    onClick={onClick}
    title={title}
    aria-current={selected ? 'page' : undefined}
    className={`group w-full ${SIDE_ROW} gap-3 pl-2.5 ${endRoom ? 'pr-9' : 'pr-1.5'} text-left text-zinc-100 ${selected ? 'bg-fg/[0.1]' : 'hover:bg-fg/[0.06]'}`}
  >
    <span className="w-[18px] flex-shrink-0 flex justify-center text-zinc-200">{icon}</span>
    <span className="flex-1 min-w-0 truncate">{label}</span>
    {badge ? (
      <span className="min-w-[18px] h-[18px] px-[5px] flex items-center justify-center rounded-full bg-fg/[0.1] text-[10px] font-medium tabular-nums text-zinc-100">
        {badge > 99 ? '99+' : badge}
      </span>
    ) : active ? (
      <span className="mr-1.5 relative flex h-1.5 w-1.5" aria-hidden>
        <span className="absolute inline-flex h-full w-full rounded-full bg-emerald-400/60 animate-ping motion-reduce:animate-none" />
        <span className="relative inline-flex h-1.5 w-1.5 rounded-full bg-emerald-400" />
      </span>
    ) : null}
    {combo && <KeyTiles combo={combo} />}
  </button>
);

/** One bot's row: its face, its name, and whether it needs you or is working. */
export interface BotRow {
  id: string;
  profile: BotProfile;
  badge: number;
  active: boolean;
}

/** What the sidebar needs for its Bots section. */
export interface BotNav {
  bots: BotRow[];
  onOpen: (id: string) => void;
  /** Approvals waiting on the user, counted on the section's own row. */
  waiting: number;
  /** Opens the Bots page: connections, what waits on the user, phones. */
  onOpenHub: () => void;
  /** The bot whose conversation is on screen. */
  selected?: string | null;
  /** `new` shows the setup card; `skipped` leaves only the section's add button. */
  stage: 'new' | 'created' | 'skipped';
  onCreate: () => void;
  onSkip: () => void;
  /** Deletes the bot; the row asks once more before calling it. */
  onDelete: (id: string) => Promise<void>;
}

/** Faces shown together on the setup card. */
const TEAM: Array<Pick<BotProfile, 'avatar' | 'color'>> = [
  { avatar: 'fox', color: 'sky' },
  { avatar: 'owl', color: 'emerald' },
  { avatar: 'axolotl', color: 'violet' },
];

/** A bot, pinned like a conversation; hovering shows a delete button that asks once more. */
export const BotSidebarRow: React.FC<{ bot: BotRow; selected: boolean; onOpen: () => void; onDelete: () => Promise<void>; isTr: boolean }> = ({ bot, selected, onOpen, onDelete, isTr }) => {
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  // The second click has to come soon; otherwise the button goes back to asking.
  useEffect(() => {
    if (!confirm) return;
    const timer = setTimeout(() => setConfirm(false), 3000);
    return () => clearTimeout(timer);
  }, [confirm]);
  const deleteLabel = confirm ? (isTr ? `${bot.profile.name} silinsin mi? Tekrar tıkla` : `Delete ${bot.profile.name}? Click again`) : (isTr ? 'Botu sil' : 'Delete bot');
  return (
    <div
      className={`group relative w-full ${SIDE_ROW} text-zinc-100 ${selected ? 'bg-fg/[0.1]' : 'hover:bg-fg/[0.06]'}`}
      onMouseLeave={() => setConfirm(false)}
    >
      <button
        type="button"
        onClick={onOpen}
        aria-current={selected ? 'page' : undefined}
        title={isTr ? 'İş ver, görevleri ve PR’ları takip etsin' : 'Hand off work; it tracks tasks and pull requests'}
        className="flex-1 min-w-0 h-full flex items-center gap-[11px] pl-[9px] pr-1.5 text-left"
      >
        <BotAvatar profile={bot.profile} size={20} pulse={bot.active && !bot.badge} />
        <span className="flex-1 min-w-0 truncate">{bot.profile.name}</span>
        {bot.badge && !confirm ? (
          <span className="min-w-[18px] h-[18px] px-[5px] flex items-center justify-center rounded-full bg-fg/[0.1] text-[10px] font-medium tabular-nums text-zinc-100 group-hover:hidden">
            {bot.badge > 99 ? '99+' : bot.badge}
          </span>
        ) : null}
      </button>
      <button
        type="button"
        disabled={busy}
        onClick={() => {
          if (!confirm) { setConfirm(true); return; }
          setBusy(true);
          void onDelete().finally(() => { setBusy(false); setConfirm(false); });
        }}
        title={deleteLabel}
        aria-label={deleteLabel}
        className={`mr-1 h-6 shrink-0 items-center justify-center gap-1 rounded-md px-1.5 transition-colors focus-visible:flex ${
          confirm ? 'flex bg-red-500/15 text-red-400 hover:bg-red-500/25' : 'hidden w-6 text-zinc-500 hover:bg-fg/[0.08] hover:text-zinc-100 group-hover:flex'}`}
      >
        <Trash2 size={13} />
        {confirm && <span className="text-[11.5px]">{isTr ? 'Sil' : 'Delete'}</span>}
      </button>
    </div>
  );
};

/** The sidebar's Bots section: a row that opens the Bots page, then a setup card until the user makes or skips their first bot, then one row per bot. */
export const BotsSection: React.FC<{ bot: BotNav; isTr: boolean }> = ({ bot: nav, isTr }) => {
  const addLabel = isTr ? 'Yeni bot' : 'New bot';
  return (
    <div>
      <div className="relative">
        <NavRow
          icon={<Bot size={18} strokeWidth={1.75} />}
          label={isTr ? 'Botlar' : 'Bots'}
          title={isTr ? 'Bot bağlantıları, seni bekleyenler ve telefon' : 'Bot connections, needs you and phone'}
          badge={nav.waiting}
          endRoom
          onClick={nav.onOpenHub}
        />
        <button
          type="button"
          onClick={nav.onCreate}
          className="absolute right-1 top-1/2 -translate-y-1/2 w-6 h-6 flex items-center justify-center rounded-md text-zinc-200 hover:text-zinc-100 hover:bg-fg/[0.08] transition-colors"
          title={addLabel}
          aria-label={addLabel}
        >
          <Plus size={16} strokeWidth={1.75} />
        </button>
      </div>
      {nav.stage === 'created' && (
        <div className="max-h-[200px] overflow-y-auto">
          {nav.bots.map((row) => (
            <BotSidebarRow key={row.id} bot={row} selected={nav.selected === row.id} onOpen={() => nav.onOpen(row.id)} onDelete={() => nav.onDelete(row.id)} isTr={isTr} />
          ))}
        </div>
      )}
      {nav.stage === 'new' && (
        <div className="mt-1 rounded-xl border border-line bg-fg/[0.025] p-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="flex shrink-0">
              {TEAM.map((face, i) => (
                <BotAvatar key={face.avatar} profile={face} size={26} className={`rounded-[8px] ring-2 ring-[var(--base-app)] ${i ? '-ml-2' : ''}`} />
              ))}
            </span>
            <span className="min-w-0 truncate text-[13px] font-medium text-zinc-100">{isTr ? 'Yapay zekâ takım arkadaşın' : 'Your AI teammate'}</span>
          </div>
          <div className="mt-3 flex items-center gap-1">
            <button
              type="button"
              onClick={nav.onCreate}
              className="h-7 flex items-center gap-1.5 pl-2 pr-2.5 rounded-lg bg-zinc-100 text-zinc-900 text-[12.5px] font-medium hover:bg-white transition-colors"
            >
              <Plus size={13} />
              {addLabel}
            </button>
            <button
              type="button"
              onClick={nav.onSkip}
              className="h-7 px-2.5 rounded-lg text-[12.5px] text-zinc-500 hover:text-zinc-200 hover:bg-fg/[0.05] transition-colors"
            >
              {isTr ? 'Geç' : 'Skip'}
            </button>
          </div>
        </div>
      )}
    </div>
  );
};

/** The sidebar's filter, shaped like a nav row. */
export const SearchRow: React.FC<{
  value: string;
  onChange: (value: string) => void;
  placeholder: string;
  label?: string;
}> = ({ value, onChange, placeholder, label }) => (
  <label className={`group w-full ${SIDE_ROW} gap-3 pl-2.5 pr-1.5 cursor-text hover:bg-fg/[0.06] focus-within:bg-fg/[0.06]`}>
    <span className="w-[18px] flex-shrink-0 flex justify-center text-zinc-200">
      <Search size={17} strokeWidth={1.75} />
    </span>
    <input
      value={value}
      onChange={(e) => onChange(e.target.value)}
      placeholder={placeholder}
      aria-label={label ?? placeholder}
      className="flex-1 min-w-0 bg-transparent text-zinc-100 placeholder:text-zinc-100 focus:placeholder:text-zinc-600 outline-none"
    />
  </label>
);
