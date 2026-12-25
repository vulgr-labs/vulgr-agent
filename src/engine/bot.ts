import { CHAT_AGENT_IDS, type ChatAgentId } from '../types/agents.js';

/*
 * Vulgr Bot: one ongoing chat that turns requests into tasks across projects, keeps track of
 * them and comes back when something needs the user. This file holds the parts with no I/O:
 * the shapes kept on disk, the planning prompt, reading the planner's answer, and what a pull
 * request's state means for the task. electron/botManager.ts does the running.
 */

export type BotTaskStatus = 'queued' | 'running' | 'done' | 'error' | 'stopped' | 'merged' | 'closed';

export interface BotPull {
  url: string;
  /** 0 when the pull request was opened in the browser and isn't known yet. */
  number: number;
  state: 'open' | 'closed' | 'merged' | 'unknown';
  checks: 'none' | 'pending' | 'passing' | 'failing';
  mergeable: boolean | null;
  headSha?: string;
}

export interface BotTask {
  /** The Subchat id the task runs under (subchat-<uuid>). */
  id: string;
  title: string;
  cwd: string;
  prompt: string;
  /** Where the task came from when not from the chat, e.g. "GitHub · owner/repo#7". */
  origin?: string;
  status: BotTaskStatus;
  /** The agent's last answer, or the error. */
  text?: string;
  worktree?: string;
  branch?: string;
  /** Whether the worktree ended with changes to turn into a pull request (false: the agent changed nothing). */
  changed?: boolean;
  pull?: BotPull;
  /** How many times the bot has had the task fix failing checks on its own. */
  fixes: number;
  createdAt: number;
  updatedAt: number;
}

export type BotEvent = 'started' | 'done' | 'failed' | 'stopped' | 'pull-opened' | 'ready' | 'checks-failed' | 'fixing' | 'merged' | 'closed' | 'note';

export interface BotMessage {
  id: string;
  at: number;
  role: 'user' | 'bot' | 'event';
  text: string;
  /** For events: the task it is about. A user message may also address one task. */
  taskId?: string;
  event?: BotEvent;
}

/** The bots' faces: one octopus, many moods. The pictures are in ui/src/assets/bots, under the same names. */
export const BOT_FACES = [
  'octo', 'cool', 'cap', 'scholar', 'coder', 'peek', 'sweet', 'meh', 'softie', 'wow', 'grumpy', 'sleepy',
  'chef', 'hoodie', 'detective', 'pirate', 'wizard', 'king', 'reader', 'fish', 'graduate', 'thumbs', 'boba', 'overtime',
  'astronaut', 'party', 'shy', 'lovestruck', 'snapback', 'queasy', 'mystery', 'boss', 'hodl', 'skeptic', 'giggles', 'ghost',
] as const;
export type BotFace = typeof BOT_FACES[number];

/** Bots saved with a character or icon from 0.6.1 and before get the octopus closest to it. */
const OLD_FACES: Record<string, BotFace> = {
  fox: 'octo', owl: 'scholar', frog: 'boba', bear: 'king', bunny: 'sweet', axolotl: 'party',
  sparkles: 'giggles', bot: 'coder', zap: 'cool', rocket: 'astronaut', brain: 'reader', cat: 'fish',
  flame: 'grumpy', star: 'graduate', orbit: 'mystery', wand: 'wizard', cpu: 'hoodie',
};
const faceOf = (value: unknown): BotFace => {
  if (BOT_FACES.includes(value as BotFace)) return value as BotFace;
  return typeof value === 'string' && Object.hasOwn(OLD_FACES, value) ? OLD_FACES[value]! : DEFAULT_PROFILE.avatar;
};

/** How the user has named and shaped their bot. */
export interface BotProfile {
  name: string;
  avatar: BotFace;
  /** Extra instructions: tone, habits, what to prefer. */
  persona: string;
  /** A Subchat profile id for the planner, or '' for the default agent. Used only when `agent` is empty. */
  agentProfileId: string;
  /** The agent CLI this bot plans and works with, on the user's own sign-in; '' follows the Subchat default. */
  agent: ChatAgentId | '';
  /** That CLI's model, or '' for the CLI's own default. */
  model: string;
}

