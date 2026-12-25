import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'motion/react';
import { AlertCircle, ArrowUpRight, Bot, Check, ExternalLink, Folder, History, KeyRound, Lock, Signal, Tag } from 'lucide-react';
import { Spinner } from '@/components/ui/spinner.js';
import type { LinearIssue, LinearStatus } from '../../../src/types/subchat.js';
import {
  CARD_EDGE, cardFrame, CARD_ROW, CARD_RULE, Description, Fact, FACE, HEAD, LabelChip, Labels, type Lane, LINE, LINES, outsideCard, primaryButton, RailCard, RailEmpty, rowTimes, RowsWaiting, since, TRUNK, useFoldKey, useNow, useWidth,
} from './RepositoryParts.js';
import { ToolButton, ToolError } from './ToolParts.js';
import { laneStyle } from './GitParts.js';
import { VulgrMark } from './VulgrMark.js';
import { subchatError } from './subchatCopy.js';

/* The Linear issues assigned to the user, by how far along they are, on one line. */

const LANES: Lane[] = [{ key: 'linear', x: TRUNK }];
const LEFT = TRUNK + 60;
const VIOLET = '#7467ee';

export interface Linear {
  status: LinearStatus | null;
  issues: LinearIssue[] | null;
  error: string;
  busy: boolean;
  connect: (key: string) => Promise<boolean>;
  /** Puts away what was said about the last key. */
  forgive: () => void;
  disconnect: () => void;
}

/** The user's Linear account and work; `refresh` changes when it should be asked for again. */
export function useLinear(refresh: number, tr: boolean): Linear {
  const [status, setStatus] = useState<LinearStatus | null>(null);
  const [issues, setIssues] = useState<LinearIssue[] | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let active = true;
    void window.warpApi.getLinearStatus?.().then((next: LinearStatus) => { if (active) setStatus(next); }, () => {});
    return () => { active = false; };
  }, []);
  useEffect(() => {
    if (!status?.connected) return;
    let active = true;
    void window.warpApi.getLinearIssues()
      .then((items: LinearIssue[]) => { if (active) { setIssues(items); setError(''); } })
      .catch((err: unknown) => { if (active) setError(subchatError(err, tr)); });
    return () => { active = false; };
  }, [status?.connected, refresh, tr]);
  const connect = useCallback(async (key: string) => {
    setBusy(true);
    setError('');
    try {
      setStatus(await window.warpApi.connectLinear(key));
      return true;
    } catch (err) {
      setError(subchatError(err, tr));
      return false;
    } finally {
      setBusy(false);
    }
  }, [tr]);
  const disconnect = useCallback(() => {
    void window.warpApi.disconnectLinear().then((next: LinearStatus) => { setStatus(next); setIssues(null); });
  }, []);
  const forgive = useCallback(() => setError(''), []);
  return { status, issues, error, busy, connect, forgive, disconnect };
}

const ORDER = ['started', 'unstarted', 'backlog', 'triage'];
export interface LinearGroup {
  state: string;
  type: string;
  color?: string;
  /** How far along it is among the states that count as started, from 0 to 1. */
  done: number;
  issues: LinearIssue[];
}
/** Work by its state, what is nearly done first. */
export function linearGroups(issues: LinearIssue[]): LinearGroup[] {
  const groups = new Map<string, LinearGroup & { position: number }>();
  for (const issue of issues) {
    const key = issue.stateType + ' ' + issue.state;
    const group = groups.get(key) ?? { state: issue.state, type: issue.stateType, color: issue.stateColor, done: 0, position: issue.statePosition, issues: [] };
    group.issues.push(issue);
    groups.set(key, group);
  }
  const rank = (type: string) => (ORDER.indexOf(type) + ORDER.length + 1) % (ORDER.length + 1);
  const sorted = [...groups.values()].sort((a, b) => rank(a.type) - rank(b.type) || b.position - a.position);
  const started = sorted.filter((group) => group.type === 'started').reverse();
  started.forEach((group, i) => { group.done = (i + 1) / (started.length + 1); });
  return sorted;
}

