import React, { useEffect, useRef, useState } from 'react';
import { PANE_DRAG_TYPE, TAB_DRAG_TYPE } from '../paneTree.js';
import { Plus, X } from 'lucide-react';
import type { SessionType, WorkspaceTab } from '../types/warp.js';
import { useI18n } from '../i18n/index.js';
import { AgentLogo } from './AgentLogo.js';
import { runningAgent, shortType } from './Sidebar.js';
import { NO_DRAG, TerminalGlyph } from './WindowChrome.js';

/** Untitled terminals are named after their agent, numbered when there are several of a kind. */
export const terminalTitles = (tabs: WorkspaceTab[], typeLabel: Record<SessionType, string>) => {
  const counts = new Map<SessionType, number>();
  for (const tab of tabs) if (!tab.title) counts.set(runningAgent(tab), (counts.get(runningAgent(tab)) ?? 0) + 1);
  const seen = new Map<SessionType, number>();
  const titles = new Map<string, string>();
  for (const tab of tabs) {
    if (tab.title) {
      titles.set(tab.id, tab.title);
      continue;
    }
    const type = runningAgent(tab);
    const n = (seen.get(type) ?? 0) + 1;
    seen.set(type, n);
    const name = shortType(typeLabel[type]);
    titles.set(tab.id, (counts.get(type) ?? 0) > 1 ? `${name} ${n}` : name);
  }
  return titles;
};

/** A terminal's mark: the agent's logo, or the terminal glyph for a plain shell, with a live dot while it runs. */
export const TerminalTabIcon: React.FC<{ type: SessionType; name: string; active: boolean; live: boolean }> = ({ type, name, active, live }) => (
  <span className="relative flex-shrink-0 w-4 h-4 flex items-center justify-center">
    {type === 'shell' ? (
      <span className={`scale-[0.85] ${active ? 'text-zinc-300' : 'text-zinc-500'}`}><TerminalGlyph /></span>
    ) : (
      <AgentLogo id={type} name={name} size={16} dim={!active && !live} />
    )}
    {live && (
      <span className="absolute -right-0.5 -bottom-0.5 flex h-1.5 w-1.5" aria-hidden>
        <span className="absolute inline-flex h-full w-full rounded-full bg-emerald-400/60 animate-ping motion-reduce:animate-none" />
        <span className="relative inline-flex h-1.5 w-1.5 rounded-full bg-emerald-400 ring-2 ring-base-app" />
      </span>
    )}
  </span>
);

interface TerminalTabStripProps {
  tabs: WorkspaceTab[];
  activeTabId: string;
  /** Which terminals are running something right now. */
  busy: (tab: WorkspaceTab) => boolean;
  onSelect: (id: string) => void;
  onClose: (id: string) => void;
  onNew: () => void;
  /** A pane dragged onto the strip leaves its terminal and becomes one of its own. */
  onDetachPane?: (sessionId: string) => void;
}

/**
 * The terminals as tabs across the header, for when the sidebar that lists them is out of
 * sight (the terminal beside the chat): the agent's logo, the name, a live dot while
 * something runs, close on hover and a new terminal at the end.
 */
