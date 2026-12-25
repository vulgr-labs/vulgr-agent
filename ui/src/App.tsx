/**
 * Primary Application Shell (App.tsx)
 *
 * Provider stack (outside this file): ThemeProvider → I18nProvider → TooltipProvider (ui/src/main.tsx).
 * Theme: html.dark|light via ThemeProvider; this shell uses semantic tokens (ambient-background, bg-base-app).
 * Window chrome: no title bar; each column's header row is the window's top edge and a
 *   WebkitAppRegion drag area, interactive controls use no-drag (ui/src/components/WindowChrome.tsx).
 *
 * Architecture & Render Hierarchy:
 *   App
 *   ├── Main Layout Container (flex-1 flex)
 *   │   ├── Collapsible Left Sidebar              [ui/src/components/Sidebar.tsx]
 *   │   │   └── SidebarChromeRow (traffic lights, hide button) [ui/src/components/WindowChrome.tsx]
 *   │   ├── Center Workspace Area
 *   │   │   ├── SettingsView (Lazy Modal Overlay) [ui/src/components/SettingsView.tsx]
 *   │   │   ├── SquadBar (Banner when active)     [ui/src/components/SquadBar.tsx]
 *   │   │   ├── Terminal Workspace Mode (!chatModeOpen)
 *   │   │   │   ├── PaneToolbar (+ ChromeTools)   [ui/src/components/PaneToolbar.tsx]
 *   │   │   │   └── PaneGrid                      [ui/src/components/PaneGrid.tsx]
 *   │   │   │       └── DockSlot                  [ui/src/components/DockSlot.tsx]
 *   │   │   │           └── BottomCommandDock     [ui/src/components/BottomCommandDock.tsx]
 *   │   │   └── Unified AI Chat Mode (chatModeOpen)
 *   │   │       └── ClaudeChatView                [ui/src/components/ClaudeChatView.tsx]
 *   │   │   └── ReviewView (full-width changes review over the terminals) [ui/src/components/ReviewView.tsx]
 *   └── Modals & Drawers Registry (Eager + Lazy)
 *
 * Persisted Keys (localStorage):
 *   - 'vulgr.sessions': Serialized SavedSessions ({ tabs, activeTabId, groups }). Tabs with id prefix 'tab-squad-' are excluded; commands and scrollback reset.
 *   - 'vulgr.sidebarOpen': Boolean toggle state for the left navigation sidebar.
 *   - 'vulgr.primaryModel': Selected model identifier for primary operations.
 *   - 'vulgr.reviewerModel': Selected model identifier for verification/review tasks.
 *   - 'vulgr.verifyCmd': User-specified automated verification command.
 *   - 'vulgr.terminalBeside': Whether the terminal stays open beside the chat.
 *   - 'vulgr.chatShare': The chat's share of the width when the terminal is beside it (0.25–0.8).
 *
 * Workspace Tabs & Groups:
 *   - tabs: WorkspaceTab[] - Contains terminal session instances, grid layout configuration ('single' | 'split-vertical' | 'split-horizontal' | 'quad'), split ratios, and group associations.
 *   - groups: TerminalGroup[] - Folders/categories partitioning terminal tabs with customizable paths and colors.
 *   - activeTabId: string - Identifies the currently active workspace tab in PaneGrid.
 *
 * Chat and Terminal (no view switch; each header has a button for the other):
 *   - chatModeOpen === false: the terminal canvas (PaneToolbar and PaneGrid) fills the window.
 *   - chatModeOpen && !terminalBeside: ClaudeChatView fills the window.
 *   - chatModeOpen && terminalBeside: side by side, the chat on the left; the line between them drags.
 *
 * Lazy Modal Registry (loaded on first access via useOpenedOnce and kept mounted):
 *   - SettingsView         -> ui/src/components/SettingsView.tsx
 *   - TokenOptimizerHUD    -> ui/src/components/TokenOptimizerHUD.tsx
 *   - SandboxDrawer        -> ui/src/components/SandboxDrawer.tsx
 *   - AgentMeshModal       -> ui/src/components/AgentMeshModal.tsx
 *   - OrchestraModal       -> ui/src/components/OrchestraModal.tsx
 *   - LiveSquadModal       -> ui/src/components/LiveSquadModal.tsx
 *   - SkillsModal          -> ui/src/components/SkillsModal.tsx
 *   - GuideModal           -> ui/src/components/GuideModal.tsx
 *   - ExportReportModal    -> ui/src/components/ExportReportModal.tsx
 *   - PullRequestModal     -> ui/src/components/PullRequestModal.tsx
 *   - RunHistoryModal      -> ui/src/components/RunHistoryModal.tsx
 *   - PackageManagerModal  -> ui/src/components/PackageManagerModal.tsx
 * Non-lazy Modals:
 *   - AgentSetupModal      -> ui/src/components/AgentSetupModal.tsx
 *   - CommandPalette       -> ui/src/components/CommandPalette.tsx
 *   - Onboarding           -> ui/src/components/Onboarding.tsx
 *
 * window.warpApi Touchpoints:
 *   - Git: getGitDiff, getGitBranch, gitCommit, revertGit, revertGitFile
 *   - Sandboxes: listSandboxes, createSandbox
 *   - Telemetry & Health: getDoctorStatus, getContextTelemetry, getProjectMemory, saveProjectMemory
 *   - Environment: getCwd, getRecentProjects, openExternal, showItemInFolder
 */

import React, { useState, useEffect, useCallback, useMemo, useRef, lazy, Suspense } from 'react';
import { toast } from 'sonner';
import { OpenBesideMenu } from './components/OpenBesideMenu.js';
import { TerminalTabStrip } from './components/TerminalTabStrip.js';
import { insertBeside, leaf, movePane, removeLeaf, treeOf, type DropZone } from './paneTree.js';
import { ChatGlyph, ChromeLead, ChromeTools, DRAG, iconBtn, NO_DRAG, SidebarChromeRow, ViewSwitch } from './components/WindowChrome.js';
import { ipcErrorText } from './utils/ipcError.js';
import { GitFork, Package, Workflow } from 'lucide-react';
import { createWorktree } from './utils/createWorktree.js';
import { useTrail } from './hooks/useTrail.js';
import type { RowMenuItem } from './components/SidebarParts.js';
import { isInside, projectOf } from './utils/worktree.js';
import { PaneGrid } from './components/PaneGrid.js';
import { PaneToolbar } from './components/PaneToolbar.js';
import { DockSlot } from './components/DockSlot.js';
import { Onboarding, shouldShowOnboarding } from './components/Onboarding.js';
import { BottomCommandDock } from './components/BottomCommandDock.js';
import { ReviewView } from './components/ReviewView.js';
import { WhatsNewSheet } from './components/WhatsNewSheet.js';
import { hasUnseenNotes, markNotesSeen, OPEN_WHATS_NEW_EVENT, type WhatsNewAction } from './whatsNew.js';
import { ClaudeChatView } from './components/ClaudeChatView.js';
import { BotCustomizeDialog, botRunning, botWaiting, untouchedBot, useBots } from './components/BotChat.js';
import { BOT_CHARACTERS, BOT_COLORS, DEFAULT_PROFILE } from '../../src/engine/bot.js';
import { BotsHub, useApprovals, type HubSection } from './components/BotsHub.js';
import { SubchatWorkspace } from './components/SubchatWorkspace.js';
import type { SubchatEvent, SubchatProfile } from '../../src/types/subchat.js';
import { Sidebar } from './components/Sidebar.js';
import { SIDEBAR_WIDTH } from './components/SidebarParts.js';
import { AgentsView } from './components/AgentsView.js';
import { CommandPalette } from './components/CommandPalette.js';
import { SquadBar } from './components/SquadBar.js';
import type { GuideAction } from './components/GuideModal.js';
import { AgentSetupModal } from './components/AgentSetupModal.js';
import { subscriptionRegistry } from './utils/subscriptionManager.js';
import { useSquadOrchestrator, squadAgentLabel, type PaneRunResult, type SquadDeps } from './hooks/useSquadOrchestrator.js';
import { useDuoHistory } from './hooks/useDuoHistory.js';
import { addRunUsage, type RunKind, type RunUsage } from './runHistory.js';
import type { TemplateSettings } from './components/TemplateBar.js';
import { comboFromEvent, displayCombo, shortcutFor, useShortcuts, type ShortcutId } from './shortcuts.js';
import type { Section as SettingsSection } from './components/SettingsView.js';
import { changedFilesNow } from './components/RunChangesCard.js';
import { useI18n } from './i18n/index.js';
import { teamSessionFolderKey, useCollab } from './components/micro/TeamStage.js';
import { describeCommand, titleFromWork } from './utils/workTitle.js';
import type {
  WorkspaceTab,
  PaneNode,
  TerminalSession,
  DoctorStatus,
  SessionType,
  CommandPaletteAction,
  SessionReportData,
  ReportCommandBlock,
  ContextTelemetry,
  TerminalGroup,
  WorkEntry,
  PastProjectConversation,
  MemoryData,
  SandboxSession,
} from './types/warp.js';
// Loaded on first open; the editor is a large chunk.
const FilesView = React.lazy(() => import('./components/FilesView.js').then((m) => ({ default: m.FilesView })));

declare global {
  interface Window {
    warpApi: any;
  }
}

// Dialogs and pages that are not needed to start are loaded the first time they open,
// and then stay mounted (a running Agent Swarm keeps listening while its dialog is closed).
const SettingsView = lazy(() => import('./components/SettingsView.js').then((m) => ({ default: m.SettingsView })));
const TokenOptimizerHUD = lazy(() => import('./components/TokenOptimizerHUD.js').then((m) => ({ default: m.TokenOptimizerHUD })));
const SandboxDrawer = lazy(() => import('./components/SandboxDrawer.js').then((m) => ({ default: m.SandboxDrawer })));
const AgentMeshModal = lazy(() => import('./components/AgentMeshModal.js').then((m) => ({ default: m.AgentMeshModal })));
const OrchestraModal = lazy(() => import('./components/OrchestraModal.js').then((m) => ({ default: m.OrchestraModal })));
const LiveSquadModal = lazy(() => import('./components/LiveSquadModal.js').then((m) => ({ default: m.LiveSquadModal })));
const SkillsModal = lazy(() => import('./components/SkillsModal.js').then((m) => ({ default: m.SkillsModal })));
const GuideModal = lazy(() => import('./components/GuideModal.js').then((m) => ({ default: m.GuideModal })));
const ExportReportModal = lazy(() => import('./components/ExportReportModal.js').then((m) => ({ default: m.ExportReportModal })));
const PullRequestModal = lazy(() => import('./components/PullRequestModal.js').then((m) => ({ default: m.PullRequestModal })));
const RunHistoryModal = lazy(() => import('./components/RunHistoryModal.js').then((m) => ({ default: m.RunHistoryModal })));
const PackageManagerModal = lazy(() => import('./components/PackageManagerModal.js').then((m) => ({ default: m.PackageManagerModal })));

/** True from the first time `flag` is true on. */
/** Terminal commands at least this long notify when they end in the background. */
const LONG_COMMAND_MS = 20_000;
/** A terminal command that starts an agent CLI, counted as an agent session in the activity graph. */
const AGENT_COMMAND_RE = /^(claude|agy|codex|opencode|cursor-agent)(\s|$)/;

function useOpenedOnce(flag: boolean): boolean {
  const opened = useRef(false);
  if (flag) opened.current = true;
  return opened.current;
}

