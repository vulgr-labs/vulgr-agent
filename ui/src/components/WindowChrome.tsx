import React, { useEffect, useState } from 'react';
import {
  Check,
  ChevronLeft,
  ChevronRight,
  CircleHelp,
  Copy,
  FileDown,
  FolderTree,
  GitCompare,
  Columns2,
  Minus,
  MoreHorizontal,
  Package,
  Rows2,
  Search,
  Sliders,
  Square,
  X,
  Megaphone,
  Workflow,
  Bot, MessageCircle,
  GitFork,
} from 'lucide-react';
import { useI18n } from '../i18n/index.js';
import { displayCombo, useShortcuts } from '../shortcuts.js';

/*
 * There is no title bar: each column's own header row is the window's top edge.
 * The rows are drag regions; everything clickable in them opts out.
 */
export const DRAG = { WebkitAppRegion: 'drag' } as React.CSSProperties;
export const NO_DRAG = { WebkitAppRegion: 'no-drag' } as React.CSSProperties;
/**
 * Every column header is this tall, so they line up across the window. Spacing
 * in the chrome: 12px from a column's edge, 28px icon buttons 4px apart, 8px
 * around a divider. The traffic lights sit at x 16 (52px wide), so content
 * after them starts at 80px; y 14 centers them in the 40px row.
 */
export const CHROME_ROW = 'h-10 flex-shrink-0';

export const isMacWindow = () =>
  (typeof window !== 'undefined' && window.warpApi?.platform === 'darwin') ||
  (typeof navigator !== 'undefined' && /Mac|iPhone|iPod|iPad/i.test(navigator.userAgent));

/** The chrome's own icons: one weight, drawn on a 16px grid. */
const Glyph: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <svg width={16} height={16} viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth={1.4} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    {children}
  </svg>
);
export const ChatGlyph = () => (
  <Glyph>
    <path d="M3 4.6C3 3.7 3.7 3 4.6 3h6.8c.9 0 1.6.7 1.6 1.6v4.8c0 .9-.7 1.6-1.6 1.6H7.2L4.4 13.2V11A1.5 1.5 0 0 1 3 9.5z" />
  </Glyph>
);
export const TerminalGlyph = () => (
  <Glyph>
    <path d="M3.5 4.5 7 8l-3.5 3.5" />
    <path d="M8.5 11.5h4" />
  </Glyph>
);
export const SettingsGlyph = () => (
  <Glyph>
    <path d="M8 1.9l5.3 3.05v6.1L8 14.1l-5.3-3.05v-6.1z" />
    <circle cx="8" cy="8" r="1.9" />
  </Glyph>
);
const SidebarGlyph = () => (
  <Glyph>
    <rect x="2.5" y="3" width="11" height="10" rx="2" />
    <path d="M6.5 3v10" />
  </Glyph>
);

export const iconBtn = (on = false) =>
  `w-7 h-7 flex items-center justify-center rounded-md transition-colors flex-shrink-0 ${
    on ? 'text-zinc-100 bg-fg/[0.08]' : 'text-zinc-500 hover:text-zinc-100 hover:bg-fg/[0.06]'
  }`;

/** The start of the leftmost header: room for the macOS traffic lights, then the sidebar toggle. */
export const ChromeLead: React.FC<{
  sidebarOpen: boolean;
  onToggleSidebar: () => void;
}> = ({ onToggleSidebar }) => {
  const { t } = useI18n();
  return (
    <div className={`flex items-center gap-2 flex-shrink-0 ${isMacWindow() ? 'pl-[80px]' : 'pl-3'}`}>
      <button
        type="button"
        onClick={onToggleSidebar}
        style={NO_DRAG}
        className={iconBtn()}
        title={t.topbar.toggleSidebarHint}
        aria-label={t.topbar.toggleSidebar}
      >
        <SidebarGlyph />
      </button>
    </div>
  );
};

