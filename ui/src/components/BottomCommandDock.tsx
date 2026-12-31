import React, { useState, useEffect, useRef } from 'react';
import {
  Send,
  Sparkles,
  Shield,
  Bot,
  CheckCircle2,
  CornerDownLeft,
  Copy,
  Check,
  Play,
  ArrowRight,
  X,
  Loader2,
  Plus,
  ChevronDown,
  Folder,
  RotateCcw,
  GitCompare,
} from 'lucide-react';
import { formatCwdLabel } from './XtermPane.js';
import type { TerminalSession, CommandSuggestion, AutoSuggestItem } from '../types/warp.js';
import { BranchMenu } from './BranchMenu.js';
import { useI18n } from '../i18n/index.js';

/**
 * BottomCommandDock - Context-Aware Interactive Terminal Dock
 *
 * Architecture & App State Data Flow:
 * - App State Integration: Instantiated per terminal session via `App.tsx`'s `renderDock` slot and embedded below `XtermPane`.
 *   Receives session metadata (`activeSession`), current directory (`cwd`), active git branch (`gitBranch`),
 *   selected model (`primaryModel`), and the project's uncommitted changes (`changes`).
 * - Command Execution & AI Bridge: Dispatches commands to PTY via `onSendInput`, pipes terminal diagnostics
 *   to Claude via `onExplainActive` and `onFixActive`, and invokes agent workflows via `onAskAgent` (Ctrl+Shift+Enter)
 *   or chat panel via `onAskClaude`.
 * - Workspace Actions: Triggers `onCommitAndPush` to open the changes review (`ReviewView`) from the changes chip,
 *   and receives external insertions via `insertRequest`.
 * - Local History: Persists executed dock commands across session lifecycles in `localStorage` under `vulgr.dockHistory`.
 */
interface BottomCommandDockProps {
  activeSession: TerminalSession | null;
  onSendInput: (text: string) => void;
  primaryModel?: string;
  onSelectModel?: (model: string) => void;
  gitBranch?: string | null;
  onBranchSwitched?: () => void;
  onOpenPullRequest?: () => void;
  cwd?: string;
  onContinueWorking?: () => void;
  onCommitAndPush?: () => void;
  onExplainActive?: () => void;
  onFixActive?: () => void;
  onAttachContext?: (type: 'diff' | 'error' | 'skill') => void;
  /** Uncommitted changes in the project, shown as a chip that opens the review. */
  changes?: { files: number; added: number; removed: number };
  onAskClaude?: (prompt: string) => void;
  /** Ctrl+Shift+Enter: hand the typed text to Claude as a prompt instead of running it. */
  onAskAgent?: (prompt: string) => void;
  /** Text pushed in from elsewhere (file explorer, skills) to append to the input. */
  insertRequest?: { text: string; nonce: number } | null;
}

// Commands submitted from the dock, newest last. Module-level so the history
// survives the dock being unmounted while a program owns the terminal.
const HISTORY_KEY = 'vulgr.dockHistory';
const HISTORY_MAX = 200;
const history: string[] = (() => {
  try {
    const raw = JSON.parse(localStorage.getItem(HISTORY_KEY) || '[]');
    return Array.isArray(raw) ? raw.filter((c) => typeof c === 'string') : [];
  } catch {
    return [];
  }
})();

function pushHistory(command: string) {
  if (history[history.length - 1] !== command) history.push(command);
  if (history.length > HISTORY_MAX) history.splice(0, history.length - HISTORY_MAX);
  try {
    localStorage.setItem(HISTORY_KEY, JSON.stringify(history));
  } catch {}
}