export const TerminalTabStrip: React.FC<TerminalTabStripProps> = ({ tabs, activeTabId, busy, onSelect, onClose, onNew, onDetachPane }) => {
  const { t, lang } = useI18n();
  const typeLabel = t.common.sessionType;
  const stripRef = useRef<HTMLDivElement>(null);
  const [paneOver, setPaneOver] = useState(false);

  // The open terminal scrolls into view when it changes.
  useEffect(() => {
    stripRef.current?.querySelector<HTMLElement>('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [activeTabId]);

  const titles = terminalTitles(tabs, typeLabel);

  return (
    <div
      className={`relative flex items-center gap-1 min-w-0 pl-2 rounded-lg transition-colors ${paneOver ? 'bg-primary/[0.1] ring-1 ring-inset ring-primary/50' : ''}`}
      style={NO_DRAG}
      onDragOver={(e) => {
        if (!onDetachPane || !e.dataTransfer.types.includes(PANE_DRAG_TYPE)) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = 'move';
        setPaneOver(true);
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setPaneOver(false);
      }}
      onDrop={(e) => {
        setPaneOver(false);
        const pane = e.dataTransfer.getData(PANE_DRAG_TYPE);
        if (pane && onDetachPane) {
          e.preventDefault();
          onDetachPane(pane);
        }
      }}
      title={paneOver ? (lang === 'tr' ? 'Bırak: ayrı terminal olsun' : 'Drop to make it its own terminal') : undefined}
    >
      <div
        ref={stripRef}
        role="tablist"
        aria-label={lang === 'tr' ? 'Terminaller' : 'Terminals'}
        className="flex items-center gap-1 min-w-0 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
        onWheel={(e) => {
          if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) e.currentTarget.scrollLeft += e.deltaY;
        }}
      >
        {tabs.map((tab) => {
          const type = runningAgent(tab);
          const name = shortType(typeLabel[type]);
          const title = titles.get(tab.id) ?? name;
          const active = tab.id === activeTabId;
          const live = busy(tab);
          const closable = tabs.length > 1;
          return (
            <div
              key={tab.id}
              role="tab"
              tabIndex={active ? 0 : -1}
              aria-selected={active}
              // Drag a terminal onto a pane to place it there, beside the open one.
              draggable={!active}
              onDragStart={(e) => {
                e.dataTransfer.setData(TAB_DRAG_TYPE, tab.id);
                e.dataTransfer.effectAllowed = 'move';
              }}
              title={[typeLabel[type], tab.sessions.length > 1 ? t.sidebar.panes(tab.sessions.length) : ''].filter(Boolean).join(' · ')}
              onClick={() => onSelect(tab.id)}
              onAuxClick={(e) => {
                if (e.button === 1 && closable) onClose(tab.id);
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  onSelect(tab.id);
                }
              }}
              className={`group/tab relative flex-shrink-0 h-7 max-w-[180px] flex items-center gap-1.5 pl-2 ${closable ? 'pr-1' : 'pr-2.5'} rounded-md text-[12px] cursor-pointer select-none transition-colors ${
                active ? 'bg-fg/[0.08] text-zinc-100' : 'text-zinc-500 hover:text-zinc-200 hover:bg-fg/[0.04]'
              }`}
            >
              <TerminalTabIcon type={type} name={name} active={active} live={live} />
              <span className="min-w-0 truncate">{title}</span>
              {tab.sessions.length > 1 && <span className="flex-shrink-0 text-[10px] tabular-nums text-zinc-600">{tab.sessions.length}</span>}
              {closable && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onClose(tab.id);
                  }}
                  className={`flex-shrink-0 w-5 h-5 flex items-center justify-center rounded text-zinc-500 hover:text-zinc-100 hover:bg-fg/[0.08] transition-opacity ${
                    active ? 'opacity-60' : 'opacity-0 group-hover/tab:opacity-60'
                  } hover:!opacity-100 focus-visible:opacity-100`}
                  aria-label={lang === 'tr' ? `${title} kapat` : `Close ${title}`}
                >
                  <X size={11} />
                </button>
              )}
            </div>
          );
        })}
      </div>
      <button
        type="button"
        onClick={onNew}
        className="flex-shrink-0 w-7 h-7 flex items-center justify-center rounded-md text-zinc-500 hover:text-zinc-100 hover:bg-fg/[0.06] transition-colors"
        title={lang === 'tr' ? 'Yeni terminal' : 'New terminal'}
        aria-label={lang === 'tr' ? 'Yeni terminal' : 'New terminal'}
      >
        <Plus size={14} />
      </button>
    </div>
  );
};

