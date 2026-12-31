// eslint-disable-next-line @typescript-eslint/no-var-requires
const { contextBridge, ipcRenderer } = require('electron') as {
  contextBridge: { exposeInMainWorld: (apiKey: string, api: unknown) => void };
  ipcRenderer: {
    invoke: (channel: string, ...args: any[]) => Promise<any>;
    send: (channel: string, ...args: any[]) => void;
    on: (channel: string, listener: (event: any, ...args: any[]) => void) => void;
    removeListener: (channel: string, listener: (event: any, ...args: any[]) => void) => void;
  };
};

type UpdateNotice =
  | { kind: 'available'; version: string; url: string }
  | { kind: 'downloaded'; version: string };

type ParallelAgent = import('../src/types/parallelSession.js').ParallelAgent;
type ParallelAgentModels = import('../src/types/parallelSession.js').ParallelAgentModels;
type ParallelAgentEfforts = import('../src/types/parallelSession.js').ParallelAgentEfforts;
type ParallelEffort = import('../src/types/parallelSession.js').ParallelEffort;
type ParallelSnapshot = import('../src/types/parallelSession.js').ParallelSnapshot;
type LocalParallelActivity = import('../src/types/parallelSession.js').LocalParallelActivity;
type ChatSignalsInput = import('../src/types/parallelSession.js').ChatSignalsInput;
type ChatSignalsSnapshot = import('../src/types/parallelSession.js').ChatSignalsSnapshot;
type ParallelRepository = import('../src/types/parallelSession.js').ParallelRepository;
type ParallelRun = import('../src/types/parallelSession.js').ParallelRun;
type ParallelReview = import('../src/types/parallelSession.js').ParallelReview;
type GitHubRepositoryStatus = import('../src/types/subchat.js').GitHubRepositoryStatus;
type RepositoryActivity = import('../src/types/subchat.js').RepositoryActivity;
type PullChecks = import('../src/types/subchat.js').PullChecks;
type PullDetail = import('../src/types/subchat.js').PullDetail;
type WorktreeStatus = import('../src/types/subchat.js').WorktreeStatus;
type LinearIssue = import('../src/types/subchat.js').LinearIssue;
type LinearStatus = import('../src/types/subchat.js').LinearStatus;
type BotHook = import('../src/engine/botInbox.js').BotHook;
type MobileDevice = import('../src/engine/mobileBridge.js').MobileDevice;
type PhonePlatform = import('../src/types/phones.js').PhonePlatform;
type PlatformPhones = import('../src/types/phones.js').PlatformPhones;
type PhoneInput = import('../src/types/phones.js').PhoneInput;
type PhoneFrame = import('../src/types/phones.js').PhoneFrame;
type PendingApproval = import('./approvalBroker.js').PendingApproval;
type BotView = import('./botFleet.js').FleetBotView;
type BotProfile = import('../src/engine/bot.js').BotProfile;
type WorkflowJob = import('../src/types/subchat.js').WorkflowJob;
type SubchatTurn = import('../src/types/subchat.js').SubchatTurn;
type SubchatEvent = import('../src/types/subchat.js').SubchatEvent;
type SubchatResult = import('../src/types/subchat.js').SubchatResult;
type JoinedSession = { sessionId: string; mode: 'shared-tree' | 'session-branch'; projectName?: string };

interface UpdateStatus {
  state: 'idle' | 'checking' | 'up-to-date' | 'available' | 'downloading' | 'downloaded' | 'error' | 'unsupported';
  currentVersion: string;
  version?: string;
  percent?: number;
  error?: string;
  checkedAt?: number;
  notes?: string[];
}

interface PtyCreateOptions {
  id: string;
  command?: string;
  args?: string[];
  cwd?: string;
  cols?: number;
  rows?: number;
}

interface GitHubUser {
  login: string;
  name: string | null;
  avatarUrl: string;
  htmlUrl: string;
}

interface WorkSession {
  sessionId: string;
  teamId: string;
  mode: 'shared-tree' | 'session-branch';
  branch: string | null;
  cwd: string;
  repoRoot: string;
  revision: number;
}

interface WarpApi {
  platform: 'darwin' | 'win32' | 'linux';

  // PTY Interactive Terminal
  createTerminal: (options: PtyCreateOptions) => Promise<{ id: string; pid: number }>;
  writeTerminal: (id: string, data: string) => void;
  resizeTerminal: (id: string, cols: number, rows: number) => void;
  killTerminal: (id: string) => void;
  onTerminalData: (callback: (event: { id: string; data: string }) => void) => () => void;
  onTerminalExit: (callback: (event: { id: string; exitCode: number; signal?: number }) => void) => () => void;

  // The phone preview beside the chat: iOS simulators, Android emulators and phones
  listPhones: (platform: PhonePlatform) => Promise<PlatformPhones>;
  startPhone: (id: string) => Promise<void>;
  stopPhone: (id: string) => Promise<void>;
  /** Sends the phone's picture as frames until unwatchPhone(). */
  watchPhone: (id: string) => Promise<void>;
  unwatchPhone: (id: string) => void;
  sendPhoneInput: (id: string, input: PhoneInput) => void;
  onPhoneFrame: (callback: (frame: PhoneFrame) => void) => () => void;

