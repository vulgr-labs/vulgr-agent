import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'motion/react';
import { Bot, Copy, ExternalLink, Eye, History, Pencil, Plus, UserMinus, UserPlus, X } from 'lucide-react';
import { toast } from 'sonner';
import { Spinner } from '@/components/ui/spinner.js';
import type { ChatAgentId } from '../../../src/types/agents.js';
import { useGitHubAuth } from '../hooks/useGitHubAuth.js';
import { useI18n } from '../i18n/index.js';
import { useProfile } from '../profile.js';
import { ipcErrorText } from '../utils/ipcError.js';
import { AgentMark } from './AgentLogo.js';
import type { FloatingMenuItem } from './FloatingMenu.js';
import { Person } from './GitParts.js';
import { agentTint, freeLimitText, teamSessionFolderKey, type CollabMode, type CollabState, type SharedSessionSummary } from './micro/TeamStage.js';
import { primaryButton } from './RepositoryParts.js';
import { useRowMenu } from './SidebarParts.js';
import { ToolButton, ToolError, toolField } from './ToolParts.js';
import { VulgrMark } from './VulgrMark.js';
import { NO_DRAG } from './WindowChrome.js';

/*
 * Team work: who works in the chat, agents and people alike. A button beside the paperclip opens a
 * panel on the message box: agents to pick from, the people to call in, and the team they make, seated
 * around the chat. What the team is to do is written in the message box itself.
 */

export interface TeamAgent {
  id: ChatAgentId;
  label: string;
  installed: boolean;
}

/** One place on the team; the same agent can hold several. */
export interface TeamSeat {
  key: string;
  agent: ChatAgentId;
  label: string;
  /** In the engine's words. */
  role: string;
}

type GuestRole = 'editor' | 'viewer';
type Guest = { login: string; role: GuestRole };
type Part = 'agents' | 'people';

const PEOPLE = '#5b8def';
const pictureOf = (login: string) => `https://github.com/${encodeURIComponent(login)}.png?size=88`;
/** A GitHub name: letters, digits and single dashes. */
const LOGIN = /^[a-z\d](?:[a-z\d]|-(?=[a-z\d])){0,38}$/i;
const SPRING = { type: 'spring', duration: 0.55, bounce: 0.24 } as const;

const ROLE_WORDS: Record<string, [tr: string, en: string]> = {
  'Project Lead': ['Ekip lideri', 'Lead'], 'Backend Dev': ['Backend', 'Backend'], 'Frontend Dev': ['Frontend', 'Frontend'], 'Fullstack Dev': ['Fullstack', 'Fullstack'],
  'Reviewer / QA': ['İnceleyen', 'Reviewer'], Developer: ['Geliştirici', 'Developer'],
};
const roleWord = (role: GuestRole, tr: boolean) => (role === 'editor' ? (tr ? 'Düzenler' : 'Can edit') : (tr ? 'İzler' : 'Can view'));
const seatWord = (role: string, tr: boolean) => ROLE_WORDS[role]?.[tr ? 0 : 1] ?? role;

/** The server's and the app's refusals, in words. */
function problemText(error: unknown, tr: boolean): string {
  const text = typeof error === 'string' ? error : ipcErrorText(error);
  const known: Array<[RegExp, string, string]> = [
    [/another session is open/, 'Başka bir oturum açık. Önce ondan çık.', 'Another session is open. Leave it first.'],
    [/signed out/, 'GitHub ile yeniden giriş yap.', 'Sign in with GitHub again.'],
    [/no (such )?(GitHub )?user|user not found/i, 'Bu adla bir GitHub kullanıcısı yok.', 'There is no GitHub user by that name.'],
    [/Finish or cancel|^busy$/, 'Bir ajan hâlâ çalışıyor. Bitmesini bekle ya da durdur.', 'An agent is still at work. Wait for it to finish or stop it.'],
  ];
  const match = known.find(([pattern]) => pattern.test(text));
  return freeLimitText(text, tr) ?? (match ? match[tr ? 1 : 2] : text);
}

const guestMenu = (role: GuestRole, tr: boolean, onRole: (role: GuestRole) => void, onRemove: () => void): FloatingMenuItem[][] => [
  [
    { icon: <Pencil size={13} />, label: roleWord('editor', tr), hint: tr ? 'Yazar, ajana iş verir' : 'Writes and asks the agent', on: role === 'editor', run: () => onRole('editor') },
    { icon: <Eye size={13} />, label: roleWord('viewer', tr), hint: tr ? 'Yalnızca okur' : 'Only reads', on: role === 'viewer', run: () => onRole('viewer') },
  ],
  [{ icon: <UserMinus size={13} />, label: tr ? 'Çıkar' : 'Remove', danger: true, run: onRemove }],
];

/* ---------- The table ---------- */

interface Member {
  key: string;
  name: string;
  note?: string;
  face: React.ReactNode;
  color: string;
  /** Called in, not here yet. */
  quiet?: boolean;
  menu?: FloatingMenuItem[][];
  onRemove?: () => void;
}

function Seat({ member, x, y, size, room, low, from, tr }: { member: Member; x: number; y: number; size: number; room: number; low: boolean; from?: { x: number; y: number }; tr: boolean }) {
  const menu = useRowMenu(member.menu ?? [], 'start');
  return (
    <motion.div
      className="group/seat absolute" style={{ width: size, height: size, marginLeft: -size / 2, marginTop: -size / 2 }}
      initial={{ left: from?.x ?? x, top: from?.y ?? y - 26, opacity: 0, scale: 0.55 }} animate={{ left: x, top: y, opacity: 1, scale: 1 }}
      exit={{ opacity: 0, scale: 0.4, transition: { duration: 0.16 } }} transition={SPRING}
    >
      {room >= 58 && (
        <span className={`pointer-events-none absolute bottom-full left-1/2 mb-1.5 -translate-x-1/2 text-center text-[12px] leading-[15px] ${member.quiet ? 'opacity-60' : ''}`} style={{ width: room - 4 }}>
          <span className="block truncate text-zinc-100">{member.name}</span>
          {member.note && !low && <span className="block truncate text-zinc-500">{member.note}</span>}
        </span>
      )}
      <button
        type="button" disabled={!member.menu} onClick={menu.toggle} aria-haspopup={member.menu ? 'menu' : undefined}
        aria-label={[member.name, member.note].filter(Boolean).join(', ')} title={[member.name, member.note].filter(Boolean).join(', ')}
        style={{ '--seat': member.color } as React.CSSProperties}
        className={`flex size-full items-center justify-center rounded-full bg-[color-mix(in_srgb,var(--seat)_13%,var(--base-elevated))] shadow-[0_0_0_1.5px_color-mix(in_srgb,var(--seat)_48%,transparent),0_6px_16px_-8px_rgb(0_0_0/0.6)] outline-none transition-[box-shadow,transform] duration-200 enabled:hover:-translate-y-0.5 enabled:hover:shadow-[0_0_0_2px_var(--seat),0_10px_20px_-8px_rgb(0_0_0/0.6)] focus-visible:shadow-[0_0_0_2px_var(--seat)] ${member.quiet ? 'opacity-55 saturate-50' : ''}`}
      >
        {member.face}
      </button>
      {member.onRemove && (
        <button
          type="button" onClick={member.onRemove} aria-label={tr ? `${member.name} çıksın` : `Remove ${member.name}`} title={tr ? 'Çıkar' : 'Remove'}
          className="absolute -right-1 -top-1 flex size-[18px] scale-75 items-center justify-center rounded-full border border-fg/[0.16] bg-base-overlay text-zinc-300 opacity-0 outline-none transition-[opacity,transform,color] duration-150 hover:text-zinc-50 focus-visible:scale-100 focus-visible:opacity-100 group-hover/seat:scale-100 group-hover/seat:opacity-100"
        >
          <X size={11} />
        </button>
      )}
      {menu.popup}
    </motion.div>
  );
}

