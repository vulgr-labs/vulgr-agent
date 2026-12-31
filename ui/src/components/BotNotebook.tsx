import { useState, type ReactNode } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { AlarmClock, NotebookPen, Play, Plus, Trash2 } from 'lucide-react';
import { triggerLabel } from '../../../src/engine/automations.js';
import { MAX_NOTES, NOTE_LENGTH, type BotNote, type BotRoutine } from '../../../src/engine/bot.js';
import { Switch } from '@/components/ui/switch.js';
import { whenNext } from './BotChat.js';
import { inputClass } from './PageParts.js';
import { since, useNow } from './RepositoryParts.js';
import { subchatError } from './subchatCopy.js';

/*
 * What a bot carries from one chat to the next: the notes it keeps and the routines it starts
 * by itself. Both are mostly written by talking to the bot; here they can be read and tidied.
 */

const rowButton = 'flex size-7 shrink-0 items-center justify-center rounded-md text-zinc-500 outline-none transition-colors hover:bg-fg/[0.07] hover:text-zinc-100 focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-40';
const onHover = 'opacity-0 group-focus-within:opacity-100 group-hover:opacity-100';
const slide = { initial: { opacity: 0, height: 0 }, animate: { opacity: 1, height: 'auto' }, exit: { opacity: 0, height: 0 }, transition: { duration: 0.18 } } as const;

function Empty({ icon, title, children, example, onExample }: { icon: ReactNode; title: string; children: ReactNode; example: string; onExample: (text: string) => void }) {
  return (
    <div className="flex flex-col items-center px-5 py-9 text-center">
      <span className="flex size-10 items-center justify-center rounded-[12px] bg-fg/[0.06] text-zinc-300">{icon}</span>
      <p className="mt-3 text-[13px] font-medium text-zinc-100">{title}</p>
      <p className="mt-1 text-[12px] leading-[18px] text-zinc-500">{children}</p>
      <button type="button" onClick={() => onExample(example)}
        className="mt-3.5 rounded-[11px] border border-line px-3 py-2 text-left text-[12px] leading-[17px] text-zinc-300 transition-colors hover:border-fg/20 hover:bg-fg/[0.04] hover:text-zinc-100">
        “{example}”
      </button>
    </div>
  );
}

export function NotesPanel({ botId, notes, tr, onError, onExample }: {
  botId: string; notes: BotNote[]; tr: boolean; onError: (text: string) => void; onExample: (text: string) => void;
}) {
  useNow(60_000);
  const [draft, setDraft] = useState('');
  const api = window.warpApi;
  const failed = (error: unknown) => onError(subchatError(error, tr));
  const add = () => {
    const text = draft.trim();
    if (!text) return;
    void api.addBotNote(botId, text).then(() => setDraft(''), failed);
  };
  return (
    <div className="px-2.5 py-2.5">
      <form className="relative" onSubmit={(event) => { event.preventDefault(); add(); }}>
        <input value={draft} onChange={(event) => setDraft(event.target.value)} maxLength={NOTE_LENGTH}
          placeholder={tr ? 'Aklında tutması için yaz…' : 'Something to keep in mind…'} aria-label={tr ? 'Yeni not' : 'New note'} className={`${inputClass} pr-9`} />
        <button type="submit" disabled={!draft.trim()} aria-label={tr ? 'Notu ekle' : 'Add the note'} title={tr ? 'Notu ekle' : 'Add the note'} className={`${rowButton} absolute right-0.5 top-0.5`}><Plus size={14} /></button>
      </form>
      {!notes.length ? (
        <Empty icon={<NotebookPen size={18} />} title={tr ? 'Defter boş' : 'The notebook is empty'} onExample={onExample}
          example={tr ? 'Şunu unutma: bu projede hep pnpm kullan' : 'Remember: this project always uses pnpm'}>
          {tr ? 'Sohbette kalıcı bir şey söylediğinde bot buraya yazar ve her görevde uyar.' : 'When you tell the bot something lasting, it writes it here and follows it in every task.'}
        </Empty>
      ) : (
        <ul className="mt-2">
          <AnimatePresence initial={false}>
            {[...notes].reverse().map((note) => (
              <motion.li key={note.id} {...slide} className="overflow-hidden">
                <div className="group flex items-start gap-1.5 rounded-[11px] px-2.5 py-2 hover:bg-fg/[0.04]">
                  <div className="min-w-0 flex-1">
                    <p className="break-words text-[13px] leading-[19px] text-zinc-200">{note.text}</p>
                    <p className="mt-0.5 text-[12px] text-zinc-500">{note.by === 'user' ? (tr ? 'Sen yazdın' : 'You wrote it') : (tr ? 'Bot not aldı' : 'Noted by the bot')} · {since(new Date(note.at).toISOString(), tr)}</p>
                  </div>
                  <button type="button" className={`${rowButton} ${onHover}`} aria-label={tr ? 'Notu sil' : 'Delete the note'} title={tr ? 'Notu sil' : 'Delete the note'}
                    onClick={() => void api.deleteBotNote(botId, note.id).catch(failed)}><Trash2 size={13} /></button>
                </div>
              </motion.li>
            ))}
          </AnimatePresence>
        </ul>
      )}
      {notes.length >= MAX_NOTES && <p className="px-2.5 pt-2 text-[12px] text-zinc-500">{tr ? 'Defter dolu: yeni notta botun en eski notu silinir.' : 'The notebook is full: a new note replaces the bot’s oldest one.'}</p>}
    </div>
  );
}