  // Structured Claude Code Chat (stream-json) & Unified Solo/Team Multi-Agent Chat
  startClaudeChat: (options: { id: string; prompt: string; cwd?: string; model?: string; effort?: string; images?: import('../src/types/parallelSession.js').ChatAttachment[]; resumeSessionId?: string; forkSession?: boolean; approvals?: 'ask' | 'auto' | 'deny'; lang?: string }) => Promise<{ id: string; pid: number; error?: string }>;
  /** A tool an agent wants to use that needs the user's yes. */
  onToolApproval: (callback: (req: { requestId: string; chatId: string; agent: string; tool: string; input: string; description?: string }) => void) => () => void;
  /** Requests that no longer need an answer (their chat stopped or finished). */
  onToolApprovalCancelled: (callback: (payload: { requestIds: string[] }) => void) => () => void;
  respondToolApproval: (requestId: string, allow: boolean) => void;
  sendClaudeChat: (id: string, text: string, images?: import('../src/types/parallelSession.js').ChatAttachment[]) => void;
  stopClaudeChat: (id: string) => void;
  onClaudeChatEvent: (callback: (payload: { id: string; event: any }) => void) => () => void;
  onClaudeChatExit: (callback: (payload: { id: string; code: number }) => void) => () => void;
  /** What this copy may use: team seats, parallel agents and team features (src/engine/entitlements.ts). */
  getEntitlements: () => Promise<{ maxTeamRoles: number; maxParallelAgents: number; sharedRules: boolean; runHistory: boolean; cloudRuns: boolean }>;
  runTeamChat: (options: {
    images?: import('../src/types/parallelSession.js').ChatAttachment[];
    id: string;
    prompt: string;
    cwd?: string;
    mode: 'solo' | 'team';
    soloAgent?: string;
    soloModel?: string;
    soloEffort?: string;
    teamAgents?: string[];
    teamModels?: Record<string, { model?: string; effort?: string }>;
    teamRoles?: Record<string, string>;
    approvals?: 'ask' | 'auto' | 'deny';
    fast?: boolean;
    history?: Array<{ role: 'user' | 'agent'; agent?: string; text: string }>;
    teamTalk?: string;
    lang?: string;
  }) => Promise<{ ok: boolean; error?: string }>;
  stopTeamChat: (id?: string) => Promise<boolean>;
  openPath: (targetPath: string) => Promise<string | boolean>;
  listChats: (cwd?: string) => Promise<any[]>;
  getChat: (id: string) => Promise<any | null>;
  saveChat: (record: any) => Promise<any | null>;
  deleteChat: (id: string) => Promise<boolean>;
  onTeamChatEvent: (callback: (payload: { id: string; event: any }) => void) => () => void;
  getRepositoryStatus: (cwd: string) => Promise<GitHubRepositoryStatus>;
  /** What happened on the project's branches lately, from local git alone. */
  getRepositoryActivity: (cwd: string) => Promise<RepositoryActivity>;
  /** How far the checks of these commits are, by commit. */
  getPullChecks: (options: { cwd: string; repository: string; shas: string[] }) => Promise<Record<string, PullChecks>>;
  getPullDetail: (options: { cwd: string; repository: string; number: number }) => Promise<PullDetail>;
  /** Squash-merges a pull request with gh, if `sha` is still its newest commit. */
  mergePull: (options: { cwd: string; repository: string; number: number; sha: string }) => Promise<void>;
  /** Asks for changes with a note; on one's own pull request, where GitHub won't have that, the note is a comment. */
  sendBackPull: (options: { cwd: string; repository: string; number: number; note: string }) => Promise<'review' | 'comment'>;
  getWorkflowJobs: (options: { cwd: string; repository: string; runId: number; attempt: number }) => Promise<WorkflowJob[]>;
  getLinearStatus: () => Promise<LinearStatus>;
  connectLinear: (key: string) => Promise<LinearStatus>;
  disconnectLinear: () => Promise<LinearStatus>;
  getLinearIssues: () => Promise<LinearIssue[]>;
  getBots: () => Promise<{ hooks: BotHook[]; allowed: boolean; projects: Record<string, string> }>;
  createBotHook: (provider: BotHook['provider'], name: string) => Promise<{ hook: BotHook; secret: string | null }>;
  setBotSecret: (id: string, secret: string) => Promise<{ hook: BotHook }>;
  deleteBotHook: (id: string) => Promise<void>;
  linkBotHook: (id: string, cwd: string | null) => Promise<Record<string, string>>;
  getMobileDevices: () => Promise<{ devices: MobileDevice[]; allowed: boolean }>;
  listApprovals: () => Promise<PendingApproval[]>;
  listBots: () => Promise<BotView[]>;
  createBot: (profile: BotProfile) => Promise<BotView>;
  deleteBot: (botId: string) => Promise<void>;
  sendBot: (botId: string, text: string, focusTaskId?: string) => Promise<void>;
  cancelBot: (botId: string) => Promise<void>;
  setBotProfile: (botId: string, profile: BotProfile) => Promise<BotProfile>;
  clearBotChat: (botId: string) => Promise<void>;
  followBotTask: (botId: string, id: string, text: string) => Promise<void>;
  stopBotTask: (botId: string, id: string) => Promise<void>;
  openBotPull: (botId: string, id: string) => Promise<void>;
  mergeBotTask: (botId: string, id: string) => Promise<void>;
  discardBotTask: (botId: string, id: string) => Promise<void>;
  /** Hands a pull request's unanswered review comments to the task. */
  answerBotReview: (botId: string, id: string) => Promise<void>;
  addBotNote: (botId: string, text: string) => Promise<void>;
  deleteBotNote: (botId: string, noteId: string) => Promise<void>;
  setBotRoutine: (botId: string, routineId: string, enabled: boolean) => Promise<void>;
  runBotRoutine: (botId: string, routineId: string) => Promise<void>;
  deleteBotRoutine: (botId: string, routineId: string) => Promise<void>;
  onBotList: (callback: (bots: BotView[]) => void) => () => void;
  onBotState: (callback: (state: BotView) => void) => () => void;
  answerApproval: (requestId: string, allow: boolean) => Promise<void>;
  onApprovalsChanged: (callback: (list: PendingApproval[]) => void) => () => void;
  pairMobile: (name: string) => Promise<{ device: MobileDevice; link: string }>;
  unpairMobile: (id: string) => Promise<void>;
  runSubchat: (request: SubchatTurn) => Promise<SubchatResult>;
  stopSubchat: (id: string) => Promise<void>;
  forgetSubchat: (id: string) => Promise<void>;
  getSubchatDiff: (id: string) => Promise<string>;
  onSubchatEvent: (callback: (event: SubchatEvent) => void) => () => void;
  getAgentCommands: (agent: string, cwd?: string) => Promise<any[]>;

  // Deterministic System 1 JSON compiler
  /** Transcribes a clip recorded by the chat composer's mic button. */
  transcribeSpeech: (audio: { data: ArrayBuffer; mimeType: string; language?: string }) => Promise<{ text?: string; error?: string }>;
  runSystemOne: (options: { taskId?: string; targetFile: string; prompt: string; slot: number; rules: string; model?: string }) => Promise<{ ok: boolean; result?: any; error?: string }>;
  writeProjectFile: (filePath: string, content: string) => Promise<{ success: boolean; filePath?: string; error?: string }>;
  typecheckProject: (cwd?: string) => Promise<{ clean: boolean; exitCode: number; output: string }>;

  // System & Git
  getDoctorStatus: () => Promise<any>;
  getGitDiff: (cwd?: string) => Promise<{ hasChanges: boolean; diff: string; filesChanged: string[] }>;
  /** Changed file paths only: a cheap check for the changes badge. */
  getGitStatus: (cwd?: string) => Promise<string[]>;
  /** Stashes every uncommitted change; resolves to the stash commit (null if nothing changed). */
  revertGit: (cwd?: string) => Promise<string | null>;
  restoreDiscarded: (stash: string, cwd?: string) => Promise<boolean>;
  revertFile: (file: string, cwd?: string) => Promise<string | null>;
  getGitBranch: (cwd?: string) => Promise<string | null>;
  gitCommit: (message: string, cwd?: string) => Promise<boolean>;
  /** The branch, its base, the GitHub repo, commits ahead and whether gh is signed in. */
  pullRequestInfo: (cwd?: string) => Promise<{ branch: string | null; base: string | null; github: { owner: string; repo: string } | null; commits: number; ghReady: boolean }>;
  suggestPullRequest: (options: { base: string; cwd?: string }) => Promise<{ title?: string; body?: string; agent?: string; error?: string; detail?: string }>;
  /** Pushes and opens the PR (gh), or opens GitHub's pre-filled page in the browser. */
  createPullRequest: (options: { base: string; title: string; body: string; cwd?: string }) => Promise<{ url?: string; viaBrowser?: boolean; error?: string }>;
  /** The shared session this window is locked to, if any. */
  getWorkSession: () => Promise<WorkSession | null>;
  /** Starts a session ({ teamId, mode }) or reopens one ({ sessionId }). */
  openWorkSession: (options: { sessionId?: string; teamId?: string; mode?: 'shared-tree' | 'session-branch'; cwd?: string }) => Promise<{ session?: WorkSession | null; error?: string }>;
  /** `error: 'dirty'` means uncommitted work: pass `discard` to drop it. `keptBranch` has unmerged commits. */
  closeWorkSession: (options?: { discard?: boolean }) => Promise<{ ok?: boolean; keptBranch?: string; error?: string }>;
  onWorkSessionChanged: (callback: (payload: { session: WorkSession | null; cwd: string }) => void) => () => void;
  getTeamStatus: () => Promise<any>;
  /** The sessions the signed-in person is in. */
  listSharedSessions: () => Promise<any[]>;
  getSharedSession: (sessionId: string) => Promise<any>;
  getParallelSnapshot: (session: string, after: number, before?: number) => Promise<ParallelSnapshot & { connected: boolean; localModels: ParallelAgentModels }>;
  getParallelLocalActivity: (session: string, runId: string) => Promise<LocalParallelActivity[]>;
  updateChatSignals: (session: string, input: ChatSignalsInput) => Promise<ChatSignalsSnapshot>;
  getParallelRemotes: (cwd: string) => Promise<string[]>;
  pickParallelRepoFolder: (session: string) => Promise<string | null>;
  configureParallelSession: (session: string, cwd: string, remote: string) => Promise<ParallelRepository>;
  connectParallelRunner: (session: string, cwd: string, remote: string, agents: ParallelAgent[], models?: ParallelAgentModels, efforts?: ParallelAgentEfforts) => Promise<void>;
  setParallelAgentModel: (session: string, agent: ParallelAgent, model: string, effort?: ParallelEffort) => Promise<ParallelAgentModels>;
  disconnectParallelRunner: (session: string) => Promise<void>;
  submitParallelRun: (session: string, request: import('../src/types/parallelSession.js').ParallelSubmit | import('../src/types/parallelSession.js').ParallelBatchSubmit) => Promise<ParallelRun | ParallelRun[]>;
  resumeParallelRun: (session: string, run: string) => Promise<void>;
  cancelParallelRun: (session: string, run: string) => Promise<void>;
  retryParallelMerge: (session: string, run: string) => Promise<void>;
  openParallelReview: (session: string, run: string) => Promise<ParallelReview>;
  chooseParallelReviewSide: (session: string, run: string, file: string, side: 'ours' | 'theirs') => Promise<ParallelReview>;
  runParallelAgentReview: (session: string, run: string) => Promise<ParallelReview>;
  readParallelReviewFile: (session: string, run: string, file: string) => Promise<string>;
  writeParallelReviewFile: (session: string, run: string, file: string, text: string) => Promise<ParallelReview>;
  finishParallelReview: (session: string, run: string) => Promise<void>;
  closeParallelReview: (session: string, run: string) => Promise<void>;
  getSessionEvents: (sessionId: string, after?: number) => Promise<any[]>;
  claimSessionClaudeRequest: (sessionId: string) => Promise<{ prompt: string; images?: import('../src/types/parallelSession.js').ChatAttachment[] } | null>;
  postSessionEvent: (sessionId: string, event: any) => Promise<any>;
  inviteSessionParticipant: (sessionId: string, login: string, role: 'editor' | 'viewer') => Promise<any>;
  /** A null role removes the person. */
  setSessionParticipant: (sessionId: string, userId: number, login: string, role: 'editor' | 'viewer' | null) => Promise<any>;
  /** The session someone else hosts that this window follows, if any. */
  getJoinedSession: () => Promise<JoinedSession | null>;
  joinSharedSession: (sessionId: string) => Promise<{ session?: JoinedSession; error?: string }>;
  leaveSharedSession: () => Promise<{ ok: boolean }>;
  onJoinedSessionChanged: (callback: (session: JoinedSession | null) => void) => () => void;
  findParallelLocalRepository: (sessionId: string, cwd?: string) => Promise<{ root: string; remote: string } | null>;
  openChatFile: (cwd: string, reference: string, subchatId?: string) => Promise<boolean>;
  openParallelChatFile: (sessionId: string, cwd: string, reference: string) => Promise<boolean>;
  listBranches: (cwd?: string) => Promise<{ name: string; current: boolean }[]>;
  /** Switches branch, or creates it and switches when `create`. */
  switchBranch: (options: { name: string; create?: boolean; cwd?: string }) => Promise<{ success: boolean; error?: string }>;
  /** Commits everything with `message`, and pushes when `push`; `error` says why a step failed. */
  commitAndPush: (options: { message: string; push?: boolean; cwd?: string }) => Promise<{ committed: boolean; pushed: boolean; error?: string }>;
  /** An agent's commit message for the uncommitted changes. */
  suggestCommitMessage: (options?: { cwd?: string; note?: string }) => Promise<{ message?: string; agent?: string; error?: 'no-changes' | 'no-agent' | 'failed'; detail?: string }>;
  gitPush: (remote?: string, branch?: string, cwd?: string) => Promise<{ success: boolean; error?: string }>;
  getCwd: () => Promise<string>;
  getHostname: () => Promise<string>;

