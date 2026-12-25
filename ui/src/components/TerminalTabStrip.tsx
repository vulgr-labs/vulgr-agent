import React, { useEffect, useRef, useState } from 'react';
import { PANE_DRAG_TYPE, TAB_DRAG_TYPE } from '../paneTree.js';
import { Plus, X } from 'lucide-react';
import type { SessionType, WorkspaceTab } from '../types/warp.js';
import { useI18n } from '../i18n/index.js';
import { AgentLogo } from './AgentLogo.js';
import { SIDE_ROW } from './SidebarParts.js';
import { NO_DRAG, TerminalGlyph } from './WindowChrome.js';

/** "Antigravity (AGY)" becomes "Antigravity": the label without its parenthesised short form. */
const shortType = (label: string) => label.replace(/\s*\(.*\)$/, '');

/** The agent a plain terminal is running, from the last command typed in it (`claude`, `codex --resume`, ...). */
const AGENT_COMMANDS: [RegExp, SessionType][] = [
  [/^claude\b/, 'claude'],
  [/^codex\b/, 'codex'],
  [/^opencode\b/, 'opencode'],
  [/^(cursor-agent|agent)\b/, 'cursor'],
  [/^(agy|antigravity)\b/, 'agy'],
];
const runningAgent = (tab: WorkspaceTab): SessionType => {
  const type = tab.sessions[0]?.type || 'shell';
  if (type !== 'shell') return type;
  const lastCommand = [...(tab.workLog ?? [])].reverse().find((w) => !w.prompt)?.text.trim() ?? '';
  return AGENT_COMMANDS.find(([re]) => re.test(lastCommand))?.[1] ?? 'shell';
};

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
  /** Names a terminal; an empty name brings back its automatic one. */
  onRename: (id: string, name: string) => void;
  onNew: () => void;
  /** A pane dragged onto the strip leaves its terminal and becomes one of its own. */
  onDetachPane?: (sessionId: string) => void;
}

/**
 * The terminals as tabs across the terminal panel's header: the agent's logo, the name
 * (double-click to change it), a live dot while something runs, close on hover and a new
 * terminal at the end.
 */
export const TerminalTabStrip: React.FC<TerminalTabStripProps> = ({ tabs, activeTabId, busy, onSelect, onClose, onRename, onNew, onDetachPane }) => {
  const { t, lang } = useI18n();
  const typeLabel = t.common.sessionType;
  const stripRef = useRef<HTMLDivElement>(null);
  const [paneOver, setPaneOver] = useState(false);
  /** The terminal being renamed, and what is typed so far. */
  const [editing, setEditing] = useState<{ id: string; name: string } | null>(null);

  // The open terminal stays in view when it changes, and when the strip gets narrower.
  useEffect(() => {
    const strip = stripRef.current;
    if (!strip) return;
    const reveal = () => strip.querySelector<HTMLElement>('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    reveal();
    const resize = new ResizeObserver(reveal);
    resize.observe(strip);
    return () => resize.disconnect();
  }, [activeTabId]);

  const titles = terminalTitles(tabs, typeLabel);
  const commitName = () => {
    if (!editing) return;
    const name = editing.name.trim();
    if (name !== (tabs.find((tab) => tab.id === editing.id)?.title ?? '')) onRename(editing.id, name);
    setEditing(null);
  };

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
              draggable={!active && editing?.id !== tab.id}
              onDragStart={(e) => {
                e.dataTransfer.setData(TAB_DRAG_TYPE, tab.id);
                e.dataTransfer.effectAllowed = 'move';
              }}
              title={[typeLabel[type], tab.sessions.length > 1 ? t.sidebar.panes(tab.sessions.length) : '', lang === 'tr' ? 'Adını değiştirmek için çift tıkla' : 'Double-click to rename'].filter(Boolean).join(' · ')}
              onClick={() => onSelect(tab.id)}
              onDoubleClick={() => setEditing({ id: tab.id, name: tab.title })}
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
              {editing?.id === tab.id ? (
                <input
                  autoFocus
                  value={editing.name}
                  placeholder={title}
                  aria-label={lang === 'tr' ? 'Terminalin adı' : 'Terminal name'}
                  onChange={(e) => setEditing({ id: tab.id, name: e.target.value })}
                  onFocus={(e) => e.target.select()}
                  onBlur={commitName}
                  onClick={(e) => e.stopPropagation()}
                  onDoubleClick={(e) => e.stopPropagation()}
                  onKeyDown={(e) => {
                    e.stopPropagation();
                    if (e.key === 'Enter') commitName();
                    if (e.key === 'Escape') setEditing(null);
                  }}
                  className="w-28 min-w-0 bg-transparent text-zinc-100 outline-none placeholder:text-zinc-600"
                />
              ) : (
                <span className="min-w-0 truncate">{title}</span>
              )}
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
  /** The terminal is on screen; the open one is then marked. */
  open: boolean;
  busy: (tab: WorkspaceTab) => boolean;
  /** The folder a terminal is in now, to file it under its project. */
  cwdOf: (tab: WorkspaceTab) => string;
  onSelect: (id: string) => void;
  /** Makes a terminal part of a chat, whose row then shows it. */
  onAttach: (id: string, chatId: string) => void;
  onClose: (id: string) => void;
  /** A new terminal, in the given project's folder. */
  onNew: (cwd?: string) => void;
}

/**
 * A terminal found by the chat sidebar's search: a row like a chat's, with the terminal's mark at
 * its end. Clicking opens it beside the chat.
 */
export const TerminalRow: React.FC<{
  tab: WorkspaceTab;
  title: string;
  active: boolean;
  live: boolean;
  onSelect: () => void;
  onClose?: () => void;
  isTr: boolean;
}> = ({ tab, title, active, live, onSelect, onClose, isTr }) => {
  const { t } = useI18n();
  const panes = tab.sessions.length;
  return (
    <div className={`group/term ${SIDE_ROW} pr-1 text-zinc-100 ${active ? 'bg-fg/[0.1]' : 'hover:bg-fg/[0.06]'}`}>
      <button
        type="button"
        onClick={onSelect}
        draggable
        onDragStart={(e) => {
          e.dataTransfer.setData(TAB_DRAG_TYPE, tab.id);
          e.dataTransfer.effectAllowed = 'move';
        }}
        aria-current={active || undefined}
        title={[isTr ? 'Sohbetin yanında aç; sürükleyip bir bölmeye bırak' : 'Open beside the chat; drag onto a pane to place it', panes > 1 ? t.sidebar.panes(panes) : ''].filter(Boolean).join(' · ')}
        className="min-w-0 flex-1 h-full pl-2.5 pr-1 truncate text-left"
      >
        {title}
      </button>
      {onClose && (
        <button
          type="button"
          onClick={onClose}
          className="hidden group-hover/term:flex group-focus-within/term:flex w-6 h-6 flex-shrink-0 items-center justify-center rounded-md text-zinc-500 hover:text-zinc-100 hover:bg-fg/[0.08]"
          aria-label={isTr ? `${title} kapat` : `Close ${title}`}
        >
          <X size={12} />
        </button>
      )}
      <span className="w-6 h-6 flex-shrink-0 flex items-center justify-center" title={live ? (isTr ? 'Terminal çalışıyor' : 'Terminal running') : 'Terminal'}>
        <TerminalTabIcon type="shell" name="Terminal" active={active} live={live} />
      </span>
    </div>
  );
};
