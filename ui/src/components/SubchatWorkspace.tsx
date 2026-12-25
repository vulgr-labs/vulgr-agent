import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ArrowUp, Bot, ChevronDown, ChevronUp, CircleAlert, Maximize2, Plus, Square, X } from 'lucide-react';
import { Select as SelectPrimitive } from '@base-ui/react/select';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import type { ChatAttachment } from '../../../src/types/parallelSession.js';
import { activityTraceSteps, ToolTrace } from '../zeron/ToolCall.js';
import { ChatInput } from './ChatInput.js';
import { ChatContent, ChatFileScope } from './ChatContent.js';
import { toChatAttachments, ChatAttachmentPicker, ChatAttachmentStatus, DraftAttachments, useChatAttachments, type DraftAttachment } from './ChatImages.js';
import type { AgentActivity } from '../../../src/types/index.js';
import {
  SUBCHAT_AGENTS, type SubchatAgent, type SubchatEvent, type SubchatProfile, type SubchatResult, type SubchatSource, type SubchatTurn,
} from '../../../src/types/subchat.js';
import { Button } from './ui/button.js';
import { Dialog, DialogContent, DialogTitle } from './ui/dialog.js';
import { Select, SelectContent, SelectGroup, SelectItem } from './ui/select.js';
import { ThinkingMark } from './micro/ThinkingMark.js';
import { TeamOrbit } from './micro/TeamStage.js';
import { RepositoryPanel, type RepositoryTarget, type WorktreeWork } from './RepositoryPanel.js';
import { subchatError } from './subchatCopy.js';
import { projectOf } from '../utils/worktree.js';
import { useI18n } from '../i18n/index.js';

interface ChatApproval {
  requestId: string;
  chatId: string;
  tool: string;
  input: string;
  description?: string;
}

interface Chat {
  id: string;
  title: string;
  cwd: string;
  source?: SubchatSource;
  profileId?: string;
  profileName?: string;
  agent?: SubchatAgent;
  workspace?: string;
  open: boolean;
  running: boolean;
  turn: number;
  draft: string;
  attachments: DraftAttachment[];
  messages: Array<{ role: 'user' | 'agent' | 'status' | 'error'; text: string; images?: ChatAttachment[] }>;
  activities: AgentActivity[];
  approvals: ChatApproval[];
  retry?: { text: string; images: ChatAttachment[] };
}

const initialChat = (cwd: string, title: string): Chat => ({
  id: 'subchat-' + crypto.randomUUID(), title, cwd, open: true, running: false, turn: 0,
  draft: '', attachments: [], messages: [], activities: [], approvals: [],
});

const dockFocus = 'focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring';
const dockAction = 'flex h-9 w-8 shrink-0 items-center justify-center text-fg/55 transition-colors hover:text-fg ' + dockFocus;

function AgentPicker({ chat, profiles, tr, onChange, side = 'top' }: {
  chat: Chat;
  profiles: SubchatProfile[];
  tr: boolean;
  onChange: (profileId: string) => void;
  side?: 'top' | 'bottom';
}) {
  if (chat.source || chat.running || chat.agent || profiles.length === 0) return null;
  const automatic = tr ? 'Varsayılan ajan' : 'Default agent';
  const label = tr ? 'Ajan seç' : 'Choose agent';
  const selected = profiles.find((profile) => profile.id === chat.profileId);

  return (
    <Select value={selected?.id ?? ''} onValueChange={(id) => { if (id !== null) onChange(id); }}>
      <SelectPrimitive.Trigger
        className={dockAction + ' data-popup-open:text-fg'}
        aria-label={label}
        title={label + ' · ' + (selected?.name ?? automatic)}
      >
        <Bot size={15} />
      </SelectPrimitive.Trigger>
      <SelectContent side={side} align="end" sideOffset={8} alignItemWithTrigger={false} className="min-w-44 max-w-64">
        <SelectGroup>
          <SelectItem value="">{automatic}</SelectItem>
          {profiles.map((profile) => <SelectItem key={profile.id} value={profile.id}>{profile.name}</SelectItem>)}
        </SelectGroup>
      </SelectContent>
    </Select>
  );
}