/** What the workspace shows: the chat, the terminals, or (both lit) one beside the other. */
export const ViewSwitch: React.FC<{ chat: boolean; terminal: boolean; onChat: () => void; onTerminal: () => void }> = ({ chat, terminal, onChat, onTerminal }) => {
  const { lang } = useI18n();
  const tr = lang === 'tr';
  const options = [
    { on: chat, run: onChat, icon: <ChatGlyph />, label: tr ? 'Yalnızca sohbet' : 'Chat only' },
    { on: terminal, run: onTerminal, icon: <TerminalGlyph />, label: tr ? 'Yalnızca terminaller' : 'Terminals only' },
  ];
  return (
    <div role="group" aria-label={tr ? 'Görünüm' : 'View'} className="flex items-center gap-0.5 p-0.5 rounded-lg bg-fg/[0.05]">
      {options.map((option) => (
        <button
          key={option.label}
          type="button"
          onClick={option.run}
          aria-pressed={option.on}
          title={option.label}
          aria-label={option.label}
          className={`w-8 h-6 flex items-center justify-center rounded-md transition-colors ${option.on ? 'bg-fg/[0.12] text-zinc-100' : 'text-zinc-500 hover:text-zinc-200'}`}
        >
          {option.icon}
        </button>
      ))}
    </div>
  );
};

/** Back and forward through what was on screen; one that leads nowhere is missing. */
export interface ViewTrail {
  back?: () => void;
  forward?: () => void;
}

/** The sidebar's header row: traffic lights, the hide button, back and forward, and the view switch at its end. */
export const SidebarChromeRow: React.FC<{
  onClose: () => void;
  trail?: ViewTrail;
  viewSwitch?: React.ReactNode;
}> = ({ onClose, trail, viewSwitch }) => {
  const { lang } = useI18n();
  const arrow = 'w-6 h-7 flex items-center justify-center rounded-md transition-colors text-zinc-400 enabled:hover:text-zinc-100 enabled:hover:bg-fg/[0.06] disabled:text-zinc-600';
  const back = lang === 'tr' ? 'Geri' : 'Back';
  const forward = lang === 'tr' ? 'İleri' : 'Forward';
  return (
    <div className={`${CHROME_ROW} flex items-center justify-between pr-2`} style={DRAG}>
      <div className="flex items-center gap-1.5">
        <ChromeLead sidebarOpen onToggleSidebar={onClose} />
        {trail && (
          <div className="flex items-center gap-0.5" style={NO_DRAG}>
            <button type="button" disabled={!trail.back} onClick={trail.back} className={arrow} title={back} aria-label={back}><ChevronLeft size={17} strokeWidth={1.75} /></button>
            <button type="button" disabled={!trail.forward} onClick={trail.forward} className={arrow} title={forward} aria-label={forward}><ChevronRight size={17} strokeWidth={1.75} /></button>
          </div>
        )}
      </div>
      <div className="flex items-center" style={NO_DRAG}>{viewSwitch}</div>
    </div>
  );
};

export interface MenuItem {
  icon: React.ReactNode;
  label: string;
  hint?: string;
  combo?: string;
  run: () => void;
  /** A switch rather than an action: ticked while on. */
  checked?: boolean;
  /** The menu stays open after it is used. */
  stays?: boolean;
  fresh?: boolean;
  alert?: boolean;
}

/** The three-dot menu at the end of a header; a hairline separates its groups. */
export const MoreMenu: React.FC<{ groups: MenuItem[][] }> = ({ groups }) => {
  const { lang } = useI18n();
  const [open, setOpen] = useState(false);
  const label = lang === 'tr' ? 'Diğer' : 'More';
  const items = groups.flat();
  const alert = items.some((m) => m.alert);
  return (
    <div className="relative">
      <button type="button" onClick={() => setOpen((v) => !v)} className={`relative ${iconBtn(open)}`} title={label} aria-label={label} aria-haspopup="menu" aria-expanded={open}>
        <MoreHorizontal size={16} strokeWidth={1.6} />
        {alert ? (
          <span className="absolute top-1 right-1 size-2 rounded-full bg-red-500" aria-hidden />
        ) : items.some((m) => m.fresh) && <span className="absolute top-1 right-1 w-1.5 h-1.5 rounded-full bg-primary" aria-hidden />}
      </button>
      {open && (
        <>
          <div className="fixed inset-0 z-40" onClick={() => setOpen(false)} />
          <div role="menu" className="absolute right-0 top-full mt-1.5 z-50 w-60 divide-y divide-fg/[0.07] rounded-xl border border-fg/10 bg-base-elevated shadow-[0_18px_40px_-12px_rgba(0,0,0,0.8)] px-1.5 py-0.5">
            {groups.filter((group) => group.length).map((group) => (
              <div key={group[0].label} className="py-1">
                {group.map((m) => (
                  <button
                    key={m.label}
                    type="button"
                    role={m.checked === undefined ? 'menuitem' : 'menuitemcheckbox'}
                    aria-checked={m.checked}
                    title={m.hint}
                    onClick={() => {
                      if (!m.stays) setOpen(false);
                      m.run();
                    }}
                    className="w-full flex items-center gap-2.5 px-2 h-8 rounded-md text-left text-[13px] text-zinc-200 hover:bg-fg/[0.06] transition-colors"
                  >
                    <span className="text-zinc-500">{m.icon}</span>
                    <span className="min-w-0 flex-1 truncate">{m.label}</span>
                    {m.combo && <span className="flex-shrink-0 text-[11px] text-zinc-600">{m.combo}</span>}
                    {m.checked && <Check size={13} className="text-zinc-300" />}
                    {m.fresh && <span className="w-1.5 h-1.5 rounded-full bg-primary" aria-hidden />}
                    {m.alert && <span className="size-2 rounded-full bg-red-500" aria-hidden />}
                  </button>
                ))}
              </div>
            ))}
          </div>
        </>
      )}
    </div>
  );
};

