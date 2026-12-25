import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'motion/react';
import { AlarmClock, MessageSquare, Pencil, Plus } from 'lucide-react';
import { needsUser, type BotTask } from '../../../src/engine/bot.js';
import { agentLabel } from '../../../src/types/agents.js';
import { BotAvatar } from './BotAvatar.js';
import { botRunning, botWaiting, nextRoutine, statusIcon, statusText, whenNext, type BotView } from './BotChat.js';
import { faceTint } from './botFaces.js';
import { useContextMenu } from './FloatingMenu.js';
import { since, took, useNow } from './RepositoryParts.js';
import { CHROME_ROW, DRAG } from './WindowChrome.js';

/** On-screen width of the bots' column, left of the sidebar. */
export const RAIL_WIDTH = 60;

const FACE = 38;
const CARD_WIDTH = 296;
/** Tasks listed on a bot's card. */
const LISTED = 4;
const SPRING = { type: 'spring', stiffness: 520, damping: 40 } as const;

const folder = (path: string) => path.split(/[\\/]/).filter(Boolean).pop() || path;
const working = (task: BotTask) => task.status === 'running' || task.status === 'queued';

/** What the bot is at, in a few words. */
function doing(bot: BotView, tr: boolean): { text: string; dot: string } {
  const running = botRunning(bot);
  const waiting = botWaiting(bot);
  if (bot.thinking) return { text: tr ? 'İşi planlıyor' : 'Planning the work', dot: 'bg-emerald-400' };
  if (running) return { text: tr ? `${running} görev üzerinde çalışıyor` : `Working on ${running} task${running === 1 ? '' : 's'}`, dot: 'bg-emerald-400' };
  if (waiting) return { text: tr ? `${waiting} görev seni bekliyor` : `${waiting} task${waiting === 1 ? '' : 's'} waiting for you`, dot: 'bg-signal' };
  return { text: tr ? 'Boşta, iş bekliyor' : 'Free, ready for work', dot: 'bg-zinc-500' };
}

/** How long a task has been going, or how long ago it last moved. */
const when = (task: BotTask, tr: boolean) => (working(task)
  ? took(Math.max(1, Math.floor((Date.now() - task.createdAt) / 60_000)) * 60_000, tr)
  : since(new Date(task.updatedAt).toISOString(), tr));

/** The tasks worth showing first: under way, then waiting on the user, then the latest. */
const inOrder = (tasks: BotTask[]) => {
  const rank = (task: BotTask) => (working(task) ? 0 : needsUser(task) ? 1 : 2);
  return [...tasks].sort((a, b) => rank(a) - rank(b) || b.updatedAt - a.updatedAt);
};

