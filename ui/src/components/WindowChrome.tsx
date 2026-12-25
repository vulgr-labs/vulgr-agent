import React, { useEffect, useState } from 'react';
import {
  CircleHelp,
  Copy,
  FileDown,
  FolderTree,
  GitCompare,
  Columns2,
  Minus,
  MoreHorizontal,
  Package,
  Puzzle,
  Rows2,
  Search,
  Sliders,
  Square,
  X,
  Megaphone,
  Workflow,
  Zap, Bot,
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
  /** The sidebar's own header puts its close button at the far end instead. */
  hideSidebarToggle?: boolean;
}> = ({ sidebarOpen, onToggleSidebar, hideSidebarToggle }) => {
  const { t } = useI18n();
  return (
    <div className={`flex items-center gap-2 flex-shrink-0 ${isMacWindow() ? 'pl-[80px]' : 'pl-3'}`}>
      {!hideSidebarToggle && (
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
      )}
    </div>
  );
};

/** The sidebar's header row: traffic lights, settings and the hide button. */
export const SidebarChromeRow: React.FC<{
  onClose: () => void;
  onOpenSettings?: () => void;
}> = ({ onClose, onOpenSettings }) => {
  const { t } = useI18n();
  return (
    <div className={`${CHROME_ROW} flex items-center justify-between pr-2`} style={DRAG}>
      <ChromeLead sidebarOpen onToggleSidebar={onClose} hideSidebarToggle />
      <div className="flex items-center" style={NO_DRAG}>
        {onOpenSettings && (
          <button type="button" onClick={onOpenSettings} className={iconBtn()} title={t.profile.settings} aria-label={t.profile.settings}>
            <SettingsGlyph />
          </button>
        )}
        <button type="button" onClick={onClose} className={iconBtn()} title={t.topbar.toggleSidebarHint} aria-label={t.topbar.toggleSidebar}>
          <SidebarGlyph />
        </button>
      </div>
    </div>
  );
};

