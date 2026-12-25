import React, { useState, useMemo, useCallback, memo } from 'react';
import { ChevronDown, Plus, FolderPlus, Trash2, Pencil, X, FolderOpen } from 'lucide-react';
import type { WorkspaceTab, TerminalGroup, SessionType, PastProjectConversation } from '../types/warp.js';
import { SidebarUser } from './SidebarUser.js';
import { BotsSection, FADE_END, MoreRow, NavRow, rowAction, RowMenu, SearchRow, SIDE_ROW, type BotNav, type RowMenuItem } from './SidebarParts.js';
import { useI18n } from '../i18n/index.js';
import { displayCombo, useShortcuts } from '../shortcuts.js';
import { titleFromWork } from '../utils/workTitle.js';
import { TAB_DRAG_TYPE } from '../paneTree.js';

/**
 * Sidebar - the terminal view's navigation
 *
 * Deliberately only terminals: a new one, a filter, the list and its groups. Multi-agent
 * flows, run history and project memory live on the Agents page (AgentsView).
 *
 * - Session Groups: `tabs` split into ungrouped ones and those filed under a group (`tab.groupId`).
 * - Group Management: create, rename, delete, bind a folder, and reassign tabs by HTML5 drag-and-drop
 *   (`TAB_DRAG_TYPE`, `onMoveTab`). Folded groups persist in `localStorage` (`COLLAPSED_GROUPS_KEY`).
 */
interface SidebarProps {
  gitBranch: string | null;
  /** The open folder, named above its terminals. */
  cwd?: string;
  /** The app's own entries of the "More" menu. */
  moreItems?: RowMenuItem[];
  tabs: WorkspaceTab[];
  /** Null while another page (Agents) is in front, so no terminal reads as selected. */
  activeTabId: string | null;
  onSelectTab: (tabId: string) => void;
  /** Focus one pane of a split tab. */
  onSelectPane?: (tabId: string, sessionId: string) => void;
  onCloseTab?: (tabId: string) => void;
  /** Rename a terminal tab; an empty name brings back its automatic title. */
  onRenameTab?: (tabId: string, name: string) => void;
  /** Open a new terminal, filed under `groupId` when given. */
  onNewTerminal?: (groupId?: string) => void;
  groups?: TerminalGroup[];
  /** Create an empty group and return its id (the sidebar then opens it for naming). */
  onCreateGroup?: () => string;
  onRenameGroup?: (groupId: string, name: string) => void;
  /** Select/change the project folder for this group. */
  onSelectGroupFolder?: (groupId: string) => void;
  /** Remove a group; its terminals stay open, ungrouped. */
  onDeleteGroup?: (groupId: string) => void;
  /** File a terminal under a group, or take it out of its group with null. */
  onMoveTab?: (tabId: string, groupId: string | null) => void;
  onOpenProfile: () => void;
  onOpenSettings?: () => void;
  pastConversations?: PastProjectConversation[];
  onSelectConversation?: (conv: PastProjectConversation) => void;
  /** The Bots section: its page, what waits on the user, and a row per bot. */
  botNav?: BotNav;
}

const COLLAPSED_GROUPS_KEY = 'vulgr.collapsedGroups';
/** dataTransfer type carrying a dragged terminal's tab id. */
/** "Antigravity (AGY)" → "Antigravity": the label without its parenthesised short form. */
export const shortType = (label: string) => label.replace(/\s*\(.*\)$/, '');

/** The agent a plain terminal is running, from the last command typed in it (`claude`, `codex --resume`, ...). */
const AGENT_COMMANDS: [RegExp, SessionType][] = [
  [/^claude\b/, 'claude'],
  [/^codex\b/, 'codex'],
  [/^opencode\b/, 'opencode'],
  [/^(cursor-agent|agent)\b/, 'cursor'],
  [/^(agy|antigravity)\b/, 'agy'],
];
export const runningAgent = (tab: WorkspaceTab): SessionType => {
  const type = tab.sessions[0]?.type || 'shell';
  if (type !== 'shell') return type;
  const lastCommand = [...(tab.workLog ?? [])].reverse().find((w) => !w.prompt)?.text.trim() ?? '';
  return AGENT_COMMANDS.find(([re]) => re.test(lastCommand))?.[1] ?? 'shell';
};

