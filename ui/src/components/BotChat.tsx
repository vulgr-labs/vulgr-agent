import { createContext, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  ArrowUp, ChevronDown, Circle, CircleAlert, CircleCheck, CircleDot, CircleStop, ExternalLink, FolderOpen, GitMerge, GitPullRequest,
  ListChecks, LoaderCircle, MessageSquare, Settings2, Square, Timer, Trash2, Wrench, X,
} from 'lucide-react';
import type { BotMessage, BotProfile, BotTask } from '../../../src/engine/bot.js';
import { BOT_CHARACTERS, BOT_COLORS, DEFAULT_PROFILE, MAX_AUTO_FIXES, needsUser, readyToMerge } from '../../../src/engine/bot.js';
import { CHAT_AGENT_IDS, agentLabel, type ChatAgentId } from '../../../src/types/agents.js';
import type { AgentModelCatalog } from '../../../src/types/agentModels.js';
import { Button } from '@/components/ui/button.js';
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog.js';
import { AVATAR_COLORS, BotAvatar } from './BotAvatar.js';
import { CHARACTERS, isCharacter } from './BotCharacters.js';
import { ChatContent } from './ChatContent.js';
import { FlowInput } from './FlowParts.js';
import { OptionSelect } from './OptionSelect.js';
import { textareaClass } from './PageParts.js';
import { CHROME_ROW, DRAG, NO_DRAG, PanelCloseButton, type PanelClose } from './WindowChrome.js';
import { subchatError } from './subchatCopy.js';

export interface BotView {
  id: string;
  profile: BotProfile;
  messages: BotMessage[];
  tasks: BotTask[];
  thinking: boolean;
}

export const botWaiting = (view: BotView) => view.tasks.filter(needsUser).length;
export const botRunning = (view: BotView) => view.tasks.filter((task) => task.status === 'running' || task.status === 'queued').length;
/** A bot nobody has touched yet: no chat, no tasks, the default name. */
export const untouchedBot = (view: BotView) => !view.messages.length && !view.tasks.length && view.profile.name === DEFAULT_PROFILE.name;

/** Every bot's chat, tasks and profile, kept live; also feeds the sidebar. */
export function useBots() {
  const [bots, setBots] = useState<BotView[]>([]);
  useEffect(() => {
    const api = window.warpApi;
    if (!api?.listBots) return;
    let active = true;
    void api.listBots().then((next: BotView[]) => { if (active) setBots(next); });
    const offState = api.onBotState((next: BotView) => setBots((list) => list.map((bot) => (bot.id === next.id ? next : bot))));
    const offList = api.onBotList((next: BotView[]) => setBots(next));
    return () => { active = false; offState(); offList(); };
  }, []);
  const waiting = bots.reduce((sum, bot) => sum + botWaiting(bot), 0);
  const running = bots.reduce((sum, bot) => sum + botRunning(bot), 0);
  return { bots, waiting, running };
}

/** Which bot the task buttons below act for. */
const BotIdContext = createContext('');

const baseName = (path: string) => path.split(/[\\/]/).filter(Boolean).pop() || path;
const working = (task: BotTask) => task.status === 'running' || task.status === 'queued';
const closed = (task: BotTask) => task.status === 'merged' || task.status === 'closed';
const clock = (at: number, tr: boolean) => new Date(at).toLocaleTimeString(tr ? 'tr-TR' : undefined, { hour: '2-digit', minute: '2-digit' });

function statusIcon(task: BotTask, size = 14): ReactNode {
  if (working(task)) return <LoaderCircle size={size} className="animate-spin text-zinc-400 motion-reduce:animate-none" />;
  if (task.status === 'error') return <CircleAlert size={size} className="text-red-400" />;
  if (task.status === 'merged') return <GitMerge size={size} className="text-violet-300" />;
  if (task.status === 'closed' || task.status === 'stopped') return <Circle size={size} className="text-zinc-600" />;
  if (task.pull?.state === 'open') {
    if (readyToMerge(task.pull)) return <GitMerge size={size} className="text-emerald-400" />;
    if (task.pull.checks === 'failing') return <CircleAlert size={size} className="text-red-400" />;
    return <GitPullRequest size={size} className="text-zinc-300" />;
  }
  return needsUser(task) ? <CircleDot size={size} className="text-zinc-100" /> : <CircleCheck size={size} className="text-zinc-500" />;
}

