import { workflowFailed, type GitHubRepositoryStatus, type SubchatSource } from '../types/subchat.js';

/**
 * Automations: prompts that run on their own, on a schedule or when something happens on GitHub.
 * Each run is a Subchat in its own worktree, so nothing lands in the checked-out branch unasked.
 */
export type AutomationTrigger =
  | { kind: 'daily'; time: string; weekdaysOnly: boolean }
  | { kind: 'interval'; hours: number }
  | { kind: 'pull-opened' }
  | { kind: 'ci-failed' };

export interface Automation {
  id: string;
  name: string;
  cwd: string;
  prompt: string;
  profileId?: string;
  trigger: AutomationTrigger;
  enabled: boolean;
  createdAt: number;
}

export interface AutomationRun {
  /** The Subchat id the run used. */
  id: string;
  automationId: string;
  name: string;
  /** What set it off, e.g. "PR #12" or "Daily 09:00". */
  subject: string;
  startedAt: number;
  finishedAt?: number;
  status: 'running' | 'done' | 'error' | 'stopped';
  text?: string;
  error?: string;
  worktree?: string;
}

export const MAX_AUTOMATIONS = 30;
const ID = /^auto-[a-f0-9-]{36}$/;
/** A daily slot missed by more than this (the app was closed) is skipped, not run late. */
const CATCH_UP_MS = 60 * 60 * 1000;

export function cleanTrigger(input: unknown): AutomationTrigger | null {
  const t = input as Partial<Record<string, unknown>> | null;
  if (!t || typeof t !== 'object') return null;
  if (t.kind === 'daily' && typeof t.time === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(t.time)) {
    return { kind: 'daily', time: t.time, weekdaysOnly: t.weekdaysOnly === true };
  }
  if (t.kind === 'interval' && typeof t.hours === 'number' && Number.isInteger(t.hours) && t.hours >= 1 && t.hours <= 168) {
    return { kind: 'interval', hours: t.hours };
  }
  if (t.kind === 'pull-opened' || t.kind === 'ci-failed') return { kind: t.kind };
  return null;
}

/** The automation as saved, or null when the input can't be one. */
export function cleanAutomation(input: unknown, now = Date.now()): Automation | null {
  const a = input as Partial<Record<string, unknown>> | null;
  if (!a || typeof a !== 'object') return null;
  const trigger = cleanTrigger(a.trigger);
  const name = typeof a.name === 'string' ? a.name.replace(/\s+/g, ' ').trim().slice(0, 80) : '';
  const prompt = typeof a.prompt === 'string' ? a.prompt.trim().slice(0, 4000) : '';
  if (typeof a.id !== 'string' || !ID.test(a.id) || !trigger || !name) return null;
  if (typeof a.cwd !== 'string' || !a.cwd || a.cwd.length > 4096) return null;
  // A scheduled run has nothing else to go on; GitHub triggers bring their own task.
  if (!prompt && (trigger.kind === 'daily' || trigger.kind === 'interval')) return null;
  return {
    id: a.id, name, cwd: a.cwd, prompt, trigger,
    profileId: typeof a.profileId === 'string' && a.profileId ? a.profileId.slice(0, 100) : undefined,
    enabled: a.enabled !== false,
    createdAt: typeof a.createdAt === 'number' && a.createdAt > 0 && a.createdAt <= now ? a.createdAt : now,
  };
}

export function cleanAutomations(input: unknown, now = Date.now()): Automation[] {
  if (!Array.isArray(input)) return [];
  const seen = new Set<string>();
  return input.map((item) => cleanAutomation(item, now))
    .filter((item): item is Automation => !!item && !seen.has(item.id) && !!seen.add(item.id))
    .slice(0, MAX_AUTOMATIONS);
}

/** The latest daily slot at or before `now`, in local time; null on a skipped weekend. */
function dailySlot(time: string, weekdaysOnly: boolean, now: Date): number | null {
  const [h, m] = time.split(':').map(Number);
  const slot = new Date(now);
  slot.setHours(h, m, 0, 0);
  if (slot.getTime() > now.getTime()) slot.setDate(slot.getDate() - 1);
  const day = slot.getDay();
  if (weekdaysOnly && (day === 0 || day === 6)) return null;
  return slot.getTime();
}

/** Whether a scheduled automation should start now. `lastRun` is when it last started. */
export function scheduleDue(automation: Pick<Automation, 'trigger' | 'createdAt'>, lastRun: number | undefined, now: Date): boolean {
  const { trigger } = automation;
  const since = Math.max(lastRun ?? 0, automation.createdAt);
  if (trigger.kind === 'interval') return now.getTime() - since >= trigger.hours * 3_600_000;
  if (trigger.kind !== 'daily') return false;
  const slot = dailySlot(trigger.time, trigger.weekdaysOnly, now);
  return slot !== null && slot > since && now.getTime() - slot < CATCH_UP_MS;
}

export interface GitHubEvent {
  key: string;
  subject: string;
  source: SubchatSource;
}

/** Pull requests or failed runs in `status` that a GitHub-triggered automation should react to. */
export function githubEvents(trigger: AutomationTrigger, status: GitHubRepositoryStatus): GitHubEvent[] | null {
  if (trigger.kind === 'pull-opened') {
    if (status.pulls.error) return null;
    return status.pulls.items.filter((pull) => !pull.draft).map((pull) => ({
      key: 'pull:' + pull.number,
      subject: 'PR #' + pull.number,
      source: { kind: 'pull', repository: status.repository, number: pull.number },
    }));
  }
  if (trigger.kind === 'ci-failed') {
    if (status.workflows.error) return null;
    return status.workflows.items.filter((run) => workflowFailed(run.conclusion)).map((run) => ({
      key: 'run:' + run.id + ':' + run.attempt,
      subject: 'CI #' + run.number,
      source: { kind: 'workflow', repository: status.repository, runId: run.id, attempt: run.attempt },
    }));
  }
  return [];
}

/**
 * Events not seen before. The first look only records what's there: an automation reacts to
 * what happens after it was made, not to every pull request already open.
 */
export function unseenEvents(events: GitHubEvent[], seen: string[] | undefined): { fresh: GitHubEvent[]; seen: string[] } {
  const known = new Set(seen);
  const keys = events.map((event) => event.key);
  // Keep keys that dropped off the list too, so an old run that reappears doesn't fire again.
  const next = [...new Set([...keys, ...(seen ?? [])])].slice(0, 500);
  return { fresh: seen ? events.filter((event) => !known.has(event.key)) : [], seen: next };
}

export function triggerLabel(trigger: AutomationTrigger, tr: boolean): string {
  switch (trigger.kind) {
    case 'daily': return (tr ? (trigger.weekdaysOnly ? 'Hafta içi ' : 'Her gün ') : (trigger.weekdaysOnly ? 'Weekdays ' : 'Daily ')) + trigger.time;
    case 'interval': return tr ? trigger.hours + ' saatte bir' : 'Every ' + trigger.hours + 'h';
    case 'pull-opened': return tr ? 'Yeni PR açılınca' : 'When a PR opens';
    case 'ci-failed': return tr ? 'CI düşünce' : 'When CI fails';
  }
}