/** What the chat's sidebar needs to list the terminals under their projects. */
export interface TerminalNav {
  tabs: WorkspaceTab[];
  activeTabId: string;
  /** The terminal is on screen beside the chat; the open one is then marked. */
  open: boolean;
  busy: (tab: WorkspaceTab) => boolean;
  /** The folder a terminal is in now, to file it under its project. */
  cwdOf: (tab: WorkspaceTab) => string;
  onSelect: (id: string) => void;
  onClose: (id: string) => void;
  /** A new terminal, in the given project's folder. */
  onNew: (cwd?: string) => void;
}

/**
 * A terminal in the chat sidebar, under its project: the name and how long it has been
 * open on top, the agent and whether it is running below. Clicking opens it beside the chat.
 */
export const TerminalCard: React.FC<{
  tab: WorkspaceTab;
  title: string;
  active: boolean;
  live: boolean;
  ago: string;
  onSelect: () => void;
  onClose?: () => void;
  isTr: boolean;
}> = ({ tab, title, active, live, ago, onSelect, onClose, isTr }) => {
  const { t } = useI18n();
  const type = runningAgent(tab);
  const name = shortType(t.common.sessionType[type]);
  const panes = tab.sessions.length;
  return (
    <div className="group/term relative">
      <button
        type="button"
        onClick={onSelect}
        draggable
        onDragStart={(e) => {
          e.dataTransfer.setData(TAB_DRAG_TYPE, tab.id);
          e.dataTransfer.effectAllowed = 'move';
        }}
        aria-current={active || undefined}
        title={isTr ? 'Sohbetin yanında aç; sürükleyip bir bölmeye bırak' : 'Open beside the chat; drag onto a pane to place it'}
        className={`w-full flex flex-col gap-1.5 px-2.5 py-2 rounded-xl text-left transition-colors ${
          active ? 'bg-fg/[0.08]' : 'bg-fg/[0.025] hover:bg-fg/[0.05]'
        }`}
      >
        <span className="w-full flex items-center gap-2 min-w-0">
          <span className={`flex-1 min-w-0 truncate text-[13px] ${active ? 'text-zinc-100' : 'text-zinc-300'}`}>{title}</span>
          <span className={`flex-shrink-0 text-[11px] tabular-nums text-zinc-600 transition-opacity ${onClose ? 'group-hover/term:opacity-0' : ''}`}>{ago}</span>
        </span>
        <span className="w-full flex items-center gap-1.5 min-w-0 text-[11px] text-zinc-500">
          <TerminalTabIcon type={type} name={name} active={active} live={false} />
          <span className="min-w-0 truncate">{name}</span>
          {panes > 1 && <span className="flex-shrink-0 text-zinc-600">· {t.sidebar.panes(panes)}</span>}
          <span className="flex-1" />
          {live ? (
            <span className="flex-shrink-0 flex items-center gap-1.5 text-emerald-400/90">
              <span className="relative flex h-1.5 w-1.5" aria-hidden>
                <span className="absolute inline-flex h-full w-full rounded-full bg-emerald-400/60 animate-ping motion-reduce:animate-none" />
                <span className="relative inline-flex h-1.5 w-1.5 rounded-full bg-emerald-400" />
              </span>
              {isTr ? 'çalışıyor' : 'running'}
            </span>
          ) : (
            <span className="flex-shrink-0 text-zinc-600">{isTr ? 'boşta' : 'idle'}</span>
          )}
        </span>
      </button>
      {onClose && (
        <button
          type="button"
          onClick={onClose}
          className="absolute right-1.5 top-1.5 w-6 h-6 flex items-center justify-center rounded-md text-zinc-500 hover:text-zinc-100 hover:bg-fg/[0.08] opacity-0 group-hover/term:opacity-100 focus-visible:opacity-100 transition-opacity"
          aria-label={isTr ? `${title} kapat` : `Close ${title}`}
        >
          <X size={12} />
        </button>
      )}
    </div>
  );
};