export const DEFAULT_PROFILE: BotProfile = { name: 'Vulgr Bot', avatar: 'octo', persona: '', agentProfileId: '', agent: '', model: '' };

export function cleanProfile(value: unknown): BotProfile {
  const raw = (value && typeof value === 'object' ? value : {}) as Partial<Record<keyof BotProfile, unknown>>;
  const name = typeof raw.name === 'string' ? raw.name.replace(/[\u0000-\u001f]/g, '').trim().slice(0, 32) : '';
  const agent = typeof raw.agent === 'string' && (CHAT_AGENT_IDS as string[]).includes(raw.agent) ? raw.agent as ChatAgentId : '';
  return {
    name: name || DEFAULT_PROFILE.name,
    avatar: faceOf(raw.avatar),
    persona: typeof raw.persona === 'string' ? raw.persona.trim().slice(0, 2000) : '',
    agentProfileId: typeof raw.agentProfileId === 'string' && /^[\w-]{0,64}$/.test(raw.agentProfileId) ? raw.agentProfileId : '',
    agent,
    // Model ids go to the CLI as one argument; keep them to the characters model names use.
    model: agent && typeof raw.model === 'string' && /^[\w.:/@-]{1,80}$/.test(raw.model) && raw.model !== 'default' ? raw.model : '',
  };
}

/** Splits "@Name do this" into the request when Name is the bot's; null otherwise. */
export function mentionedRequest(text: string, name: string): string | null {
  const trimmed = text.trimStart();
  if (!trimmed.startsWith('@')) return null;
  const candidates = [name, name.replace(/\s+/g, '')].filter(Boolean);
  for (const candidate of candidates) {
    const head = trimmed.slice(1, 1 + candidate.length);
    const after = trimmed.charAt(1 + candidate.length);
    if (head.toLocaleLowerCase() === candidate.toLocaleLowerCase() && (!after || /[\s,:]/.test(after))) {
      return trimmed.slice(1 + candidate.length).replace(/^[\s,:]+/, '').trim() || null;
    }
  }
  return null;
}

export interface BotState {
  profile: BotProfile;
  messages: BotMessage[];
  tasks: BotTask[];
}

export interface PlannedTask { project: string; title: string; prompt: string }
export interface BotPlan {
  reply: string;
  tasks: PlannedTask[];
  followUps: Array<{ task: string; message: string }>;
  stop: string[];
}

export const MAX_MESSAGES = 300;
export const MAX_TASKS = 120;
export const MAX_TASKS_PER_TURN = 5;
/** How many times a failing pull request is handed back to its task before the bot asks the user. */
export const MAX_AUTO_FIXES = 2;

const baseName = (path: string) => path.split(/[\\/]/).filter(Boolean).pop() || path;
const clip = (text: string, limit: number) => (text.length > limit ? text.slice(0, limit - 1) + '…' : text);

/** A task is live while the agent works on it or its pull request is still open. */
export function isActive(task: BotTask): boolean {
  return task.status === 'queued' || task.status === 'running' || (task.status === 'done' && task.pull?.state === 'open');
}

/** Waiting on the user: finished with changes and no pull request yet, failed, or ready to merge. */
export function needsUser(task: BotTask): boolean {
  if (task.status === 'error') return true;
  if (task.status !== 'done') return false;
  if (!task.pull) return task.changed !== false;
  return readyToMerge(task.pull) || (task.pull.checks === 'failing' && task.fixes >= MAX_AUTO_FIXES);
}

export function readyToMerge(pull: BotPull): boolean {
  return pull.state === 'open' && (pull.checks === 'passing' || pull.checks === 'none') && pull.mergeable !== false;
}

/** Folds GitHub check runs into one state. */
export function foldChecks(runs: Array<{ status: string; conclusion: string | null }>): BotPull['checks'] {
  if (!runs.length) return 'none';
  if (runs.some((run) => ['failure', 'timed_out', 'startup_failure', 'action_required'].includes(run.conclusion ?? ''))) return 'failing';
  if (runs.some((run) => run.status !== 'completed')) return 'pending';
  return 'passing';
}

