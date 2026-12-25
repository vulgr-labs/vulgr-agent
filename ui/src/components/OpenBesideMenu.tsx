import React, { useEffect, useRef, useState } from 'react';
import { ChevronRight, Columns2, FolderTree, GitBranchPlus, GitCompare, Plus, Search, Settings2, X } from 'lucide-react';
import type { SessionType } from '../types/warp.js';
import { AgentLogo } from './AgentLogo.js';
import { iconBtn, TerminalGlyph } from './WindowChrome.js';

/** The agent CLIs the menu offers, in the order they are listed. */
const AGENTS: Array<{ id: Exclude<SessionType, 'shell'>; name: string }> = [
  { id: 'claude', name: 'Claude Code' },
  { id: 'codex', name: 'Codex' },
  { id: 'agy', name: 'Antigravity' },
  { id: 'opencode', name: 'OpenCode' },
  { id: 'cursor', name: 'Cursor Agent' },
];

/** The menu's width where there is room for it, and what is kept free between it and the panel's edges. */
const MENU_WIDTH = 320;
const EDGE = 12;

export interface OpenBesideMenuProps {
  /** The terminal side is open beside the chat. */
  open: boolean;
  isTr: boolean;
  onTerminal: () => void;
  /** One more terminal, whatever is open already. */
  onNewTerminal: () => void;
  /** One more terminal inside the open one, beside its active pane. */
  onNewPane: () => void;
  /** One more terminal, in a worktree of its own; absent outside a Git repository. */
  onWorktreeTerminal?: () => void;
  onFiles: () => void;
  onChanges: () => void;
  /** Starts the agent's CLI in a new terminal beside the chat. */
  onAgent: (type: Exclude<SessionType, 'shell'>) => void;
  onAgentSettings: () => void;
  onCloseSide: () => void;
}

/**
 * The plus beside the chat's title: a menu of what can open beside the chat, a terminal,
 * the files, the changes or an agent's CLI, with a search over all of it.
 */