  // Autonomous Agent Mesh
  runAgentMesh: (options: {
    goal: string;
    builder?: string;
    verifier?: string;
    auditor?: string;
    verifyCmd?: string;
    maxRounds?: number;
    cwd?: string;
    useSandbox?: boolean;
    lang?: string;
    /** Stop once the agents' reported cost reaches this (USD). */
    budgetUsd?: number;
  }) => Promise<any>;
  onMeshEvent: (callback: (message: any) => void) => () => void;
  onMeshStatus: (callback: (status: any) => void) => () => void;

  // Orchestra: a planner splits a goal, workers run the parts in parallel
  runOrchestra: (options: {
    goal: string;
    planner: string;
    workers: string[];
    reviewer: string;
    verifyCmd?: string;
    maxParallel?: number;
    maxRounds?: number;
    cwd?: string;
    lang?: string;
    /** Stop once the agents' reported cost reaches this (USD). */
    budgetUsd?: number;
  }) => Promise<any>;
  stopOrchestra: () => Promise<boolean>;
  stopMesh: () => Promise<boolean>;
  /** Orchestrator's reviewed change onto a new branch and a pull request. */
  openOrchestraPullRequest: (opts: { branch: string; title?: string; body?: string }) => Promise<{ url?: string; viaBrowser?: boolean; branch?: string; error?: string }>;
  /** Holds (true) or resumes (false) the Agent Swarm run; returns whether it is paused. */
  pauseMesh: (paused: boolean) => Promise<boolean>;
  /** Holds (true) or resumes (false) the run; returns whether it is paused. */
  pauseOrchestra: (paused: boolean) => Promise<boolean>;
  /** Restarts one task's agent from a clean copy; false when it isn't running. */
  restartOrchestraTask: (taskId: string) => Promise<boolean>;
  /** What agents have written so far: a running task's copy, or the combined change. */
  orchestraDiff: (taskId?: string) => Promise<string>;
  applyOrchestra: (files?: string[]) => Promise<{ applied: boolean }>;
  discardOrchestra: () => Promise<boolean>;
  reviseOrchestra: (feedback: string) => Promise<any>;
  onOrchestraEvent: (callback: (event: any) => void) => () => void;
  getAvailableAgents: () => Promise<Record<string, boolean>>;
  getAgentModels: (forceRefresh?: boolean) => Promise<Record<string, Array<{ id: string; label: string; thinking?: boolean; fast?: boolean; source?: string }>>>;
  getAgentStatus: () => Promise<any[]>;
  installAgent: (id: string) => Promise<{ ok: boolean; code: number | null; error?: string }>;
  cancelAgentInstall: (id: string) => Promise<void>;
  onAgentInstallOutput: (callback: (event: { id: string; chunk: string }) => void) => () => void;
  writeSquadPrompt: (text: string) => Promise<string>;
  /** For Duo Loop + Claude: the formatter that turns Claude's JSON stream into text and records usage. */
  getClaudeStream: () => Promise<{ exe: string; script: string; usageFile: string }>;
  /** Reads (and removes) a Duo Loop step's usage file, adding it to the usage ledger. */
  collectSquadUsage: (file: string, cwd?: string) => Promise<any | null>;

  // AI Command Search
  generateCommand: (query: string) => Promise<{ command: string; explanation: string; source: string }>;

  // Universal Shared Skills
  listSkills: (options?: { category?: string; query?: string }) => Promise<any[]>;
  getSkill: (id: string) => Promise<any>;
  saveSkill: (skill: any) => Promise<any>;
  deleteSkill: (id: string) => Promise<boolean>;
  interpolateSkill: (template: string, values: Record<string, string>, parameters?: any[]) => Promise<string>;

  // Persistent Workspace & Agent Memory
  getMemory: () => Promise<any>;
  setMemoryFact: (key: string, value: string, source?: string) => Promise<boolean>;
  deleteMemoryFact: (key: string) => Promise<boolean>;
  addMemoryRule: (rule: string) => Promise<boolean>;
  removeMemoryRule: (rule: string) => Promise<boolean>;
  recordMemoryCommand: (cmd: { command: string; exitCode: number; durationMs?: number; summary?: string }) => Promise<boolean>;
  getMemorySnippet: () => Promise<string>;
  getTestPlanPrompt: (goal: string, extra?: string[]) => Promise<string>;
  /** The command an agent named on its TEST_COMMAND line, else the project's own test command. */
  resolveTestCommand: (agentOutput?: string) => Promise<string | null>;

  // Project Package Manager
  scanProjectPackages: (cwd?: string) => Promise<any>;
  checkPackageUpdates: (options: { cwd?: string; manager?: string }) => Promise<Record<string, { current: string; wanted?: string; latest: string }>>;
  executePackageAction: (options: { cwd?: string; action: 'install' | 'uninstall' | 'update'; packageName: string; version?: string; isDev?: boolean; manager?: string }) => Promise<{ success: boolean; command: string; output: string; error?: string }>;
  buildPackageCommand: (options: { cwd?: string; action: 'install' | 'uninstall' | 'update'; packageName: string; version?: string; isDev?: boolean; manager?: string }) => Promise<string>;

  // Library Optimizer
  auditProjectDependencies: (cwd?: string) => Promise<any>;
  removeDeadPackages: (manifestPath: string, packages: string[]) => Promise<{ success: boolean; removedCount: number; error?: string }>;