/** Linear's mark for a state: a ring that fills up as the work goes on. */
export const StateRing: React.FC<{ group: Pick<LinearGroup, 'type' | 'color' | 'done'>; size?: number }> = ({ group: { type, color, done }, size = 15 }) => {
  const around = 2 * Math.PI * 2;
  return (
    <svg width={size} height={size} viewBox="0 0 14 14" fill="none" className="flex-shrink-0" style={{ color: color ? `color-mix(in srgb, ${color} 80%, var(--fg-overlay))` : 'color-mix(in srgb, var(--fg-overlay) 50%, var(--popover))' }} aria-hidden>
      <circle cx={7} cy={7} r={6} stroke="currentColor" strokeWidth={1.5} strokeDasharray={type === 'backlog' || type === 'triage' ? '1.6 1.9' : undefined} />
      {done > 0 && <circle cx={7} cy={7} r={2} stroke="currentColor" strokeWidth={4} strokeDasharray={`${around * done} ${around}`} transform="rotate(-90 7 7)" className="git-line" />}
    </svg>
  );
};

const priorityWord = (priority: number, tr: boolean) =>
  (tr ? ['Öncelik yok', 'Acil', 'Yüksek', 'Orta', 'Düşük'] : ['No priority', 'Urgent', 'High', 'Medium', 'Low'])[priority] ?? '';

/** How pressing it is, as Linear draws it: three bars, or a mark for what can't wait. */
const Priority: React.FC<{ priority: number; tr: boolean }> = ({ priority, tr }) => (
  <span role="img" aria-label={priorityWord(priority, tr)} title={priorityWord(priority, tr)} className={`flex flex-shrink-0 items-center justify-center gap-[2.5px] rounded-full ring-1 ring-fg/[0.1] ${priority === 1 ? 'bg-[#e0484a]/15 text-[#e0484a]' : 'bg-fg/[0.05]'}`} style={{ width: FACE, height: FACE }}>
    {priority === 1
      ? <span className="text-[15px] font-semibold leading-none">!</span>
      : priority === 0
        ? [0, 1, 2].map((i) => <span key={i} className="h-[2px] w-[4px] rounded-full bg-fg/35" />)
        : [0, 1, 2].map((i) => <span key={i} className={`w-[3.5px] self-end rounded-[1px] ${i < 5 - priority ? 'bg-fg/80' : 'bg-fg/20'}`} style={{ height: 6 + i * 3.5, marginBottom: 10 }} />)}
  </span>
);

