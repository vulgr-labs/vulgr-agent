import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import { dirname, join } from 'node:path';

/** One usage window of a subscription plan. */
export interface RateWindow {
  usedPercent: number;
  /** When the window starts over (ms). */
  resetsAt?: number;
}

export interface PlanRateLimits {
  fiveHour?: RateWindow;
  weekly?: RateWindow;
  /** When the CLI reported them (ms). */
  at: number;
}

const FILE = join(os.homedir(), '.vulgr', 'claude-limits.json');
let latest: PlanRateLimits | null | undefined;

/**
 * Claude Code reports the plan's 5-hour and weekly usage in a rate_limit_event
 * during every run; there is no command that prints it. Kept on disk so the
 * meter has numbers after a restart, before the next message.
 */
export function recordClaudeRateLimitEvent(event: any): void {
  if (event?.type !== 'rate_limit_event') return;
  const windows = event.rate_limit_info?.unifiedWindows;
  if (!windows) return;
  const read = (w: any): RateWindow | undefined => {
    if (typeof w?.utilization !== 'number') return undefined;
    // A fraction (0.07); guard against a CLI that switches to percent.
    const used = w.utilization > 1 ? w.utilization : w.utilization * 100;
    return {
      usedPercent: Math.round(Math.max(0, Math.min(100, used))),
      resetsAt: typeof w.resetsAt === 'number' ? w.resetsAt * 1000 : undefined,
    };
  };
  latest = { fiveHour: read(windows.five_hour), weekly: read(windows.seven_day), at: Date.now() };
  try {
    mkdirSync(dirname(FILE), { recursive: true });
    writeFileSync(FILE, JSON.stringify(latest));
  } catch {
    // The meter still has this run's numbers in memory.
  }
}

export function latestClaudeRateLimits(): PlanRateLimits | null {
  if (latest === undefined) {
    try {
      latest = JSON.parse(readFileSync(FILE, 'utf8')) as PlanRateLimits;
    } catch {
      latest = null;
    }
  }
  return latest ?? null;
}
