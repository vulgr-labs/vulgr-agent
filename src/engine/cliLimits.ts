import { execFile, spawn } from 'child_process';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import os from 'node:os';
import { join } from 'node:path';
import { AdapterFactory } from '../adapters/factory.js';
import { latestClaudeRateLimits, type PlanRateLimits, type RateWindow } from './claudeRateLimits.js';
import { AgyAdapter } from '../adapters/agy.js';
import { cliInvocation } from '../utils/cliInvocation.js';
import { agentSearchPath } from '../utils/agentSearchPath.js';

export interface LimitBucket {
  window: '5h' | 'weekly';
  name: string;
  remainingFraction: number; // 0.0 to 1.0
  remainingPercent: number;  // 0 to 100
  usedPercent: number;       // 0 to 100
  description?: string;
  resetTime?: string;
}

export interface AgentCliLimits {
  agent: string;
  groupName: string;
  /** Missing when the CLI doesn't report that window (Cursor reports none). */
  fiveHour?: LimitBucket;
  weekly?: LimitBucket;
  /** Subscription plan, when the CLI tells it (Cursor: "Pro"). */
  plan?: string;
  fetchedAt: number;
}

function toBucket(w: RateWindow | undefined, win: '5h' | 'weekly'): LimitBucket | undefined {
  if (!w) return undefined;
  // A window that has reset since the CLI last reported it starts from zero.
  const used = w.resetsAt && w.resetsAt < Date.now() ? 0 : w.usedPercent;
  return {
    window: win,
    name: win === '5h' ? '5-Hour Limit' : 'Weekly Limit',
    remainingFraction: (100 - used) / 100,
    remainingPercent: 100 - used,
    usedPercent: used,
    resetTime: w.resetsAt && w.resetsAt > Date.now() ? new Date(w.resetsAt).toISOString() : undefined,
  };
}

function fromPlanLimits(agent: string, groupName: string, l: PlanRateLimits | null): AgentCliLimits | null {
  if (!l || (!l.fiveHour && !l.weekly)) return null;
  return { agent, groupName, fiveHour: toBucket(l.fiveHour, '5h'), weekly: toBucket(l.weekly, 'weekly'), fetchedAt: l.at };
}

/** Finds the rate_limits object in a Codex session line, wherever the event nests it. */
function findRateLimits(v: any, depth = 0): any {
  if (!v || typeof v !== 'object' || depth > 4) return null;
  if (v.rate_limits && typeof v.rate_limits === 'object') return v.rate_limits;
  for (const k of Object.keys(v)) {
    const found = findRateLimits(v[k], depth + 1);
    if (found) return found;
  }
  return null;
}

/**
 * Codex writes the plan's usage (primary: 5 hours, secondary: a week) into its
 * session files at ~/.codex/sessions/YYYY/MM/DD/rollout-*.jsonl after each turn.
 */
export function latestCodexRateLimits(root = join(os.homedir(), '.codex', 'sessions')): PlanRateLimits | null {
  const newestDir = (dir: string, depth: number): string | null => {
    if (depth === 0) return dir;
    let names: string[];
    try {
      names = readdirSync(dir).filter((n) => /^\d+$/.test(n)).sort().reverse();
    } catch {
      return null;
    }
    for (const n of names) {
      const found = newestDir(join(dir, n), depth - 1);
      if (found) return found;
    }
    return null;
  };
  const day = newestDir(root, 3);
  if (!day) return null;
  let files: { path: string; mtime: number }[];
  try {
    files = readdirSync(day)
      .filter((n) => n.endsWith('.jsonl'))
      .map((n) => ({ path: join(day, n), mtime: statSync(join(day, n)).mtimeMs }))
      .sort((a, b) => b.mtime - a.mtime);
  } catch {
    return null;
  }
  for (const f of files) {
    let lines: string[];
    try {
      lines = readFileSync(f.path, 'utf8').split('\n');
    } catch {
      continue;
    }
    for (let i = lines.length - 1; i >= 0; i--) {
      if (!lines[i].includes('"rate_limits"')) continue;
      let rl: any;
      try {
        rl = findRateLimits(JSON.parse(lines[i]));
      } catch {
        continue;
      }
      if (!rl) continue;
      const read = (w: any): RateWindow | undefined =>
        typeof w?.used_percent === 'number'
          ? {
              usedPercent: Math.round(Math.max(0, Math.min(100, w.used_percent))),
              resetsAt: typeof w.resets_at === 'number' ? w.resets_at * 1000 : undefined,
            }
          : undefined;
      const windows = [rl.primary, rl.secondary].filter(Boolean);
      const short = windows.find((w: any) => (w.window_minutes ?? 0) <= 300) ?? rl.primary;
      const long = windows.find((w: any) => (w.window_minutes ?? 0) >= 10080) ?? rl.secondary;
      return { fiveHour: read(short), weekly: read(long), at: f.mtime };
    }
  }
  return null;
}

/** Cursor's CLI tells the plan but no usage numbers. */
function cursorPlan(): Promise<string | null> {
  const adapter = AdapterFactory.getAdapter('cursor') as any;
  const bin = (typeof adapter?.resolveBinary === 'function' ? adapter.resolveBinary() : null) || 'cursor-agent';
  return new Promise((resolve) => {
    execFile(bin, ['about', '--format', 'json'], { timeout: 10_000, windowsHide: true }, (err, stdout) => {
      if (err) return resolve(null);
      try {
        const tier = JSON.parse(stdout)?.subscriptionTier;
        resolve(typeof tier === 'string' && tier ? tier : null);
      } catch {
        resolve(null);
      }
    });
  });
}