export function RoutinesPanel({ botId, routines, busy, tr, onError, onExample }: {
  botId: string; routines: BotRoutine[]; busy: boolean; tr: boolean; onError: (text: string) => void; onExample: (text: string) => void;
}) {
  useNow(60_000);
  const [open, setOpen] = useState<string | null>(null);
  const [ending, setEnding] = useState<string | null>(null);
  const api = window.warpApi;
  const failed = (error: unknown) => onError(subchatError(error, tr));
  if (!routines.length) {
    return (
      <Empty icon={<AlarmClock size={18} />} title={tr ? 'Rutin yok' : 'No routines'} onExample={onExample}
        example={tr ? 'Hafta içi her sabah 9’da CI’a bak, düşen varsa düzelt' : 'Every weekday at 9, check CI and fix what fails'}>
        {tr ? 'Bota neyi ne zaman yapacağını söyle, saati gelince kendi başlar. Uygulama açıkken çalışır.' : 'Tell the bot what to do and when, and it starts by itself. Runs while the app is open.'}
      </Empty>
    );
  }
  return (
    <div className="px-2.5 py-2">
      <ul>
        <AnimatePresence initial={false}>
          {routines.map((routine) => (
            <motion.li key={routine.id} {...slide} className="overflow-hidden">
              <div className={`mb-0.5 rounded-[11px] ${open === routine.id ? 'bg-fg/[0.05]' : 'hover:bg-fg/[0.04]'}`}>
                <div className="flex items-center gap-2.5 py-2 pl-2.5 pr-3">
                  <button type="button" aria-expanded={open === routine.id} onClick={() => { setOpen(open === routine.id ? null : routine.id); setEnding(null); }}
                    className="flex min-w-0 flex-1 items-start gap-2.5 rounded-md text-left outline-none focus-visible:ring-2 focus-visible:ring-ring">
                    <AlarmClock size={14} className={`mt-[3px] shrink-0 ${routine.enabled ? 'text-zinc-300' : 'text-zinc-600'}`} />
                    <span className="min-w-0 flex-1">
                      <span className={`block truncate text-[13px] ${routine.enabled ? 'text-zinc-100' : 'text-zinc-500'}`}>{routine.title}</span>
                      <span className="block truncate text-[12px] text-zinc-500">{triggerLabel(routine.trigger, tr)} · {routine.enabled ? (tr ? 'sırada ' : 'next ') : ''}{whenNext(routine, tr)}</span>
                    </span>
                  </button>
                  <Switch checked={routine.enabled} aria-label={`${routine.title}: ${tr ? 'açık' : 'on'}`} onCheckedChange={(on) => void api.setBotRoutine(botId, routine.id, on).catch(failed)} />
                </div>
                <AnimatePresence initial={false}>
                  {open === routine.id && (
                    <motion.div {...slide} className="overflow-hidden">
                      <div className="pb-2.5 pl-[34px] pr-3">
                        <p className="max-h-40 overflow-y-auto whitespace-pre-wrap break-words text-[12px] leading-[18px] text-zinc-400">{routine.prompt}</p>
                        {!!routine.lastRun && <p className="mt-1.5 text-[12px] text-zinc-500">{tr ? 'Son: ' : 'Last: '}{since(new Date(routine.lastRun).toISOString(), tr)}</p>}
                        <div className="-ml-2 mt-1.5 flex items-center gap-1">
                          <button type="button" disabled={busy} onClick={() => void api.runBotRoutine(botId, routine.id).catch(failed)}
                            className="inline-flex h-7 items-center gap-1.5 rounded-full px-2.5 text-[12px] text-zinc-300 transition-colors hover:bg-fg/[0.07] hover:text-zinc-100 disabled:opacity-40"><Play size={12} />{tr ? 'Şimdi çalıştır' : 'Run now'}</button>
                          <button type="button" onClick={() => { if (ending === routine.id) void api.deleteBotRoutine(botId, routine.id).catch(failed); else setEnding(routine.id); }}
                            className={`inline-flex h-7 items-center gap-1.5 rounded-full px-2.5 text-[12px] transition-colors hover:bg-fg/[0.07] ${ending === routine.id ? 'text-red-400' : 'text-zinc-300 hover:text-zinc-100'}`}>
                            <Trash2 size={12} />{ending === routine.id ? (tr ? 'Emin misin? Sil' : 'Sure? Delete') : (tr ? 'Sil' : 'Delete')}
                          </button>
                        </div>
                      </div>
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>
            </motion.li>
          ))}
        </AnimatePresence>
      </ul>
      <p className="px-2.5 pt-2 text-[12px] leading-[17px] text-zinc-500">{tr ? 'Uygulama açıkken çalışır. Kapalıyken kaçan bir saat atlanır. Saati değiştirmek için sohbette söyle.' : 'Runs while the app is open; a time missed while it was closed is skipped. To change one, say so in the chat.'}</p>
    </div>
  );
}
