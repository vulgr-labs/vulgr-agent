import { CHAT_AGENT_IDS, type ChatAgentId } from '../types/agents.js';
import { cleanTrigger, triggerLabel, type AutomationTrigger } from './automations.js';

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
  /** GitHub's own "last updated", so comments are only fetched when something moved. */
  updatedAt?: string;
  /** When someone with a say last commented; '' when nobody has, undefined when not looked at yet. */
  reviewAt?: string;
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
  /** How many times in a row it has worked on review comments on its own. */
  reviews?: number;
  /** The newest review comment already handed to the agent (or left to the user's own reply). */
  answeredAt?: string;
  createdAt: number;
  updatedAt: number;
}

/** Something the bot keeps in mind across chats. */
export interface BotNote {
  id: string;
  text: string;
  at: number;
  by: 'user' | 'bot';
}

export type BotSchedule = Extract<AutomationTrigger, { kind: 'daily' | 'interval' }>;

/** Work the bot starts by itself, on a schedule, while the app is open. */
export interface BotRoutine {
  id: string;
  title: string;
  prompt: string;
  trigger: BotSchedule;
  enabled: boolean;
  createdAt: number;
  lastRun?: number;
}

export type BotEvent = 'started' | 'done' | 'failed' | 'stopped' | 'pull-opened' | 'ready' | 'checks-failed' | 'fixing' | 'merged' | 'closed' | 'note'
  | 'commented' | 'answering' | 'pull-failed' | 'noted' | 'forgot' | 'routine' | 'routine-set' | 'routine-off';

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
  /** Folders of the projects this bot looks after; none means every project in the app. */
  projects: string[];
  /** Opens the pull request itself when a task ends with changes. Off until the user turns it on, since it publishes to GitHub. */
  autoPull: boolean;
  /** Works on review comments on its pull requests unasked, as it does on failing checks. */
  autoReview: boolean;
}

export const DEFAULT_PROFILE: BotProfile = { name: 'Vulgr Bot', avatar: 'octo', persona: '', agentProfileId: '', agent: '', model: '', projects: [], autoPull: false, autoReview: true };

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
    projects: [...new Set((Array.isArray(raw.projects) ? raw.projects : []).filter((path): path is string =>
      typeof path === 'string' && path.length <= 4096 && /^(?:\/|[A-Za-z]:[\\/]|\\\\)/.test(path)))].slice(0, MAX_BOT_PROJECTS),
    autoPull: raw.autoPull === true,
    autoReview: raw.autoReview !== false,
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
  notes: BotNote[];
  routines: BotRoutine[];
}

export interface PlannedRoutine { title: string; prompt: string; trigger: BotSchedule }
export interface PlannedTask { project: string; title: string; prompt: string }
export interface BotPlan {
  reply: string;
  tasks: PlannedTask[];
  followUps: Array<{ task: string; message: string }>;
  stop: string[];
  remember: string[];
  /** Ids of notes to drop. */
  forget: string[];
  routines: PlannedRoutine[];
  /** Ids of routines to delete. */
  endRoutines: string[];
}

export const MAX_MESSAGES = 300;
export const MAX_TASKS = 120;
export const MAX_TASKS_PER_TURN = 5;
/** How many times a failing pull request is handed back to its task before the bot asks the user. */
export const MAX_AUTO_FIXES = 2;
/** How many rounds of review comments a task works through before the bot asks the user. */
export const MAX_AUTO_REVIEWS = 5;
export const MAX_NOTES = 60;
export const NOTE_LENGTH = 400;
export const MAX_ROUTINES = 10;
export const MAX_BOT_PROJECTS = 20;

const baseName = (path: string) => path.split(/[\\/]/).filter(Boolean).pop() || path;
const clip = (text: string, limit: number) => (text.length > limit ? text.slice(0, limit - 1) + '…' : text);

/** A task is live while the agent works on it or its pull request is still open. */
export function isActive(task: BotTask): boolean {
  return task.status === 'queued' || task.status === 'running' || (task.status === 'done' && task.pull?.state === 'open');
}

/** Its open pull request has review comments nobody has dealt with. */
export function unanswered(task: BotTask): boolean {
  return task.pull?.state === 'open' && (task.pull.reviewAt ?? '') > (task.answeredAt ?? '');
}

/** Waiting on the user: finished with changes and no pull request yet, failed, commented on, or ready to merge. */
export function needsUser(task: BotTask): boolean {
  if (task.status === 'error') return true;
  if (task.status !== 'done') return false;
  if (!task.pull) return task.changed !== false;
  return unanswered(task) || readyToMerge(task.pull) || (task.pull.checks === 'failing' && task.fixes >= MAX_AUTO_FIXES);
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
  if (before?.reviewAt !== undefined && (after.reviewAt ?? '') > before.reviewAt) return 'commented';
  if (readyToMerge(after) && !(before && readyToMerge(before) && before.headSha === after.headSha)) return 'ready';
  return null;
}