  // Custom OpenAI-Compatible Endpoints
  listEndpoints: () => Promise<any[]>;
  saveEndpoint: (endpoint: any) => Promise<{ ok: boolean; endpoints: any[] }>;
  deleteEndpoint: (id: string) => Promise<{ ok: boolean; endpoints: any[] }>;
  setActiveEndpoint: (id: string) => Promise<{ ok: boolean; activeEndpointId: string }>;
  testEndpoint: (payload: { baseUrl: string; apiKey?: string }) => Promise<{ ok: boolean; models: any[]; error?: string; statusCode?: number; durationMs?: number }>;

  // Context Optimizer
  optimizeContext: (raw: string, options?: any) => Promise<string>;
  getContextStats: () => Promise<any>;
  resetContextStats: () => Promise<boolean>;

  // Safe Git Worktree Sandbox
  /** With `cwd`, a copy for a chat or terminal there; `folder` is where it works. */
  createSandbox: (options?: { runId?: string; baseBranch?: string; cwd?: string }) => Promise<any>;
  listSandboxes: (cwd?: string) => Promise<any[]>;
  /** The worktrees with the work in them, the newest first. */
  getWorktrees: (cwd?: string) => Promise<WorktreeStatus[]>;
  getSandboxDiff: (worktreePath: string, baseBranch?: string, cwd?: string) => Promise<{ hasChanges: boolean; diff: string; filesChanged: string[] }>;
  applySandbox: (options: { worktreePath: string; cwd: string }) => Promise<{ success: boolean; error?: string }>;
  mergeSandbox: (options: { worktreePath: string; branchName: string; targetBranch?: string; commitMsg?: string; cwd?: string }) => Promise<{ success: boolean; mergedCommit?: string; conflict?: boolean; conflictFiles?: string[]; error?: string }>;
  destroySandbox: (options: { worktreePath: string; branchName: string; force?: boolean; cwd?: string }) => Promise<boolean>;
  pruneSandboxes: () => Promise<{ prunedCount: number; errors: string[] }>;

  // Smart Ghost Text & Auto-Suggest
  getAutoSuggestion: (input: string) => Promise<{ input: string; completion: string; suffix: string; source: 'history' | 'skill' | 'builtin'; description?: string } | null>;

  // Settings & Configuration
  /** With a project folder, that project's overrides are applied on top. */
  getConfig: (projectDir?: string) => Promise<any>;
  getProjectConfig: (projectDir: string) => Promise<any>;
  setProjectConfig: (projectDir: string, overrides: any) => Promise<any>;
  updateConfig: (updates: any) => Promise<any>;
  resetConfig: () => Promise<any>;

  /** Shows a system notification if the window is in the background and that kind is switched on. */
  notify: (notice: { title: string; body?: string; kind: 'run' | 'command' }) => Promise<boolean>;
  /** Adds a line to the app's error log (vulgr.log). */
  logWrite: (level: 'error' | 'warn' | 'info', message: string) => Promise<void>;
  openLogsFolder: () => Promise<string>;
  reportBug: () => Promise<void>;
  /** Asks where to save a terminal's output and writes it there. */
  saveTerminalOutput: (content: string, defaultName?: string) => Promise<{ success: boolean; canceled?: boolean; filePath?: string; error?: string }>;

  // History of finished Duo Loop, Agent Swarm and Orchestrator runs
  listRuns: (cwd?: string) => Promise<any[]>;
  getRun: (id: string) => Promise<any | null>;
  saveRun: (record: any) => Promise<any | null>;
  deleteRun: (id: string) => Promise<boolean>;
  clearRuns: (cwd?: string) => Promise<number>;
  /** Real token use and cost of agent calls since `since` (ms), optionally for one project. */
  getUsageSummary: (since?: number, cwd?: string) => Promise<any>;
  clearUsage: () => Promise<void>;
  onUsageUpdated?: (callback: (event: any) => void) => () => void;
  getAgentLimits?: (agent: string, model?: string, force?: boolean) => Promise<any>;

  // Saved goal + team setups for Duo Loop, Agent Swarm and Orchestrator
  listTemplates: (kind?: string) => Promise<any[]>;
  saveTemplate: (template: any) => Promise<any | null>;
  touchTemplate: (id: string) => Promise<void>;
  deleteTemplate: (id: string) => Promise<boolean>;

  // Practice: short exercises while the agents work
  nextPractice: (options: { cwd?: string; lang?: string; skip?: string[] }) => Promise<import('../src/engine/practice.js').PracticeNext>;
  runPractice: (options: { id: string; lang: string; code: string; helped?: boolean }) => Promise<import('../src/engine/practice.js').PracticeChecked | null>;
  getPracticeSolution: (options: { id: string; lang: string }) => Promise<ReturnType<typeof import('../src/engine/practice.js').answerOf> | null>;
  getPracticeQuestions: (options: { cwd?: string }) => Promise<import('../src/engine/practice.js').PracticeQuestions>;
  askPracticeQuestions: (options: { cwd?: string; lang?: string }) => Promise<import('../src/engine/practice.js').AskResult>;
  answerPracticeQuestion: (options: { cwd?: string; id: string; choice: number }) => Promise<import('../src/engine/practice.js').PracticeAnswered | null>;

  // Session Timeline & Technical Report Export
  generateReport: (data: any, format: 'markdown' | 'html' | 'json', options?: any) => Promise<string>;
  saveReportToFile: (content: string, defaultName?: string, format?: 'markdown' | 'html' | 'json') => Promise<{ success: boolean; filePath?: string; canceled?: boolean; error?: string }>;

  // Project Workspace & File Explorer
  openProjectFolder: () => Promise<{ path: string; name: string; recentProjects: string[] } | null>;
  setProjectFolder: (dir: string) => Promise<{ path: string; name: string; recentProjects: string[] } | null>;
  getRecentProjects: () => Promise<string[]>;
  pickChatFolder: () => Promise<string | null>;
  getChatFolderError: (cwd?: string) => Promise<string | null>;
  listProjectFiles: (dir?: string, maxDepth?: number) => Promise<any[]>;
  readProjectFile: (filePath: string) => Promise<{ content?: string; size?: number; error?: string }>;
  findEditorFiles: (cwd: string | undefined, query: string) => Promise<{ paths: string[] }>;
  listThemes: () => Promise<any[]>;
  saveTheme: (theme: any) => Promise<any | null>;
  deleteTheme: (id: string) => Promise<boolean>;
  importTheme: () => Promise<{ theme?: any; error?: string; canceled?: boolean }>;
  exportTheme: (theme: any) => Promise<{ path?: string; error?: string; canceled?: boolean }>;
  openThemesFolder: () => Promise<string>;
  onThemesChanged: (cb: (themes: any[]) => void) => () => void;
  recordActivity: (kind: 'command' | 'agent') => void;
  getActivity: () => Promise<any>;
  getProfile: () => Promise<any>;
  saveProfile: (changes: any) => Promise<any>;
  getProfileMedia: (kind: 'avatar' | 'banner' | 'wallpaper' | 'sidebar') => Promise<string | null>;
  pickProfileMedia: (kind: 'avatar' | 'banner' | 'wallpaper' | 'sidebar') => Promise<{ dataUrl?: string | null; error?: string; canceled?: boolean }>;
  clearProfileMedia: (kind: 'avatar' | 'banner' | 'wallpaper' | 'sidebar') => Promise<boolean>;
  onProfileChanged: (cb: (profile: any) => void) => () => void;
  onProfileMediaChanged: (cb: (kinds: string[]) => void) => () => void;
  /** Vulgr Team package channels (always "team:…"); absent package = the call rejects. */
  teamInvoke: (channel: string, ...args: unknown[]) => Promise<any>;
  onTeamEvent: (channel: string, cb: (payload: any) => void) => () => void;
  getSyncStatus: () => Promise<{ state: string; lastSyncAt?: number; error?: string }>;
  syncNow: () => Promise<{ state: string; lastSyncAt?: number; error?: string }>;
  onSyncStatus: (cb: (status: { state: string; lastSyncAt?: number; error?: string }) => void) => () => void;
  listEditorDir: (cwd: string | undefined, dir: string) => Promise<{ entries?: Array<{ name: string; path: string; isDirectory: boolean }>; error?: string }>;
  readEditorFile: (cwd: string | undefined, path: string) => Promise<{ content?: string; mtime?: number; size?: number; sessionRevision?: number; error?: string }>;
  writeEditorFile: (args: { cwd?: string; path: string; content: string; expectedMtime?: number; force?: boolean; expectedRevision?: number }) => Promise<{ mtime?: number; sessionRevision?: number; error?: string }>;
  getProjectConversations: () => Promise<any[]>;
  saveProjectConversation: (conv: any) => Promise<boolean>;