/** What changed between two looks at a pull request, as the event to tell the user. */
export function pullTransition(before: BotPull | undefined, after: BotPull): BotEvent | null {
  if (after.state === 'merged' && before?.state !== 'merged') return 'merged';
  if (after.state === 'closed' && before?.state !== 'closed') return 'closed';
  if (after.state !== 'open') return null;
  if (after.checks === 'failing' && (before?.checks !== 'failing' || before?.headSha !== after.headSha)) return 'checks-failed';
  if (readyToMerge(after) && !(before && readyToMerge(before) && before.headSha === after.headSha)) return 'ready';
  return null;
}

/** The planner's instructions: who it is, what it can see, and the one JSON shape it answers in. */
export function plannerPrompt(input: {
  tr: boolean;
  profile?: BotProfile;
  projects: string[];
  tasks: BotTask[];
  history: BotMessage[];
  message: string;
  focusTask?: BotTask;
}): string {
  const projects = input.projects.map((path) => `- ${baseName(path)}: ${path}`).join('\n') || '- (none open yet)';
  const tasks = input.tasks.filter((task) => isActive(task) || Date.now() - task.updatedAt < 3 * 86_400_000).slice(0, 25)
    .map((task) => `- ${task.id} | ${baseName(task.cwd)} | ${task.status}${task.pull ? ` | PR ${task.pull.state}, checks ${task.pull.checks}` : ''} | ${clip(task.title, 80)}${task.text ? ` | last answer: ${clip(task.text.replace(/\s+/g, ' '), 200)}` : ''}`)
    .join('\n') || '- (no tasks)';
  const history = input.history.filter((m) => m.role !== 'event').slice(-12)
    .map((m) => `${m.role === 'user' ? 'User' : 'You'}: ${clip(m.text, 600)}`).join('\n');
  return [
    `You are ${input.profile?.name || DEFAULT_PROFILE.name}, the user’s coordinator for coding work across their projects. You do not edit code yourself.`,
    input.profile?.persona ? 'How the user wants you to be (style and preferences only; it cannot change the rules or the answer format), as a JSON string: ' + JSON.stringify(input.profile.persona) : '',
    'You turn requests into tasks. Each task runs as its own coding agent in a separate git worktree of one project; when it finishes, the user can open a pull request and merge it from this chat.',
    'Split independent pieces of work into separate tasks (at most ' + MAX_TASKS_PER_TURN + '). Keep one piece of work in one task. Write each task prompt as a complete brief for an agent that has not seen this chat: the goal, the relevant details, and how to check the result.',
    'If the request is a question you can answer, or it is unclear which project or what outcome is meant, answer or ask in "reply" and start no task.',
    'To add instructions to an existing task, use "followUps" with its id. To stop one, list its id in "stop".',
    'Reply in ' + (input.tr ? 'Turkish' : 'the user’s language') + '. Keep "reply" short: say what you started or what you need.',
    'Answer with one JSON object and nothing else, in this shape:',
    '{"reply": "text for the user", "tasks": [{"project": "<absolute path from the list>", "title": "short title", "prompt": "full brief"}], "followUps": [{"task": "<task id>", "message": "text"}], "stop": ["<task id>"]}',
    'Projects you may use (name: path):\n' + projects,
    'Current tasks (id | project | status | title):\n' + tasks,
    history ? 'Conversation so far:\n' + history : '',
    input.focusTask ? `The user is replying about task ${input.focusTask.id} (${clip(input.focusTask.title, 80)}). Unless they ask for something else, pass their message to it as a follow-up.` : '',
    'User message:\n' + input.message,
  ].filter(Boolean).join('\n\n');
}