function statusText(task: BotTask, tr: boolean): string {
  switch (task.status) {
    case 'queued': return tr ? 'Sırada' : 'Queued';
    case 'running': return tr ? 'Çalışıyor' : 'Working';
    case 'error': return tr ? 'Hata verdi' : 'Failed';
    case 'stopped': return tr ? 'Durduruldu' : 'Stopped';
    case 'merged': return tr ? 'Birleştirildi' : 'Merged';
    case 'closed': return tr ? 'Kapatıldı' : 'Closed';
  }
  if (task.pull?.state === 'open') {
    if (readyToMerge(task.pull)) return tr ? 'Birleştirmeye hazır' : 'Ready to merge';
    if (task.pull.checks === 'failing') return task.fixes >= MAX_AUTO_FIXES ? (tr ? 'CI düşüyor, sana kaldı' : 'Checks fail, over to you') : (tr ? 'CI düştü' : 'Checks failed');
    if (task.pull.checks === 'pending') return tr ? 'PR açık, CI bekleniyor' : 'Pull request open, checks running';
    return tr ? 'PR açık' : 'Pull request open';
  }
  if (task.pull?.state === 'unknown') return tr ? 'PR tarayıcıda açıldı' : 'Pull request opened in the browser';
  return task.changed === false ? (tr ? 'Bitti, değişiklik yok' : 'Done, nothing changed') : (tr ? 'Bitti, PR bekliyor' : 'Done, ready for a pull request');
}

const pill = 'inline-flex h-7 items-center gap-1.5 rounded-full px-2.5 text-[12px] transition-colors disabled:opacity-50';
const pillPrimary = `${pill} bg-zinc-100 text-zinc-900 hover:bg-white`;
const pillGhost = `${pill} text-zinc-300 hover:bg-fg/[0.07] hover:text-zinc-100`;

/** The buttons a task offers in its current state. */
function TaskActions({ task, tr, onError, onReply }: { task: BotTask; tr: boolean; onError: (text: string) => void; onReply?: () => void }) {
  const [busy, setBusy] = useState('');
  const act = (name: string, work: () => Promise<unknown>) => {
    setBusy(name);
    void work().catch((error: unknown) => onError(subchatError(error, tr))).finally(() => setBusy(''));
  };
  const api = window.warpApi;
  const botId = useContext(BotIdContext);
  const spin = (name: string, icon: ReactNode) => (busy === name ? <LoaderCircle size={13} className="animate-spin" /> : icon);
  const open = task.pull?.state === 'open';
  return (
    <div className="flex flex-wrap items-center gap-1">
      {working(task) && <button type="button" className={pillGhost} onClick={() => act('stop', () => api.stopBotTask(botId, task.id))}>{spin('stop', <CircleStop size={13} />)}{tr ? 'Durdur' : 'Stop'}</button>}
      {task.status === 'done' && !task.pull && task.changed !== false && (
        <button type="button" className={pillPrimary} disabled={!!busy} onClick={() => act('pull', () => api.openBotPull(botId, task.id))}>{spin('pull', <GitPullRequest size={13} />)}{tr ? 'PR aç' : 'Open pull request'}</button>
      )}
      {open && task.pull && readyToMerge(task.pull) && (
        <button type="button" className={pillPrimary} disabled={!!busy} onClick={() => act('merge', () => api.mergeBotTask(botId, task.id))}>{spin('merge', <GitMerge size={13} />)}{tr ? 'Birleştir' : 'Merge'}</button>
      )}
      {open && task.pull?.checks === 'failing' && task.fixes >= MAX_AUTO_FIXES && task.status === 'done' && (
        <button type="button" className={pillPrimary} disabled={!!busy} onClick={() => act('fix', () => api.followBotTask(botId, task.id, tr
          ? 'PR’daki CI hâlâ düşüyor. Nedenini bul, düzelt, yerel kontrolleri çalıştır ve commit et.'
          : 'Checks still fail on the pull request. Find the cause, fix it, run the local checks and commit.'))}>
          {spin('fix', <Wrench size={13} />)}{tr ? 'Yeniden dene' : 'Try again'}
        </button>
      )}
      {task.pull?.url && (
        <a href={task.pull.url} target="_blank" rel="noreferrer" className={pillGhost}><ExternalLink size={13} />{task.pull.number ? '#' + task.pull.number : 'GitHub'}</a>
      )}
      {task.worktree && !closed(task) && (
        <button type="button" className={pillGhost} title={task.worktree} onClick={() => void api.openPath(task.worktree!)}><FolderOpen size={13} />Worktree</button>
      )}
      {onReply && !working(task) && !closed(task) && (
        <button type="button" className={pillGhost} onClick={onReply}><MessageSquare size={13} />{tr ? 'Yanıtla' : 'Reply'}</button>
      )}
      {!working(task) && !closed(task) && (
        <button type="button" className={`${pillGhost} px-2`} title={tr ? 'Görevi kapat ve worktree’yi sil' : 'Close the task and delete its worktree'}
          aria-label={tr ? 'Görevi kapat' : 'Close task'} onClick={() => act('discard', () => api.discardBotTask(botId, task.id))}>
          {spin('discard', <Trash2 size={13} />)}
        </button>
      )}
    </div>
  );
}

