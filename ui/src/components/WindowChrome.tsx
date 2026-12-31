import React, { useEffect, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Copy,
  FolderTree,
  GitCompare,
  Minus,
  Search,
  Smartphone,
  Square,
  X,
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

/** The start of the leftmost header: room for the macOS traffic lights (less what the bots' column, `--rail` wide, takes of it), then the sidebar toggle. */
export const ChromeLead: React.FC<{
  sidebarOpen: boolean;
  onToggleSidebar: () => void;
}> = ({ onToggleSidebar }) => {
  const { t } = useI18n();
  return (
    <div className={`flex items-center gap-2 flex-shrink-0 ${isMacWindow() ? 'pl-[calc(80px-var(--rail,0px))]' : 'pl-3'}`}>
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

/** Back and forward through what was on screen; one that leads nowhere is missing. */
export interface ViewTrail {
  back?: () => void;
  forward?: () => void;
}

/** The sidebar's header row: traffic lights, the hide button, back and forward. */
export const SidebarChromeRow: React.FC<{
  onClose: () => void;
  trail?: ViewTrail;
}> = ({ onClose, trail }) => {
  const { lang } = useI18n();
  const arrow = 'w-6 h-7 flex items-center justify-center rounded-md transition-colors text-zinc-400 enabled:hover:text-zinc-100 enabled:hover:bg-fg/[0.06] disabled:text-zinc-600';
  const back = lang === 'tr' ? 'Geri' : 'Back';
  const forward = lang === 'tr' ? 'İleri' : 'Forward';
  return (
    <div className={`${CHROME_ROW} flex items-center gap-1.5 pr-2`} style={DRAG}>
      <ChromeLead sidebarOpen onToggleSidebar={onClose} />
      {trail && (
        <div className="flex items-center gap-0.5" style={NO_DRAG}>
          <button type="button" disabled={!trail.back} onClick={trail.back} className={arrow} title={back} aria-label={back}><ChevronLeft size={17} strokeWidth={1.75} /></button>
          <button type="button" disabled={!trail.forward} onClick={trail.forward} className={arrow} title={forward} aria-label={forward}><ChevronRight size={17} strokeWidth={1.75} /></button>
        </div>
      )}
    </div>
  );
};

/** Closes the panel whose header it ends. */
export interface PanelClose {
  label: string;
  run: () => void;
}
export const PanelCloseButton: React.FC<PanelClose> = ({ label, run }) => (
  <button type="button" onClick={run} style={NO_DRAG} className={iconBtn()} title={label} aria-label={label}>
    <X size={15} strokeWidth={1.6} />
  </button>
);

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
  /** Only for the terminal; the chat has its own changes panel. */
  onToggleDiff?: () => void;
  diffOpen?: boolean;
  hasUncommittedDiff?: boolean;
  /** Opens the project's files in the editor. */
  onToggleFiles?: () => void;
  filesOpen?: boolean;
  /** Shows the iOS and Android phones. */
  onTogglePhones?: () => void;
  phonesOpen?: boolean;
  /** The view's own buttons, before search. */
  children?: React.ReactNode;
  /** Set while the panel can be closed. */
  close?: PanelClose;
  /** Set while a panel to the right of this header has the window's corner. */
  hideWindowControls?: boolean;
}

/** The end of the main header: files and changes, the view's own buttons, search, and the window controls off macOS. */
export const ChromeTools: React.FC<ChromeToolsProps> = ({
  onOpenPalette,
  onToggleDiff,
  diffOpen,
  hasUncommittedDiff,
  onToggleFiles,
  filesOpen,
  onTogglePhones,
  phonesOpen,
  children,
  close,
  hideWindowControls,
}) => {
  const { t, lang } = useI18n();
  const keymap = useShortcuts();
  const search = lang === 'tr' ? 'Ara' : 'Search';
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
      {onTogglePhones && (
        <button type="button" onClick={onTogglePhones} className={iconBtn(phonesOpen)} title={t.phones.title} aria-label={t.phones.title} aria-pressed={phonesOpen}>
          <Smartphone size={14} />
        </button>
      )}
      {children}
      <button type="button" onClick={onOpenPalette} className={iconBtn()} title={`${search} (${displayCombo(keymap.palette)})`} aria-label={search} aria-haspopup="dialog">
        <Search size={15} strokeWidth={1.6} />
      </button>
      {close && <PanelCloseButton {...close} />}
      {!hideWindowControls && <WindowControls />}
    </div>
  );
};