/** An empty place at the table: opens the part where it gets filled. */
const EmptySeat: React.FC<{ x: number; y: number; size: number; room: number; label: string; on: boolean; onClick: () => void }> = ({ x, y, size, room, label, on, onClick }) => (
  <motion.div className="absolute" style={{ width: size, height: size, marginLeft: -size / 2, marginTop: -size / 2 }} initial={false} animate={{ left: x, top: y }} transition={SPRING}>
    {room >= 58 && <span className={`pointer-events-none absolute bottom-full left-1/2 mb-1.5 -translate-x-1/2 truncate text-center text-[12px] leading-[15px] transition-colors ${on ? 'text-zinc-300' : 'text-zinc-500'}`} style={{ width: room - 4 }}>{label}</span>}
    <button
      type="button" onClick={onClick} aria-label={label} title={label}
      className={`flex size-full items-center justify-center rounded-full border border-dashed outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring/60 ${on ? 'border-fg/[0.42] text-zinc-200' : 'border-fg/[0.22] text-zinc-500 hover:border-fg/[0.42] hover:text-zinc-200'}`}
    >
      <Plus size={16} />
    </button>
  </motion.div>
);

/** People on the left of the chat, agents on the right, and a line from each of them into it. */
function Table({ width, low, people, agents, invites, part, live, working, from, tr, onPart }: {
  width: number;
  /** Where there is little room: smaller, and without what each of them does. */
  low: boolean;
  people: Member[];
  /** Null where they aren't this window's to pick: a guest, or a session on its own branch. */
  agents: Member[] | null;
  /** Whether more people can be called in from here. */
  invites: boolean;
  part: Part;
  live: boolean;
  working: boolean;
  /** Where the newest one was picked, so that it comes from there. */
  from?: { x: number; y: number };
  tr: boolean;
  onPart: (part: Part) => void;
}) {
  const height = low ? 124 : 172;
  const size = low ? 36 : 44;
  const half = width / 2;
  const hub = { x: half, y: height - 28, r: 21 };
  // Everyone shares the width: people from the left, agents to the right, an empty place at either end.
  const wants = (all: Member[], plus: boolean) => all.length + (plus ? 1 : 0);
  const most = Math.max(4, Math.floor((width - 24) / (size + 6)));
  const agentPlaces = agents ? wants(agents, true) : 0;
  const peopleMost = Math.min(wants(people, invites), Math.max(most - agentPlaces, Math.floor(most / 2)));
  const cut = (all: Member[], places: number, plus: boolean) => {
    const room = places - (plus ? 1 : 0);
    const shown = all.length > room ? all.slice(0, Math.max(1, room - 1)) : all;
    return { shown, more: all.length - shown.length };
  };
  const left = cut(people, peopleMost, invites);
  const right = cut(agents ?? [], Math.min(agentPlaces, most - peopleMost), true);
  const leftPlaces = left.shown.length + (left.more ? 1 : 0) + (invites ? 1 : 0);
  const places = leftPlaces + (agents ? right.shown.length + (right.more ? 1 : 0) + 1 : 0);
  const gap = Math.min(100, (width - 24) / Math.max(1, places));
  const spotAt = (place: number) => {
    const x = half + (place - (places - 1) / 2) * gap;
    // Around a table: the further from the middle, the lower.
    return { x, y: (low ? 45 : 64) + ((x - half) / half) ** 2 * (low ? 14 : 30) };
  };
  const sides = [
    { side: 'people' as const, ...left, at: (i: number) => spotAt(leftPlaces - 1 - i), plus: invites ? leftPlaces - 1 : -1 },
    ...(agents ? [{ side: 'agents' as const, ...right, at: (i: number) => spotAt(leftPlaces + i), plus: right.shown.length + (right.more ? 1 : 0) }] : []),
  ];
  /** Down from a seat and into the chat: from above for the near ones, from the side for the far ones. */
  const pathOf = ({ x, y }: { x: number; y: number }) => {
    const way = x < half ? -1 : 1;
    const off = Math.abs(x - half);
    const angle = (1 - Math.min(1, off / 150)) * (Math.PI / 2);
    const end = { x: half + way * Math.cos(angle) * (hub.r + 5), y: hub.y - Math.sin(angle) * (hub.r + 5) };
    const reach = Math.max(8, Math.abs(x - end.x) * 0.5);
    const top = y + size / 2 + 4;
    return `M${x} ${top} C${x} ${top + (end.y - top) * 0.8} ${end.x + way * Math.cos(angle) * reach} ${end.y - Math.sin(angle) * reach * 0.6} ${end.x} ${end.y}`;
  };
  const lines = sides.flatMap(({ side, at, shown }) => shown.map((member, i) => ({ id: side + member.key, member, d: pathOf(at(i)), x: at(i).x, flows: side === 'people' ? live && !member.quiet : working })));
  return (
    <div className="relative flex-shrink-0" style={{ height }}>
      <div className="absolute inset-0 overflow-hidden rounded-b-[19px]" aria-hidden>
        <div className="absolute inset-0" style={{ background: `radial-gradient(${half * 0.72}px ${height * 0.95}px at 50% 100%, color-mix(in srgb, var(--signal) 17%, transparent), transparent)` }} />
        <svg width={width} height={height} className="absolute inset-0" fill="none">
          <defs>
            {lines.map(({ id, member, x }) => (
              <linearGradient key={id} id={`team-${id}`} gradientUnits="userSpaceOnUse" x1={x} y1={height * 0.4} x2={half} y2={height}>
                <stop offset="0" stopColor={member.color} /><stop offset="1" stopColor={member.color} stopOpacity="0.25" />
              </linearGradient>
            ))}
          </defs>
          {[0.26, 0.46, 0.7, 0.98].map((part) => <circle key={part} cx={hub.x} cy={hub.y} r={half * part} stroke="var(--fg-overlay)" strokeOpacity={0.085 - part * 0.05} />)}
          <AnimatePresence>
            {lines.map(({ id, member, d, flows }) => (
              <motion.path
                key={id} initial={{ d, pathLength: 0, opacity: 0 }} animate={{ d, pathLength: 1, opacity: member.quiet || flows ? 0.35 : 1 }} exit={{ opacity: 0, transition: { duration: 0.12 } }} transition={{ ...SPRING, bounce: 0, opacity: { duration: 0.25 } }}
                stroke={`url(#team-${id})`} strokeWidth={2} strokeLinecap="round"
              />
            ))}
            {lines.filter(({ flows }) => flows).map(({ id, member, d }) => (
              <motion.path key={`${id}-flow`} initial={{ d, opacity: 0 }} animate={{ d, opacity: 1 }} exit={{ opacity: 0 }} transition={SPRING} stroke={member.color} strokeWidth={2} strokeLinecap="round" strokeDasharray="5 6" className="git-lane-flows" />
            ))}
          </AnimatePresence>
        </svg>
      </div>
      <span className="absolute flex items-center justify-center rounded-full border border-fg/[0.14] bg-[color-mix(in_srgb,var(--fg-overlay)_7%,var(--base-elevated))] text-zinc-100 shadow-[0_0_26px_-2px_color-mix(in_srgb,var(--signal)_45%,transparent)]" style={{ left: hub.x - hub.r, top: hub.y - hub.r, width: hub.r * 2, height: hub.r * 2 }} aria-hidden>
        {(live || working) && <span className="absolute inset-0 animate-ping rounded-full border border-signal motion-reduce:hidden" style={{ animationDuration: '2.6s' }} />}
        <VulgrMark size={18} />
      </span>
      <AnimatePresence initial={false}>
        {sides.flatMap(({ side, at, shown, more }) => [
          ...shown.map((member, i) => <Seat key={side + member.key} member={member} {...at(i)} size={size} room={gap} low={low} from={from} tr={tr} />),
          ...(more ? [<Seat key={`${side}-more`} member={{ key: 'more', name: `+${more}`, color: '#8a8a90', face: <span className="text-[12px] tabular-nums text-zinc-300">+{more}</span> }} {...at(shown.length)} size={size} room={0} low={low} tr={tr} />] : []),
        ])}
      </AnimatePresence>
      {sides.map(({ side, at, plus }) => plus >= 0 && (
        <EmptySeat key={side} {...at(plus)} size={size} room={gap} on={part === side} onClick={() => onPart(side)} label={side === 'people' ? (tr ? 'Kişi çağır' : 'Invite') : (tr ? 'Ajan ekle' : 'Add agent')} />
      ))}
    </div>
  );
}