function eventLabel(message: BotMessage, tr: boolean): string {
  switch (message.event) {
    case 'started': return tr ? 'Görevi başlattım' : 'Started a task';
    case 'done': return tr ? 'Görev bitti' : 'Task finished';
    case 'failed': return tr ? 'Görev hata verdi' : 'Task failed';
    case 'stopped': return tr ? 'Görev durdu' : 'Task stopped';
    case 'pull-opened': return tr ? 'PR açtım' : 'Opened a pull request';
    case 'ready': return tr ? 'Birleştirmeye hazır' : 'Ready to merge';
    case 'checks-failed': return tr ? 'CI düştü' : 'Checks failed';
    case 'fixing': return tr ? 'CI düştü, düzeltiyorum' : 'Checks failed, fixing it';
    case 'merged': return tr ? 'Birleştirildi' : 'Merged';
    case 'closed': return tr ? 'Görev kapandı' : 'Task closed';
    default: return message.text;
  }
}

/** A task update in the bot's voice: a card, with the actions only on the task's latest update. */
function TaskCard({ message, task, latest, tr, onError, onReply, onOpen }: {
  message: BotMessage; task: BotTask; latest: boolean; tr: boolean; onError: (text: string) => void; onReply: () => void; onOpen: () => void;
}) {
  const showText = (message.event === 'done' || message.event === 'failed') && message.text;
  if (!latest) {
    return (
      <button type="button" onClick={onOpen} className="flex w-full items-center gap-2 py-0.5 text-left text-[12px] text-zinc-500 hover:text-zinc-300">
        <Circle size={6} className="shrink-0 fill-current" />
        <span className="truncate">{eventLabel(message, tr)} · {task.title}</span>
      </button>
    );
  }
  return (
    <div className="overflow-hidden rounded-2xl border border-fg/10 bg-fg/[0.025]">
      <button type="button" onClick={onOpen} className="flex w-full items-center gap-2.5 px-3.5 pt-3 text-left">
        <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-fg/[0.06]">{statusIcon(task)}</span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[13px] font-medium text-zinc-100">{task.title}</span>
          <span className="block truncate text-[11.5px] text-zinc-500">{eventLabel(message, tr)} · {baseName(task.cwd)}{task.origin ? ' · ' + task.origin : ''}</span>
        </span>
        <span className="shrink-0 rounded-full bg-fg/[0.06] px-2 py-0.5 text-[11px] text-zinc-400">{statusText(task, tr)}</span>
      </button>
      {showText && (
        <div className={`line-clamp-6 px-3.5 pt-2 text-[12.5px] leading-relaxed ${message.event === 'failed' ? 'text-red-400' : 'text-zinc-400'}`}>
          <ChatContent text={message.event === 'failed' ? subchatError(message.text, tr) : message.text} markdown={message.event === 'done'} />
        </div>
      )}
      <div className="px-2.5 pb-2.5 pt-2"><TaskActions task={task} tr={tr} onError={onError} onReply={onReply} /></div>
    </div>
  );
}

/** One block from the bot: its face once, then what it said and the task updates that followed. */
type Block = { kind: 'user'; message: BotMessage } | { kind: 'bot'; at: number; items: BotMessage[] };

function groupMessages(messages: BotMessage[]): Block[] {
  const blocks: Block[] = [];
  for (const message of messages) {
    if (message.role === 'user') { blocks.push({ kind: 'user', message }); continue; }
    const last = blocks[blocks.length - 1];
    if (last?.kind === 'bot') last.items.push(message);
    else blocks.push({ kind: 'bot', at: message.at, items: [message] });
  }
  return blocks;
}

