import { agentLabel as label } from '../../../src/types/agents.js';
import { useCallback, useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react';
import { ArrowUp, ChevronRight, GitBranch, Plug, Settings2, Square } from 'lucide-react';
import {
  PARALLEL_AGENTS, agyModelEffort, isParallelModel, isParallelEffort, readParallelPrompt, splitParallelReply, type ParallelAgent, type ParallelAgentInstance,
  type LocalParallelActivity, type ParallelAgentModels, type ParallelAgentEfforts, type ParallelEffort, type ParallelReview, type ParallelRun, type ParallelSnapshot, type ParallelSubmit,
} from '../../../src/types/parallelSession.js';
import { activityTraceSteps, ToolTrace } from '../zeron/ToolCall.js';
import { AgentLogo } from './AgentLogo.js';
import { toChatAttachments, ChatImageGrid, ChatAttachmentPicker, ChatAttachmentStatus, DraftAttachments, useChatAttachments } from './ChatImages.js';
import { ChatInput } from './ChatInput.js';
import { ChatContent, ChatFileScope, ChatText } from './ChatContent.js';
import { useChatPresence } from './ChatPresence.js';
import { useSessionEventFeed, type CollabEvent, type CollabRole } from './micro/TeamStage.js';
import { groupModelFamilies, type RawModel } from '../utils/modelFamilies.js';

type Snapshot = ParallelSnapshot & { connected: boolean; localModels: ParallelAgentModels };
type ConnectionSnapshot = Pick<Snapshot, 'repository' | 'agents' | 'connected' | 'localModels'>;
type Mention = { start: number; end: number; query: string };
const field = 'min-w-0 rounded-md border border-line bg-base-elevated px-2.5 py-1.5 text-[12px] text-zinc-200';
const button = 'rounded-md border border-line px-2.5 py-1.5 text-[12px] text-zinc-200 hover:bg-fg/[0.06] disabled:opacity-50';
const mentionName = (agent: ParallelAgentInstance) => `${agent.agent}:${agent.login}`;

function RunPrompt({ run }: { run: ParallelRun }) {
  const text = run.displayPrompt ?? `@${mentionName(run.agent)} ${run.prompt}`;
  return <ChatText text={text} />;
}

const agentName = (agent: ParallelAgentInstance) => label(agent.agent) + ' · ' + agent.login;
function PeerMessage({ run, parent, isTr }: {
  run: ParallelRun; parent?: ParallelRun; isTr: boolean;
}) {
  const sender = run.delegatedFrom ?? parent?.agent;
  const kind = run.handoffKind === 'task' ? (isTr ? 'Görev devri' : 'Task handoff')
    : run.handoffKind === 'reply' ? (isTr ? 'Yanıt' : 'Reply') : (isTr ? 'Ajan iletisi' : 'Agent message');
  return (
    <div className={run.handoffKind === 'task' ? 'rounded-lg border border-line bg-base-elevated px-3 py-2' : 'border-s border-line ps-2.5'}>
      <div className="text-[11px] font-medium text-zinc-400">
        {kind} · {sender ? agentName(sender) : (isTr ? 'Ajan' : 'Agent')} → {agentName(run.agent)}
      </div>
      <p data-chat-anchor={`run-${run.id}-prompt`} className="whitespace-pre-wrap break-words text-[13px] text-zinc-200">
        <ChatText text={run.prompt} />
      </p>
      <ChatImageGrid images={run.images} alt={isTr ? 'Referans görseli' : 'Reference image'} />
    </div>
  );
}

function RunText({ run, isTr, anchor }: {
  run: ParallelRun; isTr: boolean; anchor?: string;
}) {
  const { text, detail } = splitParallelReply(run.output);
  const details = run.deliveryDetails?.join('\n') || detail;
  return <>
    {text && <div data-chat-anchor={anchor} className="px-1"><ChatText text={text} markdown /></div>}
    {details && run.status !== 'running' && (
      <details className="px-1 text-[11px] text-zinc-400">
        <summary className="w-fit cursor-pointer">{isTr ? 'İleti ayrıntıları' : 'Delivery details'}</summary>
        <pre className="mt-1 max-h-48 overflow-auto whitespace-pre-wrap break-words rounded-md bg-base-app p-2">{details}</pre>
      </details>
    )}
  </>;
}

function RunActivity({ run, isTr, sessionId, panelId }: {
  run: ParallelRun; isTr: boolean; sessionId: string; panelId: string;
}) {
  const [details, setDetails] = useState<LocalParallelActivity[]>([]);
  useEffect(() => {
    let active = true;
    void window.warpApi.getParallelLocalActivity?.(sessionId, run.id).then((steps: LocalParallelActivity[]) => {
      if (active) setDetails(steps);
    }).catch(() => {});
    return () => { active = false; };
  }, [sessionId, run.id, run.activity]);
  const activity = run.activity ?? [];
  const reasoning = !activity.some((step) => step.id === 'vulgr-reasoning') && /<think>/i.test(run.output);
  const running = run.status === 'running';
  return (
      <ul id={panelId} className="ms-5 max-h-64 space-y-2 overflow-y-auto border-s border-line ps-3 pe-1 text-[11px] text-zinc-400">
        {run.agent.model && <li>Model · {run.agent.model}</li>}
        {reasoning && <li>{isTr ? 'Akıl yürütme etkinliği bildirildi.' : 'Reasoning activity reported.'}</li>}
        {!activity.length && !reasoning && <li>{running
          ? (isTr ? 'CLI etkinliği bekleniyor…' : 'Waiting for CLI activity…')
          : (isTr ? 'Araç çağrısı bildirilmedi.' : 'No tool calls reported.')}</li>}
        {!!activity.length && <li><ToolTrace isTr={isTr} active={running}
          steps={activityTraceSteps(activity.map((step) => {
            const detail = details.find((item) => item.id === step.id);
            return {
              ...step,
              tool: isTr && step.id === 'vulgr-reasoning' ? 'Akıl yürütme' : step.tool,
              input: detail?.input,
              output: detail?.output ?? (step.status === 'running' && !running
                ? (isTr ? 'Sonuç bildirilmedi' : 'No result reported')
                : step.outputChars ? step.outputChars + (isTr ? ' karakter çıktı' : ' output characters') : undefined),
            };
          }), running)} /></li>}

      </ul>
  );
}


export function ParallelSessionChat({ sessionId, role, login, participants, cwd, isTr, approvals, teamWork, children }: {
  sessionId: string | null;
  role: CollabRole | null;
  login: string | null;
  participants: Array<{ userId: number; login: string }>;
  cwd: string;
  isTr: boolean;
  approvals: ReactNode;
  /** Who is in the session, as a button for the message box. */
  teamWork?: ReactNode;
  children: ReactNode;
}) {
  const api = window.warpApi;
  const [snapshot, setSnapshot] = useState<ConnectionSnapshot>();
  const [olderBefore, setOlderBefore] = useState<number>();
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [runs, setRuns] = useState<ParallelRun[]>([]);
  const [openThreads, setOpenThreads] = useState<Set<string>>(() => new Set());
  const { threads, threadByRun, notes } = useMemo(() => {
    const threads = new Map<string, ParallelRun[]>();
    const threadByRun = new Map<string, string>();
    const notes: Array<{ id: string; kind: 'decision' | 'question' | 'task'; text: string }> = [];
    for (const run of [...runs].sort((a, b) => a.seq - b.seq)) {
      const key = (run.delegatedBy && threadByRun.get(run.delegatedBy)) || run.batchId || run.id;
      const thread = threads.get(key);
      if (thread) thread.push(run);
      else threads.set(key, [run]);
      threadByRun.set(run.id, key);
      if (run.handoffKind === 'task' && (run.status === 'queued' || run.status === 'running')) {
        notes.push({ id: run.id, kind: 'task', text: agentName(run.agent) + ' · ' + run.prompt.slice(0, 150) });
      }
      if (run.status !== 'completed') continue;
      const { text } = splitParallelReply(run.output);
      for (const line of text.split('\n')) {
        const note = /^(Decision|Open question|Karar|Açık soru):[ \t]+(.+)$/i.exec(line.trim());
        if (note) notes.push({ id: run.id, kind: /^(decision|karar)$/i.test(note[1]) ? 'decision' : 'question', text: note[2].slice(0, 150) });
      }
    }
    return { threads, threadByRun, notes };
  }, [runs]);
  const [messages, setMessages] = useState<CollabEvent[]>([]);
  const [personalOpen, setPersonalOpen] = useState(false);
  const [openActivities, setOpenActivities] = useState<Set<string>>(() => new Set());
  const [personalWidth, setPersonalWidth] = useState(50);
  const splitRef = useRef<HTMLDivElement>(null);
  const dragOffset = useRef<number | null>(null);
  const personalTranscript = useRef<HTMLDivElement>(null);
  const followPersonal = useRef(true);
  useSessionEventFeed(sessionId, (events) => {
    setMessages((current) => {
      const bySeq = new Map(current.map((event) => [event.seq, event]));
      for (const event of events) if (event.kind === 'message' && event.role === 'user') bySeq.set(event.seq, event);
      return [...bySeq.values()].sort((a, b) => a.seq - b.seq);
    });
  });
  const transcript = useRef<HTMLDivElement>(null);
  const followOutput = useRef(true);
  const cursor = useRef(0);
  const submission = useRef<ParallelSubmit[]>([]);
  const [folder, setFolder] = useState('');
  const [localRepository, setLocalRepository] = useState<{ root: string; remote: string } | null>(null);
  const [remotes, setRemotes] = useState<string[]>([]);
  const [remote, setRemote] = useState('');
  const [installed, setInstalled] = useState<ParallelAgent[]>([]);
  const [enabled, setEnabled] = useState<ParallelAgent[] | null>(null);
  const [catalog, setCatalog] = useState<Partial<Record<ParallelAgent, RawModel[]>>>({});
  const [preferredModels, setPreferredModels] = useState<ParallelAgentModels>({});
  const [preferredEfforts, setPreferredEfforts] = useState<ParallelAgentEfforts>({});
  const [savingModel, setSavingModel] = useState(false);
  const [target, setTarget] = useState('');
  const [text, setText] = useState('');
  const { attachments, setAttachments, addFiles, onPaste, onDragOver, onDrop, attachmentError, preparingAttachments } = useChatAttachments();
  const composer = useRef<HTMLTextAreaElement>(null);
  const mentionListId = useId();
  const quoteId = useId();
  const [mention, setMention] = useState<Mention | null>(null);
  const [mentionIndex, setMentionIndex] = useState(0);
  const [setupOpen, setSetupOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const [offline, setOffline] = useState(false);
  const [review, setReview] = useState<ParallelReview>();
  const [reviewFile, setReviewFile] = useState<{ path: string; text: string }>();
  const [reviewBusy, setReviewBusy] = useState(false);
  const tr = (turkish: string, english: string) => isTr ? turkish : english;
  const repo = snapshot?.repository;
  const lastHighlightPage = useRef<number | undefined>(undefined);
  const { overlays: chatOverlays, ...chatPresence } = useChatPresence(repo ? sessionId : null, transcript, followOutput, isTr, (anchor) => {
    const runId = /^run-(.+)-(?:prompt|reply)$/.exec(anchor)?.[1];
    const thread = runId && threadByRun.get(runId);
    if (thread) {
      setOpenThreads((open) => open.has(thread) ? open : new Set(open).add(thread));
      return;
    }
    if (!anchor.startsWith('run-') || !olderBefore || loadingOlder || lastHighlightPage.current === olderBefore) return;
    lastHighlightPage.current = olderBefore;
    void loadOlder();
  });
  const repoKey = repo?.key;
  const workingFolder = role === 'host' ? cwd : folder || localRepository?.root || '';
  const openFile = useCallback((reference: string) => sessionId
    ? api.openParallelChatFile(sessionId, workingFolder, reference)
    : Promise.reject(new Error('Open the team session first.')), [api, sessionId, workingFolder]);
  const connected = snapshot?.connected ?? false;
  const localModels = snapshot?.localModels ?? {};
  const chosen = enabled === null ? installed : installed.filter((agent) => enabled.includes(agent));
  const preferencesKey = login ? `vulgr.teamCliModels.${login.toLowerCase()}` : null;

  useEffect(() => {
    setPreferredModels({});
    setPreferredEfforts({});
    if (!preferencesKey) return;
    try {
      const saved = JSON.parse(localStorage.getItem(preferencesKey) ?? '{}');
      setPreferredModels(Object.fromEntries(PARALLEL_AGENTS.filter((agent) => isParallelModel(saved?.[agent]))
        .map((agent) => [agent, saved[agent]])));
      const efforts = JSON.parse(localStorage.getItem(`${preferencesKey}.effort`) ?? '{}');
      setPreferredEfforts(Object.fromEntries(PARALLEL_AGENTS.filter((agent) => isParallelEffort(efforts?.[agent]))
        .map((agent) => [agent, efforts[agent]])));
    } catch {}
  }, [preferencesKey]);

  useEffect(() => {
    if (!sessionId || !api?.getParallelSnapshot) return;
    let closed = false;
    let failures = 0;
    let nextDelay = 750;
    let timer: ReturnType<typeof setTimeout>;
    const pull = async () => {
      try {
        const after = cursor.current;
        const next: Snapshot = await api.getParallelSnapshot(sessionId, after);
        if (closed) return;
        cursor.current = next.seq;
        const state = { repository: next.repository, agents: next.agents, connected: next.connected, localModels: next.localModels };
        setSnapshot((previous) => JSON.stringify(previous) === JSON.stringify(state) ? previous : state);
        if (!after) setOlderBefore(next.olderBefore);
        failures = 0;
        nextDelay = next.runs.length ? 750 : 2_500;
        if (!next.connected) {
          setReview(undefined);
          setReviewFile(undefined);
        }
        setOffline(false);
        if (next.runs.length) setRuns((previous) => {
          const byId = new Map(previous.map((run) => [run.id, run]));
          // Older servers omit the timestamp. Keep the first observed time when output updates.
          const receivedAt = Date.now();
          for (const run of next.runs) byId.set(run.id, { ...run, createdAt: run.createdAt ?? byId.get(run.id)?.createdAt ?? receivedAt });
          return [...byId.values()].sort((a, b) => a.seq - b.seq);
        });
      } catch {
        if (!closed) setOffline(true);
        failures++;
        nextDelay = Math.min(30_000, 1_000 * 2 ** Math.min(failures, 5));
      } finally {
        if (!closed) timer = setTimeout(pull, document.hidden ? Math.max(nextDelay, 10_000) : nextDelay);
      }
    };
    void pull();
    return () => {
      closed = true;
      clearTimeout(timer);
    };
  }, [api, sessionId]);

  useEffect(() => {
    const el = transcript.current;
    if (el && followOutput.current) el.scrollTop = el.scrollHeight;
  }, [runs, messages]);

  useEffect(() => {
    const el = personalTranscript.current;
    if (el && followPersonal.current) el.scrollTop = el.scrollHeight;
  }, [personalOpen, runs, messages]);

  useEffect(() => {
    if (!sessionId || !repoKey || role !== 'editor') return;
    let stale = false;
    void api.findParallelLocalRepository(sessionId, cwd).then((match: { root: string; remote: string } | null) => {
      if (!stale) setLocalRepository(match);
    }).catch(() => {});
    return () => { stale = true; };
  }, [api, sessionId, repoKey, role, cwd]);

  useEffect(() => {
    if (!setupOpen) return;
    let stale = false;
    void api.getAgentModels?.().then((models: Partial<Record<ParallelAgent, RawModel[]>>) => {
      if (!stale) setCatalog(models);
    }).catch(() => {});
    return () => { stale = true; };
  }, [api, setupOpen]);

  useEffect(() => {
    if (!setupOpen || connected) return;
    let stale = false;
    const suggested = folder ? '' : localRepository?.remote ?? '';
    const remotesRequest = workingFolder ? api.getParallelRemotes(workingFolder) : Promise.resolve([]);
    void remotesRequest.then((choices: string[]) => {
      if (stale) return;
      setRemotes(choices);
      setRemote((value) => choices.includes(suggested) ? suggested : choices.includes(value) ? value : choices.includes('gitlab') ? 'gitlab' : choices[0] ?? '');
    }).catch(() => {
      if (!stale) {
        setRemotes([]);
        setRemote('');
      }
    });
    void api.getAgentStatus().then((status: Array<{ id: string; installed: boolean }>) => {
      if (stale) return;
      const available = PARALLEL_AGENTS.filter((agent) => status.some((entry) => entry.id === agent && entry.installed));
      setInstalled(available);
    }).catch(() => {});
    return () => { stale = true; };
  }, [api, setupOpen, connected, folder, workingFolder, localRepository?.remote]);

  const agents = snapshot?.agents ?? [];
  const { targets: mentioned, prompt } = readParallelPrompt(text);
  const selected = new Map<string, ParallelAgentInstance>();
  let mentionError = '';
  for (const address of mentioned) {
    const matching = agents.filter((agent) => agent.agent === address.agent && (!address.login || agent.login.toLowerCase() === address.login));
    const chosen = matching.find((agent) => agent.id === target) ?? (matching.length === 1 ? matching[0] : undefined);
    const tag = `@${address.agent}${address.login ? `:${address.login}` : ''}`;
    if (!chosen) {
      mentionError = matching.length ? tr(`${tag} için kullanıcı adı seç.`, `Choose the owner for ${tag}.`)
        : tr(`${tag} oturuma bağlı değil.`, `${tag} is not connected to the session.`);
      break;
    }
    selected.set(chosen.id, chosen);
  }
  if (selected.size > 10) mentionError = tr('En fazla 10 ajan seç.', 'Choose up to 10 agents.');
  const mentionOptions = mention ? agents.filter((agent) => mentionName(agent).toLowerCase().includes(mention.query) ||
    label(agent.agent).toLowerCase().includes(mention.query)) : [];
  const activeMention = mentionOptions.length ? Math.min(mentionIndex, mentionOptions.length - 1) : 0;

  function updateMention(element: HTMLTextAreaElement) {
    const caret = element.selectionStart;
    const value = element.value;
    const match = /(?:^|\s)@([a-zA-Z0-9:-]*)$/.exec(value.slice(0, caret));
    const start = match ? caret - match[1].length - 1 : -1;
    if (!match || element.selectionEnd !== caret) {
      setMention(null);
      return;
    }
    const query = match[1].toLowerCase();
    if (mention?.query !== query || mention.start !== start) setMentionIndex(0);
    const suffix = /^[a-zA-Z0-9:-]*/.exec(value.slice(caret))?.[0] ?? '';
    setMention({ query, start, end: caret + suffix.length });
  }

  function insertMention(agent: ParallelAgentInstance) {
    if (!mention) return;
    const replacement = `@${mentionName(agent)} `;
    const caret = mention.start + replacement.length;
    setText(`${text.slice(0, mention.start)}${replacement}${text.slice(mention.end).replace(/^ /, '')}`);
    setTarget(agent.id);
    setMention(null);
    requestAnimationFrame(() => {
      composer.current?.focus();
      composer.current?.setSelectionRange(caret, caret);
    });
  }

  async function changeModel(agent: ParallelAgent, model: string, effort = preferredEfforts[agent] ?? 'default') {
    if (!sessionId || savingModel) return;
    setSavingModel(true);
    setError('');
    try {
      if (connected) {
        const updated: ParallelAgentModels = await api.setParallelAgentModel(sessionId, agent, model, effort);
        setSnapshot((previous) => previous && { ...previous, localModels: updated });
      }
      const next = { ...preferredModels, [agent]: model };
      const nextEfforts = { ...preferredEfforts, [agent]: effort };
      setPreferredModels(next);
      setPreferredEfforts(nextEfforts);
      try {
        if (preferencesKey) {
          localStorage.setItem(preferencesKey, JSON.stringify(next));
          localStorage.setItem(`${preferencesKey}.effort`, JSON.stringify(nextEfforts));
        }
      } catch {}
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSavingModel(false);
    }
  }

  async function loadOlder() {
    if (!sessionId || !olderBefore || loadingOlder) return;
    setLoadingOlder(true);
    try {
      const older: Snapshot = await api.getParallelSnapshot(sessionId, 0, olderBefore);
      setRuns((current) => {
        const ids = new Set(current.map((run) => run.id));
        const oldestRunTime = current[0]?.createdAt ?? Date.now();
        return [...current, ...older.runs.filter((run) => !ids.has(run.id))
          .map((run) => ({ ...run, createdAt: run.createdAt ?? oldestRunTime }))].sort((a, b) => a.seq - b.seq);
      });
      setOlderBefore(older.olderBefore);
    } catch (error) {
      setError(error instanceof Error ? error.message : String(error));
    } finally {
      setLoadingOlder(false);
    }
  }

  async function setup() {
    if (!sessionId || busy || !remote || !workingFolder) return;
    setBusy(true);
    setError('');
    try {
      if (!repo) await api.configureParallelSession(sessionId, workingFolder, remote);
      if (chosen.length) await api.connectParallelRunner(sessionId, workingFolder, remote, chosen, preferredModels, preferredEfforts);
      setSetupOpen(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  async function send() {
    if (!sessionId || (!prompt && !attachments.length) || mentionError || sending || offline || preparingAttachments) return;
    const submittedText = text.trim();
    const images = attachments.length ? toChatAttachments(attachments) : undefined;
    const taskPrompt = prompt || (selected.size ? tr('Ekli dosyaları incele.', 'Inspect the attached files.') : '');
    const displayPrompt = selected.size ? submittedText : undefined;
    const targets = selected.size ? [...selected.keys()] : [''];
    const previous = submission.current;
    const requests = targets.map((id) => previous.find((request) => request.target === id && request.prompt === taskPrompt && request.displayPrompt === displayPrompt
      && (request.images?.length ?? 0) === (images?.length ?? 0) && (request.images ?? []).every((image, index) => image.data === images?.[index]?.data && image.name === images?.[index]?.name && image.mediaType === images?.[index]?.mediaType))
      ?? { prompt: taskPrompt, displayPrompt, images, target: id, clientId: crypto.randomUUID(), after: cursor.current });
    submission.current = requests;
    setSending(true);
    setError('');
    try {
      if (selected.size > 1) {
        await api.submitParallelRun(sessionId, { prompt: taskPrompt, displayPrompt, images, after: requests[0].after,
          targets: requests.map(({ clientId, target: id }) => ({ clientId, target: id })) });
      } else if (selected.size) await api.submitParallelRun(sessionId, requests[0]);
      else await api.postSessionEvent(sessionId, { kind: 'message', role: 'user', clientId: requests[0].clientId, text: prompt, images });
      setText((value) => value.trim() === submittedText ? '' : value);
      setAttachments((current) => current === attachments ? [] : current);
      submission.current = [];
      setTarget('');
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSending(false);
    }
  }

  async function reviewAction(action: () => Promise<ParallelReview | undefined>) {
    if (reviewBusy) return;
    setReviewBusy(true);
    setError('');
    try {
      const updated = await action();
      setReview(updated);
      setReviewFile((file) => file && updated?.files.includes(file.path) ? file : undefined);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setReviewBusy(false);
    }
  }

  const statusLabels = {
    queued: tr('Sırada', 'Queued'),
    running: tr('Çalışıyor', 'Running'),
    completed: tr('Tamamlandı', 'Completed'),
    failed: tr('Başarısız', 'Failed'),
    cancelled: tr('İptal edildi', 'Cancelled'),
  };

  const localSettings = setupOpen && (<div className="space-y-2">
    {!connected && (
      <div className="mt-2.5 flex flex-wrap items-center gap-2">
        {role === 'editor' && (
          <button type="button" className={button} onClick={() => void api.pickParallelRepoFolder(sessionId).then((path: string | null) => path && setFolder(path)).catch((err: Error) => setError(err.message))}>
            {tr('Repo klasörü seç', 'Choose repo folder')}
          </button>
        )}
        {workingFolder && <span title={workingFolder} className="max-w-48 truncate text-[11px] text-zinc-400">{workingFolder}</span>}
        <select className={field} aria-label={tr('Git uzak deposu', 'Git remote')} value={remote} onChange={(event) => setRemote(event.target.value)}>
          {!remotes.length && <option value="">{tr('Uzak depo yok', 'No Git remotes')}</option>}
          {remotes.map((item) => <option key={item}>{item}</option>)}
        </select>
        <button type="button" className={button} disabled={busy || savingModel || !workingFolder || !remote || (!!repo && !chosen.length)} onClick={() => void setup()}>
          {repo ? tr('Bağlan', 'Connect') : tr('HEAD’i oturum dalına gönder', 'Publish HEAD to session branch')}
        </button>
      </div>
    )}
    {setupOpen && (
      <div className="mt-2.5 space-y-2">
        {!connected && <div className="flex flex-wrap gap-1.5" role="group" aria-label={tr('Yerel ajanlar', 'Local agents')}>
          {installed.map((agent) => (
            <button key={agent} type="button" aria-pressed={chosen.includes(agent)} disabled={busy}
              onClick={() => setEnabled(chosen.includes(agent) ? chosen.filter((item) => item !== agent) : [...chosen, agent])}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-[12px] ${chosen.includes(agent) ? 'border-fg/25 bg-fg/[0.10] text-zinc-100' : 'border-line text-zinc-400 hover:bg-fg/[0.05]'}`}>
              <AgentLogo id={agent} name={label(agent)} size={18} />{label(agent)}
            </button>
          ))}
        </div>}
        {(connected ? PARALLEL_AGENTS.filter((agent) => Object.hasOwn(localModels, agent)) : chosen).map((agent) => {
          const value = (connected ? localModels[agent] : preferredModels[agent]) ?? 'default';
          const modelEffort = agent === 'agy' ? agyModelEffort(value) : undefined;
          const raw = catalog[agent] ?? [];
          const models = [...new Map((agent === 'codex' ? groupModelFamilies(raw) : raw)
            .filter((model) => model.id !== 'default' && isParallelModel(model.id)).map((model) => [model.id, model.label])).entries()];
          return (
            <div key={agent} className="flex flex-wrap items-center gap-2 text-[12px] text-zinc-300">
              <span className="flex w-28 items-center gap-1.5"><AgentLogo id={agent} name={label(agent)} size={16} />{label(agent)}</span>
              <select className={field} aria-label={`${label(agent)} ${tr('modeli', 'model')}`} value={value}
                disabled={savingModel || busy || (!connected && !chosen.includes(agent))}
                onChange={(event) => void changeModel(agent, event.target.value)}>
                <option value="default">{tr('CLI varsayılanı', 'CLI default')}</option>
                {value !== 'default' && !models.some(([id]) => id === value) && <option value={value}>{value}</option>}
                {models.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
              </select>
              {modelEffort ? (
                <span className="text-zinc-400">{tr('Model effort seviyesi', 'Effort set by model')} · {modelEffort}</span>
              ) : <select className={field} aria-label={`${label(agent)} effort`} value={preferredEfforts[agent] ?? 'default'} disabled={savingModel || busy}
                onChange={(event) => void changeModel(agent, value, event.target.value as ParallelEffort)}>
                <option value="default">{tr('Varsayılan effort', 'Default effort')}</option>
                <option value="low">{tr('Düşük', 'Low')}</option><option value="medium">{tr('Orta', 'Medium')}</option><option value="high">{tr('Yüksek', 'High')}</option>
                {agent !== 'agy' && <option value="xhigh">{tr('Çok yüksek', 'Extra high')}</option>}
                {agent === 'claude' && <option value="max">{tr('En yüksek', 'Max')}</option>}
              </select>}
            </div>
          );
        })}
      </div>
    )}
  </div>);

  if (!sessionId) return children;

  const myLogin = login?.toLowerCase();
  const runsById = new Map(runs.map((run) => [run.id, run]));
  const me = participants.find((person) => person.login.toLowerCase() === myLogin)?.userId;
  const author = (id: number) => participants.find((person) => person.userId === id)?.login ?? `#${id}`;
  const entries = [
    ...messages.map((message) => ({ time: message.createdAt ?? 0, kind: 'message' as const, message })),
    ...runs.map((run) => ({ time: run.createdAt ?? 0, kind: 'run' as const, run })),
  ].sort((a, b) => a.time - b.time);
  const sharedEntries = entries.flatMap<(typeof entries)[number]>((entry) => {
    if (entry.kind === 'message') return [entry];
    const key = threadByRun.get(entry.run.id)!;
    const thread = threads.get(key)!;
    if (thread[0].id !== entry.run.id) return [];
    return (openThreads.has(key) ? thread : thread.slice(0, 1)).map((run) => ({
      kind: 'run' as const, run, time: run.createdAt ?? 0,
    }));
  });
  const jumpToRun = (id: string, kind: 'prompt' | 'reply') => {
    const thread = threadByRun.get(id);
    if (thread) setOpenThreads((open) => new Set(open).add(thread));
    requestAnimationFrame(() => {
      transcript.current?.querySelector(`[data-chat-anchor="run-${CSS.escape(id)}-${kind}"]`)?.scrollIntoView({ block: 'center' });
    });
  };
  const activityToggle = (run: ParallelRun, panelId: string) => {
    const open = openActivities.has(panelId);
    return (
      <button type="button" className="inline-flex shrink-0 items-center gap-0.5 rounded px-0.5 hover:bg-fg/[0.07]"
        title={tr('Model ve araç çağrıları', 'Model and tool calls')} aria-label={tr('Model ve araç çağrıları', 'Model and tool calls')}
        aria-expanded={open} aria-controls={open ? panelId : undefined} onClick={() => setOpenActivities((current) => {
          const next = new Set(current);
          if (next.has(panelId)) next.delete(panelId);
          else next.add(panelId);
          return next;
        })}>
        <ChevronRight size={14} className={`transition-transform ${open ? 'rotate-90' : ''}`} />
        {!!run.activity?.length && <span className="tabular-nums">{run.activity.length}</span>}
      </button>
    );
  };
  const bubbleSide = (mine: boolean) => mine
    ? 'ms-auto rounded-br-sm bg-fg/[0.08]' : 'me-auto rounded-bl-sm bg-base-elevated';

  return (
    <>
      {(role === 'host' || (repo && role === 'editor')) && (
        <div className="shrink-0 border-b border-line px-4 py-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="flex items-center gap-2 text-[12px] text-zinc-400">
              <GitBranch size={14} />
              {repo ? <><span className="font-mono">{repo.branch}</span><span className="font-mono text-zinc-500">{repo.sha.slice(0, 7)}</span></>
                : tr('Ortak Git dalı', 'Shared Git branch')}
            </span>
            <div className="flex items-center gap-2">
              {repo && <button type="button" className={button} aria-expanded={personalOpen} onClick={() => setPersonalOpen((open) => !open)}>
                {tr('Benim konuşmam', 'My conversation')}
              </button>}
              {connected && (
                <>
                  <button type="button" className={button} onClick={() => void api.disconnectParallelRunner(sessionId).catch((err: Error) => setError(err.message))}>
                    {tr('Ajanların bağlantısını kes', 'Disconnect agents')}
                  </button>
                </>
              )}
              {snapshot && !snapshot.connected && !repo && (
                <button type="button" className={button} aria-expanded={setupOpen} onClick={() => setSetupOpen((open) => !open)}>
                  <span className="flex items-center gap-1.5"><Plug size={13} />{repo ? tr('Ajan bağla', 'Connect agents') : tr('Git projesi bağla', 'Link Git project')}</span>
                </button>
              )}
            </div>
          </div>
          {!repo && localSettings}
        </div>
      )}
      {error && <div role="alert" className="px-4 py-2 text-[12px] text-destructive">{error}</div>}
      {!repo ? children : (
        <ChatFileScope isTr={isTr} openFile={openFile}>
        <div ref={splitRef} className="flex min-h-0 flex-1" onPaste={role !== 'viewer' ? onPaste : undefined}
          onDragOver={role !== 'viewer' ? onDragOver : undefined} onDrop={role !== 'viewer' ? onDrop : undefined}>
          <div className="flex min-w-0 flex-1 flex-col">
          {chatOverlays}
          <div ref={transcript} {...chatPresence} onScroll={(event) => {
            const el = event.currentTarget;
            followOutput.current = el.scrollHeight - el.scrollTop - el.clientHeight < 48;
          }} className="min-h-0 flex-1 overflow-y-auto select-text">
            <div className="mx-auto max-w-[760px] space-y-6 px-5 py-5">
              {!!notes.length && (
                <details className="rounded-lg border border-line bg-base-elevated px-3 py-2 text-xs text-zinc-300">
                  <summary className="cursor-pointer font-medium">{tr('Kararlar, sorular ve görevler', 'Decisions, questions and tasks')}</summary>
                  <ul className="mt-2 space-y-1.5">
                    {notes.slice(-12).map((note, index) => (
                      <li key={note.id + ':' + index}>
                        <button type="button" onClick={() => jumpToRun(note.id, note.kind === 'task' ? 'prompt' : 'reply')}
                          className="text-start hover:underline">
                          <span className="text-zinc-400">{note.kind === 'decision' ? tr('Karar', 'Decision')
                            : note.kind === 'question' ? tr('Açık soru', 'Open question') : tr('Aktif görev', 'Active task')}</span>
                          {' · '}{note.text}
                        </button>
                      </li>
                    ))}
                  </ul>
                </details>
              )}
              {olderBefore && <button type="button" className={button} disabled={loadingOlder} onClick={() => void loadOlder()}>
                {tr('Önceki işleri yükle', 'Load older runs')}
              </button>}
              {!runs.length && !messages.length && <p className="text-[13px] text-zinc-400">{tr('Ekibe yaz veya @ ile bir ajan çağır.', 'Write to the team or mention an agent with @.')}</p>}
              {sharedEntries.map((entry) => {
                if (entry.kind === 'message') return (
                <div key={entry.message.seq} className={`w-fit max-w-[85%] rounded-xl border border-line px-3.5 py-2.5 ${bubbleSide(entry.message.authorUserId === me)}`}>
                  <div className="mb-1 text-[11px] text-zinc-400">{author(entry.message.authorUserId)}</div>
                  <p data-chat-anchor={`event-${entry.message.seq}`} className="whitespace-pre-wrap break-words text-[13px] text-zinc-100"><ChatText text={entry.message.text ?? ''} /></p>
                  <ChatImageGrid images={entry.message.images} alt={tr('Ekli görsel', 'Attached image')} />
                </div>
                );
                const { run } = entry;
                const promptId = `${quoteId}-shared-${run.id}`;
                const threadKey = threadByRun.get(run.id)!;
                const thread = threads.get(threadKey)!;
                const primary = thread[0].id === run.id;
                const replies = primary ? thread.slice(1) : [];
                const replyAgents = [...new Set(replies.map((reply) => label(reply.agent.agent)))];
                const pending = replies.filter((reply) => reply.status === 'queued' || reply.status === 'running').length;
                const attention = replies.filter((reply) => reply.status === 'failed' || reply.merge?.status === 'conflict' || reply.merge?.status === 'failed').length;
                return (
                <section key={run.id} className={primary ? 'space-y-2.5' : 'ms-4 space-y-2 border-s border-line ps-3'}>
                  {run.delegatedBy ? <PeerMessage run={run} parent={runsById.get(run.delegatedBy)} isTr={isTr} /> : primary && (
                  <div className={`w-fit max-w-[85%] rounded-xl border border-line px-3.5 py-2.5 ${bubbleSide(run.login.toLowerCase() === myLogin)}`}>
                    <div className="mb-1 text-[11px] text-zinc-400">{run.login}</div>
                    <p data-chat-anchor={`run-${run.id}-prompt`} className="whitespace-pre-wrap break-words text-[13px] text-zinc-100"><RunPrompt run={run} /></p>
                    <ChatImageGrid images={run.images} alt={tr('Referans görseli', 'Reference image')} />
                  </div>
                  )}
                  <div className="flex items-center gap-2 px-1 text-[12px] text-zinc-400">
                    <AgentLogo id={run.agent.agent} name={label(run.agent.agent)} size={16} />
                    <span>{agentName(run.agent)}</span>
                    {activityToggle(run, `${promptId}-activity`)}
                    {run.status !== 'completed' && <span className="ml-auto">{(run.status === 'running' || run.status === 'queued') && !agents.some((agent) => agent.id === run.agent.id)
                      ? tr('Agent bağlantısı bekleniyor', 'Waiting for agent connection')
                      : run.status === 'running' && run.idle
                      ? tr('CLI yanıtı bekleniyor', 'Waiting for CLI output')
                      : statusLabels[run.status]}</span>}
                    {run.status === 'failed' && agents.some((agent) => agent.id === run.agent.id) &&
                      (role === 'host' || (role === 'editor' && login === run.login)) && (
                        <button type="button" className={button}
                          onClick={() => void api.resumeParallelRun(sessionId, run.id).catch((err: Error) => setError(err.message))}>
                          {tr('Devam et', 'Resume')}
                        </button>
                      )}
                    {(run.status === 'running' || run.status === 'queued') && (role === 'host' || (role === 'editor' && login === run.login)) && (
                      <button type="button" className={button} aria-label={tr('Bu işi durdur', 'Stop this run')} onClick={() => void api.cancelParallelRun(sessionId, run.id).catch((err: Error) => setError(err.message))}>
                        <Square size={12} />
                      </button>
                    )}
                  </div>
                  {openActivities.has(`${promptId}-activity`) && <RunActivity run={run} isTr={isTr} sessionId={sessionId} panelId={`${promptId}-activity`} />}
                  <RunText run={run} isTr={isTr} anchor={`run-${run.id}-reply`} />
                  <ChatImageGrid images={run.replyImages} alt={tr('Ajan görseli', 'Agent image')} />
                  {run.error && <p className="px-1 text-[12px] text-destructive">{run.error}</p>}
                  {run.result && (
                    <div className="px-1 text-[11px] text-zinc-400">
                      {tr('Sonuç commit’i', 'Result commit')} <code>{run.result.sha.slice(0, 7)}</code>
                      <span className="ml-2">{run.merge?.status === 'merged'
                        ? tr('Ortak dala alındı', 'Merged into session branch')
                        : !run.merge ? tr('Birleştirme bekliyor', 'Awaiting merge') : ''}</span>
                    </div>
                  )}
                  {run.merge?.status === 'failed' && (
                    <div className="flex flex-wrap items-center gap-2 rounded-lg border border-line bg-base-elevated px-3 py-2 text-[12px] text-zinc-300">
                      <span>{run.merge.error}</span>
                      {role === 'host' && <button type="button" className={button}
                        onClick={() => void api.retryParallelMerge(sessionId, run.id).catch((err: Error) => setError(err.message))}>
                        {tr('Tekrar birleştir', 'Retry merge')}
                      </button>}
                    </div>
                  )}
                  {run.merge?.status === 'conflict' && (
                    <div className="space-y-2 rounded-lg border border-line bg-base-elevated px-3 py-2.5 text-[12px] text-zinc-300">
                      <div className="font-medium text-zinc-100">{tr('İnceleme gerekli', 'Review required')}</div>
                      <div className="break-words font-mono text-[11px] text-zinc-400">{run.merge.files.join(' · ')}</div>
                      {role === 'host' && snapshot?.connected && review?.runId !== run.id && (
                        <div className="flex flex-wrap gap-2">
                          <button type="button" className={button} disabled={reviewBusy}
                            onClick={() => void reviewAction(() => api.openParallelReview(sessionId, run.id))}>
                            {tr('Elle incele', 'Manual Review')}
                          </button>
                          <button type="button" className={button} disabled={reviewBusy}
                            onClick={() => void reviewAction(async () => {
                              const opened: ParallelReview = await api.openParallelReview(sessionId, run.id);
                              setReview(opened);
                              return api.runParallelAgentReview(sessionId, run.id);
                            })}>
                            {tr('Agent ile incele', 'Agent Review')}
                          </button>
                        </div>
                      )}
                      {review?.runId === run.id && snapshot?.connected && (
                        <>
                          {review.files.map((file) => (
                            <div key={file} className="flex flex-wrap items-center justify-between gap-2">
                              <code className="break-all">{file}</code>
                              <div className="flex flex-wrap gap-1.5">
                                <button type="button" className={button} disabled={reviewBusy}
                                  onClick={() => void reviewAction(async () => {
                                    const text: string = await api.readParallelReviewFile(sessionId, run.id, file);
                                    setReviewFile({ path: file, text });
                                    return review;
                                  })}>
                                  {tr('Düzenle', 'Edit')}
                                </button>
                                <button type="button" className={button} disabled={reviewBusy}
                                  onClick={() => void reviewAction(() => api.chooseParallelReviewSide(sessionId, run.id, file, 'ours'))}>
                                  {tr('Ortak dal sürümü', 'Use session version')}
                                </button>
                                <button type="button" className={button} disabled={reviewBusy}
                                  onClick={() => void reviewAction(() => api.chooseParallelReviewSide(sessionId, run.id, file, 'theirs'))}>
                                  {tr('Agent sürümü', 'Use result version')}
                                </button>
                              </div>
                            </div>
                          ))}
                          {reviewFile && (
                            <div className="space-y-2">
                              <label className="block break-all font-mono" htmlFor="team-conflict-edit">{reviewFile.path}</label>
                              <textarea id="team-conflict-edit" value={reviewFile.text} maxLength={100_000} rows={9}
                                className="w-full rounded-md border border-line bg-base-app p-2 font-mono text-[12px]"
                                onChange={(event) => setReviewFile({ ...reviewFile, text: event.target.value })} />
                              <button type="button" className={button} disabled={reviewBusy}
                                onClick={() => void reviewAction(() => api.writeParallelReviewFile(sessionId, run.id, reviewFile.path, reviewFile.text))}>
                                {tr('Çözümü kaydet', 'Save resolution')}
                              </button>
                            </div>
                          )}
                          <pre className="max-h-64 overflow-auto rounded-md border border-line bg-base-app p-2 text-[11px]">{review.diff}</pre>
                          <div className="flex flex-wrap gap-2">
                            <button type="button" className={button} disabled={reviewBusy || !!review.files.length}
                              onClick={() => void reviewAction(async () => { await api.finishParallelReview(sessionId, run.id); return undefined; })}>
                              {tr('Çözümü yayımla', 'Publish resolution')}
                            </button>
                            <button type="button" className={button} disabled={reviewBusy || !review.files.length}
                              onClick={() => void reviewAction(() => api.runParallelAgentReview(sessionId, run.id))}>
                              {tr('Agent ile incele', 'Agent Review')}
                            </button>
                            <button type="button" className={button} disabled={reviewBusy}
                              onClick={() => void reviewAction(async () => { await api.closeParallelReview(sessionId, run.id); return undefined; })}>
                              {tr('İncelemeyi kapat', 'Close review')}
                            </button>
                          </div>
                        </>
                      )}
                    </div>
                  )}
                  {!!replies.length && (
                    <button type="button" aria-expanded={openThreads.has(threadKey)}
                      className="flex flex-wrap items-center gap-1.5 rounded-md border border-line px-2.5 py-1.5 text-xs text-zinc-300 hover:bg-fg/[0.06]"
                      onClick={() => setOpenThreads((current) => {
                        const next = new Set(current);
                        if (next.has(threadKey)) next.delete(threadKey);
                        else next.add(threadKey);
                        return next;
                      })}>
                      <ChevronRight size={14} className={openThreads.has(threadKey) ? 'rotate-90' : ''} />
                      {tr(`${replies.length} yanıt · ${replyAgents.join(', ')}`,
                        `${replies.length} ${replies.length === 1 ? 'reply' : 'replies'} · ${replyAgents.join(', ')}`)}
                      {!!pending && <span className="text-zinc-400">· {tr(`${pending} sürüyor`, `${pending} in progress`)}</span>}
                      {!!attention && <span className="text-red-300">· {tr(`${attention} inceleme gerekli`, `${attention} need attention`)}</span>}
                    </button>
                  )}
                </section>
                );
              })}
            </div>
          </div>
          <div className="px-5 pb-5 pt-1">
            <div className="mx-auto max-w-[760px]">
              {approvals}
              {offline && <div className="mb-2 text-[12px] text-zinc-400">{tr('Bağlantı yeniden kuruluyor…', 'Reconnecting…')}</div>}
              {role === 'viewer' ? <div data-team-anchor className="flex items-center justify-center gap-2 py-2 text-[12px] text-zinc-400">{teamWork}{tr('Salt okunur oturum', 'Read-only session')}</div> : (
                <form className="chat-composer relative rounded-2xl border border-[var(--composer-border)] bg-[var(--composer-bg)] p-2.5 focus-within:border-[var(--composer-focus-border)]"
                  onSubmit={(event) => { event.preventDefault(); void send(); }}>
                  {setupOpen && <div className="mb-2 rounded-lg border border-line px-3 pb-3">{localSettings}</div>}
                  {mentionOptions.length > 0 && (
                    <ul id={mentionListId} role="listbox" aria-label={tr('Etiketlenebilir ajanlar', 'Mentionable agents')}
                      className="absolute bottom-full left-0 z-10 mb-2 max-h-56 w-72 max-w-full overflow-y-auto rounded-lg border border-line bg-base-elevated p-1 shadow-xl">
                      {mentionOptions.map((agent, index) => (
                        <li key={agent.id} id={`${mentionListId}-${index}`} role="option" aria-selected={index === activeMention}
                          className={`flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-[12px] text-zinc-100 ${index === activeMention ? 'bg-fg/[0.10]' : ''}`}
                          onMouseDown={(event) => event.preventDefault()} onMouseEnter={() => setMentionIndex(index)} onClick={() => insertMention(agent)}>
                          <AgentLogo id={agent.agent} name={label(agent.agent)} size={20} />
                          <span>{label(agent.agent)}</span><span className="truncate text-zinc-400">{agent.login}</span>
                        </li>
                      ))}
                    </ul>
                  )}
                  <ChatInput
                    onSend={() => void send()}
                    ref={composer}
                    aria-label={tr('Ekip mesajı', 'Team prompt')}
                    aria-autocomplete="list"
                    aria-controls={mentionOptions.length ? mentionListId : undefined}
                    aria-activedescendant={mentionOptions.length ? `${mentionListId}-${activeMention}` : undefined}
                    className="block w-full resize-y bg-transparent px-1 py-1 text-[13px] text-zinc-100 placeholder:text-zinc-500 focus:outline-none"
                    placeholder={tr('Ekibe yaz veya @ ile bir ajan çağır…', 'Write to the team or mention an agent with @…')}
                    value={text} rows={2} maxLength={60_000}
                    onBlur={() => setMention(null)}
                    onClick={(event) => updateMention(event.currentTarget)}
                    onChange={(event) => { setText(event.target.value); updateMention(event.target); }}
                    onKeyDown={(event) => {
                      if (mentionOptions.length && (event.key === 'ArrowDown' || event.key === 'ArrowUp')) {
                        event.preventDefault();
                        setMentionIndex((activeMention + (event.key === 'ArrowDown' ? 1 : -1) + mentionOptions.length) % mentionOptions.length);
                        return;
                      }
                      if (mention && event.key === 'Escape') {
                        event.preventDefault();
                        setMention(null);
                        return;
                      }
                      if (mentionOptions.length && (event.key === 'Tab' || (event.key === 'Enter' && !event.shiftKey))) {
                        event.preventDefault();
                        insertMention(mentionOptions[activeMention]);
                        return;
                      }
                    }}
                    onKeyUp={(event) => {
                      if (['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) updateMention(event.currentTarget);
                    }}
                  />
                  <DraftAttachments attachments={attachments} remove={(id) => setAttachments((current) => current.filter((image) => image.id !== id))} isTr={isTr} />
                  <ChatAttachmentStatus error={attachmentError} preparing={preparingAttachments} isTr={isTr} />
                  <div className="flex items-center justify-between gap-2 pt-2">
                    <div className="flex min-w-0 flex-wrap items-center gap-2">
                      <ChatAttachmentPicker className={`${button} inline-flex cursor-pointer items-center focus-within:ring-1`} addFiles={addFiles} isTr={isTr} iconSize={14} />
                      {teamWork}
                      {(role === 'host' || role === 'editor') && <button type="button" className={`${button} inline-flex items-center gap-1.5`}
                        aria-expanded={setupOpen} onClick={() => setSetupOpen((open) => !open)}>
                        {connected ? <Settings2 size={13} /> : <Plug size={13} />}{tr('Ajanlar', 'Agents')}
                        {connected && PARALLEL_AGENTS.filter((agent) => Object.hasOwn(localModels, agent)).map((agent) => (
                          <AgentLogo key={agent} id={agent} name={label(agent)} size={16} />
                        ))}
                      </button>}
                      <span className="text-[12px] text-zinc-400">{[...selected.values()].map((agent) => `${label(agent.agent)} · ${agent.login}`).join(', ')}</span>
                    </div>
                    {mentionError && <span role="status" className="text-[12px] text-zinc-400">{mentionError}</span>}
                    <button type="submit" aria-label={tr('Gönder', 'Send')} disabled={(!prompt && !attachments.length) || !!mentionError || sending || offline || preparingAttachments}
                      className="flex h-8 w-8 items-center justify-center rounded-full bg-zinc-100 text-zinc-900 disabled:bg-fg/[0.08] disabled:text-zinc-500">
                      <ArrowUp size={16} />
                    </button>
                  </div>
                </form>
              )}
            </div>
          </div>
          </div>
          {personalOpen && (<>
            <div role="separator" aria-orientation="vertical" aria-label={tr('Benim konuşmam panelinin genişliği', 'My conversation panel width')}
              tabIndex={0} aria-valuemin={25} aria-valuemax={75} aria-valuenow={Math.round(personalWidth)}
              className="group relative flex w-2 shrink-0 cursor-col-resize touch-none items-center justify-center outline-none hover:bg-fg/[0.07] focus-visible:bg-fg/[0.12]"
              onPointerDown={(event) => {
                if (event.button !== 0) return;
                dragOffset.current = event.clientX - event.currentTarget.getBoundingClientRect().right;
                event.currentTarget.setPointerCapture(event.pointerId);
              }}
              onPointerMove={(event) => {
                const rect = splitRef.current?.getBoundingClientRect();
                if (!rect?.width || dragOffset.current === null || !event.currentTarget.hasPointerCapture(event.pointerId)) return;
                setPersonalWidth(Math.min(75, Math.max(25, (rect.right - event.clientX + dragOffset.current) / rect.width * 100)));
              }}
              onLostPointerCapture={() => { dragOffset.current = null; }}
              onDoubleClick={() => setPersonalWidth(50)}
              onKeyDown={(event) => {
                if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
                event.preventDefault();
                setPersonalWidth((width) => Math.min(75, Math.max(25, width + (event.key === 'ArrowLeft' ? 5 : -5))));
              }}>
              <div className="pointer-events-none absolute inset-y-0 w-px bg-line" />
              <div className="pointer-events-none relative h-7 w-0.5 rounded-full bg-zinc-500" />
            </div>
            <aside style={{ width: `${personalWidth}%` }} className="flex min-w-0 shrink-0 flex-col">
              <h2 className="shrink-0 border-b border-line px-4 py-3 text-[13px] font-medium text-zinc-200">{tr('Benim konuşmam', 'My conversation')}</h2>
              <div ref={personalTranscript} className="min-h-0 flex-1 overflow-y-auto px-4 py-5 select-text"
                onScroll={(event) => {
                  const el = event.currentTarget;
                  followPersonal.current = el.scrollHeight - el.scrollTop - el.clientHeight < 48;
                }}>
                <div className="mx-auto max-w-[680px] space-y-4 text-[13px]">
                {entries.filter((entry) => entry.kind === 'message' ? entry.message.authorUserId === me : entry.run.login.toLowerCase() === myLogin)
                  .map((entry) => {
                  if (entry.kind === 'message') return (
                  <div key={entry.message.seq} className="flex justify-end">
                    <div className="max-w-[85%] whitespace-pre-wrap break-words rounded-2xl rounded-br-sm border border-line bg-base-elevated px-3.5 py-2 text-zinc-100"><ChatContent text={entry.message.text ?? ''} images={entry.message.images} isTr={isTr} />
                    </div>
                  </div>
                  );
                  const { run } = entry;
                  const promptId = `${quoteId}-personal-${run.id}`;
                  return (
                  <section key={run.id} className="space-y-3">
                    {run.delegatedBy ? <PeerMessage run={run} parent={runsById.get(run.delegatedBy)} isTr={isTr} /> :
                    <div className="flex justify-end">
                      <div className="max-w-[85%] whitespace-pre-wrap break-words rounded-2xl rounded-br-sm border border-line bg-base-elevated px-3.5 py-2 text-zinc-100"><RunPrompt run={run} />
                        <ChatImageGrid images={run.images} alt={tr('Referans görseli', 'Reference image')} />
                      </div>
                    </div>}
                    <div className="rounded-2xl rounded-bl-sm border border-line px-3.5 py-2.5">
                      <div className="mb-1.5 flex flex-wrap items-center gap-1.5 text-[11px] text-zinc-400">
                        <AgentLogo id={run.agent.agent} name={label(run.agent.agent)} size={16} />
                        <span>{agentName(run.agent)}</span>
                        {activityToggle(run, `${promptId}-activity`)}
                        <span className="ml-auto">{statusLabels[run.status]}</span>
                      </div>
                      {openActivities.has(`${promptId}-activity`) && <RunActivity run={run} isTr={isTr} sessionId={sessionId} panelId={`${promptId}-activity`} />}
                      <RunText run={run} isTr={isTr} />
                      <ChatImageGrid images={run.replyImages} alt={tr('Ajan görseli', 'Agent image')} />
                      {run.error && <div className="text-red-300">{run.error}</div>}
                    </div>
                  </section>
                  );
                })}
                </div>
              </div>
            </aside>
          </>)}
        </div>
        </ChatFileScope>
      )}
    </>
  );
}