/** Minimize, maximize and close, for the header at the window's top right. macOS has its traffic lights instead. */
export const WindowControls: React.FC = () => {
  const { t } = useI18n();
  const [isMaximized, setIsMaximized] = useState(false);
  const hasWindowControls = typeof window !== 'undefined' && !isMacWindow() && !!window.warpApi?.windowMinimize;

  useEffect(() => {
    if (!window.warpApi?.windowIsMaximized) return;
    window.warpApi.windowIsMaximized().then(setIsMaximized).catch(() => {});
    const unsubscribe = window.warpApi.onWindowMaximizedChanged?.(setIsMaximized);
    return () => unsubscribe?.();
  }, []);

  if (!hasWindowControls) return null;
  return (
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
  onOpenAutomation?: () => void;
  onOpenBot?: () => void;
  onOpenWorktrees?: () => void;
  hasUnreadSandbox?: boolean;
  onOpenReport: () => void;
  onOpenGuide: () => void;
  /** Opens the release notes; `whatsNewUnseen` marks the menu while there are new ones. */
  onOpenWhatsNew?: () => void;
  whatsNewUnseen?: boolean;
  onOpenPractice?: () => void;
  /** Set while a panel to the right of this header has the window's corner. */
  hideWindowControls?: boolean;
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
  onOpenAutomation,
  onOpenBot,
  onOpenWorktrees,
  hasUnreadSandbox,
  onOpenReport,
  onOpenGuide,
  onOpenWhatsNew,
  whatsNewUnseen,
  onOpenPractice,
  hideWindowControls,
}) => {
  const { t, lang } = useI18n();
  const keymap = useShortcuts();
  const [moreOpen, setMoreOpen] = useState(false);

  // Search and the worktrees live in this menu too, so the header keeps only a few buttons.
  const more: Array<{ icon: React.ReactNode; label: string; hint: string; combo?: string; run: () => void; fresh?: boolean; alert?: boolean }> = [
    { icon: <Search size={13} />, label: lang === 'tr' ? 'Ara' : 'Search', hint: t.topbar.paletteHint, combo: displayCombo(keymap.palette), run: onOpenPalette },
    ...(onOpenWorktrees
      ? [{
          icon: <GitFork size={13} />,
          label: lang === 'tr' ? 'Worktree’ler' : 'Worktrees',
          hint: hasUnreadSandbox ? (lang === 'tr' ? 'Yeni ajan sonucu var' : 'A new agent result is waiting') : (lang === 'tr' ? 'Ajanların ayrı çalışma kopyaları' : 'The agents’ separate working copies'),
          run: onOpenWorktrees,
          alert: hasUnreadSandbox,
        }]
      : []),
    ...(onSplit
      ? [
          { icon: <Columns2 size={13} />, label: lang === 'tr' ? 'Sağa böl' : 'Split right', hint: t.workspace.splitRightHint, combo: displayCombo(keymap.splitH), run: () => onSplit('h') },
          { icon: <Rows2 size={13} />, label: lang === 'tr' ? 'Alta böl' : 'Split down', hint: t.workspace.splitDownHint, combo: displayCombo(keymap.splitV), run: () => onSplit('v') },
        ]
      : []),
    ...(onOpenWhatsNew
      ? [
          {
            icon: <Megaphone size={13} />,
            label: lang === 'tr' ? 'Yenilikler' : "What's new",
            hint: lang === 'tr' ? 'Bu sürümde neler değişti' : 'What changed in this version',
            run: onOpenWhatsNew,
            fresh: whatsNewUnseen,
          },
        ]
      : []),
    { icon: <Sliders size={13} />, label: t.topbar.memory, hint: t.topbar.memoryHint, run: onOpenSkills },
    ...(onOpenPackages
      ? [{ icon: <Package size={13} />, label: lang === 'tr' ? 'Paketler' : 'Packages', hint: lang === 'tr' ? 'Proje paketlerini yönet' : 'Manage project packages', run: onOpenPackages }]
      : []),
    ...(onOpenBot
      ? [{ icon: <Bot size={13} />, label: 'Bot', hint: lang === 'tr' ? 'İş ver, görevleri ve PR’ları takip etsin' : 'Hand off work; it tracks tasks and pull requests', run: onOpenBot }]
      : []),
    ...(onOpenAutomation
      ? [{ icon: <Zap size={13} />, label: lang === 'tr' ? 'Otomasyon' : 'Automation', hint: lang === 'tr' ? 'Seni bekleyenler · otomasyon · bot · telefon' : 'Needs you · automations · bots · phone', run: onOpenAutomation }]
      : []),
    ...(onOpenRepository
      ? [{ icon: <Workflow size={13} />, label: lang === 'tr' ? 'Depo' : 'Repository', hint: lang === 'tr' ? 'CI · Issue · PR · Linear' : 'CI · Issues · PRs · Linear', run: onOpenRepository }]
      : []),
    ...(onOpenPractice ? [{ icon: <Puzzle size={13} />, label: t.practice.title, hint: t.practice.openHint, run: onOpenPractice }] : []),
    { icon: <FileDown size={13} />, label: t.topbar.report, hint: t.topbar.reportHint, run: onOpenReport },
    { icon: <CircleHelp size={13} />, label: t.topbar.help, hint: t.topbar.helpHint, run: onOpenGuide },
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
      <div className="relative">
        <button
          type="button"
          onClick={() => setMoreOpen((v) => !v)}
          className={`relative ${iconBtn(moreOpen)}`}
          title={lang === 'tr' ? 'Diğer' : 'More'}
          aria-label={lang === 'tr' ? 'Diğer' : 'More'}
          aria-expanded={moreOpen}
        >
          <MoreHorizontal size={14} />
          {hasUnreadSandbox ? (
            <span className="absolute top-1 right-1 size-2 rounded-full bg-red-500" aria-hidden />
          ) : whatsNewUnseen && <span className="absolute top-1 right-1 w-1.5 h-1.5 rounded-full bg-primary" aria-hidden />}
        </button>
        {moreOpen && (
          <>
            <div className="fixed inset-0 z-40" onClick={() => setMoreOpen(false)} />
            <div className="absolute right-0 top-full mt-2 z-50 w-56 rounded-lg border border-white/10 bg-base-elevated shadow-[0_18px_40px_-12px_rgba(0,0,0,0.8)] p-1">
              {more.map((m) => (
                <button
                  key={m.label}
                  type="button"
                  title={m.hint}
                  onClick={() => {
                    setMoreOpen(false);
                    m.run();
                  }}
                  className="w-full flex items-center gap-2 px-2 h-7 rounded-md text-left text-[12px] text-zinc-300 hover:text-zinc-100 hover:bg-white/[0.06] transition-colors"
                >
                  <span className="text-zinc-500">{m.icon}</span>
                  <span className="min-w-0 truncate">{m.label}</span>
                  {m.combo && <span className="ml-auto pl-3 flex-shrink-0 text-[11px] text-zinc-600">{m.combo}</span>}
                  {m.fresh && <span className="ml-auto w-1.5 h-1.5 rounded-full bg-primary" aria-hidden />}
                  {m.alert && <span className="ml-auto size-2 rounded-full bg-red-500" aria-hidden />}
                </button>
              ))}
            </div>
          </>
        )}
      </div>
      {!hideWindowControls && <WindowControls />}
    </div>
  );
};