export interface ChromeToolsProps {
  onOpenPalette: () => void;
  /** Only in the terminal view: adds a pane to the right ('h') or below ('v'). */
  onSplit?: (direction: 'h' | 'v') => void;
  /** Only in the terminal view; the chat has its own changes panel. */
  onToggleDiff?: () => void;
  diffOpen?: boolean;
  hasUncommittedDiff?: boolean;
  /** Opens the project's files in the editor. */
  onToggleFiles?: () => void;
  filesOpen?: boolean;
  onOpenSkills: () => void;
  onOpenPackages?: () => void;
  onOpenRepository?: () => void;
  onOpenBots?: () => void;
  onOpenBot?: () => void;
  onOpenWorktrees?: () => void;
  hasUnreadSandbox?: boolean;
  onOpenReport: () => void;
  onOpenGuide: () => void;
  /** Opens the release notes; `whatsNewUnseen` marks the menu while there are new ones. */
  onOpenWhatsNew?: () => void;
  whatsNewUnseen?: boolean;
  /** What the view itself adds, at the top of the menu. */
  viewItems?: MenuItem[];
}

/** The end of the main header: search, changes, a menu for the rest, and the window controls off macOS. */
export const ChromeTools: React.FC<ChromeToolsProps> = ({
  onOpenPalette,
  onSplit,
  onToggleDiff,
  diffOpen,
  hasUncommittedDiff,
  onToggleFiles,
  filesOpen,
  onOpenSkills,
  onOpenPackages,
  onOpenRepository,
  onOpenBots,
  onOpenBot,
  onOpenWorktrees,
  hasUnreadSandbox,
  onOpenReport,
  onOpenGuide,
  onOpenWhatsNew,
  whatsNewUnseen,
  viewItems = [],
}) => {
  const { t, lang } = useI18n();
  const keymap = useShortcuts();
  const [isMaximized, setIsMaximized] = useState(false);
  const hasWindowControls = typeof window !== 'undefined' && !isMacWindow() && !!window.warpApi?.windowMinimize;

  useEffect(() => {
    if (!window.warpApi?.windowIsMaximized) return;
    window.warpApi.windowIsMaximized().then(setIsMaximized).catch(() => {});
    const unsubscribe = window.warpApi.onWindowMaximizedChanged?.(setIsMaximized);
    return () => unsubscribe?.();
  }, []);

  // Search and the worktrees live in this menu too, so the header keeps only a few buttons.
  const tr = lang === 'tr';
  const project: MenuItem[] = [
    { icon: <Search size={14} />, label: tr ? 'Ara' : 'Search', hint: t.topbar.paletteHint, combo: displayCombo(keymap.palette), run: onOpenPalette },
    ...(onSplit
      ? [
          { icon: <Columns2 size={14} />, label: tr ? 'Sağa böl' : 'Split right', hint: t.workspace.splitRightHint, combo: displayCombo(keymap.splitH), run: () => onSplit('h') },
          { icon: <Rows2 size={14} />, label: tr ? 'Alta böl' : 'Split down', hint: t.workspace.splitDownHint, combo: displayCombo(keymap.splitV), run: () => onSplit('v') },
        ]
      : []),
    ...(onOpenWorktrees
      ? [{
          icon: <GitFork size={14} />,
          label: tr ? 'Worktree’ler' : 'Worktrees',
          hint: hasUnreadSandbox ? (tr ? 'Yeni ajan sonucu var' : 'A new agent result is waiting') : (tr ? 'Ajanların ayrı çalışma kopyaları' : 'The agents’ separate working copies'),
          run: onOpenWorktrees,
          alert: hasUnreadSandbox,
        }]
      : []),
    ...(onOpenRepository
      ? [{ icon: <Workflow size={14} />, label: tr ? 'Depo' : 'Repository', hint: tr ? 'CI · Issue · PR · Linear' : 'CI · Issues · PRs · Linear', run: onOpenRepository }]
      : []),
    ...(onOpenPackages
      ? [{ icon: <Package size={14} />, label: tr ? 'Paketler' : 'Packages', hint: tr ? 'Proje paketlerini yönet' : 'Manage project packages', run: onOpenPackages }]
      : []),
    { icon: <Sliders size={14} />, label: t.topbar.memory, hint: t.topbar.memoryHint, run: onOpenSkills },
    ...(onOpenBot
      ? [{ icon: <MessageCircle size={14} />, label: tr ? 'Bot sohbeti' : 'Bot chat', hint: tr ? 'İş ver, görevleri ve PR’ları takip etsin' : 'Hand off work; it tracks tasks and pull requests', run: onOpenBot }]
      : []),
    ...(onOpenBots
      ? [{ icon: <Bot size={14} />, label: tr ? 'Botlar' : 'Bots', hint: tr ? 'Bağlantılar · seni bekleyenler · telefon' : 'Connections · needs you · phone', run: onOpenBots }]
      : []),
  ];
  const app: MenuItem[] = [
    ...(onOpenWhatsNew
      ? [{ icon: <Megaphone size={14} />, label: tr ? 'Yenilikler' : "What's new", hint: tr ? 'Bu sürümde neler değişti' : 'What changed in this version', run: onOpenWhatsNew, fresh: whatsNewUnseen }]
      : []),
    { icon: <FileDown size={14} />, label: t.topbar.report, hint: t.topbar.reportHint, run: onOpenReport },
    { icon: <CircleHelp size={14} />, label: t.topbar.help, hint: t.topbar.helpHint, run: onOpenGuide },
  ];

  return (
    <div className="flex items-center gap-1 flex-shrink-0" style={NO_DRAG}>
      {onToggleFiles && (
        <button
          type="button"
          onClick={onToggleFiles}
          className={iconBtn(filesOpen)}
          title={lang === 'tr' ? 'Dosyalar' : 'Files'}
          aria-label={lang === 'tr' ? 'Dosyalar' : 'Files'}
          aria-pressed={filesOpen}
        >
          <FolderTree size={14} />
        </button>
      )}
      {onToggleDiff && (
        <button
          type="button"
          onClick={onToggleDiff}
          className={`relative ${iconBtn(diffOpen)}`}
          title={t.topbar.changesHint}
          aria-label={t.topbar.changes}
          aria-pressed={diffOpen}
        >
          <GitCompare size={14} />
          {hasUncommittedDiff && <span className="absolute top-1 right-1 size-1.5 rounded-full bg-signal" />}
        </button>
      )}
      <MoreMenu groups={[viewItems, project, app]} />
      {hasWindowControls && (
        <div className="flex items-center h-10 -mr-2 ml-1">
          <button
            type="button"
            onClick={() => window.warpApi.windowMinimize()}
            className="w-10 h-10 flex items-center justify-center text-zinc-400 hover:bg-zinc-900 hover:text-zinc-100 transition-colors"
            title={t.topbar.minimize}
          >
            <Minus size={13} />
          </button>
          <button
            type="button"
            onClick={() => window.warpApi.windowMaximizeToggle()}
            className="w-10 h-10 flex items-center justify-center text-zinc-400 hover:bg-zinc-900 hover:text-zinc-100 transition-colors"
            title={isMaximized ? t.topbar.restore : t.topbar.maximize}
          >
            {isMaximized ? <Copy size={11} className="rotate-90" /> : <Square size={11} />}
          </button>
          <button
            type="button"
            onClick={() => window.warpApi.windowClose()}
            className="w-10 h-10 flex items-center justify-center text-zinc-400 hover:bg-red-600 hover:text-white transition-colors"
            title={t.topbar.close}
          >
            <X size={14} />
          </button>
        </div>
      )}
    </div>
  );
};
