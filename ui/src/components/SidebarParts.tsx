import React, { useEffect, useState } from 'react';
import { Bot, Plus, Search, Trash2 } from 'lucide-react';
import type { BotProfile } from '../../../src/engine/bot.js';
import { BotAvatar } from './BotAvatar.js';

/** On-screen width of both sidebars (terminal and chat). */
export const SIDEBAR_WIDTH = 250;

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
  /** Room at the end for a button laid over the row. */
  endRoom?: boolean;
  onClick: () => void;
}> = ({ icon, label, combo, title, badge, active, endRoom, onClick }) => (
  <button
    type="button"
    onClick={onClick}
    title={title}
    className={`group w-full h-8 flex items-center gap-2.5 pl-2.5 ${endRoom ? 'pr-9' : 'pr-1.5'} rounded-lg text-left text-[13px] text-zinc-300 hover:text-zinc-100 hover:bg-fg/[0.06] transition-colors`}
  >
    <span className="w-4 flex justify-center text-zinc-400 group-hover:text-zinc-200 transition-colors">{icon}</span>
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
      className={`group relative w-full h-8 flex items-center rounded-lg text-[13px] transition-colors ${
        selected ? 'bg-fg/[0.07] text-zinc-100' : 'text-zinc-300 hover:text-zinc-100 hover:bg-fg/[0.06]'}`}
      onMouseLeave={() => setConfirm(false)}
    >
      <button
        type="button"
        onClick={onOpen}
        aria-current={selected ? 'page' : undefined}
        title={isTr ? 'İş ver, görevleri ve PR’ları takip etsin' : 'Hand off work; it tracks tasks and pull requests'}
        className="flex-1 min-w-0 h-full flex items-center gap-2.5 pl-2 pr-1.5 text-left"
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
          icon={<Bot size={15} />}
          label={isTr ? 'Botlar' : 'Bots'}
          title={isTr ? 'Bot bağlantıları, seni bekleyenler ve telefon' : 'Bot connections, needs you and phone'}
          badge={nav.waiting}
          endRoom
          onClick={nav.onOpenHub}
        />
        <button
          type="button"
          onClick={nav.onCreate}
          className="absolute right-1 top-1/2 -translate-y-1/2 w-6 h-6 flex items-center justify-center rounded-md text-zinc-500 hover:text-zinc-100 hover:bg-fg/[0.08] transition-colors"
          title={addLabel}
          aria-label={addLabel}
        >
          <Plus size={14} />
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
        <div className="rounded-xl border border-line bg-fg/[0.025] p-3">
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
  <label className="group w-full h-8 flex items-center gap-2.5 pl-2.5 pr-1.5 rounded-lg cursor-text text-[13px] hover:bg-fg/[0.06] focus-within:bg-fg/[0.06] transition-colors">
    <span className="w-4 flex justify-center text-zinc-400">
      <Search size={14} />
    </span>
    <input
      value={value}
      onChange={(e) => onChange(e.target.value)}
      placeholder={placeholder}
      aria-label={label ?? placeholder}
      className="flex-1 min-w-0 bg-transparent text-zinc-100 placeholder:text-zinc-300 focus:placeholder:text-zinc-600 outline-none"
    />
  </label>
);