function BotCard({ bot, tr }: { bot: BotView; tr: boolean }) {
  const { profile } = bot;
  // Keeps "5 min ago" true while the card stays open.
  useNow(30_000);
  const state = doing(bot, tr);
  const tasks = inOrder(bot.tasks);
  const more = tasks.length - LISTED;
  const routine = nextRoutine(bot.routines);
  return (
    <>
      <div className="flex items-center gap-3 px-3.5 pb-3 pt-3.5" style={{ background: `radial-gradient(130% 120% at 0% 0%, color-mix(in srgb, ${faceTint(profile.avatar)} 20%, transparent), transparent 70%)` }}>
        <BotAvatar profile={profile} size={44} />
        <div className="min-w-0 flex-1">
          <div className="flex items-baseline gap-2">
            <span className="min-w-0 truncate text-[14px] font-medium text-zinc-100">{profile.name}</span>
            {profile.agent && <span className="ml-auto flex-shrink-0 text-[12px] text-zinc-500">{agentLabel(profile.agent)}</span>}
          </div>
          <div className="mt-0.5 flex items-center gap-1.5 text-[12px] text-zinc-400">
            <span className={`size-1.5 flex-shrink-0 rounded-full ${state.dot}`} /><span className="truncate">{state.text}</span>
          </div>
        </div>
      </div>
      {profile.persona && <p className="line-clamp-2 px-3.5 pb-3 text-[12px] leading-[17px] text-zinc-400">{profile.persona}</p>}
      {tasks.length ? (
        <ul className="space-y-0.5 px-1.5 pb-2">
          {tasks.slice(0, LISTED).map((task) => (
            <li key={task.id} className="flex items-start gap-2.5 rounded-[10px] px-2 py-1.5">
              <span className="mt-[2px] flex w-4 flex-shrink-0 justify-center">{statusIcon(task)}</span>
              <span className="min-w-0 flex-1">
                <span className={`block truncate text-[13px] ${working(task) || needsUser(task) ? 'text-zinc-100' : 'text-zinc-400'}`}>{task.title}</span>
                <span className="block truncate text-[12px] text-zinc-500">
                  {[folder(task.cwd), statusText(task, tr), when(task, tr)].join(' · ')}
                </span>
              </span>
            </li>
          ))}
          {more > 0 && <li className="px-2 pb-1 pl-[34px] pt-0.5 text-[12px] text-zinc-500">{tr ? `${more} görev daha` : `${more} more`}</li>}
        </ul>
      ) : (
        <p className="px-3.5 pb-3.5 text-[12px] leading-[17px] text-zinc-500">
          {tr ? 'Henüz iş vermedin. Tıkla, ne yapacağını yaz.' : 'No work yet. Click and say what to do.'}
        </p>
      )}
      {routine && (
        <div className="flex items-center gap-2.5 border-t border-fg/[0.07] px-3.5 py-2.5 text-[12px] text-zinc-400">
          <AlarmClock size={13} className="flex-shrink-0" /><span className="min-w-0 flex-1 truncate">{routine.title}</span>
          <span className="flex-shrink-0 text-zinc-500">{whenNext(routine, tr)}</span>
        </div>
      )}
    </>
  );
}