function WorktreeDetails({ id, path, tr }: { id: string; path: string; tr: boolean }) {
  const [diff, setDiff] = useState<string>();
  const [loading, setLoading] = useState(false);
  const title = tr ? 'Worktree değişiklikleri' : 'Worktree changes';
  const refresh = async () => {
    setLoading(true);
    try {
      const result: string = await window.warpApi.getSubchatDiff(id);
      setDiff(result || (tr ? 'Henüz değişiklik yok.' : 'No changes yet.'));
    } catch (error) {
      setDiff(subchatError(error, tr));
    } finally {
      setLoading(false);
    }
  };
  return (
    <details className="rounded-lg border border-fg/10 bg-base-inset" onToggle={(event) => {
      if (event.currentTarget.open && diff === undefined && !loading) void refresh();
    }}>
      <summary className="cursor-pointer px-3 py-2 text-xs font-medium">{title}</summary>
      <div className="space-y-2 px-3 pb-2">
        <div className="flex items-center justify-between gap-2 text-xs text-fg/70">
          <span className="select-text break-all font-mono">{path}</span>
          <Button type="button" size="sm" variant="ghost" disabled={loading} onClick={() => void refresh()}>{tr ? 'Yenile' : 'Refresh'}</Button>
        </div>
        {loading && <p role="status" className="text-xs text-fg/60">{tr ? 'Diff yükleniyor…' : 'Loading diff…'}</p>}
        {diff !== undefined && <pre className="max-h-72 select-text overflow-auto rounded-md bg-fg/5 p-2 text-xs">{diff}</pre>}
      </div>
    </details>
  );
}