export class CliLimitsService {
  private cache = new Map<string, { data: AgentCliLimits; expiresAt: number }>();
  private agyLimits?: { groups: AgentCliLimits[]; expiresAt: number };
  private agyRequest?: Promise<AgentCliLimits[]>;

  async getLimits(agent: string, model?: string, force = false): Promise<AgentCliLimits | null> {
    const normAgent = (agent || '').toLowerCase().trim();
    // Local models and custom endpoints have no plan quota.
    if (['opencode', 'custom'].includes(normAgent)) {
      return null;
    }
    // Each CLI's own numbers, not Antigravity's quota for the same model family.
    if (normAgent === 'claude') return fromPlanLimits(agent, 'Claude Code', latestClaudeRateLimits());
    if (normAgent === 'codex') return fromPlanLimits(agent, 'Codex', latestCodexRateLimits());
    if (normAgent === 'cursor') {
      const cached = this.cache.get('cursor');
      if (!force && cached && cached.expiresAt > Date.now()) return cached.data;
      const plan = await cursorPlan();
      if (!plan) return null;
      const data: AgentCliLimits = { agent, groupName: 'Cursor', plan, fetchedAt: Date.now() };
      this.cache.set('cursor', { data, expiresAt: Date.now() + 10 * 60_000 });
      return data;
    }

    if (normAgent !== 'agy') return null;
    const cached = this.agyLimits;
    let groups: AgentCliLimits[];
    if (!force && cached && cached.expiresAt > Date.now()) {
      groups = cached.groups;
    } else {
      this.agyRequest ??= this.fetchAgyLimits().catch(() => []).then((data) => {
        this.agyLimits = { groups: data, expiresAt: Date.now() + (data.length ? 120_000 : 15_000) };
        return data;
      }).finally(() => { this.agyRequest = undefined; });
      groups = await this.agyRequest;
    }

    const selected = (model || 'gemini').toLowerCase();
    const group = selected.includes('claude') ? 'claude'
      : selected.includes('gpt') || selected.includes('codex') ? 'gpt'
      : selected === 'default' || selected.includes('gemini') ? 'gemini'
      : undefined;
    if (!group) return null;
    const matching = groups.filter((entry) => entry.groupName.toLowerCase().includes(group));
    const variant = selected.includes('flash') ? 'flash' : selected.includes('pro') ? 'pro' : '';
    return (variant && matching.find((entry) => entry.groupName.toLowerCase().includes(variant))) || matching[0] || null;
  }

  private async fetchAgyLimits(): Promise<AgentCliLimits[]> {
    const bin = await new AgyAdapter().resolveBinaryAsync();
    if (!bin) return [];
    const searchPath = agentSearchPath();
    const launch = await cliInvocation(bin, ['-p', '/usage', '--output-format', 'json'], {
      ...process.env, PATH: searchPath, Path: searchPath,
    });

    return new Promise<AgentCliLimits[]>((resolve) => {
      let stdout = '';
      let isSettled = false;

      const finish = (res: AgentCliLimits[]) => {
        if (isSettled) return;
        isSettled = true;
        clearTimeout(timer);
        resolve(res);
      };

      const timer = setTimeout(() => {
        try {
          child.kill();
        } catch {}
        finish([]);
      }, 20_000);

      const child = spawn(launch.file, launch.args, {
        env: launch.env, windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'],
      });

      child.stdout?.on('data', (d: Buffer) => {
        stdout += d.toString();
      });

      child.on('error', () => finish([]));

      child.on('close', (code: number | null) => {
        if (code !== 0 || !stdout.trim()) {
          return finish([]);
        }

        try {
          const json = JSON.parse(stdout);
          const groups: any[] = json.command?.data?.groups ?? [];
          if (groups.length === 0) return finish([]);

          const now = Date.now();
          const parsedGroups = new Map<string, AgentCliLimits>();

          for (const g of groups) {
            const groupName = String(g.name || '');
            const buckets: any[] = g.buckets ?? [];
            const b5h = buckets.find((b: any) => b.window === '5h') ?? buckets.filter((b: any) => !b.window)[1];
            const bWeekly = buckets.find((b: any) => b.window === 'weekly') ?? buckets.find((b: any) => !b.window);

            const parseBucket = (b: any, win: '5h' | 'weekly'): LimitBucket | undefined => {
              if (typeof b?.remaining_fraction !== 'number' || !Number.isFinite(b.remaining_fraction)) return undefined;
              const fraction = Math.max(0, Math.min(1, b.remaining_fraction));
              const remPct = Math.round(fraction * 100);
              return {
                window: win,
                name: b?.name ?? (win === '5h' ? '5-Hour Limit' : 'Weekly Limit'),
                remainingFraction: fraction,
                remainingPercent: remPct,
                usedPercent: Math.max(0, 100 - remPct),
                description: b?.description,
                resetTime: b?.reset_time,
              };
            };

            const data: AgentCliLimits = {
              agent: 'agy',
              groupName,
              fiveHour: parseBucket(b5h, '5h'),
              weekly: parseBucket(bWeekly, 'weekly'),
              fetchedAt: now,
            };

            parsedGroups.set(groupName, data);
          }

          finish([...parsedGroups.values()]);
        } catch {
          finish([]);
        }
      });
    });
  }
}

export const cliLimitsService = new CliLimitsService();

// Team plans live in their own file so the sync server can use them without the CLI adapters.