/* ---------- What fills it ---------- */

/** Takes the height of what is in it, gliding there when that changes. */
function Glide({ children }: { children: React.ReactNode }) {
  const inner = useRef<HTMLDivElement>(null);
  const [height, setHeight] = useState<number>();
  useLayoutEffect(() => {
    const box = inner.current!;
    const read = () => setHeight(box.offsetHeight);
    read();
    const watch = new ResizeObserver(read);
    watch.observe(box);
    return () => watch.disconnect();
  }, []);
  return (
    <motion.div className="min-h-0 overflow-y-auto overflow-x-hidden overscroll-contain [scrollbar-width:none]" initial={false} animate={{ height: height ?? 'auto' }} transition={{ type: 'spring', duration: 0.38, bounce: 0 }}>
      <div ref={inner}>{children}</div>
    </motion.div>
  );
}

function AgentShelf({ agents, seats, low, tr, onAdd }: { agents: TeamAgent[]; seats: TeamSeat[]; low: boolean; tr: boolean; onAdd: (id: ChatAgentId, tile: DOMRect) => void }) {
  return (
    <ul aria-label={tr ? 'Ajanlar' : 'Agents'} className={`grid gap-1 px-3 ${low ? 'grid-cols-[repeat(auto-fit,minmax(44px,1fr))]' : 'grid-cols-[repeat(auto-fit,minmax(78px,1fr))] pb-1'}`}>
      {agents.map(({ id, label, installed }) => {
        const count = seats.filter((seat) => seat.agent === id).length;
        const hint = !installed ? (tr ? `${label} bu bilgisayarda kurulu değil` : `${label} isn’t installed on this computer`) : count ? (tr ? `Bir ${label} daha ekle` : `Add another ${label}`) : (tr ? `${label} ekibe katılsın` : `Put ${label} on the team`);
        return (
          <li key={id}>
            <button
              type="button" disabled={!installed} title={hint} aria-label={hint}
              onClick={(e) => onAdd(id, (e.currentTarget.firstElementChild ?? e.currentTarget).getBoundingClientRect())}
              className={`group/agent flex w-full flex-col items-center gap-1.5 rounded-[12px] px-0.5 ${low ? 'py-1.5' : 'py-2'} outline-none transition-colors enabled:hover:bg-fg/[0.06] focus-visible:ring-2 focus-visible:ring-ring/50 disabled:opacity-35`}
            >
              <span style={{ '--seat': agentTint(id) } as React.CSSProperties} className={`relative flex size-[34px] items-center justify-center rounded-full transition-[background-color,transform] duration-200 group-active/agent:scale-90 ${count ? 'bg-[color-mix(in_srgb,var(--seat)_18%,transparent)]' : 'bg-fg/[0.06] group-hover/agent:bg-fg/[0.1]'}`}>
                <AgentMark id={id} name="" size={18} />
                <AnimatePresence>
                  {count > 0 && (
                    <motion.span key={count} initial={{ scale: 0.4 }} animate={{ scale: 1 }} exit={{ scale: 0 }} transition={SPRING} className="absolute -right-1 -top-1 flex h-[16px] min-w-[16px] items-center justify-center rounded-full bg-zinc-100 px-1 text-[11px] font-medium leading-none tabular-nums text-zinc-900">{count}</motion.span>
                  )}
                </AnimatePresence>
              </span>
              {!low && <span className={`w-full truncate text-center text-[12px] leading-4 ${count ? 'text-zinc-100' : 'text-zinc-400'}`}>{label}</span>}
            </button>
          </li>
        );
      })}
    </ul>
  );
}