/**
 * One terminal in the list: just its name. On hover it offers close; double-clicking the
 * name renames it. With `dragId` it can be dragged into a group.
 */
const SessionRow: React.FC<{
  title: string;
  active?: boolean;
  untitled?: boolean;
  tooltip?: string;
  onClick: () => void;
  onClose?: () => void;
  closeLabel?: string;
  /** Called with the new name; an empty string returns the row to its automatic title. */
  onRename?: (name: string) => void;
  /** Tab id put on the drag payload; the row is draggable only when set. */
  dragId?: string;
  /** Rows listed under this one (the panes of a split tab). */
  children?: React.ReactNode;
}> = memo(function SessionRow({ title, active = false, untitled = false, tooltip, onClick, onClose, closeLabel, onRename, dragId, children }) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState('');

  const commit = () => {
    setEditing(false);
    if (draft.trim() !== (untitled ? '' : title)) onRename?.(draft.trim());
  };

  return (
    <div
      className="group/card relative"
      draggable={!!dragId && !editing}
      onDragStart={(e) => {
        if (!dragId) return;
        e.dataTransfer.setData(TAB_DRAG_TYPE, dragId);
        e.dataTransfer.effectAllowed = 'move';
      }}
    >
      <div
        role="button"
        tabIndex={0}
        onClick={() => !editing && onClick()}
        onKeyDown={(e) => {
          if (editing) return;
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            onClick();
          }
        }}
        aria-label={editing ? undefined : title}
        aria-current={active || undefined}
        title={editing ? undefined : tooltip}
        className={`${SIDE_ROW} pl-2.5 ${onClose ? 'pr-8' : 'pr-2.5'} text-zinc-100 cursor-pointer ${
          active || editing ? 'bg-fg/[0.1]' : 'hover:bg-fg/[0.06]'
        }`}
      >
        {editing ? (
          <input
            autoFocus
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onFocus={(e) => e.target.select()}
            onBlur={commit}
            onClick={(e) => e.stopPropagation()}
            onKeyDown={(e) => {
              e.stopPropagation();
              if (e.key === 'Enter') commit();
              if (e.key === 'Escape') setEditing(false);
            }}
            placeholder={title}
            className="w-full min-w-0 bg-transparent outline-none text-zinc-100 placeholder:text-zinc-600"
          />
        ) : (
          <span
            onDoubleClick={(e) => {
              if (!onRename) return;
              e.stopPropagation();
              setDraft(untitled ? '' : title);
              setEditing(true);
            }}
            className={`flex-1 min-w-0 ${FADE_END}`}
          >
            {title}
          </span>
        )}
      </div>
      {!editing && onClose && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onClose();
          }}
          className="absolute right-1 top-[5px] w-6 h-6 flex items-center justify-center rounded-md text-zinc-500 hover:text-zinc-100 hover:bg-fg/[0.06] opacity-0 group-hover/card:opacity-100 focus-visible:opacity-100 transition-opacity"
          title={closeLabel}
          aria-label={closeLabel}
        >
          <X size={13} />
        </button>
      )}
      {children && <div className="pl-3 mt-px space-y-px">{children}</div>}
    </div>
  );
});

/** One pane of a split tab, listed under the tab's row. */
const PaneRow: React.FC<{ title: string; active: boolean; onClick: () => void }> = memo(function PaneRow({ title, active, onClick }) {
  return (
    <button
      type="button"
      aria-label={title}
      aria-current={active || undefined}
      onClick={(e) => {
        e.stopPropagation();
        onClick();
      }}
      className={`w-full h-7 flex items-center px-2.5 rounded-lg text-left text-[13px] transition-colors ${
        active ? 'text-zinc-200 bg-fg/[0.05]' : 'text-zinc-500 hover:text-zinc-300 hover:bg-fg/[0.04]'
      }`}
    >
      <span className="truncate">{title}</span>
    </button>
  );
});