  // GitHub sign-in
  getAuthUser: () => Promise<GitHubUser | null>;
  startGitHubLogin: () => Promise<{ userCode: string; verificationUri: string; expiresIn: number } | { error: string }>;
  cancelGitHubLogin: () => Promise<void>;
  logout: () => Promise<void>;
  openGitHubProfile: (url: string) => Promise<void>;
  onAuthChanged: (callback: (user: GitHubUser | null) => void) => () => void;
  onAuthError: (callback: (message: string) => void) => () => void;

  // App updates
  getUpdateNotice: () => Promise<UpdateNotice | null>;
  onUpdateNotice: (callback: (notice: UpdateNotice) => void) => () => void;
  openUpdateRelease: () => Promise<void>;
  /** A version's GitHub release notes as short lines, or null. */
  getReleaseNotes: (version: string) => Promise<string[] | null>;
  installUpdate: () => Promise<void>;
  getUpdateStatus: () => Promise<UpdateStatus>;
  /** Looks for a new version now; resolves to the status once the check started or finished. */
  checkForUpdates: () => Promise<UpdateStatus>;
  onUpdateStatus: (callback: (status: UpdateStatus) => void) => () => void;

  // Frameless Window Controls
  windowMinimize: () => void;
  windowMaximizeToggle: () => void;
  windowClose: () => void;
  windowIsMaximized: () => Promise<boolean>;
  onWindowMaximizedChanged: (callback: (isMaximized: boolean) => void) => () => void;
}