/** Where someone is typed in; Enter or the button takes them. */
function InviteField({ tr, busy, label, taken, onAdd }: { tr: boolean; busy?: boolean; label: string; taken: string[]; onAdd: (login: string) => void }) {
  const [text, setText] = useState('');
  const login = text.trim().replace(/^@|^https?:\/\/github\.com\//i, '');
  const ready = LOGIN.test(login) && !busy && !taken.some((name) => name.toLowerCase() === login.toLowerCase());
  const add = () => {
    if (!ready) return;
    onAdd(login);
    setText('');
  };
  return (
    <div className="flex min-w-0 flex-1 items-center gap-2">
      <input
        value={text} spellCheck={false} autoCapitalize="off" autoCorrect="off" data-invite
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => { if (e.key === 'Enter' && !e.nativeEvent.isComposing) { e.preventDefault(); add(); } }}
        placeholder={tr ? 'GitHub kullanıcı adı yaz, Enter’a bas' : 'Type a GitHub username and press Enter'} aria-label={tr ? 'Çağrılacak kişinin GitHub kullanıcı adı' : 'GitHub username of the person to invite'} className={`${toolField} min-w-0`}
      />
      <ToolButton disabled={!ready} onClick={add} className="h-8 flex-shrink-0 px-3.5">{busy ? <Spinner /> : <Plus />}{label}</ToolButton>
    </div>
  );
}

/** The two ways to share the project, each with a small picture of it. */
function PlacePicker({ value, low, tr, onChange }: { value: CollabMode; low: boolean; tr: boolean; onChange: (mode: CollabMode) => void }) {
  const ways: Array<{ id: CollabMode; name: string; note: string; art: React.ReactNode }> = [
    { id: 'shared-tree', name: tr ? 'Aynı klasörde' : 'In this folder', note: tr ? 'Projene yazılır' : 'Writes to your project', art: <><path d="M3 13 H37" /><circle cx="13" cy="13" r="3" /><circle cx="27" cy="13" r="3" /></> },
    { id: 'session-branch', name: tr ? 'Ayrı dalda' : 'On a branch', note: tr ? 'Projen aynı kalır' : 'Your project stays as is', art: <><path d="M3 20 H37" opacity="0.45" /><path d="M6 20 C15 20 11 7 20 7 H36" /><circle cx="28" cy="7" r="3" /></> },
  ];
  return (
    <div role="radiogroup" aria-label={tr ? 'Nerede çalışılsın' : 'Where to work'} className={`grid flex-1 grid-cols-2 gap-2 ${low ? 'min-w-[206px]' : 'min-w-[300px]'}`}>
      {ways.map(({ id, name, note, art }) => (
        <button
          key={id} type="button" role="radio" aria-checked={value === id} onClick={() => onChange(id)}
          className={`flex min-w-0 items-center gap-2.5 rounded-[11px] border px-2.5 ${low ? 'h-[34px] justify-center' : 'h-[50px]'} text-left outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring/50 ${value === id ? 'border-[#5b8def]/70 bg-[#5b8def]/[0.1]' : 'border-fg/[0.1] hover:border-fg/[0.22] hover:bg-fg/[0.03]'}`}
        >
          {!low && <svg width="40" height="26" fill="var(--base-elevated)" stroke={value === id ? PEOPLE : 'currentColor'} strokeWidth="2" strokeLinecap="round" className="flex-shrink-0 text-zinc-500 [&_path]:fill-none" aria-hidden>{art}</svg>}
          <span className="min-w-0">
            <span className="block truncate leading-[17px] text-zinc-100">{name}</span>
            {!low && <span className="block truncate text-[12px] leading-[15px] text-zinc-500">{note}</span>}
          </span>
        </button>
      ))}
    </div>
  );
}