/** Choosing the bot's name, face, character and agent. */
export function BotCustomizeDialog({ open, onOpenChange, profile, tr, botId, creating = false, onSaved, onDelete }: {
  open: boolean; onOpenChange: (open: boolean) => void; profile: BotProfile; tr: boolean;
  /** The bot being changed; without one, saving makes a new bot. */
  botId?: string;
  /** Worded as making a new bot (also when the first, untouched bot is being set up). */
  creating?: boolean; onSaved?: (id: string) => void;
  /** Offered when the bot can go; deleting asks first. */
  onDelete?: () => Promise<void>;
}) {
  const [draft, setDraft] = useState(profile);
  const [saving, setSaving] = useState(false);
  const [installed, setInstalled] = useState<Record<string, boolean> | null>(null);
  const [models, setModels] = useState<Partial<AgentModelCatalog>>({});
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    if (!open) return;
    setDraft(profile);
    setConfirmDelete(false);
    setError('');
    void window.warpApi?.getAvailableAgents?.().then((found: Record<string, boolean>) => setInstalled(found ?? {})).catch(() => setInstalled({}));
    void window.warpApi?.getAgentModels?.().then((found: AgentModelCatalog) => setModels(found ?? {})).catch(() => {});
    // Only on opening: `profile` is a new object whenever the app around it renders, and that must not wipe what was typed.
  }, [open]);
  const set = (patch: Partial<BotProfile>) => setDraft((current) => ({ ...current, ...patch }));
  // A new bot left unnamed takes its character's name.
  const fallbackName = !botId && isCharacter(draft.avatar) ? CHARACTERS[draft.avatar].label[tr ? 0 : 1] : DEFAULT_PROFILE.name;
  const shownName = draft.name.trim() || fallbackName;
  const save = async () => {
    setSaving(true);
    try {
      const next = { ...draft, name: shownName };
      const id = botId ? (await window.warpApi.setBotProfile(botId, next), botId) : (await window.warpApi.createBot(next)).id;
      onOpenChange(false);
      onSaved?.(id);
    } catch (err) {
      setError(subchatError(err, tr));
    } finally {
      setSaving(false);
    }
  };
  const label = 'mb-1.5 block text-[12px] text-zinc-400';
  // Only CLIs on this computer are offered; one picked before stays listed.
  const engines = (['', ...CHAT_AGENT_IDS] as Array<ChatAgentId | ''>).filter((id) => !id || !installed || installed[id] || id === draft.agent);
  const modelList = draft.agent ? (models[draft.agent] ?? []).filter((model) => model.id !== 'default') : [];
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="gap-0 overflow-hidden border border-line bg-base-app p-0 sm:max-w-[420px]">
        <div className="flex flex-col items-center gap-2.5 px-6 pb-4 pt-7"
          style={{ background: `radial-gradient(120% 90% at 50% 0%, ${AVATAR_COLORS[draft.color].glow}, transparent 70%)` }}>
          <BotAvatar profile={draft} size={64} glow />
          <DialogTitle className="text-[15px] font-medium text-zinc-100">{creating ? (tr ? 'Yeni bot' : 'New bot') : shownName}</DialogTitle>
        </div>
        <div className="max-h-[60vh] space-y-4 overflow-y-auto px-6 pb-4">
          <div>
            <label className={label} htmlFor="bot-name">{tr ? 'Ad' : 'Name'}</label>
            <FlowInput id="bot-name" value={draft.name} maxLength={32} onChange={(event) => set({ name: event.target.value })} placeholder={fallbackName} />
          </div>
          <div>
            <span className={label}>{tr ? 'Görünüm' : 'Look'}</span>
            <div className="flex items-center justify-between gap-1.5" role="radiogroup" aria-label={tr ? 'Karakter' : 'Character'}>
              {BOT_CHARACTERS.map((id) => {
                const on = draft.avatar === id;
                const name = CHARACTERS[id].label[tr ? 0 : 1];
                return (
                  <button key={id} type="button" role="radio" aria-checked={on} aria-label={name} title={name} onClick={() => set({ avatar: id })}
                    className={`rounded-xl p-1 transition ${on ? 'bg-fg/[0.08] ring-1 ring-fg/30' : 'opacity-70 hover:opacity-100'}`}>
                    <BotAvatar profile={{ avatar: id, color: draft.color }} size={40} />
                  </button>
                );
              })}
            </div>
            <div className="mt-3 flex justify-center gap-2.5" role="radiogroup" aria-label={tr ? 'Renk' : 'Color'}>
              {BOT_COLORS.map((id) => {
                const color = AVATAR_COLORS[id];
                const on = draft.color === id;
                return (
                  <button key={id} type="button" role="radio" aria-checked={on} aria-label={color.label[tr ? 0 : 1]} title={color.label[tr ? 0 : 1]}
                    onClick={() => set({ color: id })}
                    className={`h-5 w-5 rounded-full transition-transform ${on ? 'scale-110 ring-2 ring-zinc-100 ring-offset-2 ring-offset-[var(--base-app)]' : 'hover:scale-110'}`}
                    style={{ background: `linear-gradient(140deg, ${color.from}, ${color.to})` }} />
                );
              })}
            </div>
          </div>
          <div>
            <span className={label}>{tr ? 'Çalıştığı ajan' : 'Runs on'}</span>
            <div className={`grid gap-2 ${draft.agent ? 'grid-cols-2' : 'grid-cols-1'}`}>
              <OptionSelect value={draft.agent || '__auto'} onValueChange={(value) => {
                const agent = value === '__auto' ? '' : value as ChatAgentId;
                set({ agent, model: agent === draft.agent ? draft.model : '' });
              }}
                items={engines.map((id) => ({ value: id || '__auto', label: id ? agentLabel(id) : (tr ? 'Otomatik' : 'Automatic') }))} />
              {draft.agent && (
                <OptionSelect value={draft.model || '__default'} onValueChange={(value) => set({ model: value === '__default' ? '' : value })}
                  items={[
                    { value: '__default', label: tr ? 'Varsayılan model' : 'Default model' },
                    ...modelList.map((model) => ({ value: model.id, label: model.label })),
                    ...(draft.model && !modelList.some((model) => model.id === draft.model) ? [{ value: draft.model, label: draft.model }] : []),
                  ]} />
              )}
            </div>
            <p className="mt-1.5 text-[11.5px] text-zinc-500">
              {draft.agent
                ? (tr ? 'CLI’da oturum açtığın abonelik kullanılır, API anahtarı gerekmez.' : 'Uses the subscription you are signed in with in the CLI. No API key needed.')
                : (tr ? 'Ayarlar’daki Subchat varsayılanı kullanılır.' : 'Uses the Subchat default from Settings.')}
            </p>
          </div>
          <details className="group" open={!!draft.persona}>
            <summary className="flex cursor-pointer select-none list-none items-center gap-1 text-[12px] text-zinc-400 hover:text-zinc-200">
              <ChevronDown size={13} className="-rotate-90 transition-transform group-open:rotate-0" />{tr ? 'Talimatlar (isteğe bağlı)' : 'Instructions (optional)'}
            </summary>
            <textarea id="bot-persona" value={draft.persona} maxLength={2000} rows={3} onChange={(event) => set({ persona: event.target.value })}
              aria-label={tr ? 'Talimatlar' : 'Instructions'}
              placeholder={tr ? 'Örn. Kısa ve samimi konuş. Her değişiklikte test ekle.' : 'e.g. Be brief and friendly. Add tests with every change.'}
              className={`${textareaClass} mt-2`} />
          </details>
        </div>
        {error && <p role="alert" className="px-6 pb-1 text-[12px] text-red-400">{error}</p>}
        <div className="flex items-center justify-end gap-2 border-t border-line px-6 py-3">
          {onDelete && (
            <Button type="button" variant="ghost" size="sm" className={`mr-auto ${confirmDelete ? 'text-red-400 hover:text-red-300' : 'text-zinc-500'}`} disabled={saving}
              onClick={() => {
                if (!confirmDelete) { setConfirmDelete(true); return; }
                setSaving(true);
                void onDelete().then(() => onOpenChange(false), (err: unknown) => setError(subchatError(err, tr))).finally(() => setSaving(false));
              }}>
              <Trash2 size={13} />{confirmDelete ? (tr ? 'Emin misin? Sil' : 'Sure? Delete') : (tr ? 'Botu sil' : 'Delete bot')}
            </Button>
          )}
          <Button type="button" variant="ghost" size="sm" onClick={() => onOpenChange(false)}>{tr ? 'Vazgeç' : 'Cancel'}</Button>
          <Button type="button" size="sm" disabled={saving} onClick={() => void save()}>{saving && <LoaderCircle size={13} className="animate-spin" />}{creating ? (tr ? 'Botu oluştur' : 'Create bot') : (tr ? 'Kaydet' : 'Save')}</Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function TaskDrawer({ tasks, tr, selected, onSelect, onClose, onError, onReply }: {
  tasks: BotTask[]; tr: boolean; selected: string | null; onSelect: (id: string | null) => void; onClose: () => void;
  onError: (text: string) => void; onReply: (id: string) => void;
}) {
  const groups: Array<{ title: string; tasks: BotTask[] }> = [
    { title: tr ? 'Seni bekliyor' : 'Needs you', tasks: tasks.filter(needsUser) },
    { title: tr ? 'Çalışıyor' : 'Working', tasks: tasks.filter((t) => !needsUser(t) && (working(t) || t.pull?.state === 'open')) },
    { title: tr ? 'Biten' : 'Finished', tasks: tasks.filter((t) => !needsUser(t) && !working(t) && t.pull?.state !== 'open').slice(0, 20) },
  ];
  return (
    <aside aria-label={tr ? 'Görevler' : 'Tasks'} className="flex w-[340px] max-w-[60%] shrink-0 flex-col border-l border-line" style={NO_DRAG}>
      <div className="flex h-11 shrink-0 items-center justify-between border-b border-line px-4">
        <h2 className="text-[13px] font-medium text-zinc-200">{tr ? 'Görevler' : 'Tasks'}</h2>
        <button type="button" className="flex h-7 w-7 items-center justify-center rounded-md text-zinc-500 hover:bg-fg/[0.05] hover:text-zinc-200" onClick={onClose} aria-label={tr ? 'Kapat' : 'Close'}><X size={14} /></button>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-2 py-2">
        {!tasks.length && <p className="px-2.5 py-6 text-center text-[12.5px] text-zinc-500">{tr ? 'Henüz görev yok.' : 'No tasks yet.'}</p>}
        {groups.map((group) => !!group.tasks.length && (
          <div key={group.title} className="mb-3">
            <div className="flex h-7 items-center justify-between px-2.5 text-[11px] uppercase tracking-[0.08em] text-zinc-500">
              <span>{group.title}</span><span className="tabular-nums">{group.tasks.length}</span>
            </div>
            {group.tasks.map((task) => {
              const open = selected === task.id;
              return (
                <div key={task.id} className={`mb-0.5 rounded-xl ${open ? 'bg-fg/[0.05]' : ''}`}>
                  <button type="button" onClick={() => onSelect(open ? null : task.id)} aria-expanded={open}
                    className="flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left hover:bg-fg/[0.04]">
                    <span className="flex w-4 shrink-0 justify-center">{statusIcon(task)}</span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[13px] text-zinc-200">{task.title}</span>
                      <span className="block truncate text-[11.5px] text-zinc-500">{baseName(task.cwd)} · {statusText(task, tr)}</span>
                    </span>
                    <ChevronDown size={13} className={`shrink-0 text-zinc-600 transition-transform ${open ? 'rotate-180' : ''}`} />
                  </button>
                  {open && (
                    <div className="space-y-2.5 px-2.5 pb-3 pl-9">
                      {task.origin && <p className="text-[11.5px] text-zinc-500">{task.origin}</p>}
                      {task.text && (
                        <div className={`max-h-48 overflow-y-auto text-[12.5px] leading-relaxed ${task.status === 'error' ? 'text-red-400' : 'text-zinc-400'}`}>
                          <ChatContent text={task.status === 'error' ? subchatError(task.text, tr) : task.text} markdown={task.status !== 'error'} />
                        </div>
                      )}
                      <details className="text-[12px] text-zinc-500">
                        <summary className="cursor-pointer select-none hover:text-zinc-300">{tr ? 'Görev tanımı' : 'Brief'}</summary>
                        <div className="mt-1.5 whitespace-pre-wrap break-words text-zinc-400">{task.prompt}</div>
                      </details>
                      <TaskActions task={task} tr={tr} onError={onError} onReply={() => onReply(task.id)} />
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        ))}
      </div>
    </aside>
  );
}

/** The bot as a conversation in the chat panel: its face and name, its updates as cards, and its tasks in a side drawer. */
export function BotChat({ bot: view, tr, lead, onDelete, close }: {
  bot: BotView; tr: boolean; lead?: ReactNode; onDelete?: () => Promise<void>;
  /** Set while the panel can be closed. */
  close?: PanelClose;
}) {
  const running = botRunning(view);
  const waiting = botWaiting(view);
  const { profile } = view;
  const [drawer, setDrawer] = useState(false);
  const [selected, setSelected] = useState<string | null>(null);
  const [replyTo, setReplyTo] = useState<string | null>(null);
  const [customize, setCustomize] = useState(false);
  const [draft, setDraft] = useState('');
  const [error, setError] = useState('');
  const scroller = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);

  const byId = useMemo(() => new Map(view.tasks.map((task) => [task.id, task])), [view.tasks]);
  const latestEvent = useMemo(() => {
    const last = new Map<string, string>();
    for (const message of view.messages) if (message.role === 'event' && message.taskId) last.set(message.taskId, message.id);
    return last;
  }, [view.messages]);
  const blocks = useMemo(() => groupMessages(view.messages), [view.messages]);
  useEffect(() => {
    const node = scroller.current;
    if (node) node.scrollTop = node.scrollHeight;
  }, [view.messages.length, view.thinking]);
  useEffect(() => { input.current?.focus(); }, [replyTo]);

  const target = replyTo ? byId.get(replyTo) : undefined;
  const replyTarget = target && !working(target) && !closed(target) ? target : undefined;
  const mention = '@' + profile.name.replace(/\s+/g, '');

  const send = async () => {
    const text = draft.trim();
    if (!text || (view.thinking && !replyTarget)) return;
    setError('');
    try {
      if (replyTarget) {
        await window.warpApi.followBotTask(view.id, replyTarget.id, text);
        setReplyTo(null);
      } else {
        void window.warpApi.sendBot(view.id, text).catch((err: unknown) => setError(subchatError(err, tr)));
      }
      setDraft('');
    } catch (err) {
      setError(subchatError(err, tr));
    }
  };
  const reply = (id: string) => { setReplyTo(id); input.current?.focus(); };
  const openTask = (id: string) => { setSelected(id); setDrawer(true); };

  const status = view.thinking ? (tr ? 'yazıyor…' : 'typing…')
    : running ? (tr ? `${running} görev çalışıyor` : `${running} task${running === 1 ? '' : 's'} running`)
    : waiting ? (tr ? `${waiting} görev seni bekliyor` : `${waiting} waiting for you`)
    : (tr ? 'hazır' : 'ready');
  const examples = tr
    ? ['Login sonrası yönlendirme döngüsünü düzelt ve test ekle', 'Güncel olmayan bağımlılıkları güncelle, testler geçsin', 'README’deki kurulum adımlarını gözden geçir', 'Açık PR’lardaki CI hatalarına bak']
    : ['Fix the redirect loop after login and add a test', 'Update outdated dependencies and keep tests green', 'Review the setup steps in the README', 'Look at CI failures on open pull requests'];

  return (
    <BotIdContext.Provider value={view.id}>
    <div className="flex min-h-0 min-w-0 flex-1 flex-col">
      <header className={`${CHROME_ROW} flex items-center justify-between gap-3 pr-3 ${lead ? '' : 'pl-3'}`} style={DRAG}>
        <div className="flex min-w-0 items-center gap-2.5">
          {lead}
          <BotAvatar profile={profile} size={24} pulse={running > 0 || view.thinking} />
          <div className="min-w-0 leading-tight">
            <div className="truncate text-[13px] font-medium text-zinc-100">{profile.name}</div>
            <div className="truncate text-[11px] text-zinc-500">{profile.agent ? `${agentLabel(profile.agent)} · ${status}` : status}</div>
          </div>
        </div>
        <div className="flex items-center gap-1" style={NO_DRAG}>
          <button type="button" onClick={() => setDrawer((v) => !v)} aria-pressed={drawer} title={tr ? 'Görevler' : 'Tasks'}
            className={`flex h-7 items-center gap-1.5 rounded-md px-2 text-[12px] transition-colors ${drawer ? 'bg-fg/[0.07] text-zinc-100' : 'text-zinc-500 hover:bg-fg/[0.05] hover:text-zinc-200'}`}>
            <ListChecks size={14} />{tr ? 'Görevler' : 'Tasks'}
            {!!view.tasks.filter((t) => !closed(t)).length && <span className="rounded-full bg-fg/[0.1] px-1.5 text-[10.5px] tabular-nums text-zinc-200">{view.tasks.filter((t) => !closed(t)).length}</span>}
          </button>
          <button type="button" onClick={() => setCustomize(true)} title={tr ? 'Özelleştir' : 'Customize'} aria-label={tr ? 'Özelleştir' : 'Customize'}
            className="flex h-7 w-7 items-center justify-center rounded-md text-zinc-500 transition-colors hover:bg-fg/[0.05] hover:text-zinc-200"><Settings2 size={14} /></button>
          {!!view.messages.length && (
            <button type="button" onClick={() => void window.warpApi.clearBotChat(view.id)} title={tr ? 'Sohbeti temizle (görevler kalır)' : 'Clear chat (tasks stay)'}
              aria-label={tr ? 'Sohbeti temizle' : 'Clear chat'}
              className="flex h-7 w-7 items-center justify-center rounded-md text-zinc-500 transition-colors hover:bg-fg/[0.05] hover:text-zinc-200"><Trash2 size={14} /></button>
          )}
          {close && <PanelCloseButton {...close} />}
        </div>
      </header>

      <div className="flex min-h-0 flex-1">
        <div className="flex min-w-0 flex-1 flex-col">
          <div ref={scroller} className="fade-top min-h-0 flex-1 overflow-y-auto [scrollbar-gutter:stable]">
            {!view.messages.length && !view.thinking ? (
              <div className="mx-auto flex max-w-[620px] flex-col items-center px-8 pb-10 pt-[12vh] text-center">
                <BotAvatar profile={profile} size={76} glow />
                <h2 className="mt-5 text-[22px] font-medium tracking-tight text-zinc-100">{profile.name}</h2>
                <p className="mt-2 max-w-[460px] text-[13px] leading-relaxed text-zinc-400">
                  {tr
                    ? 'Ne yapılmasını istediğini yaz. İşi görevlere bölerim, her birini kendi worktree’sinde bir ajana veririm ve takip ederim. Sana yalnız bir şey gerektiğinde dönerim.'
                    : 'Say what you want done. I split it into tasks, give each to an agent in its own worktree and keep track. I come back only when something needs you.'}
                </p>
                <div className="mt-7 grid w-full grid-cols-2 gap-2">
                  {examples.map((example) => (
                    <button key={example} type="button" onClick={() => { setDraft(example); input.current?.focus(); }}
                      className="rounded-2xl border border-line px-3.5 py-3 text-left text-[12.5px] leading-snug text-zinc-300 transition-colors hover:border-fg/20 hover:bg-fg/[0.03] hover:text-zinc-100">
                      {example}
                    </button>
                  ))}
                </div>
                <p className="mt-6 text-[11.5px] text-zinc-500">{tr ? `Başka bir sohbette ${mention} yazarak da iş verebilirsin.` : `From any other chat, type ${mention} to hand off work.`}</p>
              </div>
            ) : (
              <div className="mx-auto flex max-w-[760px] flex-col gap-5 px-6 py-6">
                {blocks.map((block) => {
                  if (block.kind === 'user') {
                    const about = block.message.taskId ? byId.get(block.message.taskId) : undefined;
                    return (
                      <div key={block.message.id} className="flex flex-col items-end gap-1">
                        {about && <span className="flex items-center gap-1 text-[11px] text-zinc-500"><MessageSquare size={11} />{about.title}</span>}
                        <div className="max-w-[80%] rounded-2xl rounded-br-md border border-fg/10 bg-fg/[0.08] px-4 py-2 text-[13px] leading-relaxed text-zinc-100">
                          <ChatContent text={block.message.text} />
                        </div>
                      </div>
                    );
                  }
                  return (
                    <div key={block.items[0].id} className="flex gap-3">
                      <BotAvatar profile={profile} size={28} className="mt-0.5" />
                      <div className="min-w-0 flex-1 space-y-2">
                        <div className="flex items-baseline gap-2">
                          <span className="text-[13px] font-medium text-zinc-100">{profile.name}</span>
                          <span className="text-[11px] text-zinc-600">{clock(block.at, tr)}</span>
                        </div>
                        {block.items.map((message) => {
                          if (message.role === 'bot') return <div key={message.id} className="text-[13.5px] leading-relaxed text-zinc-200"><ChatContent text={message.text} markdown /></div>;
                          const task = message.taskId ? byId.get(message.taskId) : undefined;
                          if (!task) {
                            return (
                              <div key={message.id} className="flex gap-2 text-[12.5px] text-zinc-500">
                                <Timer size={13} className="mt-0.5 shrink-0" /><span className="whitespace-pre-wrap break-words">{subchatError(message.text, tr)}</span>
                              </div>
                            );
                          }
                          return (
                            <TaskCard key={message.id} message={message} task={task} tr={tr} onError={setError}
                              latest={latestEvent.get(task.id) === message.id} onReply={() => reply(task.id)} onOpen={() => openTask(task.id)} />
                          );
                        })}
                      </div>
                    </div>
                  );
                })}
                {view.thinking && (
                  <div className="flex items-center gap-3">
                    <BotAvatar profile={profile} size={28} />
                    <span className="flex gap-1" aria-label={tr ? 'Yazıyor' : 'Typing'}>
                      {[0, 1, 2].map((i) => (
                        <span key={i} className="h-1.5 w-1.5 animate-bounce rounded-full bg-zinc-500 motion-reduce:animate-none" style={{ animationDelay: `${i * 140}ms` }} />
                      ))}
                    </span>
                  </div>
                )}
              </div>
            )}
          </div>

          <div className="px-5 pb-5 pt-1">
            <div className="mx-auto w-full max-w-[760px]">
              {error && (
                <div role="alert" className="mb-2 flex items-start gap-2 text-[12px] text-red-400">
                  <CircleAlert size={13} className="mt-0.5 shrink-0" /><span className="flex-1">{error}</span>
                  <button type="button" onClick={() => setError('')} aria-label={tr ? 'Kapat' : 'Dismiss'}><X size={12} /></button>
                </div>
              )}
              <div className="chat-composer rounded-2xl border border-line bg-[var(--composer-bg)] shadow-[var(--composer-shadow)]">
                {replyTarget && (
                  <div className="flex items-center gap-2 border-b border-line px-3.5 py-2 text-[12px] text-zinc-400">
                    <MessageSquare size={12} />
                    <span className="min-w-0 flex-1 truncate">{tr ? 'Göreve yanıt: ' : 'Reply to task: '}<span className="text-zinc-200">{replyTarget.title}</span></span>
                    <button type="button" onClick={() => setReplyTo(null)} className="rounded p-0.5 text-zinc-500 hover:text-zinc-200" aria-label={tr ? 'Yanıtı iptal et' : 'Cancel reply'}><X size={12} /></button>
                  </div>
                )}
                <div className="flex items-end gap-2 p-2 pl-3.5">
                  <textarea
                    ref={input}
                    value={draft}
                    onChange={(event) => setDraft(event.target.value)}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) { event.preventDefault(); void send(); }
                      if (event.key === 'Escape' && replyTarget) { event.stopPropagation(); setReplyTo(null); }
                    }}
                    rows={1}
                    maxLength={8000}
                    placeholder={replyTarget ? (tr ? 'Bu görev ne yapsın?' : 'What should this task do next?') : (tr ? `${profile.name}’a bir iş ver…` : `Give ${profile.name} some work…`)}
                    aria-label={tr ? 'Mesaj' : 'Message'}
                    className="max-h-48 min-h-[36px] flex-1 resize-none bg-transparent py-2 text-[13px] leading-relaxed text-zinc-100 outline-none placeholder:text-zinc-500 [field-sizing:content]"
                  />
                  {view.thinking && !replyTarget ? (
                    <Button type="button" size="icon-sm" variant="ghost" title={tr ? 'Vazgeç' : 'Cancel'} aria-label={tr ? 'Vazgeç' : 'Cancel'} onClick={() => void window.warpApi.cancelBot(view.id)}>
                      <Square size={12} />
                    </Button>
                  ) : (
                    <Button type="button" size="icon-sm" disabled={!draft.trim()} title={tr ? 'Gönder' : 'Send'} aria-label={tr ? 'Gönder' : 'Send'} onClick={() => void send()}>
                      <ArrowUp size={14} />
                    </Button>
                  )}
                </div>
              </div>
            </div>
          </div>
        </div>
        {drawer && (
          <TaskDrawer tasks={view.tasks} tr={tr} selected={selected} onSelect={setSelected} onClose={() => setDrawer(false)}
            onError={setError} onReply={reply} />
        )}
      </div>
      <BotCustomizeDialog open={customize} onOpenChange={setCustomize} profile={profile} tr={tr} botId={view.id}
        onDelete={onDelete} />
    </div>
    </BotIdContext.Provider>
  );
}
