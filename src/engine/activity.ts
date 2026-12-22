import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

/*
 * What someone did in Vulgr each day, for the profile's activity graph. Only counts are
 * kept (never the commands or prompts themselves), one bucket per local calendar day.
 */

export const ACTIVITY_KINDS = ['command', 'agent', 'chat', 'commit', 'edit'] as const;
export type ActivityKind = (typeof ACTIVITY_KINDS)[number];
export type DayCounts = Partial<Record<ActivityKind, number>>;

export interface ActivitySummary {
  /** `YYYY-MM-DD` (local time) → counts, only days with activity. */
  days: Record<string, DayCounts>;
  totals: Record<ActivityKind, number>;
  /** Days in a row with activity, ending today (or yesterday, so the streak survives until tonight). */
  currentStreak: number;
  longestStreak: number;
  activeDays: number;
}

/** Days kept: a little over the year the graph shows. */
const KEEP_DAYS = 400;

export const dayKey = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

const addDays = (d: Date, n: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);

export const isActivityKind = (v: unknown): v is ActivityKind =>
  typeof v === 'string' && (ACTIVITY_KINDS as readonly string[]).includes(v);

export class ActivityStore {
  private days: Record<string, DayCounts> | null = null;

  constructor(private readonly file: string) {}

  /** The other computers' counts (from the sync server), kept beside this one's and added in the summary. */
  private get remoteFile() {
    return this.file.replace(/\.json$/, '') + '-remote.json';
  }

  /** This computer's own days, for uploading. */
  localDays(): Record<string, DayCounts> {
    return { ...this.load() };
  }

  /** Replaces the other computers' counts: device id → days. */
  setRemote(devices: Record<string, Record<string, DayCounts>>): void {
    mkdirSync(dirname(this.file), { recursive: true });
    writeFileSync(this.remoteFile, JSON.stringify({ version: 1, devices }), 'utf-8');
  }

  private remoteDays(): Array<Record<string, DayCounts>> {
    if (!existsSync(this.remoteFile)) return [];
    try {
      const raw = JSON.parse(readFileSync(this.remoteFile, 'utf-8'));
      return raw?.devices && typeof raw.devices === 'object' ? Object.values(raw.devices) : [];
    } catch {
      return [];
    }
  }

  private load(): Record<string, DayCounts> {
    if (this.days) return this.days;
    let days: Record<string, DayCounts> = {};
    if (existsSync(this.file)) {
      try {
        const raw = JSON.parse(readFileSync(this.file, 'utf-8'));
        if (raw && typeof raw === 'object' && raw.days && typeof raw.days === 'object') days = raw.days;
      } catch {
        // A damaged file starts the graph over rather than breaking the app.
      }
    }
    this.days = days;
    return days;
  }

  record(kind: ActivityKind, at = new Date()): void {
    if (!isActivityKind(kind)) return;
    const days = this.load();
    const key = dayKey(at);
    const day = (days[key] ??= {});
    day[kind] = (day[kind] ?? 0) + 1;

    const cutoff = dayKey(addDays(at, -KEEP_DAYS));
    for (const k of Object.keys(days)) if (k < cutoff) delete days[k];

    mkdirSync(dirname(this.file), { recursive: true });
    writeFileSync(this.file, JSON.stringify({ version: 1, days }), 'utf-8');
  }

  summary(today = new Date()): ActivitySummary {
    // This computer's days plus every other synced computer's.
    const days: Record<string, DayCounts> = {};
    for (const source of [this.load(), ...this.remoteDays()]) {
      for (const [key, counts] of Object.entries(source)) {
        const day = (days[key] ??= {});
        for (const k of ACTIVITY_KINDS) if (counts?.[k]) day[k] = (day[k] ?? 0) + (counts[k] ?? 0);
      }
    }
    const totals = Object.fromEntries(ACTIVITY_KINDS.map((k) => [k, 0])) as Record<ActivityKind, number>;
    const active = new Set<string>();
    for (const [key, counts] of Object.entries(days)) {
      let any = false;
      for (const k of ACTIVITY_KINDS) {
        const n = counts[k] ?? 0;
        totals[k] += n;
        if (n > 0) any = true;
      }
      if (any) active.add(key);
    }

    let currentStreak = 0;
    let cursor = active.has(dayKey(today)) ? today : addDays(today, -1);
    while (active.has(dayKey(cursor))) {
      currentStreak++;
      cursor = addDays(cursor, -1);
    }

    let longestStreak = 0;
    let run = 0;
    let prev: Date | null = null;
    for (const key of [...active].sort()) {
      const [y, m, d] = key.split('-').map(Number);
      const date = new Date(y, m - 1, d);
      run = prev && dayKey(addDays(prev, 1)) === key ? run + 1 : 1;
      longestStreak = Math.max(longestStreak, run);
      prev = date;
    }

    return { days, totals, currentStreak, longestStreak, activeDays: active.size };
  }
}