export const Sidebar: React.FC<SidebarProps> = ({
  gitBranch,
  cwd,
  moreItems = [],
  tabs,
  activeTabId,
  onSelectTab,
  onSelectPane,
  onCloseTab,
  onRenameTab,
  onNewTerminal,
  groups = [],
  onCreateGroup,
  onRenameGroup,
  onSelectGroupFolder,
  onDeleteGroup,
  onMoveTab,
  onOpenProfile,
  onOpenSettings,
  pastConversations = [],
  onSelectConversation,
  botNav,
}) => {
  const { t, lang } = useI18n();
  const keymap = useShortcuts();
  const typeLabel = t.common.sessionType;
  // Folded groups are remembered between launches; every group starts open.
  const [collapsedGroups, setCollapsedGroups] = useState<Set<string>>(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(COLLAPSED_GROUPS_KEY) || '[]');
      return new Set(Array.isArray(saved) ? saved : []);
    } catch {
      return new Set();
    }
  });
  const [renamingGroupId, setRenamingGroupId] = useState<string | null>(null);
  const [groupDraft, setGroupDraft] = useState('');
  // Drop target under the pointer while a terminal is dragged: a group id, or '' for "ungrouped".
  const [dropTarget, setDropTarget] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');

  const toggleGroup = (groupId: string) =>
    setCollapsedGroups((prev) => {
      const next = new Set(prev);
      if (next.has(groupId)) next.delete(groupId);
      else next.add(groupId);
      try {
        localStorage.setItem(COLLAPSED_GROUPS_KEY, JSON.stringify([...next]));
      } catch {}
      return next;
    });

  const startRenamingGroup = (group: TerminalGroup) => {
    setGroupDraft(group.name);
    setRenamingGroupId(group.id);
  };

  const commitGroupName = () => {
    if (renamingGroupId && groupDraft.trim()) onRenameGroup?.(renamingGroupId, groupDraft.trim());
    setRenamingGroupId(null);
  };

  const handleCreateGroup = () => {
    const id = onCreateGroup?.();
    if (!id) return;
    setGroupDraft(t.sidebar.newGroupName);
    setRenamingGroupId(id);
  };

  const handleTabDragOver = useCallback((target: string) => (e: React.DragEvent) => {
    if (!e.dataTransfer.types.includes(TAB_DRAG_TYPE)) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    setDropTarget((prev) => (prev === target ? prev : target));
  }, []);

  const handleTabDragLeave = useCallback((e: React.DragEvent) => {
    if (!e.currentTarget.contains(e.relatedTarget as Node)) setDropTarget(null);
  }, []);

  const handleTabDrop = useCallback(
    (target: string) => (e: React.DragEvent) => {
      const tabId = e.dataTransfer.getData(TAB_DRAG_TYPE);
      setDropTarget(null);
      if (tabId) onMoveTab?.(tabId, target || null);
    },
    [onMoveTab]
  );

  const filteredTabs = useMemo(() => {
    if (!searchQuery.trim()) return tabs;
    const q = searchQuery.toLowerCase();
    return tabs.filter((tab) => tab.title.toLowerCase().includes(q));
  }, [tabs, searchQuery]);

  const filteredPastConversations = useMemo(() => {
    if (!searchQuery.trim()) return pastConversations;
    const q = searchQuery.toLowerCase();
    return pastConversations.filter(
      (c) =>
        c.title?.toLowerCase().includes(q) ||
        c.prompt?.toLowerCase().includes(q) ||
        c.summary?.toLowerCase().includes(q) ||
        c.agent?.toLowerCase().includes(q)
    );
  }, [pastConversations, searchQuery]);

  // Untitled terminals are named after their agent, numbered when there are several of a kind.
  const fallbackTitles = useMemo(() => {
    const byType = new Map<SessionType, WorkspaceTab[]>();
    for (const tab of tabs) {
      if (tab.title) continue;
      const type = tab.sessions[0]?.type || 'shell';
      byType.set(type, [...(byType.get(type) ?? []), tab]);
    }
    const names = new Map<string, string>();
    for (const [type, list] of byType) {
      const name = shortType(typeLabel[type]);
      list.forEach((tab, i) => names.set(tab.id, list.length > 1 ? `${name} ${i + 1}` : name));
    }
    return names;
  }, [tabs, typeLabel]);

  const renderTabCard = (tab: WorkspaceTab) => {
    const type = runningAgent(tab);
    const split = tab.sessions.length > 1;
    const typeName = shortType(typeLabel[type]);
    return (
      <SessionRow
        key={tab.id}
        dragId={onMoveTab ? tab.id : undefined}
        title={tab.title || fallbackTitles.get(tab.id) || typeName}
        untitled={!tab.title}
        active={tab.id === activeTabId}
        tooltip={[typeLabel[type], split ? t.sidebar.panes(tab.sessions.length) : '', gitBranch].filter(Boolean).join(' · ')}
        onClick={() => onSelectTab(tab.id)}
        onClose={tabs.length > 1 && onCloseTab ? () => onCloseTab(tab.id) : undefined}
        closeLabel={t.sidebar.closeTerminal}
        onRename={onRenameTab ? (name) => onRenameTab(tab.id, name) : undefined}
      >
        {split &&
          tab.sessions.map((session, i) => {
            const paneType = shortType(typeLabel[session.type]);
            return (
              <PaneRow
                key={session.id}
                title={session.workLog?.length ? titleFromWork(session.workLog) : `${paneType} ${i + 1}`}
                active={tab.id === activeTabId && session.id === tab.activeSessionId}
                onClick={() => (onSelectPane ? onSelectPane(tab.id, session.id) : onSelectTab(tab.id))}
              />
            );
          })}
      </SessionRow>
    );
  };

  const projectName = cwd?.split(/[\\/]/).filter(Boolean).pop() || t.sidebar.terminals;

  return (
    <div className="relative flex flex-col h-full select-none text-zinc-100 overflow-hidden">
      <div className="px-2 pt-1 flex-shrink-0 space-y-px">
        <NavRow
          icon={<Plus size={18} strokeWidth={1.75} />}
          label={t.sidebar.newTerminal}
          combo={displayCombo(keymap.newTab)}
          onClick={() => onNewTerminal?.()}
        />
        <SearchRow value={searchQuery} onChange={setSearchQuery} placeholder={t.sidebar.search.replace(/\.+$/, '')} />
        {botNav && <BotsSection bot={botNav} isTr={lang === 'tr'} />}
        <MoreRow isTr={lang === 'tr'} groups={[[{ icon: <FolderPlus size={13} />, label: t.sidebar.newGroup, run: handleCreateGroup }], moreItems]} />
      </div>

      <div className="relative flex-1 min-h-0 overflow-y-auto px-2 pb-3">
        {/* The open folder, as the heading of its terminals */}
        <div data-menu-row className="group/row mt-3 h-[34px] flex items-center pl-2.5 pr-1 text-[13px] text-zinc-500">
          <span className="truncate" title={cwd}>{projectName}</span>
          <button type="button" onClick={() => onNewTerminal?.()} className={`ml-auto ${rowAction()}`} title={t.sidebar.newTerminal} aria-label={t.sidebar.newTerminal}>
            <Plus size={15} />
          </button>
        </div>
        {/* Ungrouped terminals (also the drop zone that takes a terminal out of its group) */}
        <div
          onDragOver={handleTabDragOver('')}
          onDragLeave={handleTabDragLeave}
          onDrop={handleTabDrop('')}
          className={`space-y-px rounded-lg transition-colors ${dropTarget === '' ? 'bg-fg/[0.05] outline-1 outline-dashed outline-zinc-700' : ''}`}
        >
          {filteredTabs.filter((tab) => !tab.groupId || !groups.some((g) => g.id === tab.groupId)).map(renderTabCard)}

          {filteredPastConversations.map((conv) => (
            <SessionRow
              key={conv.id}
              title={conv.title || conv.prompt || conv.agent}
              tooltip={conv.prompt || conv.summary}
              onClick={() => onSelectConversation?.(conv)}
            />
          ))}

          {searchQuery.trim() && filteredTabs.length === 0 && filteredPastConversations.length === 0 && (
            <div className="py-2 pl-2.5 text-[12px] text-zinc-600">{t.sidebar.noMatchingSessions}</div>
          )}
        </div>

        {groups.map((group) => {
          const groupTabs = filteredTabs.filter((tab) => tab.groupId === group.id);
          if (searchQuery.trim() && groupTabs.length === 0) return null;
          // While searching, groups with matches are shown open.
          const open = searchQuery.trim() ? true : !collapsedGroups.has(group.id);
          const renaming = renamingGroupId === group.id;
          return (
            <div
              key={group.id}
              onDragOver={handleTabDragOver(group.id)}
              onDragLeave={handleTabDragLeave}
              onDrop={handleTabDrop(group.id)}
              className={`mt-[18px] rounded-lg transition-colors ${dropTarget === group.id ? 'bg-fg/[0.05] outline-1 outline-dashed outline-zinc-700' : ''}`}
            >
              <div data-menu-row className="group/row flex items-center h-[34px] pl-2.5 pr-1">
                <button
                  onClick={() => !renaming && toggleGroup(group.id)}
                  onDoubleClick={() => startRenamingGroup(group)}
                  aria-expanded={open}
                  className="flex items-center gap-1.5 min-w-0 flex-1 h-full text-left text-[13px] text-zinc-500 hover:text-zinc-300 transition-colors"
                  title={group.cwd ? `${group.name} (${group.cwd})` : group.name}
                >
                  {renaming ? (
                    <input
                      autoFocus
                      value={groupDraft}
                      onChange={(e) => setGroupDraft(e.target.value)}
                      onFocus={(e) => e.target.select()}
                      onBlur={commitGroupName}
                      onClick={(e) => e.stopPropagation()}
                      onKeyDown={(e) => {
                        e.stopPropagation();
                        if (e.key === 'Enter') commitGroupName();
                        if (e.key === 'Escape') setRenamingGroupId(null);
                      }}
                      className="flex-1 min-w-0 bg-transparent outline-none text-zinc-100 border-b border-zinc-600"
                    />
                  ) : (
                    <>
                      <span className="truncate">{group.name}</span>
                      <ChevronDown size={13} className={`flex-shrink-0 transition-transform duration-150 motion-reduce:transition-none ${open ? '' : '-rotate-90'}`} />
                    </>
                  )}
                </button>
                {!renaming && (
                  <>
                    <RowMenu
                      label={lang === 'tr' ? 'Grup seçenekleri' : 'Group options'}
                      groups={[
                        [
                          { icon: <FolderOpen size={13} />, label: group.cwd ? t.sidebar.changeGroupFolder : t.sidebar.selectGroupFolder, hint: group.cwd, run: () => onSelectGroupFolder?.(group.id) },
                          { icon: <Pencil size={12} />, label: t.sidebar.renameGroup, run: () => startRenamingGroup(group) },
                        ],
                        [{ icon: <Trash2 size={12} />, label: t.sidebar.deleteGroup, danger: true, run: () => onDeleteGroup?.(group.id) }],
                      ]}
                    />
                    <button type="button" onClick={() => onNewTerminal?.(group.id)} className={rowAction()} title={t.sidebar.newTerminalInGroup} aria-label={t.sidebar.newTerminalInGroup}>
                      <Plus size={15} />
                    </button>
                  </>
                )}
              </div>

              <div
                inert={!open}
                className={`grid transition-[grid-template-rows,opacity] duration-200 ease-out motion-reduce:transition-none ${
                  open ? 'grid-rows-[1fr] opacity-100' : 'grid-rows-[0fr] opacity-0'
                }`}
              >
                <div className="min-h-0 overflow-hidden">
                  <div className="space-y-px">
                    {groupTabs.map(renderTabCard)}
                    {groupTabs.length === 0 && (
                      <button
                        onClick={() => onNewTerminal?.(group.id)}
                        className={`w-full ${SIDE_ROW} pl-2.5 text-left text-zinc-600 hover:bg-fg/[0.06] hover:text-zinc-300`}
                      >
                        <span className="truncate">{t.sidebar.emptyGroup}</span>
                      </button>
                    )}
                  </div>
                </div>
              </div>
            </div>
          );
        })}
      </div>

      <SidebarUser onOpenProfile={onOpenProfile} onOpenSettings={onOpenSettings} />
    </div>
  );
};