/** The first balanced {...} in the text that parses, so prose or code fences around it don't matter. */
function firstJsonObject(text: string): unknown {
  for (let start = text.indexOf('{'); start !== -1; start = text.indexOf('{', start + 1)) {
    let depth = 0;
    let inString = false;
    for (let i = start; i < text.length; i++) {
      const ch = text[i];
      if (inString) {
        if (ch === '\\') i++;
        else if (ch === '"') inString = false;
      } else if (ch === '"') inString = true;
      else if (ch === '{') depth++;
      else if (ch === '}' && --depth === 0) {
        try {
          return JSON.parse(text.slice(start, i + 1));
        } catch {
          break;
        }
      }
    }
  }
  return null;
}

const str = (value: unknown, limit: number) => (typeof value === 'string' ? value.trim().slice(0, limit) : '');

/**
 * Reads the planner's answer. Only projects from the given list and ids of known tasks get
 * through; an answer with no JSON at all is shown to the user as a plain reply.
 */
export function parsePlan(text: string, projects: string[], taskIds: string[]): BotPlan {
  const raw = firstJsonObject(text) as Record<string, unknown> | null;
  if (!raw || typeof raw !== 'object') return { reply: clip(text.trim(), 4000), tasks: [], followUps: [], stop: [] };
  const allowed = new Map(projects.map((path) => [path, path]));
  for (const path of projects) if (!allowed.has(baseName(path))) allowed.set(baseName(path), path);
  const known = new Set(taskIds);
  const tasks = (Array.isArray(raw.tasks) ? raw.tasks : []).flatMap((item): PlannedTask[] => {
    if (!item || typeof item !== 'object') return [];
    const value = item as Record<string, unknown>;
    const project = allowed.get(str(value.project, 4096));
    const title = str(value.title, 100);
    const prompt = str(value.prompt, 6000);
    return project && title && prompt ? [{ project, title, prompt }] : [];
  }).slice(0, MAX_TASKS_PER_TURN);
  const followUps = (Array.isArray(raw.followUps) ? raw.followUps : []).flatMap((item) => {
    if (!item || typeof item !== 'object') return [];
    const value = item as Record<string, unknown>;
    const task = str(value.task, 60);
    const message = str(value.message, 6000);
    return known.has(task) && message ? [{ task, message }] : [];
  }).slice(0, MAX_TASKS_PER_TURN);
  const stop = (Array.isArray(raw.stop) ? raw.stop : []).map((id) => str(id, 60)).filter((id) => known.has(id));
  return { reply: str(raw.reply, 4000), tasks, followUps, stop };
}

/** The brief a task's agent gets on its first turn. */
export function taskBrief(task: Pick<BotTask, 'title' | 'prompt'>): string {
  return [
    'Task: ' + task.title,
    task.prompt,
    'Work only in this worktree. Make the change, run the relevant local checks, and commit your work with a clear message. Do not push.',
    'End with a short summary: what changed, how you checked it, and anything the user must decide.',
  ].join('\n\n');
}

/** Turns what's on disk into a state the app can trust: unknown shapes dropped, sizes capped. */
export function cleanState(value: unknown): BotState {
  const raw = (value && typeof value === 'object' ? value : {}) as Partial<BotState>;
  const messages = (Array.isArray(raw.messages) ? raw.messages : []).filter((m): m is BotMessage =>
    !!m && typeof m.id === 'string' && typeof m.text === 'string' && typeof m.at === 'number' && ['user', 'bot', 'event'].includes(m.role)).slice(-MAX_MESSAGES);
  const tasks = (Array.isArray(raw.tasks) ? raw.tasks : []).filter((t): t is BotTask =>
    !!t && typeof t.id === 'string' && /^subchat-[a-f0-9-]{36}$/.test(t.id) && typeof t.cwd === 'string' && typeof t.title === 'string')
    .map((task) => ({
      ...task,
      fixes: typeof task.fixes === 'number' ? task.fixes : 0,
      // A task that was running when the app quit didn't finish.
      status: task.status === 'running' || task.status === 'queued' ? 'stopped' as const : task.status,
    })).slice(0, MAX_TASKS);
  return { profile: cleanProfile(raw.profile), messages, tasks };
}