function SubchatBody({ chat, tr, roomy, patch, submit, stop }: {
  chat: Chat;
  tr: boolean;
  roomy?: boolean;
  patch: (update: Partial<Chat>) => void;
  submit: (text: string, images: ChatAttachment[], retry?: boolean) => void;
  stop: () => void;
}) {
  const transcript = useRef<HTMLDivElement>(null);
  const scrollOnMessage = useRef(true);
  useLayoutEffect(() => {
    const box = transcript.current;
    if (box && scrollOnMessage.current) box.scrollTop = box.scrollHeight;
  }, [chat.messages.length, chat.running, chat.approvals.length]);
  const lastActivity = chat.activities.filter((activity) => activity.status === 'running').at(-1);
  const agent = chat.agent ? SUBCHAT_AGENTS[chat.agent] : chat.title;
  const { attachments, setAttachments, addFiles, onPaste, onDragOver, onDrop, attachmentError, preparingAttachments } =
    useChatAttachments(chat.attachments, (next) => patch({ attachments: next }));
  const canSend = !chat.running && !preparingAttachments && (!!chat.draft.trim() || attachments.length > 0);
  const send = () => {
    if (!canSend) return;
    submit(chat.draft, toChatAttachments(attachments));
    setAttachments([]);
  };
  const approval = (requestId: string, allow: boolean) => {
    window.warpApi.respondToolApproval(requestId, allow);
    patch({ approvals: chat.approvals.filter((item) => item.requestId !== requestId) });
  };

  return (
    <ChatFileScope cwd={chat.cwd} subchatId={chat.id} isTr={tr}>
    <div onPaste={!chat.running ? onPaste : undefined} onDragOver={!chat.running ? onDragOver : undefined}
      onDrop={!chat.running ? onDrop : undefined} className={'flex min-h-0 flex-col ' + (roomy ? 'flex-1' : 'h-[min(17rem,calc(100dvh-4rem))]')}>
      <div ref={transcript} onScroll={(event) => {
        const element = event.currentTarget;
        scrollOnMessage.current = element.scrollHeight - element.clientHeight - element.scrollTop < 40;
      }} className="min-h-0 flex-1 space-y-3 overflow-y-auto overscroll-contain p-3">
        {chat.messages.map((message, index) => (
          <div key={index} role={message.role === 'error' ? 'alert' : undefined} className={
            'max-w-full select-text whitespace-pre-wrap break-words rounded-lg px-3 py-2 text-[13px] leading-relaxed ' +
            (message.role === 'user' ? 'ml-auto w-fit bg-fg/10 text-fg' :
              message.role === 'error' ? 'border border-rose-500/25 bg-rose-500/5 text-fg' :
                message.role === 'status' ? 'bg-base-inset text-fg/65' : 'bg-base-inset text-fg')
          }><ChatContent text={message.text} images={message.images} markdown={message.role === 'agent'} isTr={tr} /></div>
        ))}
        {chat.running && (
          <div role="status" className="overflow-hidden rounded-lg border border-fg/10 bg-base-inset">
            <TeamOrbit agents={chat.agent ? [chat.agent] : []} active={chat.agent} running building={!!lastActivity}
              done={0} total={0} height={roomy ? 154 : 100}
              label={<span className="text-xs text-fg/70">{lastActivity?.tool || (tr ? 'Ajan çalışıyor' : 'Agent is working')}</span>}
              labelKey={lastActivity?.tool || agent} />
          </div>
        )}
        {chat.approvals.map((item) => (
          <div key={item.requestId} className="space-y-2 rounded-lg border border-amber-500/40 bg-amber-500/5 p-2.5 text-xs">
            <div className="font-medium">{tr ? 'Araç izni gerekli' : 'Tool approval required'} · {item.tool}</div>
            {item.description && <div className="break-words text-fg/70">{item.description}</div>}
            <pre className="max-h-28 select-text overflow-auto whitespace-pre-wrap break-all text-fg/75">{item.input}</pre>
            <div className="flex justify-end gap-1">
              <Button type="button" variant="ghost" size="sm" onClick={() => approval(item.requestId, false)}>{tr ? 'Reddet' : 'Deny'}</Button>
              <Button type="button" size="sm" onClick={() => approval(item.requestId, true)}>{tr ? 'İzin ver' : 'Allow'}</Button>
            </div>
          </div>
        ))}
        {!!chat.activities.length && <ToolTrace steps={activityTraceSteps(chat.activities, chat.running)} active={chat.running} isTr={tr} />}
        {roomy && chat.workspace && <WorktreeDetails id={chat.id} path={chat.workspace} tr={tr} />}
        {chat.retry && !chat.running && (
          <Button type="button" variant="outline" size="sm" onClick={() => chat.retry && submit(chat.retry.text, chat.retry.images, true)}>
            {tr ? 'Tekrar dene' : 'Retry'}
          </Button>
        )}
      </div>
      <form className="shrink-0 border-t border-fg/10 p-2.5" onSubmit={(event) => {
        event.preventDefault();
        send();
      }}>
        <DraftAttachments attachments={attachments} remove={(id) => setAttachments((current) => current.filter((image) => image.id !== id))} isTr={tr} />
        <ChatAttachmentStatus error={attachmentError} preparing={preparingAttachments} isTr={tr} />
        <div className="flex items-end gap-2">
        {!chat.running && <ChatAttachmentPicker addFiles={addFiles} isTr={tr}
          className="flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-md border border-line hover:bg-fg/10 focus-within:ring-1" />}
        <ChatInput onSend={send} rows={roomy ? 2 : 1} maxLength={12_000} value={chat.draft}
          aria-label={tr ? 'Subchat mesajı' : 'Subchat message'}
          placeholder={tr ? 'Ajana mesaj yaz…' : 'Message the agent…'}
          onChange={(event) => patch({ draft: event.target.value })}
          className="min-h-8 min-w-0 flex-1 resize-none rounded-md border border-fg/15 bg-base-inset px-2.5 py-1.5 text-[13px] text-fg outline-none focus-visible:border-ring" />
        {chat.running ? (
          <Button type="button" size="icon-sm" variant="outline" title={tr ? 'Ajanı durdur' : 'Stop agent'}
            aria-label={tr ? 'Ajanı durdur' : 'Stop agent'} onClick={stop}><Square size={14} /></Button>
        ) : (
          <Button type="submit" size="icon-sm" disabled={!canSend} title={tr ? 'Gönder' : 'Send'}
            aria-label={tr ? 'Gönder' : 'Send'}><ArrowUp size={16} /></Button>
        )}
        </div>
      </form>
    </div>
    </ChatFileScope>
  );
}