/** The user's bots as a column of faces left of the sidebar. Pointing at one tells what it is doing; a click opens its chat. */
export function BotRail({ bots, selected, tr, onOpen, onCreate, onEdit }: {
  bots: BotView[]; selected?: string | null; tr: boolean;
  onOpen: (id: string) => void; onCreate: () => void; onEdit: (id: string) => void;
}) {
  const menu = useContextMenu();
  const [shown, setShown] = useState<{ id: string; x: number; y: number } | null>(null);
  const [top, setTop] = useState<number | null>(null);
  const card = useRef<HTMLDivElement>(null);
  const timer = useRef<number | undefined>(undefined);
  const bot = shown ? bots.find((entry) => entry.id === shown.id) : undefined;

  const later = (work: () => void, ms: number) => { window.clearTimeout(timer.current); timer.current = window.setTimeout(work, ms); };
  const show = (id: string, button: Element) => {
    const box = button.getBoundingClientRect();
    // At once when a card is open already, so going down the column reads like leafing through.
    later(() => setShown({ id, x: box.right + 13, y: box.top + box.height / 2 }), shown ? 0 : 140);
  };
  // The card lies over the sidebar and lets clicks through; it waits only as long as it takes to reach the next face.
  const hide = (ms = 70) => later(() => setShown(null), ms);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  useEffect(() => {
    if (!shown) return;
    const close = () => setShown(null);
    window.addEventListener('blur', close);
    window.addEventListener('resize', close);
    return () => { window.removeEventListener('blur', close); window.removeEventListener('resize', close); };
  }, [shown]);

  // Beside the face, but always whole inside the window.
  useLayoutEffect(() => {
    const height = card.current?.offsetHeight;
    if (!shown || !height) { setTop(null); return; }
    setTop(Math.max(10, Math.min(shown.y - 36, window.innerHeight - height - 10)));
  }, [shown, bot]);

  return (
    <nav data-backdrop="sidebar" aria-label={tr ? 'Botlar' : 'Bots'} className="flex h-full flex-shrink-0 flex-col" style={{ width: RAIL_WIDTH }}>
      <div className={CHROME_ROW} style={DRAG} />
      <div className="flex min-h-0 flex-1 flex-col items-center gap-2 overflow-y-auto overflow-x-hidden pb-3 pt-1.5 [scrollbar-width:none]" onScroll={() => setShown(null)}>
        <AnimatePresence initial={false}>
          {bots.map((entry) => {
            const open = selected === entry.id;
            const busy = entry.thinking || botRunning(entry) > 0;
            const waiting = botWaiting(entry);
            return (
              <motion.div
                key={entry.id} layout="position" className="group relative flex w-full flex-shrink-0 justify-center"
                initial={{ opacity: 0, scale: 0.4 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.4 }} transition={{ type: 'spring', stiffness: 460, damping: 26 }}
              >
                <span aria-hidden className={`absolute left-0 top-1/2 w-[3px] -translate-y-1/2 rounded-r-full bg-zinc-100 transition-[height,opacity] duration-200 ${open ? 'h-6 opacity-100' : 'h-0 opacity-0 group-hover:h-2.5 group-hover:opacity-70'}`} />
                <button
                  type="button"
                  aria-label={`${entry.profile.name}, ${doing(entry, tr).text}`}
                  aria-current={open ? 'page' : undefined}
                  onClick={() => { window.clearTimeout(timer.current); setShown(null); onOpen(entry.id); }}
                  onMouseEnter={(event) => show(entry.id, event.currentTarget)}
                  onMouseLeave={() => hide()}
                  onFocus={(event) => { if (event.currentTarget.matches(':focus-visible')) show(entry.id, event.currentTarget); }}
                  onBlur={() => hide(0)}
                  onContextMenu={(event) => {
                    window.clearTimeout(timer.current);
                    setShown(null);
                    menu.open(event, [[
                      { icon: <MessageSquare size={14} />, label: tr ? 'Sohbeti aç' : 'Open the chat', run: () => onOpen(entry.id) },
                      { icon: <Pencil size={14} />, label: tr ? 'Düzenle' : 'Edit', hint: tr ? 'Ad, görünüm, ajan ya da silme' : 'Name, look, agent, or delete it', run: () => onEdit(entry.id) },
                    ]]);
                  }}
                  className="relative rounded-[11px] outline-none transition-transform duration-200 ease-out hover:scale-[1.06] focus-visible:ring-2 focus-visible:ring-ring active:scale-95"
                >
                  <BotAvatar profile={entry.profile} size={FACE} />
                  {busy && (
                    <svg aria-hidden width={FACE + 8} height={FACE + 8} className="absolute -left-1 -top-1 text-emerald-400">
                      <rect x="1" y="1" width={FACE + 6} height={FACE + 6} rx="14" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeDasharray="5 6" className="git-lane-flows" />
                    </svg>
                  )}
                  {waiting > 0 && (
                    <span aria-hidden className="absolute -right-1.5 -top-1.5 flex h-[17px] min-w-[17px] items-center justify-center rounded-full border-2 border-shell bg-signal px-[3px] text-[10px] font-semibold leading-none tabular-nums text-white">
                      {waiting > 9 ? '9+' : waiting}
                    </span>
                  )}
                </button>
              </motion.div>
            );
          })}
        </AnimatePresence>
        <button
          type="button" onClick={onCreate} title={tr ? 'Yeni bot' : 'New bot'} aria-label={tr ? 'Yeni bot' : 'New bot'}
          className="flex flex-shrink-0 items-center justify-center rounded-[11px] text-zinc-500 transition-colors hover:bg-fg/[0.08] hover:text-zinc-100"
          style={{ width: FACE, height: FACE }}
        >
          <Plus size={18} strokeWidth={1.75} />
        </button>
      </div>
      {menu.popup}
      {createPortal(
        <AnimatePresence>
          {shown && bot && (
            <motion.div
              key="card" ref={card} role="tooltip"
              initial={{ opacity: 0, x: -8, top: shown.y - 36 }} animate={{ opacity: 1, x: 0, top: top ?? shown.y - 36 }} exit={{ opacity: 0, x: -6, transition: { duration: 0.12 } }} transition={SPRING}
              className="pointer-events-none fixed z-[60] overflow-hidden rounded-[16px] border border-fg/[0.1] bg-base-elevated shadow-[0_18px_50px_-20px_rgb(0_0_0/0.7)] light:shadow-[0_18px_44px_-24px_rgb(0_0_0/0.3)]"
              style={{ left: shown.x, width: CARD_WIDTH }}
            >
              <motion.div key={bot.id} initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 0.16 }}><BotCard bot={bot} tr={tr} /></motion.div>
            </motion.div>
          )}
        </AnimatePresence>,
        document.body,
      )}
    </nav>
  );
}