const loadPersisted = <T,>(key: string, fallback: T): T => {
  try {
    const raw = localStorage.getItem(key);
    return raw !== null ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
};

const sameJson = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

const SESSIONS_KEY = 'vulgr.sessions';
const WORK_SESSION_KEY = 'vulgr.workSession';
const WORK_SESSION_REPO_KEY = 'vulgr.workSessionRepo';
const JOINED_SESSION_KEY = 'vulgr.joinedSession';

interface SavedSessions {
  tabs: WorkspaceTab[];
  activeTabId: string;
  groups?: TerminalGroup[];
}

/**
 * Terminals (and their sidebar groups) saved from the last run. Each pane comes
 * back as a fresh shell (scrollback isn't kept); duo-agent tabs are not saved
 * since their loop can't resume.
 */
const loadSavedSessions = (): Required<SavedSessions> | null => {
  const saved = loadPersisted<SavedSessions | null>(SESSIONS_KEY, null);
  if (!saved?.tabs?.length) return null;
  const tabs = saved.tabs.map((tab) => ({
    ...tab,
    sessions: tab.sessions.map((s) => ({ ...s, command: '' })),
  }));
  const activeTabId = tabs.some((tab) => tab.id === saved.activeTabId) ? saved.activeTabId : tabs[0].id;
  return { tabs, activeTabId, groups: saved.groups ?? [] };
};

const saveSessions = (tabs: WorkspaceTab[], activeTabId: string, groups: TerminalGroup[]) => {
  const kept = tabs.filter((tab) => !tab.id.startsWith('tab-squad-'));
  try {
    if (kept.length || groups.length) {
      const data: SavedSessions = { tabs: kept, activeTabId, groups };
      localStorage.setItem(SESSIONS_KEY, JSON.stringify(data));
    } else localStorage.removeItem(SESSIONS_KEY);
  } catch {}
};


const TERMINAL_BESIDE_KEY = 'vulgr.terminalBeside';
const CHAT_SHARE_KEY = 'vulgr.chatShare';
const MIN_CHAT_SHARE = 0.25;
const MAX_CHAT_SHARE = 0.8;
const readLocal = (key: string) => { try { return localStorage.getItem(key); } catch { return null; } };
const writeLocal = (key: string, value: string) => { try { localStorage.setItem(key, value); } catch { /* private mode: not kept */ } };

export const App: React.FC = () => {
  const { t, lang } = useI18n();
  const collab = useCollab();
  const [teamOpen, setTeamOpen] = useState(false);
  const [repositoryOpen, setRepositoryOpen] = useState(false);
  const [botsHubOpen, setBotsHubOpen] = useState(false);
  const [hubSection, setHubSection] = useState<HubSection>('bots');
  const [subchatProfiles, setSubchatProfiles] = useState<SubchatProfile[]>([]);
  const canRunSubchats = !collab.sessionId || collab.role === 'host';
  // A viewer stays in the AI chat, read-only: no terminals and no agent controls.
  const isViewer = collab.role === 'viewer';
  // For callbacks that are created once but must speak the current language.
  const tRef = useRef(t);
  tRef.current = t;
  const [savedSessions] = useState(loadSavedSessions);
  const [tabs, setTabs] = useState<WorkspaceTab[]>(() => savedSessions?.tabs ?? [
    {
      id: 'tab-1',
      title: '',
      autoTitle: true,
      layout: 'single',
      activeSessionId: 'sess-1',
      sessions: [
        {
          id: 'sess-1',
          title: 'Shell',
          type: 'shell',
          cwd: '',
          createdAt: new Date().toISOString(),
        },
      ],
    },
  ]);

  const [activeTabId, setActiveTabId] = useState(() => savedSessions?.activeTabId ?? 'tab-1');
  const [groups, setGroups] = useState<TerminalGroup[]>(() => savedSessions?.groups ?? []);
  const [doctor, setDoctor] = useState<DoctorStatus | null>(null);
  const [diffOpen, setDiffOpen] = useState(false);
  // The full-width changes review; not remembered, since it covers the terminals.
  const [reviewOpen, setReviewOpen] = useState(false);
  // The file editor over the terminals; filesPath is the file to open first.
  const [filesOpen, setFilesOpen] = useState(false);
  // Release notes open once after an update; a fresh install meets the welcome flow instead.
  const [whatsNewOpen, setWhatsNewOpen] = useState(() => !shouldShowOnboarding() && hasUnseenNotes(__APP_VERSION__));
  const [whatsNewUnseen, setWhatsNewUnseen] = useState(() => hasUnseenNotes(__APP_VERSION__));
  useEffect(() => {
    if (shouldShowOnboarding()) {
      markNotesSeen(__APP_VERSION__);
      setWhatsNewUnseen(false);
    }
  }, []);
  useEffect(() => {
    const open = () => setWhatsNewOpen(true);
    window.addEventListener(OPEN_WHATS_NEW_EVENT, open);
    return () => window.removeEventListener(OPEN_WHATS_NEW_EVENT, open);
  }, []);
  const closeWhatsNew = () => {
    setWhatsNewOpen(false);
    markNotesSeen(__APP_VERSION__);
    setWhatsNewUnseen(false);
  };
  const [filesPath, setFilesPath] = useState<string | null>(null);
  const [gitDiff, setGitDiff] = useState('');
  const [gitFiles, setGitFiles] = useState<string[]>([]);
  const [gitBranch, setGitBranch] = useState<string | null>(null);
  const [cwd, setCwd] = useState('');
  const [chatFolder, setChatFolder] = useState('');
  const chatCwd = collab.joined ? '' : collab.workCwd ?? (chatFolder || cwd);
  // Read by callbacks that outlive a render (e.g. the squad loop), so they see the current project.
  const cwdRef = useRef(cwd);
  cwdRef.current = cwd;
  const workSessionOpen = useRef(false);
  const canChangeWorkspace = () => !workSessionOpen.current;
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [sidebarOpen, setSidebarOpen] = useState(() => loadPersisted('vulgr.sidebarOpen', true));
  // Fixed width: the sidebar opens and closes, but doesn't resize or slide out on hover.
  const sidebarWidth = SIDEBAR_WIDTH;
  const [meshModalOpen, setMeshModalOpen] = useState(false);
  const [orchestraOpen, setOrchestraOpen] = useState(false);
  const [squadModalOpen, setSquadModalOpen] = useState(false);
  const [skillsModalOpen, setSkillsModalOpen] = useState(false);
  const [sandboxDrawerOpen, setSandboxDrawerOpen] = useState(false);
  const [sandboxList, setSandboxList] = useState<{ cwd: string; items: SandboxSession[] }>({ cwd: '', items: [] });
  const [unreadSandboxes, setUnreadSandboxes] = useState<string[]>([]);
  const [sandboxRevision, setSandboxRevision] = useState(0);
  const [settingsModalOpen, setSettingsModalOpen] = useState(false);
  const [settingsSection, setSettingsSection] = useState<{ section: SettingsSection; at: number } | null>(null);
  const [agentSetupOpen, setAgentSetupOpen] = useState(false);
  // First launch shows the welcome flow; the guide opens from Help / F1.
  const [onboardingOpen, setOnboardingOpen] = useState(shouldShowOnboarding);
  const [guideOpen, setGuideOpen] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [packageManagerOpen, setPackageManagerOpen] = useState(false);
  const [prOpen, setPrOpen] = useState(false);
  // "Run again" from the history: the dialog of that kind opens filled in.
  const [rerun, setRerun] = useState<{ kind: string; goal: string; settings: TemplateSettings; at: number } | null>(null);
  const [squadChangesBefore, setSquadChangesBefore] = useState<string[]>([]);
  const closeGuide = () => setGuideOpen(false);
  const [exportModalOpen, setExportModalOpen] = useState(false);
  const [chatModeOpen, setChatModeOpen] = useState(false);
  const chatModeOpenRef = useRef(chatModeOpen);
  chatModeOpenRef.current = chatModeOpen;
  // The terminal can stay open beside the chat; the chat's share of the width is the user's to drag.
  const [terminalBeside, setTerminalBeside] = useState(() => readLocal(TERMINAL_BESIDE_KEY) === '1');
  const [chatShare, setChatShare] = useState(() => {
    const saved = Number(readLocal(CHAT_SHARE_KEY));
    return saved >= MIN_CHAT_SHARE && saved <= MAX_CHAT_SHARE ? saved : 0.55;
  });
  const activeProjectCwd = chatModeOpen ? chatCwd : cwd;
  const activeProjectRef = useRef(activeProjectCwd);
  activeProjectRef.current = activeProjectCwd;
  const activeSandboxes = sandboxList.cwd === activeProjectCwd ? sandboxList.items : [];
  // The Agents page shares the terminal view's sidebar and panel; it isn't saved as a mode.
  const [agentsOpen, setAgentsOpen] = useState(false);
  const [chatInitialPrompt, setChatInitialPrompt] = useState('');
  const [hudOpen, setHudOpen] = useState(false);
  const [contextTelemetry, setContextTelemetry] = useState<ContextTelemetry | null>(null);
  const [sessionCommands, setSessionCommands] = useState<ReportCommandBlock[]>([]);
  const settingsViewLoaded = useOpenedOnce(settingsModalOpen);
  const tokenOptimizerHUDLoaded = useOpenedOnce(hudOpen);
  const sandboxDrawerLoaded = useOpenedOnce(sandboxDrawerOpen);
  const agentMeshModalLoaded = useOpenedOnce(meshModalOpen);
  const orchestraModalLoaded = useOpenedOnce(orchestraOpen);
  const liveSquadModalLoaded = useOpenedOnce(squadModalOpen);
  const skillsModalLoaded = useOpenedOnce(skillsModalOpen);
  const guideModalLoaded = useOpenedOnce(guideOpen);
  const runHistoryModalLoaded = useOpenedOnce(historyOpen);
  const packageManagerModalLoaded = useOpenedOnce(packageManagerOpen);
  const pullRequestModalLoaded = useOpenedOnce(prOpen);
  const exportReportModalLoaded = useOpenedOnce(exportModalOpen);

  // Project Workspace & Memory State
  const [pastConversations, setPastConversations] = useState<PastProjectConversation[]>([]);
  const [projectMemory, setProjectMemory] = useState<MemoryData | null>(null);

  const [primaryModel, setPrimaryModel] = useState(() => loadPersisted('vulgr.primaryModel', 'claude'));
  const [reviewerModel, setReviewerModel] = useState(() => loadPersisted('vulgr.reviewerModel', 'gemini'));
  const [verifyCmd, setVerifyCmd] = useState(() => loadPersisted('vulgr.verifyCmd', 'npm test'));

  // ---- Squad (İkili Ajan) plumbing --------------------------------------
  // A squad step runs a command in a pane and waits for XtermPane to report
  // that it finished (exit code + output). One waiter per pane at a time.
  const paneWaiters = useRef<Record<string, (result: PaneRunResult) => void>>({});

  // Every tab logs its work; auto-titled ones are named after it (see utils/workTitle).
  const recordWork = useCallback((sessionId: string, command: string) => {
    const entry = describeCommand(command);
    if (!entry) return;
    setTabs((prev) =>
      prev.map((tab) => {
        const pane = tab.sessions.find((s) => s.id === sessionId);
        if (!pane) return tab;
        const same = (e?: WorkEntry) => !!e && e.text === entry.text && e.prompt === entry.prompt;
        // A command is reported on submit and again on finish; log it once.
        if (same(pane.workLog?.[pane.workLog.length - 1])) return tab;
        // The pane keeps its own log too, so each pane of a split tab is named after its own work.
        const sessions = tab.sessions.map((s) =>
          s.id === sessionId ? { ...s, workLog: [...(s.workLog ?? []), entry].slice(-10) } : s
        );
        const log = tab.workLog ?? [];
        const workLog = same(log[log.length - 1]) ? log : [...log, entry].slice(-10);
        return tab.autoTitle ? { ...tab, sessions, workLog, title: titleFromWork(workLog) } : { ...tab, sessions, workLog };
      })
    );
  }, []);

  const handleCommandFinished = useCallback(
    (sessionId: string, result: { command?: string; exitCode: number; output: string; durationMs?: number }) => {
      if (result.command) {
        recordWork(sessionId, result.command);
        window.warpApi?.recordActivity?.(AGENT_COMMAND_RE.test(result.command.trim()) ? 'agent' : 'command');
      }
      const resolve = paneWaiters.current[sessionId];
      if (!resolve) {
        // A long command the user started: tell them it ended if they went elsewhere.
        if (result.command && (result.durationMs ?? 0) >= LONG_COMMAND_MS) {
          const n = tRef.current.notify;
          void window.warpApi
            ?.notify?.({
              title: result.exitCode === 0 ? n.commandDone : n.commandFailed(result.exitCode),
              body: result.command,
              kind: 'command',
            })
            .catch(() => {});
        }
        return;
      }
      delete paneWaiters.current[sessionId];
      resolve({ exitCode: result.exitCode, output: result.output });
    },
    [recordWork]
  );

  // Duo Loop: Claude steps' usage files still to read, and the running loop's total.
  const pendingUsageFiles = useRef(new Set<string>());
  const duoUsage = useRef<RunUsage | undefined>(undefined);

  const squadDeps: SquadDeps = {
    runInPane: (sessionId, command) =>
      new Promise<PaneRunResult>((resolve) => {
        paneWaiters.current[sessionId] = (result) => {
          // A Claude step's usage, written by the stream formatter, goes into this loop's total.
          for (const file of [...pendingUsageFiles.current]) {
            if (!command.includes(file)) continue;
            pendingUsageFiles.current.delete(file);
            void window.warpApi
              ?.collectSquadUsage?.(file, cwdRef.current || undefined)
              .then((usage: RunUsage | null) => {
                if (usage) duoUsage.current = addRunUsage(duoUsage.current, usage);
              })
              .catch(() => {});
          }
          resolve(result);
        };
        // Ctrl+U clears anything left on the prompt line by the previous step.
        if (!/Windows/i.test(navigator.userAgent)) window.warpApi?.writeTerminal(sessionId, '\x15');
        dispatchToShell(sessionId, command);
      }),
    buildAgentRun: async (agent, prompt, { allowEdits }) => {
      let shell = 'powershell';
      try {
        shell = (await window.warpApi?.getConfig?.())?.defaultShell || shell;
      } catch {}
      const base = await buildAgentCommand(agent);
      // agy, opencode and cursor-agent only take the prompt as an argument;
      // Windows PowerShell 5.1 mangles double quotes inside native arguments,
      // so swap them for single quotes.
      const promptAsArg = agent === 'agy' || agent === 'opencode' || agent === 'cursor';
      const text = promptAsArg ? prompt.replace(/"/g, "'") : prompt;
      const file: string = await window.warpApi.writeSquadPrompt(text);
      const read =
        shell === 'powershell'
          ? `Get-Content -Raw -Encoding UTF8 '${file.replace(/'/g, "''")}'`
          : shell === 'cmd'
            ? `type "${file}"`
            : `cat '${file}'`;

      if (promptAsArg) {
        // How each CLI runs one prompt and exits, and how it is allowed to edit files.
        const [head, flags] =
          agent === 'agy'
            ? // Headless agy can't ask for permission and abandons the turn when a
              // tool (e.g. running the tests) needs it, so a writer gets every tool
              // approved, inside agy's own terminal sandbox.
              [`${base} -p`, allowEdits ? ' --sandbox --dangerously-skip-permissions' : '']
            : agent === 'opencode'
              ? [`${base} run`, '']
              : // cursor-agent: --trust, or print mode stops at "trust this folder?" and exits 1.
                [`${base} -p --trust`, allowEdits ? ' --force' : ''];
        if (shell === 'powershell') return `${head} (${read})${flags}`;
        if (shell === 'cmd') return `${head} "${text.replace(/\s+/g, ' ').slice(0, 7000)}"${flags}`;
        // No stdin: the prompt is an argument, and an agent holding the pane's
        // terminal can leave stray text in it that the next command would run.
        return `${head} "$(${read})"${flags} </dev/null`;
      }
      const run =
        agent === 'claude'
          ? `${base} -p${allowEdits ? ' --permission-mode acceptEdits' : ''}`
          : agent === 'codex'
            ? `${base} exec --sandbox ${allowEdits ? 'workspace-write' : 'read-only'} -`
            : base;
      // Claude's JSON stream through Vulgr's formatter: the pane still shows plain
      // text, and the step's real tokens and cost are recorded (not for cmd.exe).
      if (agent === 'claude' && shell !== 'cmd') {
        const stream = await window.warpApi?.getClaudeStream?.().catch(() => null);
        if (stream) {
          pendingUsageFiles.current.add(stream.usageFile);
          const json = `${run} --output-format stream-json --verbose`;
          if (shell === 'powershell') {
            const q = (p: string) => `'${p.replace(/'/g, "''")}'`;
            return `$env:ELECTRON_RUN_AS_NODE='1'; ${read} | ${json} | & ${q(stream.exe)} ${q(stream.script)} ${q(stream.usageFile)}; $env:ELECTRON_RUN_AS_NODE=$null`;
          }
          const q = (p: string) => `'${p.replace(/'/g, `'\\''`)}'`;
          return `${read} | ${json} | env ELECTRON_RUN_AS_NODE=1 ${q(stream.exe)} ${q(stream.script)} ${q(stream.usageFile)}`;
        }
      }
      return `${read} | ${run}`;
    },
    getDiff: async () => {
      try {
        return (await window.warpApi.getGitDiff(cwd))?.diff || '';
      } catch {
        return '';
      }
    },
    interrupt: (sessionId) => window.warpApi?.writeTerminal(sessionId, '\x03'),
  };

  const { squad, startSquad, togglePause, stopSquad } = useSquadOrchestrator(squadDeps);
  useDuoHistory(squad, cwd, duoUsage);

  const currentTab = tabs.find((t) => t.id === activeTabId) || tabs[0];
  const activeSession =
    currentTab?.sessions.find((s) => s.id === currentTab.activeSessionId) ||
    currentTab?.sessions[0] ||
    null;

  // Sessions are saved as they change, so terminals and their titles survive a restart.
  useEffect(() => {
    saveSessions(tabs, activeTabId, groups);
  }, [tabs, activeTabId, groups]);
  useEffect(() => {
    localStorage.setItem('vulgr.sidebarOpen', JSON.stringify(sidebarOpen));
  }, [sidebarOpen]);
  useEffect(() => {
    localStorage.setItem('vulgr.primaryModel', JSON.stringify(primaryModel));
  }, [primaryModel]);
  useEffect(() => {
    localStorage.setItem('vulgr.reviewerModel', JSON.stringify(reviewerModel));
  }, [reviewerModel]);
  useEffect(() => {
    localStorage.setItem('vulgr.verifyCmd', JSON.stringify(verifyCmd));
  }, [verifyCmd]);

  const fetchContextTelemetry = useCallback(async () => {
    try {
      if (window.warpApi?.getContextStats) {
        const stats = await window.warpApi.getContextStats();
        if (stats) setContextTelemetry((prev) => (sameJson(prev, stats) ? prev : stats));
      }
    } catch (err) {
      console.warn('[HUD] Failed to get context telemetry:', err);
    }
  }, []);

  const refreshProjectData = useCallback(async (_targetDir?: string) => {
    if (!window.warpApi) return;
    try {
      const [convs, mem] = await Promise.all([
        window.warpApi.getProjectConversations ? window.warpApi.getProjectConversations() : Promise.resolve([]),
        window.warpApi.getMemory ? window.warpApi.getMemory() : Promise.resolve(null),
      ]);
      if (convs) setPastConversations(convs);
      if (mem) setProjectMemory(mem);
    } catch (err) {
      console.warn('[Project] Failed to load project data:', err);
    }
  }, []);

  useEffect(() => {
    if (!window.warpApi) return;

    window.warpApi.getCwd().then((initialCwd: string) => {
      setCwd(initialCwd);
      refreshProjectData(initialCwd);
    });
    window.warpApi.getDoctorStatus().then(setDoctor);

    // Initial diff, branch, & context telemetry check
    refreshGitDiff();
    refreshGitBranch();
    refreshSandboxes();
    fetchContextTelemetry();

    // Refresh the changes badge / branch / sandboxes / token savings every 5 s,
    // but only while the window is in front (and immediately when it comes back),
    // never overlapping a refresh that is still running (git can be slow on big
    // repos). The full diff is only built while the Changes view is open.
    let inFlight = false;
    const tick = async () => {
      if (inFlight || document.hidden || !document.hasFocus()) return;
      inFlight = true;
      try {
        await Promise.all([refreshChanges(), refreshGitBranch(), refreshSandboxes(), fetchContextTelemetry()]);
      } finally {
        inFlight = false;
      }
    };
    const diffTimer = setInterval(tick, 5000);
    window.addEventListener('focus', tick);
    return () => {
      clearInterval(diffTimer);
      window.removeEventListener('focus', tick);
    };
  }, [fetchContextTelemetry, refreshProjectData]);

  const refreshSandboxes = async () => {
    if (window.warpApi?.listSandboxes) {
      try {
        const dir = activeProjectRef.current;
        if (!dir) return;
        const items: SandboxSession[] = await window.warpApi.listSandboxes(dir);
        if (activeProjectRef.current === dir) setSandboxList((prev) => {
          const sameItems = prev.cwd === dir && prev.items.length === items.length &&
            prev.items.every((item, index) => item.worktreePath === items[index].worktreePath && item.branchName === items[index].branchName);
          return sameItems ? prev : { cwd: dir, items };
        });
      } catch {}
    }
  };
  useEffect(() => { void refreshSandboxes(); }, [activeProjectCwd]);
  useEffect(() => window.warpApi?.onSubchatEvent?.((event: SubchatEvent) => {
    if (event.type === 'workspace-ready') {
      setUnreadSandboxes((ids) => ids.includes(event.id) ? ids : [...ids, event.id]);
      setSandboxRevision((revision) => revision + 1);
    }
    if (event.type === 'workspace' || event.type === 'workspace-ready') void refreshSandboxes();
  }), []);
  const hasUnreadSandbox = activeSandboxes.some((item) => unreadSandboxes.includes(item.id));
  const openWorktrees = () => {
    setUnreadSandboxes((ids) => ids.filter((id) => !activeSandboxes.some((item) => item.id === id)));
    setSandboxDrawerOpen(true);
  };

  // The dock's changes chip: files from the cheap status poll, line counts from the last full diff.
  const dockChanges = useMemo(() => {
    let added = 0;
    let removed = 0;
    for (const line of gitDiff.split('\n')) {
      if (line.startsWith('+') && !line.startsWith('+++')) added++;
      else if (line.startsWith('-') && !line.startsWith('---')) removed++;
    }
    return { files: gitFiles.length, added, removed };
  }, [gitDiff, gitFiles]);

  // A different set of changed files means the line counts are stale.
  const gitFilesKey = gitFiles.join('\n');
  useEffect(() => {
    if (gitFilesKey) void refreshGitDiff();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [gitFilesKey]);

  const refreshGitDiff = async () => {
    if (window.warpApi) {
      try {
        const res = await window.warpApi.getGitDiff(cwdRef.current || undefined);
        setGitDiff(res.diff || '');
        const files: string[] = res.filesChanged || [];
        setGitFiles((prev) => (sameJson(prev, files) ? prev : files));
      } catch {}
    }
  };

  // Cheap check for the badge: changed file names only, no diff.
  const refreshGitStatus = async () => {
    if (!window.warpApi?.getGitStatus) return refreshGitDiff();
    try {
      const files: string[] = (await window.warpApi.getGitStatus(cwdRef.current || undefined)) || [];
      setGitFiles((prev) => (sameJson(prev, files) ? prev : files));
    } catch {}
  };

  // Full diff while the Changes view is visible, file list otherwise.
  const changesVisible = reviewOpen || diffOpen;
  const changesVisibleRef = useRef(changesVisible);
  changesVisibleRef.current = changesVisible;
  const refreshChanges = () => (changesVisibleRef.current ? refreshGitDiff() : refreshGitStatus());
  // Opening the Changes view loads the full diff right away.
  useEffect(() => {
    if (changesVisible) void refreshGitDiff();
  }, [changesVisible]);

  const refreshGitBranch = async () => {
    if (window.warpApi?.getGitBranch) {
      try {
        const branch = await window.warpApi.getGitBranch(cwdRef.current || undefined);
        setGitBranch(branch);
      } catch {}
    }
  };

  const refreshDoctor = async () => {
    if (window.warpApi) {
      try {
        setDoctor(await window.warpApi.getDoctorStatus());
      } catch {}
    }
  };

  const handleOpenExportModal = async () => {
    await refreshGitDiff();
    if (window.warpApi?.getMemory) {
      try {
        const mem = await window.warpApi.getMemory();
        if (mem && mem.commands && mem.commands.length > 0) {
          const blocks: ReportCommandBlock[] = mem.commands.map((c: any, i: number) => ({
            id: `cmd-${i}-${c.timestamp || Date.now()}`,
            command: c.command,
            exitCode: c.exitCode ?? 0,
            timestamp: c.timestamp ? new Date(c.timestamp).toLocaleTimeString() : new Date().toLocaleTimeString(),
            durationMs: c.durationMs,
            stdout: c.summary || '',
            stderr: '',
          }));
          setSessionCommands(blocks);
        }
      } catch {}
    }
    setExportModalOpen(true);
  };

  const reportData: SessionReportData = useMemo(() => ({
    title: currentTab?.title || 'Vulgr Terminal Session',
    workspacePath: cwd,
    branch: gitBranch,
    timestamp: new Date().toLocaleString(),
    commands: sessionCommands,
    gitDiff: gitDiff,
    filesChanged: gitFiles,
    doctor: doctor,
  }), [currentTab, cwd, gitBranch, sessionCommands, gitDiff, gitFiles, doctor]);

  const handleOpenTerminalInSandbox = (worktreePath: string) => {
    const id = `sess-sb-${Date.now()}`;
    const newSession: TerminalSession = {
      id,
      title: 'Sandbox Shell',
      type: 'shell',
      command: '',
      cwd: worktreePath,
      createdAt: new Date().toISOString(),
    };

    setTabs((prev) =>
      prev.map((t) => {
        if (t.id === activeTabId) {
          const sessions = [...t.sessions, newSession];
          const layout = sessions.length > 1 ? 'split-h' : 'single';
          return {
            ...t,
            sessions,
            layout,
            activeSessionId: id,
            paneSizes: undefined,
          };
        }
        return t;
      })
    );
    setSandboxDrawerOpen(false);
  };

  // Agents (Claude / AGY / Codex) run inside a shell session, exactly like typing
  // the command into the terminal: their own chat UI opens right where the shell
  // prompt was and the dock steps aside until they exit.
  const AGENT_TITLES: Partial<Record<SessionType, string>> = {
    claude: 'Claude Code',
    agy: 'Antigravity',
    codex: 'Codex',
    opencode: 'OpenCode',
    cursor: 'Cursor Agent',
  };

  /** The agent's own CLI, with the flags set in Settings. */
  const buildAgentCommand = async (type: SessionType): Promise<string> => {
    if (type === 'shell') return '';
    // The project's own overrides (e.g. a different Claude model) apply on top of the global settings.
    const config = await window.warpApi?.getConfig?.(cwdRef.current || undefined).catch(() => null);
    const extra = (list: unknown) => (Array.isArray(list) ? (list as string[]) : []);
    const modelFlag = (model?: string) => (model && model !== 'default' ? ['--model', model] : []);
    switch (type) {
      case 'claude': {
        const claude = config?.claude;
        const flags: string[] = [];
        if (claude?.skipPermissions) flags.push('--dangerously-skip-permissions');
        if (claude?.model && claude.model !== 'default') flags.push('--model', claude.model);
        return ['claude', ...flags, ...extra(claude?.additionalFlags)].join(' ');
      }
      // 'default' leaves the model to the CLI itself.
      case 'agy':
        return ['agy', ...modelFlag(config?.agy?.model), ...extra(config?.agy?.additionalFlags)].join(' ');
      case 'codex':
        return [config?.codex?.binaryPath || 'codex', ...modelFlag(config?.codex?.model), ...extra(config?.codex?.additionalFlags)].join(' ');
      case 'opencode':
        return 'opencode';
      case 'cursor':
        return 'cursor-agent';
    }
  };


  // Commands waiting for a freshly created shell pane to register its handler.
  const pendingShellCommands = useRef<Record<string, string>>({});
  const dispatchToShell = (sessionId: string, command: string) => {
    recordWork(sessionId, command);
    const handler = shellCommandHandlers.current[sessionId];
    if (handler) handler(command);
    else pendingShellCommands.current[sessionId] = command;
  };

  /** New single-pane tab, optionally filed under a sidebar group or belonging to a chat. An empty title shows as "Untitled". */
  const createShellTab = (title: string, command?: string, groupId?: string, sessionCwd?: string, chatId?: string): string => {
    const newTabId = `tab-${Date.now()}`;
    const newSessionId = `sess-${Date.now()}`;
    const groupCwd = groupId ? groups.find((g) => g.id === groupId)?.cwd : undefined;
    const tabCwd = sessionCwd || groupCwd || cwd;
    const newTab: WorkspaceTab = {
      id: newTabId,
      title,
      autoTitle: true,
      groupId,
      chatId,
      layout: 'single',
      activeSessionId: newSessionId,
      sessions: [{ id: newSessionId, title: title || 'Shell', type: 'shell', cwd: tabCwd, createdAt: new Date().toISOString() }],
    };
    setTabs((prev) => [...prev, newTab]);
    setActiveTabId(newTabId);
    if (command) pendingShellCommands.current[newSessionId] = command;
    return newSessionId;
  };

  // Returns the id of the shell session the agent is being started in.
  const handleLaunchAgent = (type: SessionType, inTabId: string = activeTabId): string | null => {
    if (type === 'shell') {
      const id = `sess-${Date.now()}`;
      const newSession: TerminalSession = {
        id,
        title: 'Shell',
        type,
        command: '',
        cwd,
        createdAt: new Date().toISOString(),
      };
      setTabs((prev) =>
        prev.map((t) => {
          if (t.id !== inTabId) return t;
          const sessions = [...t.sessions, newSession];
          return {
            ...t,
            sessions,
            // Keep the direction a split just chose; a plain add goes side by side.
            layout: sessions.length > 1 ? (t.layout === 'single' ? 'split-h' : t.layout) : 'single',
            activeSessionId: id,
            paneSizes: undefined,
          };
        })
      );
      return id;
    }

    const title = AGENT_TITLES[type] || 'Terminal';
    const idleShell = currentTab?.sessions.find((s) => s.type === 'shell' && !sessionUi[s.id]?.busy);
    const targetId = idleShell ? idleShell.id : createShellTab(title);
    if (idleShell) handleSetActiveSession(idleShell.id);
    buildAgentCommand(type).then((command) => dispatchToShell(targetId, command));
    return targetId;
  };

  // Launch a 2-way Split Live Autonomous Squad
  const handleLaunchLiveSquad = (config: {
    goal: string;
    builder: SessionType;
    verifier: SessionType;
    verifyCmd: string;
    maxRounds: number;
  }) => {
    // Its two panes are terminals, so the terminal view comes to the front.
    handleSetWorkspaceMode('cli');
    if (squad) stopSquad();
    duoUsage.current = undefined;
    // What was already changed, so the end of the loop can tell its own changes apart.
    setSquadChangesBefore([]);
    void changedFilesNow(cwd || undefined).then(setSquadChangesBefore);
    const newTabId = `tab-squad-${Date.now()}`;
    const builderSessionId = `sess-b-${Date.now()}`;
    const verifierSessionId = `sess-v-${Date.now()}`;

    // Both panes are plain shells: the squad runs each agent turn in them
    // non-interactively, so every step's output stays visible and ends with a
    // real exit code instead of a guess about when an agent went quiet.
    const builderSession: TerminalSession = {
      id: builderSessionId,
      title: t.app.squadBuilderPane(squadAgentLabel(config.builder)),
      // Named after its role; the squad's own commands are kept out of the log.
      workLog: [{ text: t.app.squadBuilderPane(squadAgentLabel(config.builder)), prompt: true }],
      type: 'shell',
      command: '',
      cwd,
      createdAt: new Date().toISOString(),
    };

    const verifierSession: TerminalSession = {
      id: verifierSessionId,
      title: t.app.squadVerifierPane(squadAgentLabel(config.verifier)),
      workLog: [{ text: t.app.squadVerifierPane(squadAgentLabel(config.verifier)), prompt: true }],
      type: 'shell',
      command: '',
      cwd,
      createdAt: new Date().toISOString(),
    };

    const squadTab: WorkspaceTab = {
      id: newTabId,
      title: t.app.squadTab(squadAgentLabel(config.builder), squadAgentLabel(config.verifier)),
      layout: 'split-h',
      activeSessionId: builderSessionId,
      paneSizes: [50, 50],
      sessions: [builderSession, verifierSession],
    };

    setTabs((prev) => [...prev, squadTab]);
    setActiveTabId(newTabId);

    startSquad(config, newTabId, builderSessionId, verifierSessionId);
  };

  // Tab management
  const handleAddTab = async (type: SessionType = 'shell', chatId?: string) => {
    // A missing CLI would only print "command not found"; offer to install it instead.
    if (type !== 'shell') {
      const available = await window.warpApi?.getAvailableAgents?.().catch(() => null);
      if (available && available[type] === false) {
        toast.info(t.agentSetup.notInstalledToast(AGENT_TITLES[type] || type));
        setAgentSetupOpen(true);
        return false;
      }
    }
    const title = AGENT_TITLES[type] || '';
    const sessionId = createShellTab(title, undefined, undefined, undefined, chatId);
    if (type !== 'shell') {
      buildAgentCommand(type).then((command) => dispatchToShell(sessionId, command));
    }
    return true;
  };

  const handleCloseTab = (tabId: string) => {
    if (tabs.length <= 1) return;
    const tabToClose = tabs.find((t) => t.id === tabId);
    if (tabToClose) {
      // Deterministic subscription cleanup & process kill
      subscriptionRegistry.disposeScope(tabToClose.id);
      for (const s of tabToClose.sessions) {
        subscriptionRegistry.disposeScope(s.id);
        if (window.warpApi?.killTerminal) {
          window.warpApi.killTerminal(s.id);
        }
      }
    }

    const remaining = tabs.filter((t) => t.id !== tabId);
    setTabs(remaining);
    if (activeTabId === tabId) {
      setActiveTabId(remaining[0].id);
    }
  };

  const cycleTab = useCallback(
    (dir: 1 | -1) => {
      setActiveTabId((prev) => {
        const idx = tabs.findIndex((t) => t.id === prev);
        if (idx === -1) return prev;
        const nextIdx = (idx + dir + tabs.length) % tabs.length;
        return tabs[nextIdx]?.id || prev;
      });
    },
    [tabs]
  );

  // Session inside active tab management
  // Sidebar: pick one pane of a (split) tab.
  const handleSelectPane = (tabId: string, sessionId: string) => {
    setActiveTabId(tabId);
    setTabs((prev) => prev.map((t) => (t.id === tabId ? { ...t, activeSessionId: sessionId } : t)));
  };

  const handleSetActiveSession = (sessionId: string) => {
    setTabs((prev) =>
      prev.map((t) => (t.id === activeTabId ? { ...t, activeSessionId: sessionId } : t))
    );
  };

  const handleCloseSession = (sessionId: string) => {
    // Deterministic subscription cleanup & process kill for closing session
    subscriptionRegistry.disposeScope(sessionId);
    if (window.warpApi?.killTerminal) {
      window.warpApi.killTerminal(sessionId);
    }

    setTabs((prev) =>
      prev.map((t) => {
        if (t.id === activeTabId) {
          const remainingSessions = t.sessions.filter((s) => s.id !== sessionId);
          return {
            ...t,
            sessions: remainingSessions,
            layout: remainingSessions.length <= 1 ? 'single' : t.layout,
            activeSessionId:
              t.activeSessionId === sessionId
                ? remainingSessions[0]?.id || ''
                : t.activeSessionId,
            paneSizes: undefined,
          };
        }
        return t;
      })
    );
  };

  const handleSplitSession = (sessionId: string, direction: 'h' | 'v') => {
    // Panes live in the terminal view; from anywhere else a split would happen out of sight.
    if (chatModeOpen || agentsOpen) handleSetWorkspaceMode('cli');
    // The tab on screen: a saved id can be stale, in which case the first tab is the one shown.
    const targetTabId = currentTab?.id;
    if (!targetTabId) {
      handleAddTab();
      return;
    }
    // The new shell goes right of (or below) the pane asked for, or the active one; splits nest without limit.
    const anchor = currentTab?.sessions.some((s) => s.id === sessionId) ? sessionId : currentTab?.activeSessionId;
    const baseTree = currentTab ? treeOf(currentTab) : null;
    const newId = handleLaunchAgent('shell', targetTabId);
    if (!newId || !baseTree || !anchor) return;
    setTabs((prev) =>
      prev.map((t) =>
        t.id === targetTabId
          ? { ...t, layout: 'split-h', tree: insertBeside(baseTree, anchor, leaf(newId), direction === 'h' ? 'right' : 'bottom') }
          : t
      )
    );
  };

  const updateCurrentTab = (change: (tab: WorkspaceTab) => WorkspaceTab) => {
    const id = currentTab?.id;
    if (id) setTabs((prev) => prev.map((t) => (t.id === id ? change(t) : t)));
  };
  /** A divider was dragged. */
  const handleChangeTree = (tree: PaneNode) => updateCurrentTab((t) => ({ ...t, tree }));
  /** One of the open terminal's panes was dropped beside, or onto, another. */
  const handleDropPane = (sessionId: string, targetId: string, zone: DropZone) =>
    updateCurrentTab((t) => {
      const tree = treeOf(t);
      return tree ? { ...t, tree: movePane(tree, sessionId, targetId, zone), activeSessionId: sessionId } : t;
    });
  /** Another terminal was dropped on a pane: all its panes join this terminal there, and its tab goes. */
  const handleDropTab = (tabId: string, targetId: string, zone: DropZone) => {
    const destId = currentTab?.id;
    setTabs((prev) => {
      const source = prev.find((t) => t.id === tabId);
      const dest = prev.find((t) => t.id === destId);
      if (!source || !dest || source.id === dest.id) return prev;
      const from = treeOf(source);
      const into = treeOf(dest);
      if (!from || !into) return prev;
      const tree = insertBeside(into, targetId, from, zone === 'center' ? 'right' : zone);
      return prev
        .filter((t) => t.id !== source.id)
        .map((t) =>
          t.id === dest.id
            ? { ...t, sessions: [...t.sessions, ...source.sessions], tree, layout: 'split-h', activeSessionId: source.activeSessionId || t.activeSessionId }
            : t
        );
    });
  };
  /** A pane dropped on the tab strip becomes a terminal of its own. */
  const handleDetachPane = (sessionId: string) => {
    const source = tabs.find((t) => t.sessions.some((s) => s.id === sessionId));
    const session = source?.sessions.find((s) => s.id === sessionId);
    if (!source || !session || source.sessions.length < 2) return;
    const rest = source.sessions.filter((s) => s.id !== sessionId);
    const tree = treeOf(source);
    const newTab: WorkspaceTab = {
      id: `tab-${Date.now()}`,
      title: '',
      autoTitle: true,
      groupId: source.groupId,
      layout: 'single',
      activeSessionId: sessionId,
      sessions: [session],
    };
    setTabs((prev) => [
      ...prev.map((t) =>
        t.id === source.id
          ? {
              ...t,
              sessions: rest,
              tree: (tree && removeLeaf(tree, sessionId)) || undefined,
              layout: rest.length > 1 ? ('split-h' as const) : ('single' as const),
              activeSessionId: t.activeSessionId === sessionId ? rest[0].id : t.activeSessionId,
            }
          : t
      ),
      newTab,
    ]);
    setActiveTabId(newTab.id);
  };

  // Hand a prompt to an agent. If a program already owns the terminal (an agent
  // that's running) type straight into it; otherwise start the agent first.
  const sendPromptToAgent = (targetType: SessionType, prompt: string) => {
    const busyShell = currentTab?.sessions.find((s) => s.type === 'shell' && sessionUi[s.id]?.busy);
    if (busyShell) {
      handleSetActiveSession(busyShell.id);
      window.warpApi.writeTerminal(busyShell.id, prompt);
      return;
    }
    const sessionId = handleLaunchAgent(targetType);
    if (sessionId) setTimeout(() => window.warpApi.writeTerminal(sessionId, prompt), 5000);
  };

  // Pipe error to agent for Self-Correction
  const handlePipeErrorToAgent = (targetType: SessionType, errorSnippet: string) => {
    setChatInitialPrompt(
      `Compiler/Test error occurred in the terminal:\n\`\`\`\n${errorSnippet}\n\`\`\`\nPlease diagnose the root cause and provide or apply the fix.`
    );
    setChatModeOpen(true);
  };

  // Cross-Model Adversarial Review from Git Diff
  const handleSendDiffToAgent = (targetType: SessionType) => {
    setChatInitialPrompt(
      `Please review this git diff for security vulnerabilities, bugs, and edge cases:\n\`\`\`diff\n${gitDiff.slice(
        0,
        4000
      )}\n\`\`\``
    );
    setChatModeOpen(true);
    setDiffOpen(false);
  };


  // Discard is recoverable: the changes go to a git stash and the toast offers Undo.
  const offerUndo = (stash: string | null, message: string) => {
    if (!stash) return;
    toast(message, {
      description: t.dock.discardedHint,
      duration: 15000,
      action: {
        label: t.dock.undo,
        onClick: async () => {
          const ok = await window.warpApi.restoreDiscarded(stash, cwd);
          await refreshGitDiff();
          if (ok) toast.success(t.dock.restored);
          else toast.error(t.dock.restoreFailed);
        },
      },
    });
  };
  const handleRevertGit = async (dir: string = cwd, count: number = gitFiles.length) => {
    if (!window.warpApi) return;
    const stash = await window.warpApi.revertGit(dir);
    await refreshGitDiff();
    offerUndo(stash, t.dock.discarded(count));
  };
  const handleRevertFile = async (file: string, dir: string = cwd) => {
    if (!window.warpApi?.revertFile) return;
    const stash = await window.warpApi.revertFile(file, dir);
    await refreshGitDiff();
    offerUndo(stash, t.dock.discardedFile(file));
  };

  // Sidebar terminals & groups
  const handleNewTerminal = (groupId?: string) => {
    createShellTab('', undefined, groupId);
  };

  // Sidebar rename: a typed name is kept for good; an empty one goes back to the work-based title.
  const handleRenameTab = (tabId: string, name: string) => {
    setTabs((prev) =>
      prev.map((tab) =>
        tab.id !== tabId
          ? tab
          : name
            ? { ...tab, title: name, autoTitle: false }
            : { ...tab, autoTitle: true, title: tab.workLog?.length ? titleFromWork(tab.workLog) : '' }
      )
    );
  };

  const handleCreateGroup = (): string => {
    const id = `group-${Date.now()}`;
    setGroups((prev) => [...prev, { id, name: t.sidebar.newGroupName }]);
    return id;
  };

  const handleRenameGroup = (groupId: string, name: string) => {
    setGroups((prev) => prev.map((g) => (g.id === groupId ? { ...g, name } : g)));
  };

  const handleSelectGroupFolder = async (groupId: string) => {
    if (!window.warpApi?.openProjectFolder || !canChangeWorkspace()) return;
    try {
      const res = await window.warpApi.openProjectFolder();
      if (!res?.path || !canChangeWorkspace()) return;

      const chosenDir = res.path;
      const folderBaseName = res.name || chosenDir.split(/[\\/]/).filter(Boolean).pop() || 'Project';

      setGroups((prev) =>
        prev.map((g) => {
          if (g.id !== groupId) return g;
          const isDefaultName = !g.name || g.name === t.sidebar.newGroupName || g.name === 'New group' || g.name === 'Yeni grup';
          return {
            ...g,
            cwd: chosenDir,
            name: isDefaultName ? folderBaseName : g.name,
          };
        })
      );

      setCwd(chosenDir);
      void refreshProjectData(chosenDir);
      void refreshGitDiff();
      void refreshGitBranch();

      const groupTabs = tabs.filter((t) => t.groupId === groupId);
      if (groupTabs.length === 0) {
        createShellTab('', undefined, groupId, chosenDir);
      } else {
        const inGroup = groupTabs.find((t) => t.id === activeTabId) || groupTabs[0];
        if (inGroup) setActiveTabId(inGroup.id);
      }
    } catch (err) {
      console.warn('[Sidebar] Error selecting group folder:', err);
    }
  };

  // Deleting a group keeps its terminals open; they just become ungrouped.
  const handleDeleteGroup = (groupId: string) => {
    setGroups((prev) => prev.filter((g) => g.id !== groupId));
    setTabs((prev) => prev.map((tab) => (tab.groupId === groupId ? { ...tab, groupId: undefined } : tab)));
  };

  const handleMoveTab = (tabId: string, groupId: string | null) => {
    setTabs((prev) => prev.map((tab) => (tab.id === tabId ? { ...tab, groupId: groupId ?? undefined } : tab)));
  };

  const handleAddMemoryRule = async (rule: string) => {
    if (!window.warpApi?.addMemoryRule) return;
    try {
      await window.warpApi.addMemoryRule(rule);
      const mem = await window.warpApi.getMemory();
      if (mem) setProjectMemory(mem);
    } catch (err) {
      console.error('[Memory] Error adding rule:', err);
    }
  };

  const handleRemoveMemoryRule = async (rule: string) => {
    if (!window.warpApi?.removeMemoryRule) return;
    try {
      await window.warpApi.removeMemoryRule(rule);
      const mem = await window.warpApi.getMemory();
      if (mem) setProjectMemory(mem);
    } catch (err) {
      console.error('[Memory] Error removing rule:', err);
    }
  };

  const handleAddMemoryFact = async (key: string, value: string) => {
    if (!window.warpApi?.setMemoryFact) return;
    try {
      await window.warpApi.setMemoryFact(key, value, 'user');
      const mem = await window.warpApi.getMemory();
      if (mem) setProjectMemory(mem);
    } catch (err) {
      console.error('[Memory] Error adding fact:', err);
    }
  };

  const handleDeleteMemoryFact = async (key: string) => {
    if (!window.warpApi?.deleteMemoryFact) return;
    try {
      await window.warpApi.deleteMemoryFact(key);
      const mem = await window.warpApi.getMemory();
      if (mem) setProjectMemory(mem);
    } catch (err) {
      console.error('[Memory] Error deleting fact:', err);
    }
  };

  // Text pushed into the dock's input (file explorer paths, skill templates)
  // for the user to finish and run themselves - never executed directly.
  const [dockInsert, setDockInsert] = useState<{ text: string; nonce: number } | null>(null);
  const insertIntoDock = (text: string) => setDockInsert({ text, nonce: Date.now() });

  // Ctrl+Shift+Enter in the dock / re-opening a past conversation: start Claude
  // in the active shell with the text as its first prompt (`claude "<prompt>"`).
  const handleAskAgent = async (
    prompt: string,
    agent: SessionType = 'claude',
    target: TerminalSession | null = activeSession
  ) => {
    const text = prompt.trim();
    if (!text || !target || target.type !== 'shell') return;
    const sessionId = target.id;
    if (sessionUi[sessionId]?.busy) {
      // A program already owns the terminal (e.g. Claude is open): type into it.
      window.warpApi.writeTerminal(sessionId, text + '\r');
      return;
    }
    let shell = 'powershell';
    try {
      shell = (await window.warpApi?.getConfig?.())?.defaultShell || shell;
    } catch {}
    const quoted =
      shell === 'cmd'
        ? `"${text.replace(/"/g, '""')}"`
        : shell === 'powershell'
          ? `'${text.replace(/'/g, "''")}'`
          : `'${text.replace(/'/g, "'\\''")}'`;
    const command = await buildAgentCommand(agent);
    dispatchToShell(sessionId, `${command} ${quoted}`);

    if (window.warpApi?.saveProjectConversation) {
      const conv: PastProjectConversation = {
        id: `conv-${Date.now()}`,
        title: text.length > 60 ? `${text.slice(0, 57)}...` : text,
        agent,
        prompt: text,
        timestamp: new Date().toISOString(),
      };
      window.warpApi
        .saveProjectConversation(conv)
        .then(() => window.warpApi.getProjectConversations())
        .then((convs: PastProjectConversation[]) => convs && setPastConversations(convs))
        .catch(() => {});
    }
  };

  // Registry of shell-pane "command submitted" handlers, one per XtermPane
  // currently mounted for a shell session, keyed by session id. Lets
  // handleSendInputToActive tell the right pane to inject a block header when
  // a command comes in through BottomCommandDock (which writes straight to
  // the PTY over IPC and never fires that pane's local term.onData).
  const shellCommandHandlers = useRef<Record<string, (command: string) => void>>({});
  const registerShellCommandHandler = useCallback(
    (sessionId: string, handler: ((command: string) => void) | null) => {
      if (handler) {
        shellCommandHandlers.current[sessionId] = handler;
        const pending = pendingShellCommands.current[sessionId];
        if (pending) {
          delete pendingShellCommands.current[sessionId];
          handler(pending);
        }
      } else delete shellCommandHandlers.current[sessionId];
    },
    []
  );

  // Per-shell-session UI state reported by XtermPane: whether a command is
  // currently running (dock hides so the program's own UI owns the terminal)
  // and the shell's current directory.
  const [sessionUi, setSessionUi] = useState<Record<string, { busy: boolean; cwd: string; agent?: boolean }>>({});
  // The project folder follows the active terminal: `cd` somewhere and new
  // terminals, agents, Changes and the branch all use that folder.
  const activePaneCwd = activeSession ? sessionUi[activeSession.id]?.cwd : undefined;
  useEffect(() => {
    if (chatModeOpen || !activePaneCwd || activePaneCwd === cwdRef.current || !canChangeWorkspace()) return;
    cwdRef.current = activePaneCwd;
    setCwd(activePaneCwd);
    void window.warpApi?.setProjectFolder?.(activePaneCwd).catch(() => {});
    void refreshGitBranch();
    void refreshGitStatus();
  }, [activePaneCwd, chatModeOpen]);

  const handleSessionState = useCallback(
    (sessionId: string, state: { busy: boolean; cwd: string; agent?: boolean }) => {
      setSessionUi((prev) => {
        const cur = prev[sessionId];
        if (cur && cur.busy === state.busy && cur.cwd === state.cwd && cur.agent === state.agent) return prev;
        return { ...prev, [sessionId]: state };
      });
    },
    []
  );
  // Send dock input to one pane's terminal.
  const sendInputTo = (session: TerminalSession | null, text: string) => {
    const trimmed = text.trim();
    if (!trimmed || !session) return;

    if (session.type === 'shell') recordWork(session.id, trimmed);

    if (window.warpApi) {
      // Shell sessions are chat-style: the pane runs the command in its own
      // shell session. Agent sessions still take raw PTY input.
      if (session.type === 'shell') {
        shellCommandHandlers.current[session.id]?.(trimmed);
      } else {
        window.warpApi.writeTerminal(session.id, text);
      }
    }
  };
  const handleSendInputToActive = (text: string) => sendInputTo(activeSession, text);

  // Every pane gets its own dock, wired to that pane's terminal. It is removed
  // while an agent CLI owns the pane (the agent draws its own input) and held at
  // the same height while an ordinary command runs.
  const renderDock = (session: TerminalSession) => {
    const ui = sessionUi[session.id];
    if (session.type !== 'shell' || (ui?.busy && ui?.agent)) return null;
    return (
      <DockSlot showDock={!ui?.busy} placeholder={t.app.commandRunning}>
        <BottomCommandDock
          activeSession={session}
          onSendInput={(text) => sendInputTo(session, text)}
          primaryModel={primaryModel}
          onSelectModel={setPrimaryModel}
          gitBranch={gitBranch}
          onBranchSwitched={() => {
            void refreshGitBranch();
            void refreshGitDiff();
          }}
          onOpenPullRequest={() => setPrOpen(true)}
          cwd={ui?.cwd || cwd}
          onContinueWorking={() => sendInputTo(session, '\r')}
          onCommitAndPush={() => setReviewOpen(true)}
          onExplainActive={() => handlePipeErrorToAgent('claude', 'Please diagnose recent terminal command output.')}
          onFixActive={() => handlePipeErrorToAgent('claude', 'Auto-fix detected error in terminal.')}
          onAskClaude={(prompt) => {
            setChatInitialPrompt(prompt);
            setChatModeOpen(true);
          }}
          onAskAgent={(prompt) => void handleAskAgent(prompt, 'claude', session)}
          insertRequest={session.id === activeSession?.id ? dockInsert : null}
          changes={dockChanges}
        />
      </DockSlot>
    );
  };

  const handleGuideAction = (action: GuideAction) => {
    switch (action) {
      case 'focusDock':
        insertIntoDock('');
        break;
      case 'launchClaude':
        handleLaunchAgent('claude');
        break;
      case 'openSkills':
        setSkillsModalOpen(true);
        break;
      case 'openChanges':
        refreshGitDiff();
        setReviewOpen(true);
        break;
      case 'openSquad':
        setSquadModalOpen(true);
        break;
      case 'openMesh':
        setMeshModalOpen(true);
        break;
      case 'openReport':
        void handleOpenExportModal();
        break;
      case 'openPalette':
        setPaletteOpen(true);
        break;
      case 'openSettings':
        setSettingsModalOpen(true);
        break;
    }
  };

  // Command Palette: catalog of every action a power user might reach for
  const paletteActions: CommandPaletteAction[] = useMemo(
    () => [
      { id: 'agents', label: t.agents.pageHint, group: t.app.groups.help, keywords: 'agents ajanlar duo swarm orchestrator orchestra memory hafıza runs', run: () => openAgents() },
      { id: 'team', label: t.squad.collab.open, group: t.app.groups.help, keywords: 'team takım session oturum invite davet', run: () => openTeam() },
      { id: 'guide', label: t.app.actions.guide, group: t.app.groups.help, shortcut: 'F1', keywords: 'help yardım rehber guide nasıl', run: () => setGuideOpen(true) },
      {
        id: 'whats-new',
        label: lang === 'tr' ? 'Yenilikler (sürüm notları)' : "What's new (release notes)",
        group: t.app.groups.help,
        keywords: 'whats new release notes changelog yenilikler sürüm notları güncelleme',
        run: () => setWhatsNewOpen(true),
      },
      { id: 'new-tab', label: t.app.actions.newTab, group: t.app.groups.tabs, shortcut: 'Ctrl+Shift+T', run: handleAddTab },
      {
        id: 'next-tab',
        label: t.app.actions.nextTab,
        group: t.app.groups.tabs,
        shortcut: 'Ctrl+Tab',
        run: () => cycleTab(1),
      },
      {
        id: 'prev-tab',
        label: t.app.actions.prevTab,
        group: t.app.groups.tabs,
        shortcut: 'Ctrl+Shift+Tab',
        run: () => cycleTab(-1),
      },
      {
        id: 'launch-shell',
        label: t.app.actions.launchShell,
        group: t.app.groups.launch,
        keywords: 'terminal bash powershell',
        run: () => handleLaunchAgent('shell'),
      },
      {
        id: 'launch-claude',
        label: t.app.actions.launchClaude,
        group: t.app.groups.launch,
        keywords: 'anthropic ai',
        run: () => handleLaunchAgent('claude'),
      },
      {
        id: 'launch-agy',
        label: t.app.actions.launchAgy,
        group: t.app.groups.launch,
        keywords: 'antigravity google',
        run: () => handleLaunchAgent('agy'),
      },
      {
        id: 'launch-codex',
        label: t.app.actions.launchCodex,
        group: t.app.groups.launch,
        keywords: 'openai',
        run: () => handleLaunchAgent('codex'),
      },
      {
        id: 'launch-live-squad',
        label: t.app.actions.liveSquad,
        group: t.app.groups.autonomous,
        shortcut: 'Ctrl+Shift+S',
        keywords: 'squad team pair claude agy split live',
        run: () => setSquadModalOpen(true),
      },
      {
        id: 'split-h',
        label: t.app.actions.splitH,
        group: t.app.groups.panes,
        shortcut: 'Ctrl+Shift+D',
        run: () => handleSplitSession(activeSession?.id ?? '', 'h'),
      },
      {
        id: 'split-v',
        label: t.app.actions.splitV,
        group: t.app.groups.panes,
        shortcut: 'Ctrl+Shift+E',
        run: () => handleSplitSession(activeSession?.id ?? '', 'v'),
      },
      {
        id: 'close-pane',
        label: t.app.actions.closePane,
        group: t.app.groups.panes,
        shortcut: 'Ctrl+Shift+W',
        run: () => activeSession && handleCloseSession(activeSession.id),
      },
      {
        id: 'open-skills',
        label: t.app.actions.openSkills,
        group: t.app.groups.skills,
        shortcut: 'Ctrl+Shift+K',
        keywords: 'skills memory workflows snippets templates docker git prompt',
        run: () => setSkillsModalOpen(true),
      },
      {
        id: 'open-history',
        label: t.history.open,
        group: t.app.groups.skills,
        shortcut: 'Ctrl+Shift+H',
        keywords: 'history runs past duo loop swarm orchestrator replay log',
        run: () => setHistoryOpen(true),
      },
      {
        id: 'open-sandbox',
        label: t.app.actions.openSandbox,
        group: t.app.groups.git,
        shortcut: 'Ctrl+Shift+U',
        keywords: 'sandbox worktree branch merge isolate test',
        run: () => setSandboxDrawerOpen(true),
      },
      {
        id: 'toggle-sidebar',
        label: t.app.actions.toggleSidebar,
        group: t.app.groups.view,
        shortcut: 'Ctrl+Shift+B',
        run: () => setSidebarOpen((v) => !v),
      },
      {
        id: 'toggle-diff',
        label: t.app.actions.toggleDiff,
        group: t.app.groups.git,
        shortcut: 'Ctrl+Shift+G',
        keywords: 'diff review',
        run: () => {
          refreshGitDiff();
          setDiffOpen((v) => !v);
        },
      },
      {
        id: 'git-rollback',
        label: t.app.actions.gitRollback,
        group: t.app.groups.git,
        keywords: 'revert discard clean',
        run: handleRevertGit,
      },
      {
        id: 'refresh-doctor',
        label: t.app.actions.refreshDoctor,
        group: t.app.groups.system,
        keywords: 'tools status',
        run: refreshDoctor,
      },
      {
        id: 'open-settings',
        label: t.app.actions.openSettings,
        group: t.app.groups.settings,
        shortcut: 'Ctrl+,',
        keywords: 'settings preferences config dangerously-skip-permissions models shell font theme permissions',
        run: () => setSettingsModalOpen(true),
      },
      {
        id: 'install-agents',
        label: t.agentSetup.open,
        group: t.app.groups.ai,
        keywords: 'install setup claude codex opencode antigravity agy cursor agent cli download',
        run: () => setAgentSetupOpen(true),
      },
      {
        id: 'export-report',
        label: t.app.actions.exportReport,
        group: t.app.groups.export,
        shortcut: 'Ctrl+Shift+X',
        keywords: 'export report markdown html timeline audit json summary',
        run: handleOpenExportModal,
      },
      {
        id: 'open-token-hud',
        label: t.app.actions.tokenHud,
        group: t.app.groups.ai,
        shortcut: 'Ctrl+Shift+O',
        keywords: 'token context optimizer memory quota subscription savings cost',
        run: () => setHudOpen(true),
      },
      {
        id: 'open-pr',
        label: t.pr.open,
        group: t.app.groups.git,
        keywords: 'pull request pr github review merge branch ai description',
        run: () => setPrOpen(true),
      },
      {
        id: 'open-mesh',
        label: t.app.actions.openMesh,
        group: t.app.groups.autonomous,
        keywords: 'agent swarm mesh tests builder auditor autonomous',
        run: () => setMeshModalOpen(true),
      },
      {
        id: 'open-orchestra',
        label: t.app.actions.openOrchestra,
        group: t.app.groups.autonomous,
        keywords: 'orchestrator orchestra parallel tasks planner workers',
        run: () => setOrchestraOpen(true),
      },
      // Every open terminal tab, to jump to it by name.
      ...tabs.map((tab) => ({
        id: `goto-${tab.id}`,
        label: t.app.actions.goToTerminal(tab.title || t.sidebar.untitled),
        group: t.app.groups.tabs,
        keywords: `terminal tab switch ${tab.sessions.map((s) => s.title).join(' ')}`,
        run: () => setActiveTabId(tab.id),
      })),
      // Each settings section, opened directly.
      ...(
        [
          ['profile', lang === 'tr' ? 'Profil' : 'Profile'],
          ['general', t.settings.tabGeneral],
          ['agents', t.settings.tabPermissions],
          ['terminal', t.settings.tabTerminal],
          ['safety', t.settings.tabSafety],
          ['keyboard', t.settings.tabKeyboard],
          ...(cwd ? [['project', t.settings.tabProject]] : []),
        ] as [SettingsSection, string][]
      ).map(([section, name]) => ({
        id: `settings-${section}`,
        label: t.app.actions.settingsSection(name),
        group: t.app.groups.settings,
        keywords: 'settings preferences',
        run: () => {
          setSettingsSection({ section, at: Date.now() });
          setSettingsModalOpen(true);
        },
      })),
    ],
    [activeSession, tabs, activeTabId, cwd, handleOpenExportModal, t]
  );

  // The palette shows each action's shortcut as currently set.
  const PALETTE_SHORTCUTS: Record<string, ShortcutId> = {
    guide: 'guide',
    'new-tab': 'newTab',
    'close-pane': 'closePane',
    'split-h': 'splitH',
    'split-v': 'splitV',
    'toggle-sidebar': 'toggleSidebar',
    'toggle-diff': 'changes',
    'open-skills': 'skills',
    'open-sandbox': 'sandbox',
    'launch-live-squad': 'duoLoop',
    'open-history': 'history',
    'export-report': 'exportReport',
    'open-token-hud': 'tokenHud',
    'open-settings': 'settings',
  };
  const paletteKeymap = useShortcuts();
  const paletteWithKeys = useMemo(
    () =>
      paletteActions.map((a) => {
        const id = PALETTE_SHORTCUTS[a.id];
        return id ? { ...a, shortcut: displayCombo(paletteKeymap[id]) } : a;
      }),
    [paletteActions, paletteKeymap]
  );

  // Global keyboard shortcuts. The defaults use Ctrl/Cmd+Shift+<key> (VSCode/Warp
  // convention) so they never collide with shell/readline bindings like
  // Ctrl+W (delete word), Ctrl+K (kill line), or Ctrl+D (EOF) inside a pane;
  // Settings > Keyboard can change them.
  const keymap = useShortcuts();
  const keymapRef = useRef(keymap);
  keymapRef.current = keymap;
  const shortcutActions: Record<ShortcutId, () => void> = {
    palette: () => setPaletteOpen((v) => !v),
    newTab: () => newTerminal(),
    closePane: () => activeSession && handleCloseSession(activeSession.id),
    splitH: () => handleSplitSession(activeSession?.id ?? '', 'h'),
    splitV: () => handleSplitSession(activeSession?.id ?? '', 'v'),
    toggleSidebar: () => setSidebarOpen((v) => !v),
    changes: () => {
      refreshGitDiff();
      setReviewOpen((v) => !v);
    },
    skills: () => setSkillsModalOpen((v) => !v),
    sandbox: () => setSandboxDrawerOpen((v) => !v),
    duoLoop: () => setSquadModalOpen((v) => !v),
    history: () => setHistoryOpen((v) => !v),
    exportReport: () => handleOpenExportModal(),
    tokenHud: () => setHudOpen((v) => !v),
    // The settings page closes itself, so unsaved changes aren't lost.
    settings: () => setSettingsModalOpen(true),
    guide: () => setGuideOpen((v) => !v),
  };
  const shortcutActionsRef = useRef(shortcutActions);
  shortcutActionsRef.current = shortcutActions;

  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      const mod = e.ctrlKey || e.metaKey;
      const key = e.key.toLowerCase();

      // Ctrl/Cmd+K also opens the palette, except inside a terminal, where
      // Ctrl+K is the shell's "kill line" (Cmd+K on macOS is always safe).
      if (mod && key === 'k' && !e.shiftKey && !e.altKey) {
        const inTerminal = (document.activeElement as HTMLElement | null)?.closest?.('.xterm');
        if (e.metaKey || !inTerminal) {
          e.preventDefault();
          setPaletteOpen((v) => !v);
          return;
        }
      }

      if (mod && key === 'tab') {
        e.preventDefault();
        cycleTab(e.shiftKey ? -1 : 1);
        return;
      }

      // Recording a new shortcut in Settings: the keys are for the recorder.
      if ((document.activeElement as HTMLElement | null)?.closest?.('[data-shortcut-recorder]')) return;

      const combo = comboFromEvent(e);
      const id = combo && shortcutFor(keymapRef.current, combo);
      if (id) {
        e.preventDefault();
        shortcutActionsRef.current[id]();
      }
    };

    window.addEventListener('keydown', handler, true);
    return () => window.removeEventListener('keydown', handler, true);
  }, [activeSession, activeTabId, cycleTab]);

  /** The folder a terminal is in now. */
  const terminalCwd = (tab: WorkspaceTab): string => {
    const session = tab.sessions.find((s) => s.id === tab.activeSessionId) ?? tab.sessions[0];
    return (session && sessionUi[session.id]?.cwd) || session?.cwd || cwd;
  };
  const showTerminalBeside = useCallback((open: boolean) => {
    setTerminalBeside(open);
    writeLocal(TERMINAL_BESIDE_KEY, open ? '1' : '0');
  }, []);
  const setChatOpen = useCallback((open: boolean) => {
    setChatModeOpen(open);
    void window.warpApi?.updateConfig?.({ workspaceMode: open ? 'chat' : 'cli' }).catch(() => {});
  }, []);
  /**
   * Brings the chat or the terminal into view. The terminal asked for while the chat is
   * open opens beside it instead of taking its place.
   */
  const handleSetWorkspaceMode = useCallback((mode: 'cli' | 'chat') => {
    setAgentsOpen(false);
    if (mode === 'chat') setChatOpen(true);
    else if (chatModeOpenRef.current) showTerminalBeside(true);
  }, [setChatOpen, showTerminalBeside]);
  /** The terminal's chat button: the chat opens beside the terminal, or closes and leaves the terminal whole. */
  const toggleChatBeside = () => {
    setAgentsOpen(false);
    if (chatModeOpen) setChatOpen(false);
    else {
      showTerminalBeside(true);
      setChatOpen(true);
    }
  };

  // The shared session lives in the AI chat.
  const openTeam = () => {
    setTeamOpen(true);
    handleSetWorkspaceMode('chat');
  };
  useEffect(() => {
    if (collab.sessionId) handleSetWorkspaceMode('chat');
  }, [collab.sessionId, handleSetWorkspaceMode]);

  const handleWorkspaceChange = useCallback(
    (newCwd: string) => {
      if (!newCwd || newCwd === cwdRef.current || !canChangeWorkspace()) return;
      setCwd(newCwd);
      cwdRef.current = newCwd;
      void window.warpApi?.setProjectFolder?.(newCwd).catch(() => {});
      void refreshProjectData(newCwd);
      void refreshGitDiff();
      void refreshGitBranch();
    },
    [refreshProjectData]
  );

  // Follows the shared session's folder, and reopens the session after a restart.
  useEffect(() => {
    const api = window.warpApi;
    if (!api?.onWorkSessionChanged) return;
    const forgetWorkSession = () => {
      localStorage.removeItem(WORK_SESSION_KEY);
      localStorage.removeItem(WORK_SESSION_REPO_KEY);
    };
    const off = api.onWorkSessionChanged(({ session, cwd: dir }: { session: { sessionId: string; repoRoot: string } | null; cwd: string }) => {
      workSessionOpen.current = !!session;
      if (session) {
        localStorage.setItem(WORK_SESSION_KEY, session.sessionId);
        localStorage.setItem(WORK_SESSION_REPO_KEY, session.repoRoot);
        localStorage.setItem(teamSessionFolderKey(session.sessionId), session.repoRoot);
      } else {
        forgetWorkSession();
      }
      cwdRef.current = dir;
      setCwd(dir);
      void refreshProjectData(dir);
      void refreshGitDiff();
      void refreshGitBranch();
    });
    const saved = localStorage.getItem(WORK_SESSION_KEY);
    if (saved) {
      const savedRepo = localStorage.getItem(WORK_SESSION_REPO_KEY);
      void api.openWorkSession?.({ sessionId: saved, cwd: savedRepo || undefined }).then((res: { error?: string }) => {
        if (!res?.error) return;
        // Gone from the server for good: don't try again at every start.
        if (/no such session|only the session host/.test(res.error)) forgetWorkSession();
        toast.error(res.error);
      });
    }
    const offJoined = api.onJoinedSessionChanged?.((session: { sessionId: string } | null) => {
      if (session) localStorage.setItem(JOINED_SESSION_KEY, session.sessionId);
      else localStorage.removeItem(JOINED_SESSION_KEY);
    });
    const joined = localStorage.getItem(JOINED_SESSION_KEY);
    if (joined && !saved) {
      void api.joinSharedSession?.(joined).then((res: { error?: string }) => {
        if (res?.error && /no such session/.test(res.error)) localStorage.removeItem(JOINED_SESSION_KEY);
      });
    }
    return () => {
      off();
      offJoined?.();
    };
  }, []);

  useEffect(() => {
    window.warpApi
      ?.getConfig?.()
      .then((cfg: any) => {
        if (cfg?.workspaceMode === 'chat') setChatModeOpen(true);
        setSubchatProfiles(cfg?.subchatProfiles ?? []);
      })
      .catch(() => {});
  }, []);

  const splitView = chatModeOpen && terminalBeside && !isViewer;
  const attachTerminal = (tabId: string, chatId: string) =>
    setTabs((prev) => prev.map((tab) => (tab.id === tabId && !tab.chatId ? { ...tab, chatId } : tab)));
  // Work done in a free terminal beside a chat makes that terminal part of the chat.
  const openChatId = useRef<(() => string) | null>(null);
  const workSeen = useRef<{ tab?: string; log?: WorkEntry[] }>({});
  useEffect(() => {
    const seen = workSeen.current;
    workSeen.current = { tab: currentTab?.id, log: currentTab?.workLog };
    if (!splitView || !currentTab || currentTab.chatId || seen.tab !== currentTab.id || seen.log === currentTab.workLog) return;
    if (openChatId.current) attachTerminal(currentTab.id, openChatId.current());
  }, [splitView, currentTab]);
  /** One more terminal; beside the chat while one is open, as that chat's. Without a folder it starts in the project. */
  const newTerminal = (dir?: string) => {
    createShellTab('', undefined, undefined, dir, !dir || dir === cwd ? openChatId.current?.() : undefined);
    if (chatModeOpen) showTerminalBeside(true);
  };
  /** The same in a worktree of its own, so its work stays off the project's branch until it is merged. */
  const newWorktreeTerminal = async () => {
    try {
      const made = await createWorktree(activeProjectCwd, 'terminal', lang === 'tr');
      createShellTab('', undefined, undefined, made.folder, openChatId.current?.());
      if (chatModeOpen) showTerminalBeside(true);
      void refreshSandboxes();
    } catch (err) {
      toast.error(`${lang === 'tr' ? 'Worktree oluşturulamadı' : 'Could not create the worktree'}: ${ipcErrorText(err)}`);
    }
  };
  /** Folders of the chats an agent is working in now; kept by the chat view. */
  const runningFolders = useRef<string[]>([]);
  /** Moves the chats of a worktree that is gone back to the project; set by the chat view. */
  const leaveWorktree = useRef<((path: string) => void) | null>(null);
  const handleWorktreeRemoved = (path: string) => {
    leaveWorktree.current?.(path);
    if (chatCwd && isInside(chatCwd, path)) setChatFolder(projectOf(path));
    if (cwdRef.current && isInside(cwdRef.current, path)) handleWorkspaceChange(projectOf(path));
  };
  const viewSwitch = isViewer ? undefined : (
    <ViewSwitch
      chat={chatModeOpen}
      terminal={!chatModeOpen || splitView}
      onChat={() => {
        setAgentsOpen(false);
        showTerminalBeside(false);
        setChatOpen(true);
      }}
      onTerminal={() => {
        setAgentsOpen(false);
        setChatOpen(false);
      }}
    />
  );
  const terminalBusy = (tab: WorkspaceTab) => tab.sessions.some((s) => sessionUi[s.id]?.busy);
  const splitRef = useRef<HTMLDivElement>(null);
  /**
   * Dragging the gap between the chat and the terminal moves it. While dragging only the
   * --chat-share variable changes, so nothing re-renders; the share is kept on release.
   */
  const startSplitDrag = (e: React.PointerEvent<HTMLDivElement>) => {
    const box = splitRef.current?.getBoundingClientRect();
    if (!box || e.button !== 0) return;
    e.preventDefault();
    const handle = e.currentTarget;
    handle.setPointerCapture(e.pointerId);
    document.body.classList.add('split-dragging');
    let share = chatShare;
    let frame = 0;
    const move = (ev: PointerEvent) => {
      share = Math.min(MAX_CHAT_SHARE, Math.max(MIN_CHAT_SHARE, (ev.clientX - box.left) / box.width));
      if (frame) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        splitRef.current?.style.setProperty('--chat-share', String(share));
      });
    };
    const end = () => {
      cancelAnimationFrame(frame);
      handle.removeEventListener('pointermove', move);
      handle.removeEventListener('pointerup', end);
      handle.removeEventListener('pointercancel', end);
      document.body.classList.remove('split-dragging');
      splitRef.current?.style.setProperty('--chat-share', String(share));
      setChatShare(share);
      writeLocal(CHAT_SHARE_KEY, String(share));
    };
    handle.addEventListener('pointermove', move);
    handle.addEventListener('pointerup', end);
    handle.addEventListener('pointercancel', end);
  };
  /** Double-clicking the gap puts the chat and the terminal back at their usual widths. */
  const resetSplit = () => {
    splitRef.current?.style.setProperty('--chat-share', '0.55');
    setChatShare(0.55);
    writeLocal(CHAT_SHARE_KEY, '0.55');
  };
  const openAgents = () => {
    setChatModeOpen(false);
    setAgentsOpen(true);
  };
  const openProfileSettings = () => {
    setSettingsSection({ section: 'profile', at: Date.now() });
    setSettingsModalOpen(true);
  };
  // A new or switched terminal (a Duo Loop's panes, the sidebar) brings the terminal back in front.
  useEffect(() => setAgentsOpen(false), [activeTabId]);

  /** Opens a flow's dialog, carrying over the goal typed on the Agents page. */
  const handleStartFlow = (kind: RunKind, goal: string) => {
    setRerun(goal ? { kind, goal, settings: {}, at: Date.now() } : null);
    if (kind === 'swarm') setMeshModalOpen(true);
    else if (kind === 'orchestra') setOrchestraOpen(true);
    else setSquadModalOpen(true);
  };
  const chromeLead = <ChromeLead sidebarOpen={sidebarOpen} onToggleSidebar={() => setSidebarOpen((v) => !v)} />;
  const approvals = useApprovals();
  const bots = useBots();
  // Which bot's conversation is open in the AI chat, if any.
  const [botOpenId, setBotOpenId] = useState<string | null>(null);
  const openBotView = bots.bots.find((entry) => entry.id === botOpenId);
  // Bots live in the AI chat: opening one from the terminal switches over.
  const openBot = (id = bots.bots[0]?.id) => { if (!id) return; handleSetWorkspaceMode('chat'); setBotOpenId(id); };
  // Whether the user has made their first bot or waved the setup card away; an install with a used or renamed bot counts as made.
  const [botSetup, setBotSetup] = useState(() => { try { return localStorage.getItem('vulgr.bot.setup'); } catch { return null; } });
  const [botCreating, setBotCreating] = useState(false);
  const firstBot = bots.bots.length === 1 && untouchedBot(bots.bots[0]) ? bots.bots[0] : undefined;
  const botStage: 'new' | 'created' | 'skipped' = botSetup === 'created' || (botSetup !== 'skipped' && !firstBot) ? 'created'
    : botSetup === 'skipped' ? 'skipped' : 'new';
  const markBotSetup = (stage: 'created' | 'skipped') => {
    try { localStorage.setItem('vulgr.bot.setup', stage); } catch { /* private mode: the card comes back next launch */ }
    setBotSetup(stage);
  };
  // Deleting the last bot leaves a fresh one, and the setup card comes back for it.
  const deleteBot = async (id: string) => {
    const last = bots.bots.length === 1;
    await window.warpApi.deleteBot(id);
    if (botOpenId === id) setBotOpenId(null);
    if (last) {
      try { localStorage.removeItem('vulgr.bot.setup'); } catch { /* private mode */ }
      setBotSetup(null);
    }
  };
  // Straight to what waits on the user when something does; otherwise the section last open.
  const openBotsHub = () => { if (approvals.length) setHubSection('inbox'); setBotsHubOpen(true); };
  const botNav = {
    bots: bots.bots.map((entry) => ({ id: entry.id, profile: entry.profile, badge: botWaiting(entry), active: botRunning(entry) > 0 })),
    onOpen: (id: string) => openBot(id),
    waiting: approvals.length, onOpenHub: openBotsHub,
    stage: botStage, onCreate: () => setBotCreating(true), onSkip: () => markBotSetup('skipped'),
    onDelete: deleteBot,
  };
  // Back and forward go through the chats, the bots and the terminals, in the order they were on screen.
  const [shownChatId, setShownChatId] = useState<string | null>(null);
  const showChat = useRef<((id: string | null) => boolean) | null>(null);
  const place = !chatModeOpen ? 'terminals' : openBotView ? `bot:${openBotView.id}` : shownChatId ? `chat:${shownChatId}` : 'new';
  const trail = useTrail(place, (to) => {
    const [kind, ...rest] = to.split(':');
    const id = rest.join(':');
    if (kind === 'bot' && !bots.bots.some((entry) => entry.id === id)) return false;
    // The chat behind a bot or the terminals is still the one it was.
    if ((kind === 'chat' || kind === 'new') && (id || null) !== shownChatId && !showChat.current?.(id || null)) return false;
    setAgentsOpen(false);
    setBotOpenId(kind === 'bot' ? id : null);
    setChatOpen(kind !== 'terminals');
    return true;
  });
  const moreItems: RowMenuItem[] = [
    ...(activeProjectCwd ? [{ icon: <GitFork size={13} />, label: lang === 'tr' ? 'Worktree’ler' : 'Worktrees', hint: t.workspace.sandboxesHint, run: openWorktrees, mark: hasUnreadSandbox }] : []),
    { icon: <Workflow size={13} />, label: lang === 'tr' ? 'Depo' : 'Repository', hint: lang === 'tr' ? 'CI · Issue · PR · Linear' : 'CI · Issues · PRs · Linear', run: () => setRepositoryOpen(true) },
    ...(activeProjectCwd ? [{ icon: <Package size={13} />, label: lang === 'tr' ? 'Paketler' : 'Packages', hint: lang === 'tr' ? 'Proje paketlerini yönet' : 'Manage project packages', run: () => setPackageManagerOpen(true) }] : []),
  ];
  const chromeToolsProps = {
    onOpenPalette: () => setPaletteOpen(true),
    onOpenSkills: () => setSkillsModalOpen(true),
    onOpenPackages: activeProjectCwd ? () => setPackageManagerOpen(true) : undefined,
    onOpenRepository: () => setRepositoryOpen(true),
    onOpenBots: openBotsHub,
    onOpenBot: () => openBot(),
    onOpenWorktrees: activeProjectCwd ? openWorktrees : undefined,
    hasUnreadSandbox,
    onOpenReport: handleOpenExportModal,
    onOpenGuide: () => setGuideOpen(true),
    onOpenWhatsNew: () => setWhatsNewOpen(true),
    whatsNewUnseen,
  };

  // A release note's button takes you to the feature it describes.
  const handleWhatsNewAction = (to: WhatsNewAction) => {
    closeWhatsNew();
    if (to === 'profile') openProfileSettings();
    else if (to === 'themes' || to === 'backdrop') {
      setSettingsSection({ section: 'themes', at: Date.now() });
      setSettingsModalOpen(true);
    } else if (to === 'chat') handleSetWorkspaceMode('chat');
    else if (to === 'terminal') handleSetWorkspaceMode('cli');
    else if (to === 'files') {
      handleSetWorkspaceMode('cli');
      setFilesOpen(true);
    }
  };

  return (
    <div className="flex flex-col h-screen w-screen ambient-background overflow-hidden select-none font-sans text-zinc-200">
      {/*
        The strip above the floating panel moves the window, as a title bar would. It comes first
        in the DOM: Electron applies drag regions in order, so the controls over it stay clickable.
      */}
      <div className="fixed inset-x-0 top-0 h-2 z-10" style={DRAG} aria-hidden />
      {/* The window: the sidebar on the dark shell, and the workspace as a panel floating beside it */}
      <div ref={splitRef} className="flex-1 w-full min-h-0 relative flex bg-shell" style={{ '--chat-share': chatShare } as React.CSSProperties}>
        {/* Kept mounted so it can slide closed; the wrapper's width animates and clips it. */}
        <div
          className="relative flex-shrink-0 overflow-hidden transition-[width] duration-300 ease-[cubic-bezier(0.32,0.72,0,1)] motion-reduce:transition-none"
          style={{ width: sidebarOpen && !splitView ? sidebarWidth : 0 }}
          inert={!sidebarOpen || splitView}
          aria-hidden={!sidebarOpen || splitView}
        >
          <div
            className={`h-full transition-[transform,opacity] duration-300 ease-[cubic-bezier(0.32,0.72,0,1)] motion-reduce:transition-none ${
              sidebarOpen ? 'translate-x-0 opacity-100' : '-translate-x-6 opacity-0'
            }`}
            style={{ width: sidebarWidth }}
          >
          <div data-backdrop="sidebar" className="h-full flex flex-col">
          <SidebarChromeRow onClose={() => setSidebarOpen(false)} trail={trail} viewSwitch={viewSwitch} />
          <div className="flex-1 min-h-0">
          <Sidebar
            gitBranch={gitBranch}
            cwd={cwd}
            moreItems={moreItems}
            tabs={tabs}
            activeTabId={agentsOpen ? null : activeTabId}
            onSelectTab={(id) => {
              setAgentsOpen(false);
              setActiveTabId(id);
            }}
            onSelectPane={(tabId, sessionId) => {
              setAgentsOpen(false);
              handleSelectPane(tabId, sessionId);
            }}
            onCloseTab={handleCloseTab}
            onRenameTab={handleRenameTab}
            onNewTerminal={handleNewTerminal}
            groups={groups}
            onCreateGroup={handleCreateGroup}
            onRenameGroup={handleRenameGroup}
            onSelectGroupFolder={handleSelectGroupFolder}
            onDeleteGroup={handleDeleteGroup}
            onMoveTab={handleMoveTab}
            onOpenProfile={openProfileSettings}
            onOpenSettings={() => setSettingsModalOpen(true)}
            pastConversations={pastConversations}
            onSelectConversation={(conv) => {
              if (conv.prompt) void handleAskAgent(conv.prompt, conv.agent || 'claude');
            }}
            botNav={botNav}
          />
          </div>
          </div>
          </div>
        </div>

        {/* Beside the chat, the terminal floats as a rounded panel in the part of the window right of the chat. */}
        <div
          className={`relative flex-1 min-w-0 min-h-0 flex ${splitView ? 'p-2' : sidebarOpen ? 'p-2 pl-0' : ''}`}
          style={splitView ? { paddingLeft: 'calc(var(--chat-share) * 100% + 8px)' } : undefined}
        >
        <div className="app-panel" data-flush={splitView ? false : !sidebarOpen}>
          {/* Settings open as a page over the terminals, which stay mounted underneath. */}
          {settingsViewLoaded && (
            <Suspense fallback={null}>
              <SettingsView
                isOpen={settingsModalOpen}
                onClose={() => setSettingsModalOpen(false)}
                onConfigChanged={(cfg) => {
                  if (cfg.workspaceMode) setChatModeOpen(cfg.workspaceMode === 'chat');
                  setSubchatProfiles(cfg.subchatProfiles ?? []);
                }}
                onShowWelcome={() => {
                  setSettingsModalOpen(false);
                  setOnboardingOpen(true);
                }}
                onOpenAgents={() => setAgentSetupOpen(true)}
                cwd={activeProjectCwd || undefined}
                requestedSection={settingsSection}
              />
            </Suspense>
          )}

          {/* The Agents page, over the terminals */}
          {agentsOpen && (
            <AgentsView
              cwd={cwd || undefined}
              leading={sidebarOpen ? undefined : chromeLead}
              trailing={<ChromeTools {...chromeToolsProps} />}
              onStartFlow={handleStartFlow}
              onOpenTeam={openTeam}
              onOpenHistory={() => setHistoryOpen(true)}
              onRerun={(run) => {
                setRerun({ kind: run.kind, goal: run.goal, settings: run.settings ?? {}, at: Date.now() });
                if (run.kind === 'swarm') setMeshModalOpen(true);
                else if (run.kind === 'orchestra') setOrchestraOpen(true);
                else setSquadModalOpen(true);
              }}
              memory={projectMemory}
              onAddMemoryRule={handleAddMemoryRule}
              onRemoveMemoryRule={handleRemoveMemoryRule}
              onAddMemoryFact={handleAddMemoryFact}
              onDeleteMemoryFact={handleDeleteMemoryFact}
            />
          )}

          {/* Live Squad Status Banner (if active on current tab) */}
          {squad && squad.tabId === activeTabId && squad.active && (
            <SquadBar
              squad={squad}
              cwd={cwd || undefined}
              changesBefore={squadChangesBefore}
              onPauseToggle={togglePause}
              onStopSquad={stopSquad}
              onFocusPane={(sessionId) => handleSelectPane(squad.tabId, sessionId)}
              onOpenChanges={() => {
                refreshGitDiff();
                setReviewOpen(true);
              }}
            />
          )}

          {/* The window's top edge: terminal name, split controls and app tools, then the terminal canvas. */}
          <PaneToolbar
            tab={!splitView && currentTab && currentTab.sessions.length > 0 ? currentTab : undefined}
            leading={splitView ? (
              // Beside the chat the sidebar is out of sight, so the terminals are tabs here.
              <TerminalTabStrip
                tabs={tabs}
                activeTabId={currentTab?.id ?? activeTabId}
                busy={terminalBusy}
                onSelect={(id) => {
                  setAgentsOpen(false);
                  setActiveTabId(id);
                }}
                onClose={handleCloseTab}
                onNew={() => handleNewTerminal()}
                onDetachPane={handleDetachPane}
              />
            ) : sidebarOpen ? undefined : chromeLead}
            trailing={
              <>
              {!isViewer && (
                <button
                  type="button"
                  onClick={toggleChatBeside}
                  style={NO_DRAG}
                  className={`${iconBtn(chatModeOpen)} mr-1`}
                  title={chatModeOpen ? (lang === 'tr' ? 'Sohbeti kapat' : 'Close the chat') : (lang === 'tr' ? 'Sohbeti yanda aç' : 'Open the chat beside the terminal')}
                  aria-label={lang === 'tr' ? 'Sohbet' : 'Chat'}
                  aria-pressed={chatModeOpen}
                >
                  <ChatGlyph />
                </button>
              )}
              <ChromeTools
                {...chromeToolsProps}
                onSplit={(direction) => handleSplitSession(activeSession?.id ?? '', direction)}
                onToggleDiff={() => {
                  refreshGitDiff();
                  setFilesOpen(false);
                  setReviewOpen(!reviewOpen);
                }}
                diffOpen={reviewOpen}
                onToggleFiles={() => {
                  setReviewOpen(false);
                  setFilesPath(null);
                  setFilesOpen(!filesOpen);
                }}
                filesOpen={filesOpen}
                hasUncommittedDiff={gitFiles.length > 0}
              />
              </>
            }
          />
          <div className="relative flex-1 min-w-0 min-h-0 flex bg-base-app">
            {reviewOpen && (
              <ReviewView
                diff={gitDiff}
                branch={gitBranch}
                cwd={cwd || undefined}
                onClose={() => setReviewOpen(false)}
                onRefresh={() => void refreshGitDiff()}
                onRevertFile={(file) => void handleRevertFile(file)}
                onRevertAll={() => void handleRevertGit()}
                onCommitted={() => void refreshGitDiff()}
                onReviewWithAgent={() => {
                  setReviewOpen(false);
                  handleSendDiffToAgent('claude');
                }}
                onEditFile={(file) => {
                  setReviewOpen(false);
                  setFilesPath(file);
                  setFilesOpen(true);
                }}
              />
            )}
            {filesOpen && (
              <React.Suspense fallback={null}>
            <FilesView
                key={cwd}
                cwd={cwd || undefined}
                initialPath={filesPath}
                onClose={() => setFilesOpen(false)}
                onSaved={() => void refreshGitDiff()}
              />
            </React.Suspense>
            )}
            {currentTab && (
              <PaneGrid
                tab={currentTab}
                onSetActiveSession={handleSetActiveSession}
                onCloseSession={handleCloseSession}
                onPipeErrorToAgent={handlePipeErrorToAgent}
                onChangeTree={handleChangeTree}
                onDropPane={handleDropPane}
                onDropTab={handleDropTab}
                onLaunchAgent={handleLaunchAgent}
                onRegisterCommandHandler={registerShellCommandHandler}
                onSessionState={handleSessionState}
                onCommandFinished={handleCommandFinished}
                renderDock={renderDock}
              />
            )}
          </div>

        </div>
        </div>


        {/* Unified AI Chat (Solo Agent+Model or Quota-Friendly Multi-Agent Team) */}
        <ClaudeChatView
          bot={openBotView}
          botOpen={!!openBotView}
          bots={bots.bots}
          onBotDelete={deleteBot}
          onBotOpenChange={(open) => { if (!open) setBotOpenId(null); }}
          isOpen={chatModeOpen}
          onClose={() => setChatOpen(false)}
          cwd={cwd}
          chatCwd={chatCwd}
          projectChangesRevision={sandboxRevision}
          folder={chatFolder}
          onFolderChange={setChatFolder}
          gitBranch={gitBranch}
          initialPrompt={chatInitialPrompt}
          onClearInitialPrompt={() => setChatInitialPrompt('')}
          onWorkspaceChange={handleWorkspaceChange}
          chromeTools={splitView ? undefined : chromeToolsProps}
          terminalInset={splitView ? 'calc((1 - var(--chat-share)) * 100%)' : undefined}
          openChatId={openChatId}
          runningFolders={runningFolders}
          leaveWorktree={leaveWorktree}
          viewSwitch={viewSwitch}
          trail={trail}
          moreItems={moreItems}
          onChatShown={setShownChatId}
          showChat={showChat}
          onOpenWorktrees={openWorktrees}
          onWorktreeCreated={() => void refreshSandboxes()}
          besideMenu={isViewer ? undefined : (chatId) => (
            <OpenBesideMenu
              open={splitView}
              isTr={lang === 'tr'}
              onTerminal={() => {
                setReviewOpen(false);
                setFilesOpen(false);
                // The chat's own terminal; without one, the open terminal if it is free and in this folder, or a new one.
                const id = chatId();
                const own = tabs.find((tab) => tab.chatId === id);
                if (own) setActiveTabId(own.id);
                else if (currentTab && !currentTab.chatId && terminalCwd(currentTab) === cwd) {
                  attachTerminal(currentTab.id, id);
                } else createShellTab('', undefined, undefined, undefined, id);
                showTerminalBeside(true);
              }}
              onNewTerminal={() => {
                setReviewOpen(false);
                setFilesOpen(false);
                newTerminal();
              }}
              onWorktreeTerminal={gitBranch ? () => {
                setReviewOpen(false);
                setFilesOpen(false);
                void newWorktreeTerminal();
              } : undefined}
              onFiles={() => {
                setReviewOpen(false);
                setFilesPath(null);
                setFilesOpen(true);
                showTerminalBeside(true);
              }}
              onChanges={() => {
                void refreshGitDiff();
                setFilesOpen(false);
                setReviewOpen(true);
                showTerminalBeside(true);
              }}
              onAgent={(type) => {
                setReviewOpen(false);
                setFilesOpen(false);
                void handleAddTab(type, chatId()).then((started) => { if (started) showTerminalBeside(true); });
              }}
              onAgentSettings={() => setAgentSetupOpen(true)}
              onCloseSide={() => showTerminalBeside(false)}
            />
          )}
          terminals={isViewer ? undefined : {
            tabs,
            activeTabId: currentTab?.id ?? activeTabId,
            open: splitView,
            busy: terminalBusy,
            cwdOf: terminalCwd,
            onSelect: (id) => {
              setAgentsOpen(false);
              setReviewOpen(false);
              setFilesOpen(false);
              setActiveTabId(id);
              showTerminalBeside(true);
            },
            onAttach: attachTerminal,
            onClose: handleCloseTab,
            onNew: newTerminal,
          }}
          onOpenSettings={() => setSettingsModalOpen(true)}
          onOpenProfile={openProfileSettings}
          botNav={botNav}
          onBranchSwitched={() => {
            void refreshGitBranch();
            void refreshGitDiff();
          }}
          onOpenPullRequest={() => setPrOpen(true)}
          onRevertFile={(file, dir) => handleRevertFile(file, dir)}
          onRevertAll={(dir, count) => handleRevertGit(dir, count)}
          collab={collab}
          teamOpen={teamOpen}
          onTeamOpenChange={setTeamOpen}
        />
        {splitView && (
          <div
            role="separator"
            aria-orientation="vertical"
            aria-label={lang === 'tr' ? 'Sohbet ile terminal arasındaki tutamaç' : 'Handle between the chat and the terminal'}
            title={lang === 'tr' ? 'Sürükle; çift tıkla sıfırla' : 'Drag; double-click to reset'}
            onPointerDown={startSplitDrag}
            onDoubleClick={resetSplit}
            className="split-handle absolute inset-y-2 z-40 w-2 cursor-col-resize flex items-center justify-center"
            style={{ left: 'calc(var(--chat-share) * 100%)', ...NO_DRAG }}
          >
            <span className="split-grip" aria-hidden />
          </div>
        )}
      </div>


      {/* Token & Context Optimizer HUD Modal */}
      {tokenOptimizerHUDLoaded && (
        <Suspense fallback={null}>
          <TokenOptimizerHUD
            isOpen={hudOpen}
            onClose={() => setHudOpen(false)}
            telemetry={contextTelemetry}
            onRefreshTelemetry={fetchContextTelemetry}
          />
        </Suspense>
      )}

      {/* Safe Git Worktree Sandbox Review Drawer */}
      {sandboxDrawerLoaded && (
        <Suspense fallback={null}>
          <SandboxDrawer
            // The project's worktrees, also while a chat works in one of them.
            key={projectOf(activeProjectCwd)}
            cwd={projectOf(activeProjectCwd)}
            current={activeSandboxes.find((item) => isInside(activeProjectCwd, item.worktreePath))?.worktreePath}
            isBusy={(path) => runningFolders.current.some((dir) => isInside(dir, path))}
            onRemoved={handleWorktreeRemoved}
            revision={sandboxRevision}
            isOpen={sandboxDrawerOpen}
            onClose={() => setSandboxDrawerOpen(false)}
            onOpenTerminalInSandbox={handleOpenTerminalInSandbox}
            onRefreshDiff={() => {
              setSandboxRevision((revision) => revision + 1);
              void refreshGitDiff();
              void refreshSandboxes();
            }}
          />
        </Suspense>
      )}

      {/* Command Palette */}
      <CommandPalette
        isOpen={paletteOpen}
        onClose={() => setPaletteOpen(false)}
        actions={paletteWithKeys}
      />

      {/* Autonomous Agent Mesh Modal */}
      {agentMeshModalLoaded && (
        <Suspense fallback={null}>
          <AgentMeshModal
            isOpen={meshModalOpen}
            preset={rerun?.kind === 'swarm' ? rerun : null}
            onClose={() => setMeshModalOpen(false)}
            cwd={cwd}
            onOpenChanges={() => {
              refreshGitDiff();
              setReviewOpen(true);
            }}
            onOpenSandboxes={() => setSandboxDrawerOpen(true)}
            onInstallAgents={() => setAgentSetupOpen(true)}
          />
        </Suspense>
      )}

      {/* Orchestra: a planner splits the goal, workers run the parts in parallel */}
      {orchestraModalLoaded && (
        <Suspense fallback={null}>
          <OrchestraModal
            isOpen={orchestraOpen}
            preset={rerun?.kind === 'orchestra' ? rerun : null}
            onClose={() => setOrchestraOpen(false)}
            cwd={cwd}
            onOpenChanges={() => {
              refreshGitDiff();
              setReviewOpen(true);
            }}
            onOpenSandboxes={() => setSandboxDrawerOpen(true)}
            onInstallAgents={() => setAgentSetupOpen(true)}
          />
        </Suspense>
      )}

      {/* Live Autonomous Squad Modal */}
      {liveSquadModalLoaded && (
        <Suspense fallback={null}>
          <LiveSquadModal
            isOpen={squadModalOpen}
            preset={rerun?.kind === 'duo' ? rerun : null}
            cwd={cwd || undefined}
            onClose={() => setSquadModalOpen(false)}
            onLaunchSquad={handleLaunchLiveSquad}
            onInstallAgents={() => setAgentSetupOpen(true)}
          />
        </Suspense>
      )}

      {/* Universal Shared Skills & Persistent Memory Modal */}
      {skillsModalLoaded && (
        <Suspense fallback={null}>
          <SkillsModal
            isOpen={skillsModalOpen}
            onClose={() => setSkillsModalOpen(false)}
            onRunInTerminal={(command) => {
              if (activeSession) handleSendInputToActive(command);
            }}
            onInsertIntoInput={(command) => {
              insertIntoDock(command);
              setSkillsModalOpen(false);
            }}
          />
        </Suspense>
      )}

      {/* Install / sign in to the agent CLIs */}
      <AgentSetupModal
        isOpen={agentSetupOpen}
        onClose={() => setAgentSetupOpen(false)}
        onRunInTerminal={(command, title) => createShellTab(title, command)}
      />

      {/* Pull request for the current branch */}
      {pullRequestModalLoaded && activeProjectCwd && (
        <Suspense fallback={null}>
          <PullRequestModal key={activeProjectCwd} isOpen={prOpen} onClose={() => setPrOpen(false)} cwd={activeProjectCwd} />
        </Suspense>
      )}

      {/* Finished Duo Loop, Agent Swarm and Orchestrator runs */}
      {runHistoryModalLoaded && (
        <Suspense fallback={null}>
          <RunHistoryModal
            isOpen={historyOpen}
            onClose={() => setHistoryOpen(false)}
            cwd={cwd || undefined}
            onRerun={(run) => {
              setHistoryOpen(false);
              setRerun({ kind: run.kind, goal: run.goal, settings: run.settings ?? {}, at: Date.now() });
              if (run.kind === 'swarm') setMeshModalOpen(true);
              else if (run.kind === 'orchestra') setOrchestraOpen(true);
              else setSquadModalOpen(true);
            }}
          />
        </Suspense>
      )}

      {/* Project Package Manager (UniGetUI style) */}
      {packageManagerModalLoaded && activeProjectCwd && (
        <Suspense fallback={null}>
          <PackageManagerModal
            key={activeProjectCwd}
            isOpen={packageManagerOpen}
            onClose={() => setPackageManagerOpen(false)}
            cwd={activeProjectCwd}
            onRunInTerminal={(command) => {
              if (activeSession?.type === 'shell' && activePaneCwd === activeProjectCwd) {
                handleSendInputToActive(command);
              } else {
                createShellTab('Packages', command, undefined, activeProjectCwd);
              }
              if (chatModeOpen) handleSetWorkspaceMode('cli');
            }}
            onAskAgent={(prompt) => {
              if (chatModeOpen) setChatInitialPrompt(prompt);
              else void handleAskAgent(prompt, 'claude');
            }}
          />
        </Suspense>
      )}

      {/* First-run / F1 feature guide */}
      {guideModalLoaded && (
        <Suspense fallback={null}>
          <GuideModal isOpen={guideOpen} onClose={closeGuide} onAction={handleGuideAction} />
        </Suspense>
      )}
      {whatsNewOpen && <WhatsNewSheet version={__APP_VERSION__} onClose={closeWhatsNew} onAction={handleWhatsNewAction} />}

      {onboardingOpen && (
        <Onboarding onDone={() => setOnboardingOpen(false)} />
      )}

      {/* Vulgr Session Timeline & Technical Report Modal */}
      {exportReportModalLoaded && (
        <Suspense fallback={null}>
          <ExportReportModal
            isOpen={exportModalOpen}
            onClose={() => setExportModalOpen(false)}
            reportData={reportData}
          />
        </Suspense>
      )}

      {/* Last in the DOM so the headers' drag regions can't swallow its clicks. */}
      <SubchatWorkspace cwd={activeProjectCwd} profiles={subchatProfiles} repositoryOpen={repositoryOpen} onRepositoryOpen={setRepositoryOpen}
        canDelegate={canRunSubchats} canStartManual={canRunSubchats} />
      {/* The first, untouched bot is set up in place; after that, the dialog makes a new one. */}
      <BotCustomizeDialog open={botCreating} onOpenChange={setBotCreating} tr={lang === 'tr'} creating
        botId={firstBot && botSetup !== 'created' ? firstBot.id : undefined}
        profile={firstBot && botSetup !== 'created' ? firstBot.profile : {
          ...DEFAULT_PROFILE, name: '',
          // A face and color the other bots don't have yet, so new bots tell apart at a glance.
          avatar: BOT_CHARACTERS.find((id) => !bots.bots.some((entry) => entry.profile.avatar === id)) ?? BOT_CHARACTERS[bots.bots.length % BOT_CHARACTERS.length],
          color: BOT_COLORS.find((id) => id !== 'mono' && !bots.bots.some((entry) => entry.profile.color === id)) ?? DEFAULT_PROFILE.color,
        }}
        onSaved={(id) => { markBotSetup('created'); openBot(id); }} />
      <BotsHub open={botsHubOpen} onOpenChange={setBotsHubOpen} cwd={activeProjectCwd}
        tr={lang === 'tr'} section={hubSection} onSection={setHubSection}
        onOpenPlan={() => {
          setBotsHubOpen(false);
          setSettingsSection({ section: 'plan', at: Date.now() });
          setSettingsModalOpen(true);
        }} />
    </div>
  );
};