export function SubchatWorkspace({ cwd, profiles, repositoryHost, repositoryLead, repositoryTarget, worktrees, onRepositoryClose, onCreatePull, canDelegate, canStartManual }: {
  cwd: string;
  profiles: SubchatProfile[];
  /** Where the Repository page goes while it is open. */
  repositoryHost: HTMLElement | null;
  repositoryLead?: React.ReactNode;
  repositoryTarget?: RepositoryTarget;
  worktrees: WorktreeWork;
  onRepositoryClose: () => void;
  onCreatePull: () => void;
  canDelegate: boolean;
  canStartManual: boolean;
}) {
  const { lang } = useI18n();
  const tr = lang === 'tr';
  const reducedMotion = useReducedMotion();
  const [chats, setChats] = useState<Chat[]>([]);
  const [expanded, setExpanded] = useState<string>();
  const inFlight = useRef(new Set<string>());
  const dock = useRef<HTMLDivElement>(null);
  const ordinal = useRef(0);

  const update = (id: string, edit: (chat: Chat) => Chat) => setChats((before) =>
    before.map((chat) => chat.id === id ? edit(chat) : chat),
  );
  useEffect(() => {
    const api = window.warpApi;
    const offEvent = api?.onSubchatEvent?.((event: SubchatEvent) => {
      if (event.type === 'workspace-ready') return;
      update(event.id, (chat) => {
        if (event.type === 'workspace') return { ...chat, workspace: event.path };
        if (event.type === 'working') return { ...chat, agent: event.agent };
        const activity = { ...event.activity, id: chat.turn + ':' + event.activity.id };
        return {
          ...chat,
          activities: chat.activities.some((item) => item.id === activity.id)
            ? chat.activities.map((item) => item.id === activity.id ? { ...item, ...activity } : item)
            : [...chat.activities.slice(-199), activity],
        };
      });
    });
    const offApproval = api?.onToolApproval?.((req: ChatApproval) => {
      if (req.chatId.startsWith('subchat-')) update(req.chatId, (chat) => ({ ...chat, approvals: [...chat.approvals, req] }));
    });
    const offCancel = api?.onToolApprovalCancelled?.(({ requestIds }: { requestIds: string[] }) => {
      setChats((before) => before.map((chat) => {
        const approvals = chat.approvals.filter((req) => !requestIds.includes(req.requestId));
        return approvals.length === chat.approvals.length ? chat : { ...chat, approvals };
      }));
    });
    return () => { offEvent?.(); offApproval?.(); offCancel?.(); };
  }, []);
  useLayoutEffect(() => {
    if (dock.current) dock.current.scrollLeft = dock.current.scrollWidth;
  }, [chats.length]);

  const run = async (chat: Chat, text: string, images: ChatAttachment[] = [], retry = false) => {
    if (inFlight.current.has(chat.id)) return;
    inFlight.current.add(chat.id);
    update(chat.id, (item) => ({
      ...item, running: true, draft: retry ? item.draft : '', turn: item.turn + 1, retry: undefined,
      messages: (text || images.length) && !retry ? [...item.messages, { role: 'user', text, images }] : item.messages,
    }));
    try {
      const request: SubchatTurn = { id: chat.id, cwd: chat.cwd, source: chat.source, profileId: chat.profileId, text, images, lang };
      const result: SubchatResult = await window.warpApi.runSubchat(request);
      update(chat.id, (item) => ({
        ...item, running: false, approvals: [], retry: result.status === 'done' ? undefined : { text, images },
        activities: item.activities.map((activity) => activity.status === 'running' ? {
          ...activity, status: result.status === 'done' ? 'done' : 'error',
        } : activity),
        messages: [...item.messages, result.status === 'done' ? { role: 'agent', text: result.text, images: result.images } :
          result.status === 'stopped' ? { role: 'status', text: tr ? 'Ajan durduruldu.' : 'Agent stopped.' } :
            { role: 'error', text: subchatError(result.error, tr) }],
      }));
    } catch (error) {
      update(chat.id, (item) => ({
        ...item, running: false, approvals: [], retry: { text, images },
        messages: [...item.messages, { role: 'error', text: subchatError(error, tr) }],
      }));
    } finally {
      inFlight.current.delete(chat.id);
    }
  };
  const delegate = (source: SubchatSource, title: string, summary: string, profile?: SubchatProfile) => {
    const chat: Chat = {
      ...initialChat(cwd, profile?.name || title), source, profileId: profile?.id,
      messages: [{ role: 'status', text: title + ' · ' + summary }],
    };
    setChats((before) => [...before, chat]);
    void run(chat, '');
  };
  const add = () => {
    const chat = initialChat(cwd, 'Subchat ' + ++ordinal.current);
    setChats((before) => [...before, chat]);
  };
  const remove = (id: string) => {
    if (inFlight.current.has(id)) return;
    void window.warpApi.forgetSubchat(id);
    setChats((before) => before.filter((chat) => chat.id !== id));
  };
  const body = (chat: Chat, roomy = false) => (
    <SubchatBody chat={chat} tr={tr} roomy={roomy}
      patch={(delta) => update(chat.id, (item) => ({ ...item, ...delta }))}
      submit={(text, images, retry) => void run(chat, text.trim(), images, retry)}
      stop={() => void window.warpApi.stopSubchat(chat.id)} />
  );
  const chooseProfile = (chat: Chat, profileId: string) => update(chat.id, (item) => ({
    ...item,
    profileId,
    profileName: profiles.find((profile) => profile.id === profileId)?.name,
  }));
  const workers = useMemo(() => chats.flatMap(({ workspace, messages, title, agent, running }) => (workspace
    ? [{ path: workspace, title: messages.find((message) => message.role === 'status' || message.role === 'user')?.text.slice(0, 80) || title, agent, running }]
    : [])), [chats]);
  const expandedChat = chats.find((chat) => chat.id === expanded);
  if (!window.warpApi?.runSubchat) return null;

  return (
    <>
      <div className="pointer-events-none fixed inset-x-0 bottom-0 z-[42] flex items-end justify-end gap-1.5">
        <div ref={dock} className="min-w-0 overflow-x-auto overscroll-x-contain [scrollbar-width:none]">
          <div className="flex w-max items-end gap-1.5">
            {chats.map((chat) => (
              <section key={chat.id} aria-label={chat.profileName || chat.title} className={
                'pointer-events-auto flex shrink-0 flex-col-reverse overflow-hidden rounded-t-lg border-x border-t border-fg/15 bg-popover text-fg ' +
                (chat.open ? 'w-[min(20rem,calc(100vw-3rem))]' : 'w-44')
              }>
                <div className="flex h-9 shrink-0 items-center transition-colors hover:bg-fg/[0.07]">
                  <button type="button" className={'flex h-full min-w-0 flex-1 items-center gap-2 px-2.5 text-left text-xs font-semibold ' + dockFocus}
                    onClick={() => update(chat.id, (item) => ({ ...item, open: !item.open }))} aria-expanded={chat.open}
                    aria-label={(chat.profileName || chat.title) + (chat.running ? (tr ? ' · Ajan çalışıyor' : ' · Agent working') : '')}>
                    {!chat.open && chat.running && (
                      chat.approvals.length ? <CircleAlert size={15} className="shrink-0 text-amber-500" /> : <ThinkingMark working size={15} morph={false} />
                    )}
                    <span className="min-w-0 flex-1 truncate">{chat.profileName || chat.title}</span>
                    {chat.open ? <ChevronDown size={14} className="shrink-0 text-fg/50" /> : <ChevronUp size={14} className="shrink-0 text-fg/50" />}
                  </button>
                  {chat.open && (
                    <>
                      <AgentPicker chat={chat} profiles={profiles} tr={tr} onChange={(profileId) => chooseProfile(chat, profileId)} />
                      <button type="button" className={dockAction} onClick={() => setExpanded(chat.id)}
                        title={tr ? 'Subchat’i büyüt' : 'Expand Subchat'} aria-label={tr ? 'Subchat’i büyüt' : 'Expand Subchat'}>
                        <Maximize2 size={14} />
                      </button>
                    </>
                  )}
                  {!chat.running && (
                    <button type="button" className={dockAction} onClick={() => remove(chat.id)}
                      aria-label={tr ? 'Subchat’i kapat' : 'Close Subchat'} title={tr ? 'Subchat’i kapat' : 'Close Subchat'}><X size={14} /></button>
                  )}
                </div>
                <AnimatePresence>
                  {chat.open && expanded !== chat.id && (
                    <motion.div
                      key="transcript"
                      initial={{ height: 0 }}
                      animate={{ height: 'auto' }}
                      exit={{ height: 0 }}
                      transition={{ duration: reducedMotion ? 0 : 0.16, ease: 'easeOut' }}
                      className="flex flex-col justify-end overflow-hidden"
                    >
                      <div className="shrink-0 border-b border-fg/10">{body(chat)}</div>
                    </motion.div>
                  )}
                </AnimatePresence>
              </section>
            ))}
          </div>
        </div>
        {canStartManual && (
          <button type="button" className={'pointer-events-auto flex h-[37px] w-10 shrink-0 items-center justify-center rounded-tl-lg border-l border-t border-fg/15 bg-popover text-fg transition-colors hover:bg-accent hover:text-accent-foreground disabled:opacity-50 ' + dockFocus}
            title={tr ? 'Yeni Subchat' : 'New Subchat'} aria-label={tr ? 'Yeni Subchat' : 'New Subchat'}
            disabled={!cwd} onClick={add}>
            <Plus size={18} />
          </button>
        )}
      </div>
      {/* In the window's main panel, with the Subchats still in reach over its foot. */}
      {repositoryHost && createPortal(
        <RepositoryPanel key={projectOf(cwd)} cwd={cwd} subchats={workers} worktrees={worktrees} target={repositoryTarget} profiles={profiles} tr={tr} lead={repositoryLead} canDelegate={canDelegate} onDelegate={delegate} onClose={onRepositoryClose}
          working={chats.filter((chat) => chat.running).length} onCreatePull={onCreatePull} />,
        repositoryHost,
      )}
      <Dialog open={!!expandedChat} onOpenChange={(open) => { if (!open) setExpanded(undefined); }}>
        {expandedChat && (
          <DialogContent className="flex h-[min(46rem,86vh)] w-[calc(100%-2rem)] max-w-3xl flex-col gap-0 overflow-hidden p-0 sm:max-w-3xl">
            <div className="flex items-center gap-3 border-b border-fg/10 px-4 py-3 pr-12">
              <div className="min-w-0 flex-1">
                <DialogTitle className="truncate">{expandedChat.profileName || expandedChat.title}</DialogTitle>
                <p className="truncate text-xs text-fg/55" title={expandedChat.cwd}>{expandedChat.cwd}</p>
              </div>
              <AgentPicker chat={expandedChat} profiles={profiles} tr={tr} side="bottom"
                onChange={(profileId) => chooseProfile(expandedChat, profileId)} />
            </div>
            {body(expandedChat, true)}
          </DialogContent>
        )}
      </Dialog>
    </>
  );
}