export const BottomCommandDock: React.FC<BottomCommandDockProps> = ({
  activeSession,
  onSendInput,
  primaryModel = 'claude',
  onSelectModel,
  gitBranch,
  onBranchSwitched,
  onOpenPullRequest,
  cwd,
  onContinueWorking,
  onCommitAndPush,
  onExplainActive,
  onFixActive,
  onAttachContext,
  changes,
  onAskClaude,
  onAskAgent,
  insertRequest,
}) => {
  const { t } = useI18n();
  const [input, setInput] = useState('');
  const [suggestion, setSuggestion] = useState<CommandSuggestion | null>(null);
  const [ghostSuggestion, setGhostSuggestion] = useState<AutoSuggestItem | null>(null);
  const [loadingAi, setLoadingAi] = useState(false);
  const [copied, setCopied] = useState(false);
  const debounceRef = useRef<any>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  // Position while browsing history with ↑/↓ (history.length = not browsing)
  // and the half-typed line to restore when stepping back past the newest entry.
  const historyIndex = useRef(history.length);
  const draft = useRef('');

  const lastInsert = useRef<number | null>(null);
  useEffect(() => {
    if (!insertRequest || insertRequest.nonce === lastInsert.current) return;
    lastInsert.current = insertRequest.nonce;
    const { text } = insertRequest;
    if (text) setInput((prev) => (prev && !prev.endsWith(' ') ? `${prev} ${text}` : prev + text));
    inputRef.current?.focus();
  }, [insertRequest]);

  // Run types a shell command, Describe turns plain words into one, Ask hands the text to
  // Claude. A leading # or ? typed into an empty box switches mode instead of being typed.
  const [mode, setMode] = useState<DockMode>('run');
  const [pathCopied, setPathCopied] = useState(false);
  const isAiMode = mode === 'describe';


  // Query AI command generator when query starts with '#'
  useEffect(() => {
    if (!isAiMode) {
      setSuggestion(null);
      setLoadingAi(false);
      return;
    }

    const query = input.trim();
    if (!query) {
      setSuggestion(null);
      setLoadingAi(false);
      return;
    }

    if (debounceRef.current) clearTimeout(debounceRef.current);

    debounceRef.current = setTimeout(async () => {
      if (!window.warpApi?.generateCommand) return;
      setLoadingAi(true);
      try {
        const res = await window.warpApi.generateCommand(query);
        setSuggestion(res);
      } catch {
        setSuggestion(null);
      } finally {
        setLoadingAi(false);
      }
    }, 220);

    return () => {
      if (debounceRef.current) clearTimeout(debounceRef.current);
    };
  }, [input, isAiMode]);

  // Query Smart Ghost Text auto-suggest when typing regular commands
  useEffect(() => {
    if (isAiMode || !input || input.trim().length === 0) {
      setGhostSuggestion(null);
      return;
    }

    // Ignore answers that arrive after the input changed (e.g. was cleared on submit).
    let stale = false;
    // Asked only once typing pauses: one IPC round trip per keystroke makes fast typing lag.
    const timer = setTimeout(() => {
      window.warpApi?.getAutoSuggestion?.(input).then((res: AutoSuggestItem | null) => {
        if (stale) return;
        setGhostSuggestion(res && res.suffix ? res : null);
      }).catch(() => {
        if (!stale) setGhostSuggestion(null);
      });
    }, 70);
    return () => {
      stale = true;
      clearTimeout(timer);
    };
  }, [input, isAiMode]);

  const handleSubmit = (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!activeSession) return;

    const trimmed = input.trim();
    if (!trimmed) return;

    if (mode === 'ask') {
      const askHandler = onAskClaude || onAskAgent;
      if (askHandler) askHandler(trimmed);
      setInput('');
      return;
    }

    // AI Command Translation
    if (isAiMode) {
      if (!suggestion) return;
      onSendInput(suggestion.command + '\r');
      pushHistory(suggestion.command);
      historyIndex.current = history.length;
      setInput('');
      setSuggestion(null);
      setMode('run');
      return;
    }

    onSendInput(input + '\r');
    pushHistory(input.trim());
    historyIndex.current = history.length;

    // Also record in persistent MemoryStore
    if (window.warpApi?.recordMemoryCommand) {
      window.warpApi.recordMemoryCommand({ command: trimmed, exitCode: 0 });
    }

    setInput('');
    setGhostSuggestion(null);
  };


  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter' && e.ctrlKey && e.shiftKey) {
      e.preventDefault();
      const prompt = input.trim();
      const askHandler = onAskClaude || onAskAgent;
      if (!prompt || !askHandler) return;
      askHandler(prompt);
      setInput('');
      setSuggestion(null);
      setGhostSuggestion(null);
      return;
    }

    if (e.key === 'Backspace' && !input && mode !== 'run') {
      e.preventDefault();
      setMode('run');
      return;
    }

    if ((e.key === 'ArrowUp' || e.key === 'ArrowDown') && mode === 'run' && history.length > 0) {
      e.preventDefault();
      if (historyIndex.current === history.length) draft.current = input;
      const next = Math.min(
        history.length,
        Math.max(0, historyIndex.current + (e.key === 'ArrowUp' ? -1 : 1))
      );
      historyIndex.current = next;
      setInput(next === history.length ? draft.current : history[next]);
      setGhostSuggestion(null);
      return;
    }

    if (mode === 'run' && ghostSuggestion) {
      const isAtEnd = e.currentTarget.selectionStart === input.length;
      if (e.key === 'Tab' || (e.key === 'ArrowRight' && isAtEnd)) {
        e.preventDefault();
        setInput(ghostSuggestion.completion);
        setGhostSuggestion(null);
        return;
      }
    }

    if (isAiMode && e.key === 'Tab' && suggestion) {
      e.preventDefault();
      setInput(suggestion.command);
      setSuggestion(null);
      setMode('run');
      return;
    }

    if (e.key === 'Escape') {
      historyIndex.current = history.length;
      if (!input) setMode('run');
      setInput('');
      setSuggestion(null);
      setGhostSuggestion(null);
    }
  };

  const handleCopySuggestion = () => {
    if (!suggestion) return;
    navigator.clipboard.writeText(suggestion.command);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  const shortCwd = formatCwdLabel(cwd || '');

  const switchMode = (next: DockMode) => {
    setMode(next);
    setSuggestion(null);
    setGhostSuggestion(null);
    inputRef.current?.focus();
  };

  const copyPath = () => {
    if (!cwd) return;
    void navigator.clipboard.writeText(cwd);
    setPathCopied(true);
    setTimeout(() => setPathCopied(false), 1400);
  };

  const modes: { id: DockMode; glyph: string; label: string }[] = [
    { id: 'run', glyph: '$', label: t.dock.modeRun },
    { id: 'describe', glyph: '#', label: t.dock.modeDescribe },
    ...(onAskClaude || onAskAgent ? [{ id: 'ask' as const, glyph: '?', label: t.dock.modeAsk }] : []),
  ];
  const tone = MODE_TONE[mode];
  const placeholder = activeSession ? '' : t.dock.selectTerminalFirst;
  const canSubmit = !!activeSession && !!input.trim() && (mode !== 'describe' || !!suggestion);

  return (
    <div className="@container relative bg-base-app border-t border-line select-none z-20 flex-shrink-0 font-mono">
      {/* Floating AI Command Generator Card */}
      {isAiMode && input.trim() && (
        <div className="absolute bottom-full mb-3 left-4 right-4 max-w-xl mx-auto bg-base-elevated rounded-xl p-4 shadow-2xl border border-zinc-800 animate-slide-in-up z-30 select-none">
          <div className="flex items-center justify-between pb-2 border-b border-zinc-800/80">
            <div className="flex items-center space-x-2">
              <div className="p-1 rounded-md bg-zinc-900 text-zinc-300 border border-zinc-800">
                <Sparkles size={13} />
              </div>
              <span className="font-semibold text-xs text-zinc-100 font-sans tracking-wide">
                {t.dock.aiSearchTitle}
              </span>
              <span className="text-[10px] font-mono px-2 py-0.5 rounded-md bg-zinc-900 border border-zinc-800 text-zinc-400">
                {t.dock.aiSearchBadge}
              </span>
            </div>

            <button
              onClick={() => {
                setInput('');
                setSuggestion(null);
              }}
              className="p-1 rounded-md text-zinc-400 hover:text-zinc-100 hover:bg-zinc-900 transition-colors"
            >
              <X size={13} />
            </button>
          </div>

          <div className="pt-3 space-y-3">
            {loadingAi && !suggestion ? (
              <div className="flex items-center space-x-2 py-3 text-xs text-zinc-400 font-mono">
                <Loader2 size={14} className="animate-spin text-zinc-300" />
                <span>{t.dock.translating}</span>
              </div>
            ) : suggestion ? (
              <>
                <div className="p-3 rounded-lg bg-black border border-zinc-800 font-mono text-xs text-zinc-100 flex items-center justify-between shadow-inner">
                  <div className="flex items-center space-x-2 min-w-0">
                    <span className="text-zinc-500 font-bold select-none">$</span>
                    <span className="truncate font-semibold select-text">{suggestion.command}</span>
                  </div>

                  <div className="flex items-center space-x-1 flex-shrink-0 pl-2">
                    <button
                      onClick={handleCopySuggestion}
                      className="p-1 rounded-md text-zinc-400 hover:text-zinc-100 hover:bg-zinc-900 transition-colors"
                      title={t.dock.copyCommand}
                    >
                      {copied ? <Check size={12} className="text-emerald-400" /> : <Copy size={12} />}
                    </button>
                  </div>
                </div>

                <p className="text-[11px] text-zinc-400 font-sans leading-relaxed">
                  {suggestion.explanation}
                </p>

                <div className="pt-2 flex items-center justify-between border-t border-zinc-800/80 text-[10px] font-mono text-zinc-400">
                  <div className="flex items-center space-x-2">
                    <span><kbd className="px-2 py-0.5 rounded bg-zinc-900 border border-zinc-800 text-zinc-300 font-sans">↵ Enter</kbd> {t.dock.runKey}</span>
                    <span><kbd className="px-2 py-0.5 rounded bg-zinc-900 border border-zinc-800 text-zinc-300 font-sans">Tab</kbd> {t.dock.insertKey}</span>
                  </div>

                  <div className="flex items-center space-x-2">
                    <button
                      onClick={() => {
                        onSendInput(suggestion.command + '\r');
                        setInput('');
                        setSuggestion(null);
                      }}
                      className="flex items-center space-x-1 btn-accent px-3 py-1 text-[10px] font-sans font-semibold transition-all"
                    >
                      <Play size={10} className="fill-current" />
                      <span>{t.dock.runNow}</span>
                    </button>
                  </div>
                </div>
              </>
            ) : (
              <div className="py-2 text-xs text-zinc-400 font-sans">
                {t.dock.aiPromptBefore} <span className="font-mono text-zinc-200">{t.dock.aiPromptExample}</span>{t.dock.aiPromptAfter}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Warp-style block: context chips on top, then a roomy input. The mode shows only when it isn't Run. */}
      <form onSubmit={handleSubmit} className="group/dock relative pl-5 pr-4 pt-3 pb-3.5">
        {/* Lit edge while the dock has focus, tinted by the mode. */}
        <span
          aria-hidden
          style={{ '--dock-edge': tone.edge } as React.CSSProperties}
          className="dock-edge absolute left-0 top-3 bottom-3.5 w-[2px] rounded-r-full opacity-0 transition-opacity duration-150 group-focus-within/dock:opacity-100"
        />

        <div className="flex items-center gap-1.5 h-[22px] min-w-0 text-[11px] text-zinc-400">
          {mode !== 'run' && (
            <button
              type="button"
              onClick={() => switchMode('run')}
              title={`${t.dock.modeRun} (⌫)`}
              className={`flex-shrink-0 h-full flex items-center gap-1 px-2 rounded-full font-sans font-medium animate-slide-in-up ${tone.chip}`}
            >
              <span className="font-mono font-bold">{mode === 'ask' ? '?' : '#'}</span>
              {mode === 'ask' ? 'Claude' : t.dock.modeDescribe}
              <X size={10} className="opacity-60" />
            </button>
          )}
          <button
            type="button"
            onClick={copyPath}
            title={cwd ? `${t.dock.copyPath}: ${cwd}` : undefined}
            aria-label={t.dock.copyPath}
            className="min-w-0 h-full flex items-center gap-1.5 px-1.5 rounded-md hover:bg-fg/[0.06] hover:text-zinc-200 transition-colors"
          >
            {pathCopied ? <Check size={11} className="flex-shrink-0 text-emerald-400" /> : <Folder size={11} className="flex-shrink-0 text-zinc-500" />}
            <span className="truncate max-w-[40cqw]">{pathCopied ? t.dock.copied : shortCwd}</span>
          </button>
          {gitBranch && (
            <span className="min-w-0 h-full hidden @md:flex">
              <BranchMenu
                cwd={cwd || undefined}
                branch={gitBranch}
                isDirty={!!changes?.files}
                title={changes?.files ? t.workspace.branchDirty(gitBranch) : t.workspace.branchClean(gitBranch)}
                onSwitched={() => onBranchSwitched?.()}
                onOpenPullRequest={onOpenPullRequest}
                className="h-[22px] px-1.5 hover:text-zinc-200"
              />
            </span>
          )}
          {changes && changes.files > 0 && (
            <button
              type="button"
              onClick={onCommitAndPush}
              disabled={!onCommitAndPush}
              title={t.dock.reviewChanges}
              className="ml-auto flex-shrink-0 h-full flex items-center gap-1.5 px-1.5 rounded-md enabled:hover:bg-fg/[0.06] enabled:hover:text-zinc-200 transition-colors"
            >
              <GitCompare size={11} className="flex-shrink-0 text-zinc-500" />
              <span>{t.dock.filesChanged(changes.files)}</span>
              {(changes.added > 0 || changes.removed > 0) && (
                <span className="tabular-nums">
                  {changes.added > 0 && <span className="text-emerald-400">+{changes.added}</span>}
                  {changes.added > 0 && changes.removed > 0 && ' '}
                  {changes.removed > 0 && <span className="text-red-400">−{changes.removed}</span>}
                </span>
              )}
            </button>
          )}
        </div>

        <div className="relative flex items-center mt-2.5 min-w-0">
          {/* Ghost Text Overlay */}
          {ghostSuggestion && mode === 'run' && (
            <div className="absolute inset-0 flex items-center pointer-events-none text-[14px] overflow-hidden select-none whitespace-pre">
              <span className="opacity-0">{input}</span>
              <span className="text-zinc-600">{ghostSuggestion.suffix}</span>
            </div>
          )}

          <input
            ref={inputRef}
            data-dock-input
            autoFocus
            type="text"
            spellCheck={false}
            autoComplete="off"
            value={input}
            onChange={(e) => {
              historyIndex.current = history.length;
              const value = e.target.value;
              const prefix = value[0];
              if (!input && mode === 'run' && (prefix === '#' || (prefix === '?' && modes.some((m) => m.id === 'ask')))) {
                setMode(prefix === '#' ? 'describe' : 'ask');
                setInput(value.slice(1).trimStart());
                return;
              }
              setInput(value);
            }}
            onKeyDown={handleKeyDown}
            disabled={!activeSession}
            placeholder={placeholder}
            aria-label={mode === 'ask' ? t.dock.hintAskClaude : mode === 'describe' ? t.dock.modeDescribe : t.dock.modeRun}
            className={`w-full bg-transparent text-[14px] leading-6 placeholder:text-zinc-600 focus:outline-none outline-none relative z-10 ${tone.text}`}
          />

          {canSubmit && (
            <button
              type="submit"
              className="flex-shrink-0 ml-2 h-6 flex items-center px-1.5 rounded-[5px] text-zinc-500 hover:text-zinc-100 hover:bg-white/[0.06] transition-colors"
              title={mode === 'ask' ? t.dock.hintAskClaude : t.dock.runEnter}
              aria-label={mode === 'ask' ? t.dock.hintAskClaude : t.dock.runEnter}
            >
              <CornerDownLeft size={13} />
            </button>
          )}
        </div>
      </form>
    </div>
  );
};

type DockMode = 'run' | 'describe' | 'ask';

/** Each mode's chip, the color of the typed text, and the edge's color. */
const MODE_TONE: Record<DockMode, { chip: string; text: string; edge: string }> = {
  run: { chip: '', text: 'text-zinc-100 caret-signal', edge: 'var(--signal)' },
  describe: { chip: 'bg-amber-300/15 text-amber-200', text: 'text-amber-50 caret-amber-300', edge: '#f59e0b' },
  ask: { chip: 'bg-[#d97757]/20 text-[#f3a98a]', text: 'text-[#fbe3d8] caret-[#d97757]', edge: '#d97757' },
};