export const OpenBesideMenu: React.FC<OpenBesideMenuProps> = ({ open, isTr, onTerminal, onNewTerminal, onNewPane, onWorktreeTerminal, onFiles, onChanges, onAgent, onAgentSettings, onCloseSide }) => {
  const [menuOpen, setMenuOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const [installed, setInstalled] = useState<Record<string, boolean>>({});
  const inputRef = useRef<HTMLInputElement>(null);
  /** Where the menu goes, from the button: the panel cuts off what reaches past its edges. */
  const [place, setPlace] = useState({ left: 0, width: MENU_WIDTH });

  useEffect(() => {
    if (!menuOpen) return;
    setQuery('');
    setActive(0);
    requestAnimationFrame(() => inputRef.current?.focus());
    void window.warpApi?.getAvailableAgents?.().then((list: Record<string, boolean> | null) => setInstalled(list ?? {})).catch(() => {});
  }, [menuOpen]);

  const tools = [
    { key: 'terminal', icon: <TerminalGlyph />, label: 'Terminal', hint: isTr ? 'Terminali sohbetin yanında aç' : 'Open the terminal beside the chat', run: onTerminal },
    { key: 'files', icon: <FolderTree size={15} />, label: isTr ? 'Dosyalar' : 'Files', hint: isTr ? 'Proje dosyalarını yanda aç' : 'Open the project files beside the chat', run: onFiles },
    { key: 'changes', icon: <GitCompare size={15} />, label: isTr ? 'Değişiklikler' : 'Changes', hint: isTr ? 'Değişiklikleri yanda incele' : 'Review the changes beside the chat', run: onChanges },
  ];

  const terminals = [
    { key: 'new-terminal', icon: <TerminalGlyph />, label: isTr ? 'Yeni terminal' : 'New terminal', hint: isTr ? 'Açık olanların yanına bir terminal daha' : 'One more terminal, next to the open ones', run: onNewTerminal },
    ...(open ? [{ key: 'new-pane', icon: <Columns2 size={15} />, label: isTr ? 'Açık terminalin içinde' : 'Inside the open terminal', hint: isTr ? 'Açık terminali böler, yenisi yanına gelir' : 'Splits the open terminal; the new one goes beside it', run: onNewPane }] : []),
    ...(onWorktreeTerminal
      ? [{ key: 'worktree-terminal', icon: <GitBranchPlus size={15} />, label: isTr ? 'Worktree’de yeni terminal' : 'New terminal in a worktree', hint: isTr ? 'Projenin son commit’inden ayrı bir kopyada, kendi dalında' : 'In a separate copy from the project’s last commit, on its own branch', run: onWorktreeTerminal }]
      : []),
  ];

  // Search covers the tools and the agents; Enter runs the highlighted row.
  const q = query.trim().toLowerCase();
  const rows = (() => {
    const all = [
      ...AGENTS.map((agent) => ({ key: agent.id, label: agent.name, agent, run: () => onAgent(agent.id) })),
      ...(q ? [...tools, ...terminals].map((tool) => ({ key: tool.key, label: tool.label, agent: undefined, run: tool.run })) : []),
    ];
    return q ? all.filter((row) => row.label.toLowerCase().includes(q)) : all;
  })();

  const pick = (run: () => void) => {
    setMenuOpen(false);
    run();
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      setMenuOpen(false);
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActive((i) => (rows.length ? (i + 1) % rows.length : 0));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActive((i) => (rows.length ? (i - 1 + rows.length) % rows.length : 0));
    } else if (e.key === 'Enter' && rows[active]) {
      e.preventDefault();
      pick(rows[active].run);
    }
  };

  const label = isTr ? 'Yanda aç' : 'Open beside';
  const iconTile = 'w-9 h-9 flex items-center justify-center rounded-lg text-zinc-400 hover:text-zinc-100 hover:bg-fg/[0.07] transition-colors';

  return (
    <div className="relative">
      <button
        type="button"
        onClick={(e) => {
          const button = e.currentTarget.getBoundingClientRect();
          const panel = (e.currentTarget.closest('.app-panel') ?? document.body).getBoundingClientRect();
          const width = Math.min(MENU_WIDTH, panel.width - 2 * EDGE);
          setPlace({ left: Math.min(0, panel.right - EDGE - width - button.left), width });
          setMenuOpen((v) => !v);
        }}
        className={iconBtn(menuOpen)}
        title={label}
        aria-label={label}
        aria-haspopup="menu"
        aria-expanded={menuOpen}
      >
        <Plus size={15} strokeWidth={1.6} />
      </button>
      {menuOpen && (
        <>
          <div className="fixed inset-0 z-40" onClick={() => setMenuOpen(false)} />
          <div
            role="menu"
            onKeyDown={onKeyDown}
            style={place}
            className="absolute z-50 top-full mt-1.5 rounded-xl border border-fg/10 bg-base-elevated shadow-[0_18px_40px_-12px_rgba(0,0,0,0.8)] overflow-hidden"
          >
            <div className="flex items-center gap-2 h-10 px-3 border-b border-fg/[0.07]">
              <Search size={13} className="text-zinc-500 flex-shrink-0" />
              <input
                ref={inputRef}
                value={query}
                onChange={(e) => {
                  setQuery(e.target.value);
                  setActive(0);
                }}
                placeholder={isTr ? 'Terminal, dosya, ajan ara…' : 'Search terminal, files, agents…'}
                className="flex-1 min-w-0 bg-transparent text-[13px] text-zinc-200 placeholder:text-zinc-600 outline-none"
              />
            </div>

            {!query.trim() && (
              <div className="flex items-center gap-1 px-2 py-1.5 border-b border-fg/[0.07]">
                {tools.map((tool) => (
                  <button key={tool.key} type="button" onClick={() => pick(tool.run)} className={iconTile} title={tool.hint} aria-label={tool.label}>
                    {tool.icon}
                  </button>
                ))}
                <span className="flex-1" />
                <button
                  type="button"
                  onClick={() => pick(onAgentSettings)}
                  className={iconTile}
                  title={isTr ? 'Ajan CLI’larını kur ve oturum aç' : 'Install and sign in to the agent CLIs'}
                  aria-label={isTr ? 'Ajan ayarları' : 'Agent settings'}
                >
                  <Settings2 size={15} />
                </button>
              </div>
            )}

            <div className="p-1.5">
              {rows.length === 0 && <div className="px-2 py-3 text-[12px] text-zinc-500">{isTr ? 'Eşleşen yok' : 'Nothing matches'}</div>}
              {rows.map((row, i) => {
                const missing = row.agent && installed[row.agent.id] === false;
                return (
                  <button
                    key={row.key}
                    type="button"
                    role="menuitem"
                    onMouseEnter={() => setActive(i)}
                    onClick={() => pick(row.run)}
                    title={missing ? (isTr ? 'Kurulu değil: kurulum açılır' : 'Not installed: setup opens') : undefined}
                    className={`w-full flex items-center gap-2.5 h-9 px-2 rounded-md text-left text-[13px] transition-colors ${
                      i === active ? 'bg-fg/[0.07] text-zinc-100' : 'text-zinc-200'
                    }`}
                  >
                    {row.agent ? (
                      <AgentLogo id={row.agent.id} name={row.agent.name} size={20} dim={missing} />
                    ) : (
                      <span className="w-5 flex justify-center text-zinc-400">{[...tools, ...terminals].find((tool) => tool.key === row.key)?.icon}</span>
                    )}
                    <span className={`flex-1 min-w-0 truncate ${missing ? 'text-zinc-500' : ''}`}>{row.label}</span>
                    {missing && <span className="text-[11px] text-zinc-600">{isTr ? 'Kur' : 'Install'}</span>}
                    <ChevronRight size={13} className="text-zinc-600" />
                  </button>
                );
              })}
            </div>

            {!query.trim() && (
              <div className="p-1.5 pt-0">
                <div className="mb-1.5 border-t border-fg/[0.07]" />
                {terminals.map((item) => (
                  <button
                    key={item.key}
                    type="button"
                    onClick={() => pick(item.run)}
                    title={item.hint}
                    className="w-full flex items-center gap-2.5 h-8 px-2 rounded-md text-left text-[13px] text-zinc-200 hover:bg-fg/[0.06] transition-colors"
                  >
                    <span className="w-5 flex justify-center text-zinc-400">{item.icon}</span>
                    {item.label}
                  </button>
                ))}
                <div className="my-1.5 border-t border-fg/[0.07]" />
                <button
                  type="button"
                  onClick={() => pick(onAgentSettings)}
                  className="w-full flex items-center gap-2.5 h-8 px-2 rounded-md text-left text-[13px] text-zinc-300 hover:bg-fg/[0.06] transition-colors"
                >
                  <span className="w-5 flex justify-center text-zinc-500"><Settings2 size={14} /></span>
                  {isTr ? 'Ajan ayarları…' : 'Agent settings…'}
                </button>
                {open && (
                  <button
                    type="button"
                    onClick={() => pick(onCloseSide)}
                    className="w-full flex items-center gap-2.5 h-8 px-2 rounded-md text-left text-[13px] text-zinc-300 hover:bg-fg/[0.06] transition-colors"
                  >
                    <span className="w-5 flex justify-center text-zinc-500"><X size={14} /></span>
                    {isTr ? 'Yan paneli kapat' : 'Close the side panel'}
                  </button>
                )}
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
};