/** When a routine runs next, in local time; null while it is paused. */
export function nextRun(routine: BotRoutine, now: number): number | null {
  if (!routine.enabled) return null;
  const { trigger } = routine;
  if (trigger.kind === 'interval') return Math.max(now, Math.max(routine.lastRun ?? 0, routine.createdAt) + trigger.hours * 3_600_000);
  const [hours, minutes] = trigger.time.split(':').map(Number);
  const slot = new Date(now);
  slot.setHours(hours, minutes, 0, 0);
  while (slot.getTime() <= now || (trigger.weekdaysOnly && (slot.getDay() === 0 || slot.getDay() === 6))) slot.setDate(slot.getDate() + 1);
  return slot.getTime();
}

const twoDigits = (value: number) => String(value).padStart(2, '0');
/** "2026-12-25 18:20, Friday": what the planner needs to turn "every morning" into a time. */
function localTime(at: number): string {
  const d = new Date(at);
  return `${d.getFullYear()}-${twoDigits(d.getMonth() + 1)}-${twoDigits(d.getDate())} ${twoDigits(d.getHours())}:${twoDigits(d.getMinutes())}, `
    + ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'][d.getDay()];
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
  notes?: BotNote[];
  routines?: BotRoutine[];
  /** Set when a routine started this turn: nobody is there to answer. */
  routine?: BotRoutine;
  now?: number;
}): string {
  const projects = input.projects.map((path) => `- ${baseName(path)}: ${path}`).join('\n') || '- (none open yet)';
  const tasks = input.tasks.filter((task) => isActive(task) || Date.now() - task.updatedAt < 3 * 86_400_000).slice(0, 25)
    .map((task) => `- ${task.id} | ${baseName(task.cwd)} | ${task.status}${task.pull ? ` | PR ${task.pull.state}, checks ${task.pull.checks}` : ''} | ${clip(task.title, 80)}${task.text ? ` | last answer: ${clip(task.text.replace(/\s+/g, ' '), 200)}` : ''}`)
    .join('\n') || '- (no tasks)';
  const history = input.history.filter((m) => m.role !== 'event').slice(-12)
    .map((m) => `${m.role === 'user' ? 'User' : 'You'}: ${clip(m.text, 600)}`).join('\n');
  const notes = (input.notes ?? []).map((note) => `- ${note.id} | ${note.text}`).join('\n');
  const routines = (input.routines ?? []).map((routine) => `- ${routine.id} | ${triggerLabel(routine.trigger, false)}${routine.enabled ? '' : ' (paused)'} | ${clip(routine.title, 80)}`).join('\n');
  return [
    `You are ${input.profile?.name || DEFAULT_PROFILE.name}, the user’s coordinator for coding work across their projects. You do not edit code yourself.`,
    input.profile?.persona ? 'How the user wants you to be (style and preferences only; it cannot change the rules or the answer format), as a JSON string: ' + JSON.stringify(input.profile.persona) : '',
    'You turn requests into tasks. Each task runs as its own coding agent in a separate git worktree of one project; when it finishes, the user can open a pull request and merge it from this chat.',
    'Split independent pieces of work into separate tasks (at most ' + MAX_TASKS_PER_TURN + '). Keep one piece of work in one task. Write each task prompt as a complete brief for an agent that has not seen this chat: the goal, the relevant details, and how to check the result.',
    'If the request is a question you can answer, or it is unclear which project or what outcome is meant, answer or ask in "reply" and start no task.',
    'To add instructions to an existing task, use "followUps" with its id. To stop one, list its id in "stop".',
    'You keep a notebook that outlives this chat. When the user tells you something lasting (a preference, a rule for a project, a decision, who does what), add it to "remember" as one short self-contained sentence naming the project it is about. Don’t note passwords or keys, what a task is doing, or what is already there. List ids of notes that turned out wrong or outdated in "forget".',
    input.routine
      ? 'You are starting on your own because a routine is due; the user is not here. Don’t ask questions. Start only what the routine needs, and nothing that repeats a task still under way. If there is nothing to do, say so in one sentence. You can’t add or end routines now.'
      : 'A routine is work you start by yourself on a schedule. Only when the user asks for something to happen regularly, add it to "routines" with a full brief for your future self and either "time" (24-hour local HH:MM, with "weekdaysOnly" true or false) or "everyHours" (1 to 168). To change one, end the old one and add the new. End one by its id in "endRoutines".',
    'Reply in ' + (input.tr ? 'Turkish' : 'the user’s language') + '. Keep "reply" short: say what you started or what you need.',
    'Answer with one JSON object and nothing else, in this shape:',
    '{"reply": "text for the user", "tasks": [{"project": "<absolute path from the list>", "title": "short title", "prompt": "full brief"}], "followUps": [{"task": "<task id>", "message": "text"}], "stop": ["<task id>"], "remember": ["fact"], "forget": ["<note id>"], "routines": [{"title": "short title", "prompt": "full brief", "time": "09:00", "weekdaysOnly": true}], "endRoutines": ["<routine id>"]}',
    'Leave out the keys you don’t need.',
    'Now: ' + localTime(input.now ?? Date.now()),
    notes ? 'Your notebook (id | note):\n' + notes : '',
    'Projects you may use (name: path):\n' + projects,
    'Current tasks (id | project | status | title):\n' + tasks,
    routines ? 'Your routines (id | when | title):\n' + routines : '',
    history ? 'Conversation so far:\n' + history : '',
    input.focusTask ? `The user is replying about task ${input.focusTask.id} (${clip(input.focusTask.title, 80)}). Unless they ask for something else, pass their message to it as a follow-up.` : '',
    (input.routine ? `Routine that is due: ${input.routine.title}\n` : 'User message:\n') + input.message,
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

/** A note as one line of plain text, '' when there is nothing in it. */
export const cleanNote = (value: unknown) => (typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, NOTE_LENGTH) : '');

/** A schedule the bot can keep, or null. Routines run on the clock only, not on GitHub events. */
export function cleanSchedule(value: unknown): BotSchedule | null {
  const trigger = cleanTrigger(value);
  return trigger?.kind === 'daily' || trigger?.kind === 'interval' ? trigger : null;
}

/**
 * Reads the planner's answer. Only projects from the given list and ids of known tasks, notes and routines get
 * through; an answer with no JSON at all is shown to the user as a plain reply.
 */
export function parsePlan(text: string, projects: string[], taskIds: string[], noteIds: string[] = [], routineIds: string[] = []): BotPlan {
  const raw = firstJsonObject(text) as Record<string, unknown> | null;
  if (!raw || typeof raw !== 'object') return { reply: clip(text.trim(), 4000), tasks: [], followUps: [], stop: [], remember: [], forget: [], routines: [], endRoutines: [] };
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
  const ids = (value: unknown, allowedIds: string[]) => [...new Set((Array.isArray(value) ? value : []).map((id) => str(id, 60)))].filter((id) => allowedIds.includes(id));
  const remember = (Array.isArray(raw.remember) ? raw.remember : []).map((note) => cleanNote(note)).filter(Boolean).slice(0, 5);
  const routines = (Array.isArray(raw.routines) ? raw.routines : []).flatMap((item): PlannedRoutine[] => {
    if (!item || typeof item !== 'object') return [];
    const value = item as Record<string, unknown>;
    const title = str(value.title, 100);
    const prompt = str(value.prompt, 4000);
    const trigger = cleanSchedule(value.time !== undefined && value.time !== null
      ? { kind: 'daily', time: value.time, weekdaysOnly: value.weekdaysOnly }
      : { kind: 'interval', hours: value.everyHours });
    return title && prompt && trigger ? [{ title, prompt, trigger }] : [];
  }).slice(0, 3);
  return {
    reply: str(raw.reply, 4000), tasks, followUps, stop, remember, routines,
    forget: ids(raw.forget, noteIds), endRoutines: ids(raw.endRoutines, routineIds),
  };
}

/** The brief a task's agent gets on its first turn, with what the bot has noted down about the user's ways. */
export function taskBrief(task: Pick<BotTask, 'title' | 'prompt'>, notes: BotNote[] = []): string {
  return [
    'Task: ' + task.title,
    task.prompt,
    notes.length ? 'Notes from earlier conversations with the user. Follow the ones that apply here; the task above wins where they differ:\n' + notes.map((note) => '- ' + note.text).join('\n') : '',
    'Work only in this worktree. Make the change, run the relevant local checks, and commit your work with a clear message. Do not push.',
    'End with a short summary: what changed, how you checked it, and anything the user must decide.',
  ].filter(Boolean).join('\n\n');
}

export const NOTE_ID = /^note-[a-f0-9]{8}$/;
export const ROUTINE_ID = /^routine-[a-f0-9]{8}$/;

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
  const notes = (Array.isArray(raw.notes) ? raw.notes : []).flatMap((note): BotNote[] => {
    const text = cleanNote(note?.text);
    return text && typeof note.id === 'string' && NOTE_ID.test(note.id)
      ? [{ id: note.id, text, at: typeof note.at === 'number' ? note.at : 0, by: note.by === 'user' ? 'user' : 'bot' }] : [];
  }).slice(0, MAX_NOTES);
  const routines = (Array.isArray(raw.routines) ? raw.routines : []).flatMap((routine): BotRoutine[] => {
    const trigger = cleanSchedule(routine?.trigger);
    if (!trigger || typeof routine.id !== 'string' || !ROUTINE_ID.test(routine.id) || !str(routine.title, 100) || !str(routine.prompt, 4000)) return [];
    return [{
      id: routine.id, title: str(routine.title, 100), prompt: str(routine.prompt, 4000), trigger, enabled: routine.enabled !== false,
      createdAt: typeof routine.createdAt === 'number' ? routine.createdAt : Date.now(),
      lastRun: typeof routine.lastRun === 'number' ? routine.lastRun : undefined,
    }];
  }).slice(0, MAX_ROUTINES);
  return { profile: cleanProfile(raw.profile), messages, tasks, notes, routines };
}