function PeopleShelf({ collab, cwd, low, bare, tr, guests, setGuests, busy, problem, act }: {
  collab: CollabState;
  cwd?: string;
  low: boolean;
  /** Without the table under it, so those picked are named here. */
  bare: boolean;
  tr: boolean;
  /** Picked before the session is open, and invited once it is. */
  guests: Guest[];
  setGuests: React.Dispatch<React.SetStateAction<Guest[]>>;
  busy: boolean;
  problem: string;
  act: (work: () => Promise<unknown>) => Promise<void>;
}) {
  const { t, lang } = useI18n();
  const c = t.squad.collab;
  const { state: auth, login: signIn, cancel, openProfile } = useGitHubAuth();
  const { sessionId, participants, role, team, teamError, login: me, joined, invitations, joinedSessions, hostedSessions, sessionLimits, refresh } = collab;
  const [place, setPlace] = useState<CollabMode>('shared-tree');
  const [now, setNow] = useState(() => Date.now());
  const endsAt = sessionLimits?.endsAt ?? null;
  useEffect(() => {
    if (endsAt === null) return;
    const timer = window.setInterval(() => setNow(Date.now()), 10_000);
    return () => window.clearInterval(timer);
  }, [endsAt]);

  const answered = <T extends { error?: string }>(result: T | undefined): T | undefined => {
    if (result?.error) throw new Error(result.error);
    return result;
  };
  const start = () => act(async () => {
    const opened = answered<{ error?: string; session?: { sessionId: string } | null }>(await window.warpApi.openWorkSession({ teamId: team?.teamId, mode: place, cwd }));
    const id = opened?.session?.sessionId;
    if (!id) return;
    const failed: string[] = [];
    for (const guest of guests) {
      try {
        await window.warpApi.inviteSessionParticipant(id, guest.login, guest.role);
        setGuests((all) => all.filter((other) => other !== guest));
      } catch (error) {
        failed.push(`${guest.login}: ${problemText(error, tr)}`);
      }
    }
    if (failed.length) throw new Error((tr ? 'Çağrılamadı. ' : 'Not invited. ') + failed.join(' '));
  });
  const enter = (session: SharedSessionSummary, hosted: boolean) => act(async () => {
    if (!hosted) return void answered(await window.warpApi.joinSharedSession(session.sessionId));
    const saved = localStorage.getItem(teamSessionFolderKey(session.sessionId));
    const folder = saved && !(await window.warpApi.getChatFolderError?.(saved)) ? saved : cwd;
    answered(await window.warpApi.openWorkSession({ sessionId: session.sessionId, cwd: folder }));
  });
  const leave = () => act(async () => {
    const result = answered<{ error?: string; keptBranch?: string }>(await (joined ? window.warpApi.leaveSharedSession() : window.warpApi.closeWorkSession()));
    if (result?.keptBranch) toast(tr ? `İş ${result.keptBranch} dalında duruyor` : `The work is kept on ${result.keptBranch}`);
  });

  const hostOf = (session: SharedSessionSummary) => session.participants.find((person) => person.role === 'host')?.login ?? '';
  const when = new Intl.DateTimeFormat(lang, { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
  const past = [...hostedSessions.map((session) => ({ session, hosted: true })), ...joinedSessions.map((session) => ({ session, hosted: false }))]
    .map((entry) => ({ ...entry, at: entry.session.createdAt ?? entry.session.updatedAt ?? 0 }))
    .sort((a, b) => b.at - a.at).slice(0, 8);
  const history = useRowMenu([past.map(({ session, hosted, at }) => ({
    icon: <Person name={hostOf(session)} src={pictureOf(hostOf(session))} size={16} />, label: session.projectName || hostOf(session), keys: at ? when.format(at) : undefined,
    hint: `${hostOf(session)}: ${hosted ? c.reopen : c.rejoin}`, disabled: busy, run: () => void enter(session, hosted),
  }))]);

  if (auth.status === 'pending') {
    return (
      <div className="flex flex-wrap items-center gap-x-5 gap-y-3">
        <div className="min-w-0 flex-1">
          <p className="text-zinc-400">{t.profile.enterCode}</p>
          <p className="mt-1 flex items-center gap-3"><span className="select-text font-mono text-[22px] tracking-[0.12em] text-zinc-100">{auth.userCode}</span><span className="flex items-center gap-1.5 text-[12px] text-zinc-500"><Spinner />{t.profile.waiting}</span></p>
        </div>
        <div className="flex gap-2">
          <ToolButton variant="ghost" onClick={cancel} className="h-8 px-3">{t.common.cancel}</ToolButton>
          <ToolButton onClick={() => void navigator.clipboard.writeText(auth.userCode)} className="h-8 px-3.5"><Copy />{t.profile.copyCode}</ToolButton>
          <ToolButton onClick={() => openProfile(auth.verificationUri)} className={`h-8 px-3.5 ${primaryButton}`}><ExternalLink />{t.profile.openPage}</ToolButton>
        </div>
      </div>
    );
  }
  if (!me) {
    return (
      <div className="flex items-center gap-4">
        <p className="min-w-0 flex-1 text-zinc-400">{auth.status === 'signed-out' && auth.error ? t.profile.errors[auth.error] ?? auth.error : tr ? 'İnsanlar GitHub adıyla çağrılır. Önce sen giriş yap.' : 'People are called in by their GitHub name. Sign in first.'}</p>
        <ToolButton onClick={() => void signIn()} className={`h-8 flex-shrink-0 px-3.5 ${primaryButton}`}>{auth.status === 'loading' ? <Spinner /> : null}{t.profile.signInTitle}</ToolButton>
      </div>
    );
  }

  const refused: Record<string, string> = {
    'no-team-entitlement': c.noEntitlement, 'entitlement-expired': c.entitlementExpired, 'concurrent-session-limit': c.concurrentLimit,
    'host-agent-minutes-exhausted': c.minutesExhausted, 'session-branch-limit': c.branchLimit, 'seat-limit': c.seatLimit, 'session-time-limit': freeLimitText('session-time-limit', tr) ?? c.blocked,
  };
  const denied = (action: 'run-agent' | 'open-branch' | 'add-seat') => {
    const gate = team?.gates[action];
    if (action === 'open-branch' && gate?.reason === 'no-team-entitlement') return tr ? 'Ayrı dalda çalışmak Vulgr Team ile açılır.' : 'Working on a branch of its own comes with Vulgr Team.';
    return gate && !gate.allowed ? (gate.reason && refused[gate.reason]) || c.blocked : '';
  };
  const trouble = (
    <>
      {problem && <ToolError>{problem}</ToolError>}
      {teamError && <ToolError action={<ToolButton variant="ghost" onClick={refresh}>{tr ? 'Yeniden dene' : 'Retry'}</ToolButton>}>{c.unavailable}</ToolError>}
    </>
  );
  const warning = (text: string) => <p className="text-[12px] text-amber-300 light:text-amber-800">{text}</p>;

  if (sessionId) {
    const isHost = role === 'host';
    const left = endsAt === null ? null : Math.max(0, Math.ceil((endsAt - now) / 60_000));
    const seats = sessionLimits?.seats ?? team?.limits.seats ?? null;
    const host = participants.find((person) => person.role === 'host')?.login;
    const notes = [
      left !== null && (left ? (tr ? `${left} dakika kaldı, Pro’da süre sınırı yok` : `${left} minutes left, no time limit on Pro`) : freeLimitText('session-time-limit', tr)),
      isHost && seats !== null && participants.length > 0 && (tr ? `${seats} yerden ${participants.length} tanesi dolu` : `${participants.length} of ${seats} places taken`),
    ].filter(Boolean);
    return (
      <div className="space-y-2.5">
        <div className="flex items-center gap-2">
          {isHost
            ? denied('add-seat') ? <div className="min-w-0 flex-1">{warning(denied('add-seat'))}</div>
              : <InviteField tr={tr} busy={busy} label={tr ? 'Çağır' : 'Invite'} taken={participants.map((person) => person.login)} onAdd={(login) => void act(() => window.warpApi.inviteSessionParticipant(sessionId, login, 'editor'))} />
            : <p className="min-w-0 flex-1 text-zinc-400">{role === 'viewer' ? c.readOnly : host && (tr ? `${host} oturumundasın, yazabilir ve ajana iş verebilirsin.` : `You’re in ${host}’s session and can write and ask the agent.`)}</p>}
          <ToolButton disabled={busy} onClick={() => void leave()} className="h-8 flex-shrink-0 px-3.5">{isHost ? (tr ? 'Oturumu bitir' : 'End session') : c.leave}</ToolButton>
        </div>
        {trouble}
        {!!notes.length && <p className="flex flex-wrap justify-between gap-x-4 text-[12px] text-zinc-500">{notes.map((note, i) => <span key={i}>{note}</span>)}</p>}
        {left !== null && left > 0 && !!sessionLimits?.minutes && <div className="h-[3px] overflow-hidden rounded-full bg-fg/[0.08]"><motion.div className="h-full rounded-full bg-[#5b8def]" initial={{ width: 0 }} animate={{ width: `${Math.min(100, (left / sessionLimits.minutes) * 100)}%` }} transition={{ duration: 0.6 }} /></div>}
      </div>
    );
  }

  const stop = denied(place === 'session-branch' ? 'open-branch' : 'run-agent');
  const plan = !team ? (teamError ? '' : tr ? 'Plan bilgisi okunuyor…' : 'Reading your plan…')
    : team.free ? (team.free.minutes === null ? (tr ? `${team.free.seats} kişiye kadar, süre sınırı yok` : `Up to ${team.free.seats} people, no time limit`) : (tr ? `Ücretsiz planda ${team.free.seats} kişi, ${team.free.minutes} dakika` : `${team.free.seats} people for ${team.free.minutes} minutes on the free plan`))
      : [team.planName, team.limits.seats !== null && (tr ? `${team.usage.seats}/${team.limits.seats} yer dolu` : `${team.usage.seats}/${team.limits.seats} places taken`), team.limits.hostAgentMinutes !== null && (tr ? `${team.usage.hostAgentMinutes}/${team.limits.hostAgentMinutes} ajan dakikası` : `${team.usage.hostAgentMinutes}/${team.limits.hostAgentMinutes} agent minutes`), team.expiresAt !== null && c.expires(new Date(team.expiresAt).toLocaleDateString(lang))].filter(Boolean).join(', ');
  return (
    <div className="space-y-2.5">
      {invitations.map((session) => (
        <div key={session.sessionId} className="flex items-center gap-3 rounded-[12px] border border-[#5b8def]/40 bg-[#5b8def]/[0.09] py-2 pl-2.5 pr-2">
          <Person name={hostOf(session)} src={pictureOf(hostOf(session))} size={28} />
          <span className="min-w-0 flex-1 truncate text-zinc-100">{tr ? `${hostOf(session)} seni ${session.projectName || 'bir oturum'} için çağırıyor` : `${hostOf(session)} invites you to ${session.projectName || 'a session'}`}</span>
          <ToolButton disabled={busy} onClick={() => void enter(session, false)} className={`h-8 px-3.5 ${primaryButton}`}>{c.join}</ToolButton>
        </div>
      ))}
      <InviteField tr={tr} label={tr ? 'Ekle' : 'Add'} taken={[me, ...guests.map((guest) => guest.login)]} onAdd={(login) => setGuests((all) => [...all, { login, role: 'editor' }])} />
      {bare && !!guests.length && (
        <ul aria-label={tr ? 'Çağrılacaklar' : 'To be invited'} className="flex flex-wrap gap-1.5">
          {guests.map((guest) => (
            <li key={guest.login} className="flex h-7 items-center gap-1.5 rounded-full bg-fg/[0.07] pl-1 pr-1.5 text-[12px] text-zinc-100">
              <Person name={guest.login} src={pictureOf(guest.login)} size={20} />{guest.login}
              <button type="button" onClick={() => setGuests((all) => all.filter((other) => other !== guest))} aria-label={tr ? `${guest.login} çıksın` : `Remove ${guest.login}`} className="flex size-4 items-center justify-center rounded-full text-zinc-500 hover:text-zinc-100"><X size={11} /></button>
            </li>
          ))}
        </ul>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <PlacePicker value={place} low={low} tr={tr} onChange={setPlace} />
        <ToolButton disabled={busy || !team || !!stop} onClick={() => void start()} className={`flex-grow rounded-[11px] @[600px]:flex-grow-0 ${low ? 'h-[34px] px-3.5' : 'h-[50px] min-w-[150px] px-5'} ${primaryButton}`}>
          {busy ? <Spinner /> : <UserPlus />}{guests.length ? (tr ? `Aç, ${guests.length} kişiyi çağır` : `Open and invite ${guests.length}`) : (tr ? 'Oturumu aç' : 'Open the session')}
        </ToolButton>
      </div>
      {stop && warning(stop)}
      {trouble}
      <div className="flex h-6 items-center justify-between gap-3 text-[12px] text-zinc-500">
        <span className="min-w-0 truncate">{plan}</span>
        {!!past.length && (
          <button type="button" onClick={history.toggle} aria-haspopup="menu" aria-expanded={history.open} className="-mr-1.5 flex h-6 flex-shrink-0 items-center gap-1.5 rounded-[7px] px-1.5 outline-none transition-colors hover:bg-fg/[0.06] hover:text-zinc-200 focus-visible:ring-2 focus-visible:ring-ring/50">
            <History size={13} />{tr ? 'Önceki oturumlar' : 'Earlier sessions'}
          </button>
        )}
      </div>
      {history.popup}
    </div>
  );
}

/* ---------- The button and its panel ---------- */

export interface TeamWorkProps {
  tr: boolean;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  collab: CollabState;
  cwd?: string;
  agents: TeamAgent[];
  /** Who gets the next message, in order. */
  seats: TeamSeat[];
  /** Seats the engine fills; those past it don't run. */
  maxSeats: number;
  roles: string[];
  running: boolean;
  /** Something else opened over the message box, as the list of files to mention. */
  covered?: boolean;
  /** Leaves out picking agents, where the message box has its own way. */
  peopleOnly?: boolean;
  className?: string;
  onAdd: (id: ChatAgentId) => void;
  /** Takes away the seat at that place in the order. */
  onRemove: (index: number) => void;
  onRole: (seatKey: string, role: string) => void;
}

const GAP = 10;
const EDGE = 12;

/** A round button for the message box; in a session it shows who is there. Its panel sits on the box. */
export function TeamWork({ tr, open, onOpenChange, collab, cwd, agents, seats, maxSeats, roles, running, covered, peopleOnly, className = '', onAdd, onRemove, onRole }: TeamWorkProps) {
  const button = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const table = useRef<HTMLDivElement>(null);
  const [spot, setSpot] = useState<{ left: number; width: number; above: boolean; edge: number; room: number; origin: number }>();
  const [picked, setPicked] = useState<Part | null>(null);
  const [guests, setGuests] = useState<Guest[]>([]);
  const [from, setFrom] = useState<{ x: number; y: number }>();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const { state: auth } = useGitHubAuth();
  const { profile, media } = useProfile();
  const { sessionId, refresh } = collab;
  const live = !!sessionId;
  const isHost = collab.role === 'host';
  // In a session only its host runs agents from this chat, and only in the shared folder.
  const picksAgents = !peopleOnly && (!live || (isHost && collab.mode === 'shared-tree'));
  const part: Part = !picksAgents ? 'people' : picked ?? (live || collab.invitations.length ? 'people' : 'agents');
  const here = collab.participants.filter((person) => person.inviteExpiresAt === undefined);
  const count = seats.length;
  const label = tr ? 'Ekip çalışması' : 'Team work';

  const act = async (work: () => Promise<unknown>) => {
    setBusy(true);
    setProblem('');
    try {
      await work();
    } catch (error) {
      setProblem(problemText(error, tr) || (tr ? 'Bir sorun çıktı.' : 'Something went wrong.'));
    } finally {
      setBusy(false);
      refresh();
    }
  };

  const latest = useRef(onOpenChange);
  latest.current = onOpenChange;
  const boxOf = useCallback(() => button.current?.closest<HTMLElement>('.chat-composer, [data-team-anchor]') ?? null, []);
  useLayoutEffect(() => {
    if (!open) return;
    const box = boxOf();
    if (!box) return;
    const put = () => {
      const at = box.getBoundingClientRect();
      if (!at.width) return;
      const width = Math.min(Math.max(at.width, 380), window.innerWidth - EDGE * 2);
      const left = Math.max(EDGE, Math.min(at.left + (at.width - width) / 2, window.innerWidth - width - EDGE));
      const over = at.top - GAP - EDGE;
      const under = window.innerHeight - at.bottom - GAP - EDGE;
      const above = over >= 340 || over >= under;
      setSpot({ left, width, above, edge: above ? window.innerHeight - at.top + GAP : at.bottom + GAP, room: above ? over : under, origin: (button.current?.getBoundingClientRect().left ?? left) + 16 - left });
    };
    put();
    const watch = new ResizeObserver(put);
    watch.observe(box);
    watch.observe(document.documentElement);
    return () => watch.disconnect();
  }, [open, boxOf]);
  useEffect(() => {
    if (!open) return;
    const outside = (e: PointerEvent) => {
      const target = e.target as Element;
      if (panel.current?.contains(target) || boxOf()?.contains(target) || target.closest('[data-row-menu], [data-sonner-toaster]')) return;
      latest.current(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || document.querySelector('[data-row-menu]')) return;
      e.preventDefault();
      e.stopPropagation();
      latest.current(false);
      boxOf()?.querySelector('textarea')?.focus();
    };
    window.addEventListener('pointerdown', outside, true);
    window.addEventListener('keydown', onKey, true);
    return () => {
      window.removeEventListener('pointerdown', outside, true);
      window.removeEventListener('keydown', onKey, true);
    };
  }, [open, boxOf]);
  // The task is written in the message box, so that is where the typing goes; people are typed in here.
  const shown = open && !!spot;
  useEffect(() => {
    if (shown) (part === 'people' ? panel.current?.querySelector<HTMLElement>('[data-invite]') : boxOf()?.querySelector('textarea'))?.focus({ preventScroll: true });
  }, [shown, part, live, boxOf]);
  // Once the team is at work, or the box shows a list of its own, the panel is in the way.
  useEffect(() => { if (running || covered) latest.current(false); }, [running, covered]);

  const user = auth.status === 'signed-in' ? auth.user : null;
  const myName = profile.displayName || user?.name || user?.login || (tr ? 'Sen' : 'You');
  const myPicture = profile.customAvatar && media.avatar ? media.avatar : user?.avatarUrl;
  const me = collab.login?.toLowerCase();
  const face = (name: string, src?: string) => <Person name={name} src={src} size={spot && spot.room < 340 ? 32 : 40} />;
  const people: Member[] = live && collab.participants.length
    ? [...collab.participants].sort((a, b) => Number(b.login.toLowerCase() === me) - Number(a.login.toLowerCase() === me)).map((person) => {
      const waiting = person.inviteExpiresAt !== undefined;
      const set = (next: GuestRole | null) => void act(() => window.warpApi.setSessionParticipant(sessionId, person.userId, person.login, next));
      return {
        key: person.login, name: person.login, color: PEOPLE, quiet: waiting, face: face(person.login, pictureOf(person.login)),
        note: waiting ? (tr ? 'Bekleniyor' : 'Invited') : person.role === 'host' ? (tr ? 'Oturumu açan' : 'Host') : roleWord(person.role as GuestRole, tr),
        menu: isHost && person.role !== 'host' ? guestMenu(person.role as GuestRole, tr, (next) => { if (next !== person.role) set(next); }, () => set(null)) : undefined,
      };
    })
    : [
      { key: 'me', name: myName, note: tr ? 'Sen' : 'You', color: PEOPLE, face: face(myName, myPicture) },
      ...guests.map((guest) => {
        const remove = () => setGuests((all) => all.filter((other) => other !== guest));
        return {
          key: guest.login, name: guest.login, note: roleWord(guest.role, tr), color: PEOPLE, quiet: true, face: face(guest.login, pictureOf(guest.login)), onRemove: remove,
          menu: guestMenu(guest.role, tr, (role) => setGuests((all) => all.map((other) => (other === guest ? { ...guest, role } : other))), remove),
        };
      }),
    ];
  const placed = new Map<string, number>();
  const team: Member[] = seats.map((seat, index) => {
    const nth = (placed.get(seat.agent) ?? 0) + 1;
    placed.set(seat.agent, nth);
    const remove = () => onRemove(index);
    return {
      key: `${seat.agent}-${nth}`, name: seat.label, note: count > 1 ? seatWord(seat.role, tr) : undefined, quiet: index >= maxSeats && count > 1,
      color: `color-mix(in srgb, ${agentTint(seat.agent)} 82%, var(--fg-overlay))`, face: <AgentMark id={seat.agent} name="" size={20} />,
      onRemove: count > 1 ? remove : undefined,
      menu: count > 1 ? [
        roles.map((role) => ({ icon: null, label: seatWord(role, tr), on: role === seat.role, run: () => onRole(seat.key, role) })),
        [{ icon: <UserMinus size={13} />, label: tr ? 'Ekipten çıkar' : 'Take off the team', danger: true, run: remove }],
      ] : undefined,
    };
  });
  const line = live
    ? picksAgents ? (tr ? `${here.length || 1} kişi burada, ajana iş vermek için @ yaz` : `${here.length || 1} here, type @ to give an agent work`) : (tr ? `${here.length || 1} kişi burada` : `${here.length || 1} here`)
    : count > maxSeats && count > 1 ? (tr ? `İlk ${maxSeats} ajan çalışır` : `The first ${maxSeats} agents run`)
      : count > 1 ? (tr ? `Görevi kutuya yaz, ${count} ajan bölüşsün` : `Write the task in the box for ${count} agents to share`)
        : (tr ? 'Ajan seç ya da birini çağır' : 'Pick agents or invite someone');

  const low = !!spot && spot.room < 340;
  // Hardly any room: typing people in comes first, the table waits behind the other part.
  const bare = !live && part === 'people' && !!spot && spot.room < 270;
  return (
    <>
      <button
        ref={button} type="button" onClick={() => { setPicked(null); setFrom(undefined); onOpenChange(!open); }} aria-haspopup="dialog" aria-expanded={open} aria-label={label}
        title={live ? `${label}: ${here.map((person) => person.login).join(', ')}` : label}
        className={`relative flex h-8 flex-shrink-0 items-center justify-center rounded-full text-[var(--chat-ink)] outline-none transition-colors focus-visible:ring-1 ${live ? 'gap-1.5 px-2' : 'w-8'} ${open ? 'bg-fg/[0.1]' : 'hover:bg-fg/[0.06]'} ${className}`}
      >
        {live && here.length ? (
          <>
            <span className="flex -space-x-1.5">{here.slice(0, 3).map((person) => <Person key={person.userId} name={person.login} src={pictureOf(person.login)} size={20} className="shadow-[0_0_0_2px_var(--composer-bg)]" />)}</span>
            {here.length > 3 && <span className="text-[12px] tabular-nums text-zinc-400">+{here.length - 3}</span>}
          </>
        ) : <UserPlus size={17} strokeWidth={1.75} />}
        {live && <span className="size-1.5 rounded-full bg-emerald-500" aria-hidden />}
        {!live && !!collab.invitations.length && <span className="absolute right-1 top-1 size-2 rounded-full bg-signal" aria-hidden />}
      </button>
      {createPortal(
        <AnimatePresence>
          {open && spot && (
            <motion.div
              ref={panel} role="dialog" aria-label={label} tabIndex={-1} key="team"
              initial={{ opacity: 0, scale: 0.95, y: spot.above ? 14 : -14 }} animate={{ opacity: 1, scale: 1, y: 0 }} exit={{ opacity: 0, scale: 0.98, y: spot.above ? 8 : -8, transition: { duration: 0.13 } }} transition={{ type: 'spring', duration: 0.42, bounce: 0.18 }}
              onMouseDown={(e) => { if (!(e.target as Element).closest('input, .select-text')) e.preventDefault(); }}
              style={{ ...NO_DRAG, left: spot.left, width: spot.width, ...(spot.above ? { bottom: spot.edge } : { top: spot.edge }), maxHeight: spot.room, transformOrigin: `${spot.origin}px ${spot.above ? '100%' : '0%'}` }}
              className="@container fixed z-[60] flex flex-col rounded-[20px] border border-fg/[0.11] bg-base-elevated font-sans text-[13px] text-zinc-200 shadow-[0_18px_50px_-24px_rgb(0_0_0/0.7)] outline-none [--popover:var(--base-elevated)] light:shadow-[0_18px_44px_-24px_rgb(0_0_0/0.28)]"
            >
              <div className="flex h-[46px] flex-shrink-0 items-center gap-3 pl-4 pr-2.5">
                <h2 className="flex-shrink-0 text-[14px] font-medium text-zinc-100">{label}</h2>
                <p className="min-w-0 flex-1 truncate text-[12px] text-zinc-500">{line}</p>
                {picksAgents && (
                  <div role="tablist" aria-label={label} className="flex flex-shrink-0 rounded-[9px] bg-fg/[0.06] p-0.5">
                    {([['agents', tr ? 'Ajanlar' : 'Agents', <Bot key="a" size={13} />], ['people', tr ? 'İnsanlar' : 'People', <UserPlus key="p" size={13} />]] as const).map(([id, name, icon]) => (
                      <button key={id} type="button" role="tab" aria-selected={part === id} onClick={() => setPicked(id)} className={`relative flex h-[26px] items-center rounded-[7px] px-2.5 text-[12px] outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring/50 ${part === id ? 'text-zinc-100' : 'text-zinc-500 hover:text-zinc-200'}`}>
                        {part === id && <motion.span layoutId="team-part" transition={SPRING} className="absolute inset-0 rounded-[7px] bg-fg/[0.1]" aria-hidden />}
                        <span className="relative flex items-center gap-1.5">{icon}{name}{id === 'people' && !!collab.invitations.length && <span className="size-1.5 rounded-full bg-signal" aria-hidden />}</span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
              <Glide>
                <motion.div key={part + live} initial={{ opacity: 0, y: -6 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.2 }}>
                  {part === 'agents' ? (
                    <AgentShelf agents={agents} seats={seats} low={low} tr={tr} onAdd={(id, tile) => {
                      const floor = table.current?.getBoundingClientRect();
                      setFrom(floor && { x: tile.left + tile.width / 2 - floor.left, y: tile.top + tile.height / 2 - floor.top });
                      onAdd(id);
                    }} />
                  ) : (
                    <div className="px-4 pb-1.5"><PeopleShelf collab={collab} cwd={cwd} low={low} bare={bare} tr={tr} guests={guests} setGuests={(next) => { setFrom({ x: spot.width * 0.3, y: -60 }); setGuests(next); }} busy={busy} problem={problem} act={act} /></div>
                  )}
                </motion.div>
              </Glide>
              {!bare && <div ref={table} className="flex-shrink-0">
                <Table width={spot.width - 2} low={low} people={people} agents={picksAgents ? team : null} invites={!live || isHost} part={part} live={live} working={running} from={from} tr={tr} onPart={setPicked} />
              </div>}
              {/* What the team is told comes from the message box under it. */}
              {spot.above && <span className="absolute left-1/2 top-full h-[11px] w-0.5 -translate-x-1/2 bg-[color-mix(in_srgb,var(--signal)_60%,transparent)]" aria-hidden />}
            </motion.div>
          )}
        </AnimatePresence>,
        document.body,
      )}
    </>
  );
}
