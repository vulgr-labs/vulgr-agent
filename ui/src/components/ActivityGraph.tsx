import React, { useMemo, useEffect, useRef, useState } from 'react';

export type ActivityKind = 'command' | 'agent' | 'chat' | 'commit' | 'edit';
export type DayCounts = Partial<Record<ActivityKind, number>>;

export interface ActivitySummary {
  days: Record<string, DayCounts>;
  totals: Record<ActivityKind, number>;
  currentStreak: number;
  longestStreak: number;
  activeDays: number;
}

const WEEKS = 53;
const GAP = 2;
/** Room for the day names beside the grid. */
const LABELS = 32;
const LEGEND_CELL = 9;

const dayKey = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
export const dayTotal = (c?: DayCounts) => (c ? Object.values(c).reduce((a, b) => a + (b ?? 0), 0) : 0);

/**
 * A year of activity as a grid of days, like GitHub's contribution graph: one column per
 * week (Monday on top), shaded in the accent color by how much was done that day.
 */
export const ActivityGraph: React.FC<{ summary: ActivitySummary | null; accent: string; isTr: boolean }> = ({
  summary,
  accent,
  isTr,
}) => {
  // The cells are sized from the room there is, so a whole year always fits, however narrow.
  const rootRef = useRef<HTMLDivElement>(null);
  const [room, setRoom] = useState(0);
  useEffect(() => {
    const el = rootRef.current;
    if (!el) return undefined;
    const ro = new ResizeObserver(() => setRoom(el.clientWidth));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const CELL = room ? Math.max(4, (room - LABELS - GAP * (WEEKS - 1)) / WEEKS) : 9;

  const { weeks, months, levels } = useMemo(() => {
    const today = new Date();
    const mondayOffset = (today.getDay() + 6) % 7;
    const start = new Date(today.getFullYear(), today.getMonth(), today.getDate() - mondayOffset - (WEEKS - 1) * 7);
    const counts = summary?.days ?? {};

    // Shade steps scale with the busiest day, so a light user still sees a full range.
    const all = Object.values(counts).map(dayTotal).filter((n) => n > 0).sort((a, b) => a - b);
    const q = (p: number) => all[Math.min(all.length - 1, Math.floor(p * all.length))] ?? 1;
    const steps = [q(0.25), q(0.5), q(0.8)];
    const level = (n: number) => (n <= 0 ? 0 : n <= steps[0] ? 1 : n <= steps[1] ? 2 : n <= steps[2] ? 3 : 4);

    const weeks: Array<Array<{ key: string; date: Date; total: number; level: number; future: boolean }>> = [];
    const months: Array<{ col: number; label: string }> = [];
    const fmt = new Intl.DateTimeFormat(isTr ? 'tr-TR' : 'en-US', { month: 'short' });
    for (let w = 0; w < WEEKS; w++) {
      const col = [];
      for (let d = 0; d < 7; d++) {
        const date = new Date(start.getFullYear(), start.getMonth(), start.getDate() + w * 7 + d);
        const key = dayKey(date);
        const total = dayTotal(counts[key]);
        col.push({ key, date, total, level: level(total), future: date > today });
        if (date.getDate() === 1) months.push({ col: w, label: fmt.format(date) });
      }
      weeks.push(col);
    }
    return { weeks, months, levels: steps };
  }, [summary, isTr]);

  const shade = (level: number) =>
    level === 0 ? undefined : `color-mix(in srgb, ${accent} ${[0, 28, 50, 75, 100][level]}%, transparent)`;
  const dateFmt = new Intl.DateTimeFormat(isTr ? 'tr-TR' : 'en-US', { day: 'numeric', month: 'long', year: 'numeric' });
  const dayNames = isTr ? ['Pzt', '', 'Çar', '', 'Cum', '', ''] : ['Mon', '', 'Wed', '', 'Fri', '', ''];
  const width = WEEKS * (CELL + GAP) - GAP;

  return (
    <div ref={rootRef} className="w-full min-w-0">
      <div className="flex" style={{ gap: 8 }}>
        <div className="flex flex-col pt-[18px] flex-shrink-0" style={{ gap: GAP, width: LABELS - 8 }}>
          {dayNames.map((n, i) => (
            <span key={i} className="text-[9.5px] text-zinc-600 text-right pr-0.5" style={{ height: CELL, lineHeight: `${CELL}px` }}>
              {n}
            </span>
          ))}
        </div>
        <div>
          <div className="relative h-[14px] mb-1" style={{ width }}>
            {months.map((m) => (
              <span
                key={`${m.col}-${m.label}`}
                className="absolute top-0 text-[10px] text-zinc-500"
                // The last label can start too near the edge to fit, so it hangs from the right.
                style={m.col * (CELL + GAP) > width - 24 ? { right: 0 } : { left: m.col * (CELL + GAP) }}
              >
                {m.label}
              </span>
            ))}
          </div>
          <div className="flex" style={{ gap: GAP }}>
            {weeks.map((col, w) => (
              <div key={w} className="flex flex-col" style={{ gap: GAP }}>
                {col.map((day) => (
                  <span
                    key={day.key}
                    title={
                      day.future
                        ? undefined
                        : `${dateFmt.format(day.date)} · ${
                            day.total === 0 ? (isTr ? 'etkinlik yok' : 'no activity') : isTr ? `${day.total} etkinlik` : `${day.total} actions`
                          }`
                    }
                    className={`block rounded-[3px] transition-transform hover:scale-125 ${
                      day.future ? 'opacity-0' : day.level === 0 ? 'bg-zinc-800/70' : ''
                    }`}
                    style={{
                      width: CELL,
                      height: CELL,
                      background: shade(day.level),
                      animation: `activity-cell-in 260ms cubic-bezier(0.23,1,0.32,1) ${w * 3}ms both`,
                    }}
                  />
                ))}
              </div>
            ))}
          </div>
          <div className="mt-2 flex items-center justify-end gap-1 text-[10px] text-zinc-500" title={levels.join(' · ')}>
            <span className="mr-1">{isTr ? 'Az' : 'Less'}</span>
            {[0, 1, 2, 3, 4].map((l) => (
              <span
                key={l}
                className={`block rounded-[3px] ${l === 0 ? 'bg-zinc-800/70' : ''}`}
                style={{ width: LEGEND_CELL, height: LEGEND_CELL, background: shade(l) }}
              />
            ))}
            <span className="ml-1">{isTr ? 'Çok' : 'More'}</span>
          </div>
        </div>
      </div>
    </div>
  );
};