/** Linear's logo, in `currentColor`. */
export const LinearMark: React.FC<{ size?: number }> = ({ size = 16 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden>
    <path d="M2.886 4.18A11.982 11.982 0 0 1 11.99 0C18.624 0 24 5.376 24 12.009c0 3.64-1.62 6.903-4.18 9.105L2.887 4.18ZM1.817 5.626l16.556 16.556c-.524.33-1.075.62-1.65.866L.951 7.277c.247-.575.537-1.126.866-1.65ZM.322 9.163l14.515 14.515c-.71.172-1.443.282-2.195.322L0 11.358a12 12 0 0 1 .322-2.195Zm-.17 4.862 9.823 9.824a12.02 12.02 0 0 1-9.824-9.824Z" />
  </svg>
);

const KEY_SHAPE = /^lin_api_[A-Za-z0-9]{20,100}$/;

/** Where the work will stand once Linear is connected: its shape, without made-up titles. */
const COMING: Array<{ group: Pick<LinearGroup, 'type' | 'color' | 'done'>; rows: Array<{ priority: number; title: number; note: number; label?: string }> }> = [
  { group: { type: 'started', color: '#f2c94c', done: 0.5 }, rows: [{ priority: 2, title: 232, note: 96, label: '#5b8def' }, { priority: 3, title: 176, note: 72 }] },
  { group: { type: 'unstarted', done: 0 }, rows: [{ priority: 4, title: 204, note: 84, label: '#b660cf' }] },
];

const Coming: React.FC<{ busy: boolean; tr: boolean }> = ({ busy, tr }) => (
  <div className={`relative pt-3 [mask-image:linear-gradient(to_bottom,rgb(0_0_0/0.9),transparent)] ${busy ? 'motion-safe:animate-pulse' : ''}`} aria-hidden>
    <span className="absolute inset-y-0 w-0.5 -translate-x-1/2" style={{ left: TRUNK, background: 'color-mix(in srgb, var(--fg-overlay) 60%, var(--popover))' }} />
    {COMING.map(({ group, rows }, i) => (
      <div key={group.type} className="git-enter" style={{ animationDelay: `${180 + i * 90}ms` }}>
        <div className="relative flex h-9 items-center" style={{ paddingLeft: LEFT }}>
          <span className="absolute flex -translate-x-1/2 rounded-full bg-popover p-[3px]" style={{ left: TRUNK }}><StateRing group={group} size={17} /></span>
          <span className="h-[7px] w-16 rounded-full bg-fg/[0.12]" />
        </div>
        {rows.map((row) => (
          <div key={row.title} className="relative flex items-center gap-3" style={{ height: CARD_ROW, paddingLeft: LEFT }}>
            <span className="absolute h-[1.5px] bg-fg/[0.12]" style={{ left: TRUNK + 8, width: LEFT - CARD_EDGE - TRUNK - 8 }} />
            <span className="absolute size-[11px] -translate-x-1/2 rounded-full border-[2.25px] bg-popover shadow-[0_0_0_4px_var(--popover)]" style={{ left: TRUNK, borderColor: group.color ? `color-mix(in srgb, ${group.color} 82%, var(--fg-overlay))` : 'color-mix(in srgb, var(--fg-overlay) 60%, var(--popover))' }} />
            <Priority priority={row.priority} tr={tr} />
            <span className="flex min-w-0 flex-1 flex-col gap-2.5">
              <span className="h-2 max-w-full rounded-full bg-fg/[0.16]" style={{ width: row.title }} />
              <span className="h-[7px] max-w-full rounded-full bg-fg/[0.08]" style={{ width: row.note }} />
            </span>
            {row.label && <span className="hidden h-[22px] items-center gap-1.5 rounded-full px-2 ring-1 ring-fg/[0.1] @3xl:flex"><span className="size-2 rounded-full" style={{ background: row.label }} /><span className="h-[7px] w-10 rounded-full bg-fg/[0.12]" /></span>}
          </div>
        ))}
      </div>
    ))}
  </div>
);

function Connect({ linear, tr, onOpen }: { linear: Linear; tr: boolean; onOpen: (url: string) => void }) {
  const [key, setKey] = useState('');
  const typed = key.trim();
  const fits = KEY_SHAPE.test(typed);
  const wrong = !!typed && !typed.startsWith('lin_api_'.slice(0, typed.length)) ? (tr ? 'Linear anahtarı lin_api_ ile başlar.' : 'A Linear key starts with lin_api_.') : linear.error;
  const width = LEFT - CARD_EDGE - TRUNK - 8;
  const tile = 'flex size-11 flex-shrink-0 items-center justify-center rounded-[12px] ring-1 ring-fg/[0.12]';
  return (
    <div className="relative">
      <div className="git-enter relative pt-4" style={{ paddingLeft: LEFT - CARD_EDGE }}>
        <span className="absolute inset-y-0 w-0.5 -translate-x-1/2" style={{ left: TRUNK, background: 'color-mix(in srgb, var(--fg-overlay) 60%, var(--popover))' }} aria-hidden />
        <svg width={width} height={8} className="pointer-events-none absolute" style={{ left: TRUNK + 8, top: 58 }} fill="none" stroke={VIOLET} aria-hidden>
          <path d={`M0 4 H${width}`} strokeWidth={2.25} />
          <path d={`M0 4 H${width}`} pathLength={1} strokeWidth={4} strokeLinecap="round" className="git-pulse" />
        </svg>
        <span className="absolute size-[11px] -translate-x-1/2 -translate-y-1/2 rounded-full border-[2.25px] bg-popover shadow-[0_0_0_4px_var(--popover)]" style={{ left: TRUNK, top: 62, borderColor: VIOLET }} aria-hidden />
        <section aria-label={tr ? 'Linear’ı bağla' : 'Connect Linear'} className={`relative -mr-3 ${cardFrame(true)}`} style={laneStyle(VIOLET)}>
          <span className="absolute size-[10px] -translate-x-1/2 -translate-y-1/2 rounded-full border-[1.75px] bg-popover" style={{ left: -0.5, top: 45, borderColor: VIOLET }} aria-hidden />
          <div className="grid gap-x-10 gap-y-6 p-6 @3xl:grid-cols-2 @3xl:items-center">
            <div className="min-w-0">
              <div className="mb-4 flex items-center" aria-hidden>
                <span className={`${tile} bg-[#5e6ad2] text-white`}><LinearMark size={22} /></span>
                <span className={`linear-link relative h-0.5 w-12 ${linear.busy ? 'linear-link-busy' : ''}`} />
                <span className={`${tile} bg-fg/[0.05] text-zinc-100`}><VulgrMark size={24} /></span>
              </div>
              <h3 className="text-[15px] font-medium text-zinc-100">{tr ? 'Linear’ı bağla' : 'Connect Linear'}</h3>
              <p className="mt-1 max-w-[340px] leading-relaxed text-zinc-400">{tr ? 'Sana atanan işler durumuna göre bu çizgiye dizilir. İstediğini buradan ajana verirsin.' : 'The work assigned to you lines up here by its state, ready to give to an agent.'}</p>
            </div>
            <form className="min-w-0" onSubmit={(event) => { event.preventDefault(); if (fits && !linear.busy) void linear.connect(typed).then((ok) => { if (ok) setKey(''); }); }}>
              <div className="mb-2 flex items-center justify-between gap-3">
                <label htmlFor="linear-key" className="truncate font-medium text-zinc-200">{tr ? 'API anahtarı' : 'API key'}</label>
                <button type="button" onClick={() => onOpen('https://linear.app/settings/account/security')} className="flex flex-shrink-0 items-center gap-1 rounded-[6px] text-[12px] text-zinc-400 outline-none transition-colors hover:text-zinc-100 focus-visible:ring-2 focus-visible:ring-fg/30">{tr ? 'Linear’da oluştur' : 'Create one in Linear'}<ArrowUpRight size={13} aria-hidden /></button>
              </div>
              <div className="relative">
                <KeyRound size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-zinc-500" aria-hidden />
                <input
                  id="linear-key" type="password" autoComplete="off" spellCheck={false} value={key} onChange={(event) => { setKey(event.target.value); linear.forgive(); }} placeholder="lin_api_…"
                  aria-invalid={!!wrong} aria-describedby="linear-key-note"
                  className={`h-10 w-full rounded-[10px] border bg-base-app pl-9 pr-9 text-[13px] text-zinc-100 outline-none transition-[border-color,box-shadow] placeholder:text-zinc-500 ${wrong ? 'border-[#e0484a]/60' : 'border-fg/[0.12] focus:border-[#7467ee] focus:shadow-[0_0_0_3px_rgb(116_103_238/0.2)]'}`}
                />
                {fits && !wrong && <Check size={15} className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-[#2fae86]" aria-hidden />}
              </div>
              <ToolButton type="submit" disabled={linear.busy || !fits} className={`mt-2.5 h-9 w-full justify-center ${primaryButton}`}>{linear.busy && <Spinner />}{linear.busy ? (tr ? 'Bağlanıyor' : 'Connecting') : (tr ? 'Bağlan' : 'Connect')}</ToolButton>
              <p id="linear-key-note" role={wrong ? 'alert' : undefined} className={`mt-2.5 flex items-start gap-1.5 text-[12px] leading-[18px] ${wrong ? 'text-[#e0484a]' : 'text-zinc-500'}`}>
                {wrong ? <AlertCircle size={13} className="mt-[2.5px] flex-shrink-0" aria-hidden /> : <Lock size={13} className="mt-[2.5px] flex-shrink-0" aria-hidden />}
                {wrong || (tr ? 'Bu bilgisayarın anahtar zincirinde saklanır. Okuma izni yeter.' : 'Kept in this computer’s keychain. Read access is enough.')}
              </p>
            </form>
          </div>
        </section>
      </div>
      <Coming busy={linear.busy} tr={tr} />
    </div>
  );
}

export function LinearTimeline({ linear, open, tr, canDelegate, onOpenIssue, onDelegate, onOpen }: {
  linear: Linear;
  /** The issue whose card is open. */
  open: string | null;
  tr: boolean;
  canDelegate: boolean;
  onOpenIssue: (identifier: string | null) => void;
  onDelegate: (issue: LinearIssue) => void;
  onOpen: (url: string) => void;
}) {
  const host = useRef<HTMLDivElement>(null);
  const width = useWidth(host);
  const now = useNow(20_000);
  useFoldKey(open !== null, () => onOpenIssue(null));
  const { status, issues, error, disconnect } = linear;
  const groups = useMemo(() => linearGroups(issues ?? []), [issues]);
  const narrow = width > 0 && width < 700;

  if (!status) return <RowsWaiting label={tr ? 'Linear yükleniyor' : 'Loading Linear'} />;
  if (!status.connected) return <Connect linear={linear} tr={tr} onOpen={onOpen} />;
  let row = 0;
  return (
    <div ref={host} className="relative" onClick={(e) => { if (open !== null && outsideCard(e)) onOpenIssue(null); }}>
      <div className="relative flex items-start" style={{ height: HEAD, paddingLeft: LEFT }}>
        <span className="absolute bottom-0 top-0 w-0.5 -translate-x-1/2" style={{ left: TRUNK, background: 'color-mix(in srgb, var(--fg-overlay) 60%, var(--popover))' }} aria-hidden />
        <span className="flex h-10 min-w-0 flex-1 items-center gap-2">
          <span className="min-w-0 flex-1 truncate text-zinc-100">{tr ? 'Sana atanan işler' : 'Assigned to you'}</span>
          <span className="truncate text-[12px] text-zinc-500">{status.user}</span>
          <ToolButton variant="ghost" onClick={disconnect} className="text-[12px] text-zinc-500">{tr ? 'Bağlantıyı kes' : 'Disconnect'}</ToolButton>
        </span>
      </div>
      {error && <div className="pb-3" style={{ paddingLeft: LEFT }}><ToolError>{error}</ToolError></div>}
      {!issues && !error && <RowsWaiting label={tr ? 'İşler yükleniyor' : 'Loading issues'} />}
      {issues && !issues.length && <RailEmpty title={tr ? 'Sana atanmış açık iş yok' : 'No open issues assigned to you'} />}
      {groups.map((group) => {
        const times = rowTimes(group.issues.map((issue) => issue.updatedAt), now, tr);
        return (
          <section key={group.type + group.state} aria-label={group.state}>
            <h3 className="git-enter relative flex h-9 items-center gap-2 text-[12px] text-zinc-400" style={{ paddingLeft: LEFT }}>
              <span className="absolute inset-y-0 w-0.5 -translate-x-1/2" style={{ left: TRUNK, background: 'color-mix(in srgb, var(--fg-overlay) 60%, var(--popover))' }} aria-hidden />
              <span className="absolute flex -translate-x-1/2 rounded-full bg-popover p-[3px]" style={{ left: TRUNK }}><StateRing group={group} size={17} /></span>
              {group.state}<span className="tabular-nums text-zinc-500">{group.issues.length}</span>
            </h3>
            <ul>
              {group.issues.map((issue, i) => {
                const active = issue.identifier === open;
                return (
                  <RailCard
                    key={issue.identifier} id={'linear-' + issue.identifier} x={TRUNK} left={LEFT} time={times[i]} row={row++} lanes={LANES}
                    color={VIOLET} stop={issue.stateColor && `color-mix(in srgb, ${issue.stateColor} 82%, var(--fg-overlay))`}
                    open={active} aside={open !== null && !active} tr={tr}
                    face={<Priority priority={issue.priority} tr={tr} />}
                    title={issue.title}
                    note={<span className="truncate">{issue.identifier}{issue.project && ` · ${issue.project}`}</span>}
                    openNote={<span className="truncate">{issue.identifier} · {tr ? `${since(issue.createdAt, tr)} açıldı` : `opened ${since(issue.createdAt, tr)}`}</span>}
                    side={!narrow && <Labels labels={issue.labels} most={2} />}
                    onToggle={() => onOpenIssue(active ? null : issue.identifier)}
                  >
                    <motion.div variants={LINES} initial="hidden" animate="shown">
                      {issue.body
                        ? <motion.div variants={LINE} className="pb-3"><Description body={issue.body} summary={issue.summary} tr={tr} /></motion.div>
                        : <motion.p variants={LINE} className="pb-3 text-zinc-500">{tr ? 'Açıklama yazılmamış.' : 'No description.'}</motion.p>}
                      {!!issue.labels.length && <motion.div variants={LINE} className="flex flex-wrap items-center gap-1.5 pb-3">{issue.labels.map((label) => <LabelChip key={label.name} label={label} />)}</motion.div>}
                      <motion.dl variants={LINE} className={`${CARD_RULE} grid grid-cols-2 gap-x-6 py-2`}>
                        <Fact label={tr ? 'Durum' : 'State'} icon={<StateRing group={group} />}>{issue.state}</Fact>
                        <Fact label={tr ? 'Öncelik' : 'Priority'} icon={<Signal className="text-zinc-500" />}>{priorityWord(issue.priority, tr)}</Fact>
                        {issue.project
                          ? <Fact label={tr ? 'Proje' : 'Project'} icon={<Folder className="text-zinc-500" />} title={issue.project}>{issue.project}</Fact>
                          : <Fact label={tr ? 'Takım' : 'Team'} icon={<Tag className="text-zinc-500" />}>{issue.team}</Fact>}
                        <Fact label={tr ? 'Son hareket' : 'Last change'} icon={<History className="text-zinc-500" />}>{since(issue.updatedAt, tr)}</Fact>
                      </motion.dl>
                      <motion.div variants={LINE} className="flex items-center gap-2 pb-4 pt-1.5">
                        {canDelegate && <ToolButton onClick={() => onDelegate(issue)} className={`h-8 px-3.5 ${primaryButton}`}><Bot />{tr ? 'Ajana ver' : 'Give to an agent'}</ToolButton>}
                        <ToolButton onClick={() => onOpen(issue.url)} className="h-8 px-3.5"><ExternalLink />{tr ? 'Linear’da aç' : 'Open in Linear'}</ToolButton>
                      </motion.div>
                    </motion.div>
                  </RailCard>
                );
              })}
            </ul>
          </section>
        );
      })}
      {!!issues?.length && <span className="block w-0.5 -translate-x-1/2" style={{ marginLeft: TRUNK, height: CARD_ROW / 2, background: 'linear-gradient(to bottom, color-mix(in srgb, var(--fg-overlay) 60%, var(--popover)), transparent)' }} aria-hidden />}
    </div>
  );
}