const api: WarpApi = {
  platform: process.platform as 'darwin' | 'win32' | 'linux',
  createTerminal: (options) => ipcRenderer.invoke('pty:create', options),
  writeTerminal: (id, data) => ipcRenderer.send('pty:write', { id, data }),
  resizeTerminal: (id, cols, rows) => ipcRenderer.send('pty:resize', { id, cols, rows }),
  killTerminal: (id) => ipcRenderer.send('pty:kill', { id }),

  onTerminalData: (callback) => {
    const handler = (_: any, event: { id: string; data: string }) => callback(event);
    ipcRenderer.on('pty:data', handler);
    return () => ipcRenderer.removeListener('pty:data', handler);
  },
  onTerminalExit: (callback) => {
    const handler = (_: any, event: { id: string; exitCode: number; signal?: number }) => callback(event);
    ipcRenderer.on('pty:exit', handler);
    return () => ipcRenderer.removeListener('pty:exit', handler);
  },

  listPhones: (platform) => ipcRenderer.invoke('phones:list', platform),
  startPhone: (id) => ipcRenderer.invoke('phones:start', id),
  stopPhone: (id) => ipcRenderer.invoke('phones:stop', id),
  watchPhone: (id) => ipcRenderer.invoke('phones:watch', id),
  unwatchPhone: (id) => ipcRenderer.send('phones:unwatch', id),
  sendPhoneInput: (id, input) => ipcRenderer.send('phones:input', id, input),
  onPhoneFrame: (callback) => {
    const handler = (_: any, frame: PhoneFrame) => callback(frame);
    ipcRenderer.on('phones:frame', handler);
    return () => ipcRenderer.removeListener('phones:frame', handler);
  },

  startClaudeChat: (options) => ipcRenderer.invoke('claudechat:start', options),
  sendClaudeChat: (id, text, images) => ipcRenderer.send('claudechat:send', { id, text, images }),
  stopClaudeChat: (id) => ipcRenderer.send('claudechat:stop', { id }),
  onToolApproval: (callback) => {
    const handler = (_: any, req: any) => callback(req);
    ipcRenderer.on('approval:request', handler);
    return () => ipcRenderer.removeListener('approval:request', handler);
  },
  onToolApprovalCancelled: (callback) => {
    const handler = (_: any, payload: { requestIds: string[] }) => callback(payload);
    ipcRenderer.on('approval:cancelled', handler);
    return () => ipcRenderer.removeListener('approval:cancelled', handler);
  },
  respondToolApproval: (requestId, allow) => ipcRenderer.send('approval:respond', { requestId, allow }),
  runSystemOne: (options) => ipcRenderer.invoke('system1:run', options),
  transcribeSpeech: (audio) => ipcRenderer.invoke('speech:transcribe', audio),
  writeProjectFile: (filePath, content) => ipcRenderer.invoke('workspace:write-file', { filePath, content }),
  typecheckProject: (cwd) => ipcRenderer.invoke('system1:typecheck', { cwd }),
  onClaudeChatEvent: (callback) => {
    const handler = (_: any, payload: { id: string; event: any }) => callback(payload);
    ipcRenderer.on('claudechat:event', handler);
    return () => ipcRenderer.removeListener('claudechat:event', handler);
  },
  onClaudeChatExit: (callback) => {
    const handler = (_: any, payload: { id: string; code: number }) => callback(payload);
    ipcRenderer.on('claudechat:exit', handler);
    return () => ipcRenderer.removeListener('claudechat:exit', handler);
  },
  getEntitlements: () => ipcRenderer.invoke('entitlements:get'),
  runTeamChat: (options) => ipcRenderer.invoke('teamchat:run', options),
  getRepositoryStatus: (cwd) => ipcRenderer.invoke('repository:status', cwd),
  getRepositoryActivity: (cwd) => ipcRenderer.invoke('repository:activity', cwd),
  getPullChecks: (options) => ipcRenderer.invoke('repository:pull-checks', options),
  getPullDetail: (options) => ipcRenderer.invoke('repository:pull', options),
  mergePull: (options) => ipcRenderer.invoke('repository:merge-pull', options),
  sendBackPull: (options) => ipcRenderer.invoke('repository:send-back-pull', options),
  getWorkflowJobs: (options) => ipcRenderer.invoke('repository:jobs', options),
  getLinearStatus: () => ipcRenderer.invoke('linear:status'),
  connectLinear: (key) => ipcRenderer.invoke('linear:connect', key),
  disconnectLinear: () => ipcRenderer.invoke('linear:disconnect'),
  getLinearIssues: () => ipcRenderer.invoke('linear:issues'),
  getBots: () => ipcRenderer.invoke('bots:get'),
  createBotHook: (provider, name) => ipcRenderer.invoke('bots:create', provider, name),
  setBotSecret: (id, secret) => ipcRenderer.invoke('bots:secret', id, secret),
  deleteBotHook: (id) => ipcRenderer.invoke('bots:delete', id),
  linkBotHook: (id, cwd) => ipcRenderer.invoke('bots:link', id, cwd),
  getMobileDevices: () => ipcRenderer.invoke('mobile:devices'),
  listApprovals: () => ipcRenderer.invoke('approvals:list'),
  listBots: () => ipcRenderer.invoke('bot:list'),
  createBot: (profile) => ipcRenderer.invoke('bot:create', profile),
  deleteBot: (botId) => ipcRenderer.invoke('bot:delete', botId),
  sendBot: (botId, text, focusTaskId) => ipcRenderer.invoke('bot:send', botId, text, focusTaskId),
  cancelBot: (botId) => ipcRenderer.invoke('bot:cancel', botId),
  setBotProfile: (botId, profile) => ipcRenderer.invoke('bot:profile', botId, profile),
  clearBotChat: (botId) => ipcRenderer.invoke('bot:clear', botId),
  followBotTask: (botId, id, text) => ipcRenderer.invoke('bot:follow', botId, id, text),
  stopBotTask: (botId, id) => ipcRenderer.invoke('bot:stop', botId, id),
  openBotPull: (botId, id) => ipcRenderer.invoke('bot:pull', botId, id),
  mergeBotTask: (botId, id) => ipcRenderer.invoke('bot:merge', botId, id),
  discardBotTask: (botId, id) => ipcRenderer.invoke('bot:discard', botId, id),
  answerBotReview: (botId, id) => ipcRenderer.invoke('bot:review', botId, id),
  addBotNote: (botId, text) => ipcRenderer.invoke('bot:remember', botId, text),
  deleteBotNote: (botId, noteId) => ipcRenderer.invoke('bot:forget', botId, noteId),
  setBotRoutine: (botId, routineId, enabled) => ipcRenderer.invoke('bot:routine', botId, routineId, enabled),
  runBotRoutine: (botId, routineId) => ipcRenderer.invoke('bot:routine-run', botId, routineId),
  deleteBotRoutine: (botId, routineId) => ipcRenderer.invoke('bot:routine-end', botId, routineId),
  onBotList: (callback) => {
    const handler = (_: unknown, bots: BotView[]) => callback(bots);
    ipcRenderer.on('bot:list', handler);
    return () => ipcRenderer.removeListener('bot:list', handler);
  },
  onBotState: (callback) => {
    const handler = (_: unknown, state: BotView) => callback(state);
    ipcRenderer.on('bot:state', handler);
    return () => ipcRenderer.removeListener('bot:state', handler);
  },
  answerApproval: (requestId, allow) => ipcRenderer.invoke('approvals:answer', requestId, allow),
  onApprovalsChanged: (callback) => {
    const handler = (_: unknown, list: PendingApproval[]) => callback(list);
    ipcRenderer.on('approvals:changed', handler);
    return () => ipcRenderer.removeListener('approvals:changed', handler);
  },
  pairMobile: (name) => ipcRenderer.invoke('mobile:pair', name),
  unpairMobile: (id) => ipcRenderer.invoke('mobile:unpair', id),
  runSubchat: (request) => ipcRenderer.invoke('subchat:turn', request),
  stopSubchat: (id) => ipcRenderer.invoke('subchat:stop', id),
  forgetSubchat: (id) => ipcRenderer.invoke('subchat:forget', id),
  getSubchatDiff: (id) => ipcRenderer.invoke('subchat:diff', id),
  onSubchatEvent: (callback) => {
    const handler = (_: unknown, event: SubchatEvent) => callback(event);
    ipcRenderer.on('subchat:event', handler);
    return () => ipcRenderer.removeListener('subchat:event', handler);
  },
  stopTeamChat: (id?: string) => ipcRenderer.invoke('teamchat:stop', id),
  openPath: (targetPath: string) => ipcRenderer.invoke('system:openPath', targetPath),
  listChats: (cwd) => ipcRenderer.invoke('chats:list', cwd),
  getChat: (id) => ipcRenderer.invoke('chats:get', id),
  saveChat: (record) => ipcRenderer.invoke('chats:save', record),
  deleteChat: (id) => ipcRenderer.invoke('chats:delete', id),
  getAgentCommands: (agent, cwd) => ipcRenderer.invoke('agent:commands', { agent, cwd }),
  onTeamChatEvent: (callback) => {
    const handler = (_: any, payload: { id: string; event: any }) => callback(payload);
    ipcRenderer.on('teamchat:event', handler);
    return () => ipcRenderer.removeListener('teamchat:event', handler);
  },

  getDoctorStatus: () => ipcRenderer.invoke('system:doctor'),
  getGitDiff: (cwd?: string) => ipcRenderer.invoke('git:diff', { cwd }),
  getGitStatus: (cwd?: string) => ipcRenderer.invoke('git:status', { cwd }),
  revertGit: (cwd?: string) => ipcRenderer.invoke('git:revert', { cwd }),
  restoreDiscarded: (stash: string, cwd?: string) => ipcRenderer.invoke('git:restoreDiscarded', { stash, cwd }),
  revertFile: (file: string, cwd?: string) => ipcRenderer.invoke('git:revertFile', { file, cwd }),
  getGitBranch: (cwd?: string) => ipcRenderer.invoke('git:branch', { cwd }),
  gitCommit: (message: string, cwd?: string) => ipcRenderer.invoke('git:commit', { message, cwd }),
  pullRequestInfo: (cwd) => ipcRenderer.invoke('pr:info', { cwd }),
  suggestPullRequest: (options) => ipcRenderer.invoke('pr:suggest', options),
  createPullRequest: (options) => ipcRenderer.invoke('pr:create', options),
  getWorkSession: () => ipcRenderer.invoke('session:get'),
  openWorkSession: (options) => ipcRenderer.invoke('session:open', options),
  closeWorkSession: (options) => ipcRenderer.invoke('session:close', options ?? {}),
  onWorkSessionChanged: (callback) => {
    const handler = (_: any, payload: { session: WorkSession | null; cwd: string }) => callback(payload);
    ipcRenderer.on('session:changed', handler);
    return () => ipcRenderer.removeListener('session:changed', handler);
  },
  getTeamStatus: () => ipcRenderer.invoke('session:team-status'),
  listSharedSessions: () => ipcRenderer.invoke('session:list'),
  getSharedSession: (sessionId) => ipcRenderer.invoke('session:shared', sessionId),
  getParallelSnapshot: (session, after, before) => ipcRenderer.invoke('parallel:snapshot', session, after, before),
  getParallelLocalActivity: (session, runId) => ipcRenderer.invoke('parallel:local-activity', session, runId),
  updateChatSignals: (session, input) => ipcRenderer.invoke('parallel:chat-signals', session, input),
  getParallelRemotes: (cwd) => ipcRenderer.invoke('parallel:remotes', cwd),
  pickParallelRepoFolder: (session) => ipcRenderer.invoke('parallel:pick-folder', session),
  configureParallelSession: (session, cwd, remote) => ipcRenderer.invoke('parallel:configure', session, cwd, remote),
  connectParallelRunner: (session, cwd, remote, agents, models, efforts) => ipcRenderer.invoke('parallel:connect', session, cwd, remote, agents, models, efforts),
  setParallelAgentModel: (session, agent, model, effort) => ipcRenderer.invoke('parallel:set-model', session, agent, model, effort),
  disconnectParallelRunner: (session) => ipcRenderer.invoke('parallel:disconnect', session),
  submitParallelRun: (session, request) => ipcRenderer.invoke('parallel:submit', session, request),
  resumeParallelRun: (session, run) => ipcRenderer.invoke('parallel:resume', session, run),
  cancelParallelRun: (session, run) => ipcRenderer.invoke('parallel:cancel', session, run),
  retryParallelMerge: (session, run) => ipcRenderer.invoke('parallel:merge-retry', session, run),
  openParallelReview: (session, run) => ipcRenderer.invoke('parallel:review-open', session, run),
  chooseParallelReviewSide: (session, run, file, side) => ipcRenderer.invoke('parallel:review-side', session, run, file, side),
  runParallelAgentReview: (session, run) => ipcRenderer.invoke('parallel:review-agent', session, run),
  readParallelReviewFile: (session, run, file) => ipcRenderer.invoke('parallel:review-read', session, run, file),
  writeParallelReviewFile: (session, run, file, text) => ipcRenderer.invoke('parallel:review-write', session, run, file, text),
  finishParallelReview: (session, run) => ipcRenderer.invoke('parallel:review-finish', session, run),
  closeParallelReview: (session, run) => ipcRenderer.invoke('parallel:review-close', session, run),
  getSessionEvents: (sessionId, after) => ipcRenderer.invoke('session:events', { sessionId, after }),
  claimSessionClaudeRequest: (sessionId) => ipcRenderer.invoke('session:claim-claude-request', sessionId),
  findParallelLocalRepository: (sessionId, cwd) => ipcRenderer.invoke('parallel:find-local-repository', sessionId, cwd),
  openChatFile: (cwd, reference, subchatId) => ipcRenderer.invoke('chat:open-file', cwd, reference, subchatId),
  openParallelChatFile: (sessionId, cwd, reference) => ipcRenderer.invoke('parallel:open-chat-file', sessionId, cwd, reference),
  postSessionEvent: (sessionId, event) => ipcRenderer.invoke('session:post-event', { sessionId, event }),
  inviteSessionParticipant: (sessionId, login, role) => ipcRenderer.invoke('session:invite', { sessionId, login, role }),
  setSessionParticipant: (sessionId, userId, login, role) => ipcRenderer.invoke('session:set-participant', { sessionId, userId, login, role }),
  getJoinedSession: () => ipcRenderer.invoke('session:joined'),
  joinSharedSession: (sessionId) => ipcRenderer.invoke('session:join', { sessionId }),
  leaveSharedSession: () => ipcRenderer.invoke('session:leave'),
  onJoinedSessionChanged: (callback) => {
    const handler = (_: any, session: JoinedSession | null) => callback(session);
    ipcRenderer.on('session:joined-changed', handler);
    return () => ipcRenderer.removeListener('session:joined-changed', handler);
  },
  listBranches: (cwd) => ipcRenderer.invoke('git:branches', { cwd }),
  switchBranch: (options) => ipcRenderer.invoke('git:switch', options),
  commitAndPush: (options) => ipcRenderer.invoke('git:commit-push', options),
  suggestCommitMessage: (options) => ipcRenderer.invoke('git:suggest-commit', options ?? {}),
  gitPush: (remote?: string, branch?: string, cwd?: string) => ipcRenderer.invoke('git:push', { remote, branch, cwd }),
  getCwd: () => ipcRenderer.invoke('system:getCwd'),
  getHostname: () => ipcRenderer.invoke('system:hostname'),

  runAgentMesh: (options) => ipcRenderer.invoke('mesh:run', options),
  onMeshEvent: (callback) => {
    const handler = (_: any, message: any) => callback(message);
    ipcRenderer.on('mesh:event', handler);
    return () => ipcRenderer.removeListener('mesh:event', handler);
  },
  onMeshStatus: (callback) => {
    const handler = (_: any, status: any) => callback(status);
    ipcRenderer.on('mesh:status', handler);
    return () => ipcRenderer.removeListener('mesh:status', handler);
  },
  runOrchestra: (options) => ipcRenderer.invoke('orchestra:run', options),
  stopOrchestra: () => ipcRenderer.invoke('orchestra:stop'),
  stopMesh: () => ipcRenderer.invoke('mesh:stop'),
  openOrchestraPullRequest: (opts) => ipcRenderer.invoke('orchestra:open-pr', opts),
  pauseMesh: (paused) => ipcRenderer.invoke('mesh:pause', paused),
  pauseOrchestra: (paused) => ipcRenderer.invoke('orchestra:pause', paused),
  restartOrchestraTask: (taskId) => ipcRenderer.invoke('orchestra:restart-task', taskId),
  orchestraDiff: (taskId) => ipcRenderer.invoke('orchestra:diff', taskId),
  applyOrchestra: (files) => ipcRenderer.invoke('orchestra:apply', files),
  discardOrchestra: () => ipcRenderer.invoke('orchestra:discard'),
  reviseOrchestra: (feedback) => ipcRenderer.invoke('orchestra:revise', feedback),
  onOrchestraEvent: (callback) => {
    const handler = (_: any, event: any) => callback(event);
    ipcRenderer.on('orchestra:event', handler);
    return () => ipcRenderer.removeListener('orchestra:event', handler);
  },
  getAvailableAgents: () => ipcRenderer.invoke('agents:available'),
  getAgentModels: (forceRefresh?: boolean) => ipcRenderer.invoke('agents:models', forceRefresh),
  getAgentStatus: () => ipcRenderer.invoke('agents:status'),
  installAgent: (id) => ipcRenderer.invoke('agents:install', id),
  cancelAgentInstall: (id) => ipcRenderer.invoke('agents:cancel-install', id),
  onAgentInstallOutput: (callback) => {
    const handler = (_: any, event: any) => callback(event);
    ipcRenderer.on('agents:install-output', handler);
    return () => ipcRenderer.removeListener('agents:install-output', handler);
  },
  writeSquadPrompt: (text) => ipcRenderer.invoke('squad:write-prompt', text),
  getClaudeStream: () => ipcRenderer.invoke('squad:claude-stream'),
  collectSquadUsage: (file, cwd) => ipcRenderer.invoke('squad:collect-usage', { file, cwd }),

  generateCommand: (query) => ipcRenderer.invoke('ai:generateCommand', query),

  // Universal Shared Skills
  listSkills: (options) => ipcRenderer.invoke('skills:list', options),
  getSkill: (id) => ipcRenderer.invoke('skills:get', id),
  saveSkill: (skill) => ipcRenderer.invoke('skills:save', skill),
  deleteSkill: (id) => ipcRenderer.invoke('skills:delete', id),
  interpolateSkill: (template, values, parameters) =>
    ipcRenderer.invoke('skills:interpolate', { template, values, parameters }),

  // Persistent Memory
  getMemory: () => ipcRenderer.invoke('memory:get'),
  setMemoryFact: (key, value, source) => ipcRenderer.invoke('memory:setFact', { key, value, source }),
  deleteMemoryFact: (key) => ipcRenderer.invoke('memory:deleteFact', key),
  addMemoryRule: (rule) => ipcRenderer.invoke('memory:addRule', rule),
  removeMemoryRule: (rule) => ipcRenderer.invoke('memory:removeRule', rule),
  recordMemoryCommand: (cmd) => ipcRenderer.invoke('memory:recordCommand', cmd),
  getMemorySnippet: () => ipcRenderer.invoke('memory:promptSnippet'),
  getTestPlanPrompt: (goal, extra) => ipcRenderer.invoke('tests:planPrompt', goal, extra),
  resolveTestCommand: (agentOutput) => ipcRenderer.invoke('tests:resolveCommand', agentOutput),

  // Project Package Manager
  scanProjectPackages: (cwd) => ipcRenderer.invoke('packages:scan', { cwd }),
  checkPackageUpdates: (options) => ipcRenderer.invoke('packages:check-updates', options),
  executePackageAction: (options) => ipcRenderer.invoke('packages:execute', options),
  buildPackageCommand: (options) => ipcRenderer.invoke('packages:build-command', options),

  // Library Optimizer
  auditProjectDependencies: (cwd) => ipcRenderer.invoke('optimizer:audit', { cwd }),
  removeDeadPackages: (manifestPath, packages) => ipcRenderer.invoke('optimizer:remove-dead', { manifestPath, packages }),

  // Custom OpenAI-Compatible Endpoints
  listEndpoints: () => ipcRenderer.invoke('endpoints:list'),
  saveEndpoint: (endpoint) => ipcRenderer.invoke('endpoints:save', endpoint),
  deleteEndpoint: (id) => ipcRenderer.invoke('endpoints:delete', id),
  setActiveEndpoint: (id) => ipcRenderer.invoke('endpoints:set-active', id),
  testEndpoint: (payload) => ipcRenderer.invoke('endpoints:test', payload),

  // Context Optimizer
  optimizeContext: (raw, options) => ipcRenderer.invoke('context:optimize', { raw, options }),
  getContextStats: () => ipcRenderer.invoke('context:stats'),
  resetContextStats: () => ipcRenderer.invoke('context:reset-stats'),

  // Safe Git Worktree Sandbox
  createSandbox: (options) => ipcRenderer.invoke('sandbox:create', options),
  listSandboxes: (cwd) => ipcRenderer.invoke('sandbox:list', cwd),
  getWorktrees: (cwd) => ipcRenderer.invoke('sandbox:overview', cwd),
  getSandboxDiff: (worktreePath, baseBranch, cwd) => ipcRenderer.invoke('sandbox:diff', { worktreePath, baseBranch, cwd }),
  applySandbox: (options) => ipcRenderer.invoke('sandbox:apply', options),
  mergeSandbox: (options) => ipcRenderer.invoke('sandbox:merge', options),
  destroySandbox: (options) => ipcRenderer.invoke('sandbox:destroy', options),
  pruneSandboxes: () => ipcRenderer.invoke('sandbox:prune'),

  // Smart Ghost Text & Auto-Suggest
  getAutoSuggestion: (input) => ipcRenderer.invoke('suggest:get', input),

  // Settings & Configuration
  getConfig: (projectDir) => ipcRenderer.invoke('config:get', projectDir),
  getProjectConfig: (projectDir) => ipcRenderer.invoke('config:project-get', projectDir),
  setProjectConfig: (projectDir, overrides) => ipcRenderer.invoke('config:project-set', projectDir, overrides),
  updateConfig: (updates) => ipcRenderer.invoke('config:update', updates),
  resetConfig: () => ipcRenderer.invoke('config:reset'),

  notify: (notice) => ipcRenderer.invoke('notify', notice),
  logWrite: (level, message) => ipcRenderer.invoke('log:write', level, message),
  openLogsFolder: () => ipcRenderer.invoke('log:open-folder'),
  reportBug: () => ipcRenderer.invoke('log:report-bug'),
  saveTerminalOutput: (content, defaultName) => ipcRenderer.invoke('terminal:save-output', { content, defaultName }),
  listRuns: (cwd) => ipcRenderer.invoke('runs:list', cwd),
  getRun: (id) => ipcRenderer.invoke('runs:get', id),
  saveRun: (record) => ipcRenderer.invoke('runs:save', record),
  deleteRun: (id) => ipcRenderer.invoke('runs:delete', id),
  clearRuns: (cwd) => ipcRenderer.invoke('runs:clear', cwd),
  getUsageSummary: (since, cwd) => ipcRenderer.invoke('usage:summary', since, cwd),
  clearUsage: () => ipcRenderer.invoke('usage:clear'),
  getAgentLimits: (agent, model, force) => ipcRenderer.invoke('agent:usage-limits', { agent, model, force }),
  onUsageUpdated: (callback) => {
    const handler = (_: any, ev: any) => callback(ev);
    ipcRenderer.on('usage:updated', handler);
    return () => ipcRenderer.removeListener('usage:updated', handler);
  },
  listTemplates: (kind) => ipcRenderer.invoke('templates:list', kind),
  saveTemplate: (template) => ipcRenderer.invoke('templates:save', template),
  touchTemplate: (id) => ipcRenderer.invoke('templates:touch', id),
  deleteTemplate: (id) => ipcRenderer.invoke('templates:delete', id),

  // Practice
  nextPractice: (options) => ipcRenderer.invoke('practice:next', options),
  runPractice: (options) => ipcRenderer.invoke('practice:run', options),
  getPracticeSolution: (options) => ipcRenderer.invoke('practice:solution', options),
  getPracticeQuestions: (options) => ipcRenderer.invoke('practice:questions', options),
  askPracticeQuestions: (options) => ipcRenderer.invoke('practice:ask', options),
  answerPracticeQuestion: (options) => ipcRenderer.invoke('practice:answer', options),

  // Session Timeline & Technical Report Export
  generateReport: (data, format, options) => ipcRenderer.invoke('export:generate', { data, format, options }),
  saveReportToFile: (content, defaultName, format) =>
    ipcRenderer.invoke('export:save-file', { content, defaultName, format }),

  // Project Workspace & File Explorer
  openProjectFolder: () => ipcRenderer.invoke('workspace:open-folder'),
  setProjectFolder: (dir) => ipcRenderer.invoke('workspace:set-cwd', dir),
  getRecentProjects: () => ipcRenderer.invoke('workspace:get-recent-projects'),
  pickChatFolder: () => ipcRenderer.invoke('chat:pick-folder'),
  getChatFolderError: (cwd) => ipcRenderer.invoke('chat:folder-error', cwd),
  listProjectFiles: (dir, maxDepth) => ipcRenderer.invoke('workspace:list-files', { dir, maxDepth }),
  readProjectFile: (filePath) => ipcRenderer.invoke('workspace:read-file', filePath),
  findEditorFiles: (cwd, query) => ipcRenderer.invoke('files:find', { cwd, query }),
  listThemes: () => ipcRenderer.invoke('themes:list'),
  saveTheme: (theme) => ipcRenderer.invoke('themes:save', theme),
  deleteTheme: (id) => ipcRenderer.invoke('themes:delete', id),
  importTheme: () => ipcRenderer.invoke('themes:import'),
  exportTheme: (theme) => ipcRenderer.invoke('themes:export', theme),
  openThemesFolder: () => ipcRenderer.invoke('themes:folder'),
  onThemesChanged: (cb) => {
    const listener = (_e: unknown, themes: any[]) => cb(themes);
    ipcRenderer.on('themes:changed', listener);
    return () => ipcRenderer.removeListener('themes:changed', listener);
  },
  recordActivity: (kind) => ipcRenderer.send('activity:record', kind),
  getActivity: () => ipcRenderer.invoke('activity:summary'),
  getProfile: () => ipcRenderer.invoke('profile:get'),
  saveProfile: (changes) => ipcRenderer.invoke('profile:save', changes),
  getProfileMedia: (kind) => ipcRenderer.invoke('profile:media', kind),
  pickProfileMedia: (kind) => ipcRenderer.invoke('profile:pick-media', kind),
  clearProfileMedia: (kind) => ipcRenderer.invoke('profile:clear-media', kind),
  onProfileChanged: (cb) => {
    const listener = (_e: unknown, profile: any) => cb(profile);
    ipcRenderer.on('profile:changed', listener);
    return () => ipcRenderer.removeListener('profile:changed', listener);
  },
  onProfileMediaChanged: (cb) => {
    const listener = (_e: unknown, kinds: string[]) => cb(kinds);
    ipcRenderer.on('profile:media-changed', listener);
    return () => ipcRenderer.removeListener('profile:media-changed', listener);
  },
  teamInvoke: (channel, ...args) =>
    channel.startsWith('team:') ? ipcRenderer.invoke(channel, ...args) : Promise.reject(new Error('not a team channel')),
  onTeamEvent: (channel, cb) => {
    if (!channel.startsWith('team:')) return () => {};
    const listener = (_: unknown, payload: unknown) => cb(payload);
    ipcRenderer.on(channel, listener);
    return () => ipcRenderer.removeListener(channel, listener);
  },
  getSyncStatus: () => ipcRenderer.invoke('sync:status'),
  syncNow: () => ipcRenderer.invoke('sync:now'),
  onSyncStatus: (cb) => {
    const listener = (_e: unknown, status: any) => cb(status);
    ipcRenderer.on('sync:status', listener);
    return () => ipcRenderer.removeListener('sync:status', listener);
  },
  listEditorDir: (cwd, dir) => ipcRenderer.invoke('files:list-dir', { cwd, dir }),
  readEditorFile: (cwd, path) => ipcRenderer.invoke('files:read', { cwd, path }),
  writeEditorFile: (args) => ipcRenderer.invoke('files:write', args),
  getProjectConversations: () => ipcRenderer.invoke('workspace:get-conversations'),
  saveProjectConversation: (conv) => ipcRenderer.invoke('workspace:save-conversation', conv),

  // GitHub sign-in
  getAuthUser: () => ipcRenderer.invoke('auth:get-user'),
  startGitHubLogin: () => ipcRenderer.invoke('auth:login'),
  cancelGitHubLogin: () => ipcRenderer.invoke('auth:cancel'),
  logout: () => ipcRenderer.invoke('auth:logout'),
  openGitHubProfile: (url) => ipcRenderer.invoke('auth:open-profile', url),
  onAuthChanged: (callback) => {
    const handler = (_: any, user: GitHubUser | null) => callback(user);
    ipcRenderer.on('auth:changed', handler);
    return () => ipcRenderer.removeListener('auth:changed', handler);
  },
  onAuthError: (callback) => {
    const handler = (_: any, message: string) => callback(message);
    ipcRenderer.on('auth:error', handler);
    return () => ipcRenderer.removeListener('auth:error', handler);
  },

  // App updates
  getUpdateNotice: () => ipcRenderer.invoke('update:get-notice'),
  onUpdateNotice: (callback) => {
    const handler = (_: any, notice: UpdateNotice) => callback(notice);
    ipcRenderer.on('update:notice', handler);
    return () => ipcRenderer.removeListener('update:notice', handler);
  },
  openUpdateRelease: () => ipcRenderer.invoke('update:open-release'),
  getReleaseNotes: (version) => ipcRenderer.invoke('update:release-notes', version),
  installUpdate: () => ipcRenderer.invoke('update:install'),
  getUpdateStatus: () => ipcRenderer.invoke('update:get-status'),
  checkForUpdates: () => ipcRenderer.invoke('update:check'),
  onUpdateStatus: (callback) => {
    const handler = (_: any, status: UpdateStatus) => callback(status);
    ipcRenderer.on('update:status', handler);
    return () => ipcRenderer.removeListener('update:status', handler);
  },

  // Frameless Window Controls
  windowMinimize: () => ipcRenderer.send('window:minimize'),
  windowMaximizeToggle: () => ipcRenderer.send('window:maximize-toggle'),
  windowClose: () => ipcRenderer.send('window:close'),
  windowIsMaximized: () => ipcRenderer.invoke('window:is-maximized'),
  onWindowMaximizedChanged: (callback) => {
    const handler = (_: any, isMaximized: boolean) => callback(isMaximized);
    ipcRenderer.on('window:maximized-changed', handler);
    return () => ipcRenderer.removeListener('window:maximized-changed', handler);
  },
};

contextBridge.exposeInMainWorld('warpApi', api);
