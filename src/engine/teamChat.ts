import { resolveRoleCategory, resolveTeamRoles } from './teamRoles.js';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { AdapterFactory } from '../adapters/factory.js';
import { MemoryStore } from './memoryStore.js';
import { parseTestCommand } from './testPlan.js';
import type { AgentActivity, ToolApprovalRequest } from '../types/index.js';
import { ThreadPipelineManager } from './threads/ThreadPipelineManager.js';
import { executeAgentTurn } from './threads/agentTurnWorker.js';
import type { ThreadRunContext, ThreadType, ThreadStatus } from './threads/types.js';
import { canRunAgent, sessionRef, type SessionRef, type SharedSession } from './cloudSync.js';
import { extractMentionedAgents, type ChatAgentId } from '../types/agents.js';
import { agyModelEffort } from '../types/parallelSession.js';
import { getEntitlements } from './entitlements.js';

const execFileAsync = promisify(execFile);

export { extractMentionedAgents, type ChatAgentId } from '../types/agents.js';

export interface TeamChatTurn {
  role: 'user' | 'agent';
  agent?: ChatAgentId;
  text: string;
  /** The shared session this turn was said in; unset for a local chat. */
  session?: SessionRef;
}

export interface AgentModelChoice {
  model?: string;
  effort?: string;
}

export interface TeamChatOptions {
  images?: import('../types/parallelSession.js').ChatAttachment[];
  id: string;
  prompt: string;
  cwd: string;
  mode: 'solo' | 'team';
  /** The shared session this chat runs in, and who is asking. Only its host can start agents. Unset = a local chat. */
  session?: { session: SharedSession; actorUserId: number };
  /** For solo mode: which agent to run. */
  soloAgent?: ChatAgentId;
  /** For solo mode: optional model id ('default', 'haiku', 'sonnet', 'opus', 'gemini-2.5-flash', 'gemini-2.5-pro', 'o3-mini', 'gpt-4o'). */
  soloModel?: string;
  /** For solo mode: reasoning effort (low | medium | high | xhigh | max) for CLIs that take it as a flag. */
  soloEffort?: string;
  /** For team mode: the selected seats, in the user's order. */
  teamAgents?: ChatAgentId[];
  /** For team mode: the model + effort the user picked, keyed by team member
   * (`claude`, or `claude-2` for a second Claude) or by agent. Missing = default.
   */
  teamModels?: Record<string, AgentModelChoice>;
  /** For team mode: custom role assignments per seat key (e.g. 'agy-1': 'Project Lead'). */
  teamRoles?: Record<string, string>;
  /** For team mode: agents left on their default model use a faster one. */
  fast?: boolean;
  /** Previous compact conversation turns for continuity (automatically trimmed to save tokens). */
  history?: TeamChatTurn[];
  /** In a shared session: what people said to each other, already marked as background. */
  teamTalk?: string;
  /** UI language ('tr' | 'en' | ...). */
  lang?: string;
  /** Asks the user about a tool an agent's permission mode doesn't allow. Unset = refused. */
  onToolApproval?: (request: ToolApprovalRequest & { agent: ChatAgentId }) => Promise<boolean>;
  onEvent: (event: TeamChatEvent) => void;
}

export type TeamChatEvent = TeamChatEventBody & {
  /** Set on every event of a chat that runs in a shared session. */
  session?: SessionRef;
};

export interface TeamContextUsage {
  phase: 'plan' | 'worker' | 'review' | 'fix' | 'recheck' | 'summary';
  promptChars: number;
  attachments: number;
  inputTokens?: number;
  cacheReadTokens?: number;
}

export type TeamChatEventBody =
  | {
      type: 'thread_start';
      threadId: string;
      threadType: ThreadType;
      title: string;
      agents: ChatAgentId[];
      timestamp: string;
    }
  | {
      type: 'thread_done';
      threadId: string;
      threadType: ThreadType;
      status: ThreadStatus;
      summary?: string;
      touchedFiles?: string[];
      timestamp: string;
    }
  | {
      type: 'system_note';
      text: string;
      badge?: string;
      /** 'team-limit': the team was cut to the seats this copy may fill. */
      kind?: 'team-limit';
      threadId?: string;
    }
  | {
      type: 'thinking';
      id: string;
      agent?: ChatAgentId;
      roleLabel: string;
      text: string;
      append?: boolean;
      model?: string;
      streaming?: boolean;
      threadId?: string;
    }
  | {
      type: 'agent_start';
      messageId: string;
      agent: ChatAgentId;
      roleLabel: string;
      model?: string;
      /** The teammate this turn answers, in a team discussion. */
      replyTo?: ChatAgentId;
      /** Seat names when the same agent is in the team twice (CLAUDE-2), for the speaker and the one answered. */
      member?: string;
      replyToMember?: string;
      isSummary?: boolean;
      threadId?: string;
    }
  | {
      type: 'agent_chunk';
      messageId: string;
      agent: ChatAgentId;
      /** A snapshot or the newest fragment of the reply. */
      text: string;
      append?: boolean;
      threadId?: string;
    }
  | {
      /** A step the agent took while answering (command, file read or edit...). */
      type: 'agent_activity';
      messageId: string;
      agent: ChatAgentId;
      activity: AgentActivity;
      threadId?: string;
    }
  | {
      type: 'agent_failed';
      messageId: string;
      message: string;
      tokensUsed?: number;
      tokensEstimated?: boolean;
      contextUsage?: TeamContextUsage;
      threadId?: string;
    }
  | {
      type: 'agent_done';
      images?: import('../types/parallelSession.js').ChatImage[];
      messageId: string;
      agent: ChatAgentId;
      roleLabel: string;
      text: string;
      model?: string;
      tokensUsed?: number;
      tokensEstimated?: boolean;
      costUsd?: number;
      contextUsage?: TeamContextUsage;
      isSummary?: boolean;
      threadId?: string;
    }
  | {
      type: 'tool_card';
      agent: ChatAgentId;
      title: string;
      detail?: string;
      isError?: boolean;
      threadId?: string;
    }
  | {
      type: 'task_plan';
      tasks: Array<{ id: string; agent: ChatAgentId; roleLabel: string; title: string }>;
      threadId?: string;
    }
  | {
      type: 'done';
    }
  | {
      type: 'error';
      message: string;
      threadId?: string;
    };


/** Drops terminal colour codes and blank lines from a CLI's stderr. */
export function cleanLogText(raw: string): string {
  return raw
    .replace(/\x1b\[[0-9;?]*[A-Za-z]/g, '')
    .split(/\r?\n/)
    .map((l) => l.trimEnd())
    .filter((l) => l.trim())
    .join('\n');
}

const SAFE_MODEL_RE = /^[a-zA-Z0-9._:/-]+$/;
const EFFORT_RE = /^(low|medium|high|xhigh|max)$/;

/**
 * Builds CLI extraArgs for an agent + model + effort choice. Claude takes the
 * effort as `--effort` (as does AGY), Codex as a reasoning-effort config override; the other
 * CLIs encode effort in the model id itself (e.g. `gpt-5.3-codex-high`).
 */
export function buildModelExtraArgs(agent: ChatAgentId, model?: string, effort?: string): string[] {
  const args: string[] = [];
  const selectedModel = model && model !== 'default' && SAFE_MODEL_RE.test(model) ? model : undefined;
  if (selectedModel) {
    if (agent === 'codex' || agent === 'opencode') args.push('-m', selectedModel);
    else args.push('--model', selectedModel);
  }
  if (effort && EFFORT_RE.test(effort)) {
    if (agent === 'claude') args.push('--effort', effort);
    if (agent === 'codex') args.push('-c', `model_reasoning_effort=${effort === 'max' ? 'xhigh' : effort}`);
    if (agent === 'agy' && !agyModelEffort(selectedModel)) args.push('--effort', effort);
  }
  return args;
}

/** Quick models for team turns in fast mode; agents not listed keep their default. */
export const FAST_MODELS: Partial<Record<ChatAgentId, string>> = {
  cursor: 'gpt-5.3-codex-low-fast',
  codex: 'gpt-5.4-mini',
  agy: 'gemini-3.8-flash-high',
  gemini: 'gemini-3.8-flash-high',
};

export type TeamRoleCategory = 'lead' | 'worker' | 'reviewer';

/** One seat in a team chat. The same agent can sit twice (`claude`, `claude-2`). */
export interface TeamMember {
  /** Stable id: the agent id, or `agent-N` when the agent is in the team more than once. */
  key: string;
  agent: ChatAgentId;
  /** How the team calls it: CLAUDE, or CLAUDE-1 / CLAUDE-2. */
  name: string;
  role: string;
  roleCategory: TeamRoleCategory;
}

/** Seats for a team list; a repeated agent gets numbered seats and assigned roles. */
export function buildTeamMembers(
  agents: ChatAgentId[],
  roles?: Record<string, string>
): TeamMember[] {
  const total = new Map<ChatAgentId, number>();
  for (const a of agents) total.set(a, (total.get(a) ?? 0) + 1);
  const seen = new Map<ChatAgentId, number>();
  const seats = agents.map((agent) => {
    const n = (seen.get(agent) ?? 0) + 1;
    seen.set(agent, n);
    const key = (total.get(agent) ?? 1) > 1 ? `${agent}-${n}` : agent;
    return { key, agent, name: key.toUpperCase() };
  });
  const titles = resolveTeamRoles(seats, roles);
  return seats.map((seat, index) => ({
    ...seat,
    role: titles[index],
    roleCategory: resolveRoleCategory(titles[index]),
  }));
}

/**
 * The team cut to the seats this copy may fill. Earlier agents keep their seats: the
 * user's order, or the agent they named to lead, comes first.
 */
export function capTeamSeats<T>(agents: T[], maxSeats: number): { seats: T[]; dropped: T[] } {
  const max = Math.max(1, Math.floor(maxSeats));
  return { seats: agents.slice(0, max), dropped: agents.slice(max) };
}

function selectMentionedSeats(agents: ChatAgentId[], configured: TeamMember[], roles?: Record<string, string>): TeamMember[] {
  const remaining = [...configured];
  return buildTeamMembers(agents, roles).map((candidate) => {
    const index = remaining.findIndex((member) => member.agent === candidate.agent);
    return index === -1 ? candidate : remaining.splice(index, 1)[0];
  });
}

/** Runs a local shell test/check command with zero LLM tokens. */
export async function runZeroTokenVerify(cmd: string, cwd: string, signal?: AbortSignal): Promise<{ ok: boolean; output: string }> {
  const safe = parseTestCommand(`TEST_COMMAND: ${cmd}`);
  if (!safe) return { ok: true, output: '' };
  const parts = safe.split(/\s+/).filter(Boolean);
  if (parts.length === 0) return { ok: true, output: '' };
  // Windows: npm, pnpm, yarn are .cmd shims that only start through a shell.
  // cmd.exe reads & ^ % " as syntax, so the shell only gets plain words.
  const win = process.platform === 'win32';
  if (win && !parts.every((p) => /^[\w./:=@+-]+$/.test(p))) return { ok: true, output: '' };
  try {
    const { stdout, stderr } = await execFileAsync(parts[0], parts.slice(1), {
      cwd,
      timeout: 60_000,
      windowsHide: true,
      shell: win,
      signal,
    });
    return { ok: true, output: `${stdout}\n${stderr}`.trim() };
  } catch (err: any) {
    const out = `${err?.stdout || ''}\n${err?.stderr || ''}\n${err?.message || ''}`.trim();
    return { ok: false, output: out };
  }
}

/** A CLI's "out of quota" notice, which it prints in place of an answer. */
export function isUsageLimitReply(text: string): boolean {
  const t = text.trim();
  return t.length < 300 && /(hit your (session|usage|weekly) limit|usage limit reached|rate limit exceeded|quota exceeded)/i.test(t);
}

/** Removes the closing `NEXT: <agent>` / `DONE` line an agent uses to pass the turn. */
export function stripTurnControl(text: string): string {
  return text
    .replace(/\s*(NEXT|SIRA)\s*:\s*[a-zA-Z0-9_-]+\s*$/i, '')
    .replace(/\s*(DONE|TAMAM|BİTTİ)\s*\.?\s*$/i, '')
    .trim();
}

/** Reads who the agent handed the turn to, or whether it called the work done. */
export function parseTurnControl(
  text: string,
  team: string[]
): { next?: string; done: boolean } {
  const tail = text.trim().split(/\r?\n/).slice(-3).join('\n');
  const done = /(^|\n)\s*(DONE|TAMAM|BİTTİ)\s*\.?\s*$/i.test(tail);
  const m = tail.match(/(NEXT|SIRA)\s*:\s*([a-zA-Z0-9_-]+)/i);
  const named = m?.[2]?.toLowerCase();
  return { next: named && team.includes(named) ? named : undefined, done };
}

export function nextSpeaker(team: string[], current: string): string {
  const i = team.indexOf(current);
  return team[(i + 1) % team.length];
}

/** The prompt for one turn of the team conversation. */
export function buildConversationPrompt(p: {
  isTr: boolean;
  request: string;
  rules: string;
  history: string;
  /** Member keys (`claude`, `claude-2`...). */
  team: string[];
  speaker: string;
  conversation: Array<{ agent: string; text: string; files: string[] }>;
  lastTurn: boolean;
  /** Keys of teammates that are the same agent as the speaker. */
  twins?: string[];
}): string {
  const me = p.speaker.toUpperCase();
  const others = p.team.filter((a) => a !== p.speaker);
  const twins = (p.twins ?? []).map((t) => t.toUpperCase()).join(', ');
  // Recent turns in full, older ones shortened, so long talks stay affordable.
  const lines = p.conversation.map((t, i) => {
    const recent = i >= p.conversation.length - 4;
    const body = recent ? t.text.slice(0, 1800) : `${t.text.replace(/\s+/g, ' ').slice(0, 240)}…`;
    const files = t.files.length ? ` [${p.isTr ? 'değiştirdi' : 'changed'}: ${t.files.join(', ')}]` : '';
    return `${t.agent.toUpperCase()}${files}:\n${body}`;
  });
  const last = p.conversation[p.conversation.length - 1];

  if (p.isTr) {
    return [
      `Bir yazılım ekibinin sohbetindesin. Ekip: ${p.team.map((a) => a.toUpperCase()).join(', ')}. Sen ${me}'sin.`,
      `Kullanıcının isteği: "${p.request}"`,
      twins
        ? `${twins} seninle aynı ajan ama ayrı bir ekip üyesi. Ona uymak zorunda değilsin: bağımsız düşün, onun kör noktalarını ve kaçırdığı seçenekleri ara.`
        : '',
      p.rules ? `Proje kuralları: ${p.rules}` : '',
      p.history ? `Önceki sohbet:\n${p.history}` : '',
      lines.length ? `Ekip sohbeti şu ana kadar:\n\n${lines.join('\n\n')}` : '',
      last
        ? `Doğrudan ${last.agent.toUpperCase()}'a yanıt ver. Katıldığın yerde bunu söyle, katılmadığın yerde nedenini açıkla. Güvenlik açığı (doğrulanmamış girdi, enjeksiyon, gizli bilgi, yetki), hata ya da daha iyi bir tasarım görürsen "Şöyle olsa daha iyi olur: …" diye öner. Ekip arkadaşının değiştirdiği dosyalara bakıp incele.`
        : `Konuşmayı sen açıyorsun: isteği nasıl ele alacağınızı öner, işi kimin hangi kısmını yapacağını teklif et ve uygun gördüğün kısmı yapmaya başla.`,
      'Yapılması gereken ve senin üstlendiğin bir iş varsa dosyalarda doğrudan uygula; ne yaptığını kısaca anlat. Sadece konuşmak yeterliyse dosyalara dokunma.',
      'Bu turu kısa tut: birkaç dakikada bitecek bir parça üstlen, dosyaları baştan yazmak yerine küçük düzenlemeler yap, kalanı sonraki tura bırak.',
      p.lastTurn
        ? 'Bu son tur: açık kalan bir şey varsa kullanıcıya kısaca söyle ve son satıra DONE yaz.'
        : `Son satıra tek başına ya sözü devrettiğin ajanı (NEXT: ${others.join(' | ') || p.speaker}) ya da iş bittiyse ve ekip hemfikirse DONE yaz.`,
    ]
      .filter(Boolean)
      .join('\n\n');
  }
  return [
    `You are in a software team's chat. Team: ${p.team.map((a) => a.toUpperCase()).join(', ')}. You are ${me}.`,
    `The user's request: "${p.request}"`,
    twins
      ? `${twins} is the same agent as you but a separate team member. You don't have to go along with it: think independently and look for its blind spots and the options it missed.`
      : '',
    p.rules ? `Project rules: ${p.rules}` : '',
    p.history ? `Earlier chat:\n${p.history}` : '',
    lines.length ? `Team conversation so far:\n\n${lines.join('\n\n')}` : '',
    last
      ? `Reply directly to ${last.agent.toUpperCase()}. Say where you agree; where you don't, say why. If you see a security hole (unvalidated input, injection, secrets, authorization), a bug or a better design, propose it as "It would be better if …". Look over the files your teammate changed.`
      : 'You open the conversation: propose how to approach the request, offer who does which part, and start on the part you take.',
    'If there is work you take on, apply it in the files directly and say briefly what you did. If talking is enough, leave the files alone.',
    'Keep this turn short: take a piece that fits in a few minutes, make small edits instead of rewriting files, and leave the rest for a later turn.',
    p.lastTurn
      ? 'This is the last turn: tell the user briefly about anything left open and end with DONE.'
      : `End with a line that is either the agent you hand over to (NEXT: ${others.join(' | ') || p.speaker}) or DONE if the work is finished and the team agrees.`,
  ]
    .filter(Boolean)
    .join('\n\n');
}

/** Detects `@agent` mention at the start of a prompt to route tasks directly. */
export function extractMentionedAgent(
  prompt: string,
  allowedAgents?: ChatAgentId[]
): { agent?: ChatAgentId; cleanPrompt: string } {
  const { leading, cleanPrompt } = extractMentionedAgents(prompt, allowedAgents);
  return { agent: leading[0], cleanPrompt };
}

export class TeamChatCoordinator {
  private aborted = false;
  private abortController = new AbortController();
  private approve?: TeamChatOptions['onToolApproval'];
  private images: TeamChatOptions['images'];
  private pipelineManager: ThreadPipelineManager | null = null;

  stop(): void {
    this.aborted = true;
    this.abortController.abort();
    this.pipelineManager?.abort();
  }

  async run(opts: TeamChatOptions): Promise<void> {
    const shared = opts.session;
    if (shared && !canRunAgent(shared.session, shared.actorUserId)) {
      throw new Error('Only the session host can start agents.');
    }
    const ref = shared && sessionRef(shared.session);
    if (ref) {
      const emit = opts.onEvent;
      opts = { ...opts, onEvent: (event) => emit({ ...event, session: ref }) };
    }
    this.aborted = false;
    this.abortController = new AbortController();
    this.approve = opts.onToolApproval;
    this.images = opts.images;
    const isTr = (opts.lang ?? 'tr').startsWith('tr');
    const memory = new MemoryStore(opts.cwd);
    const memorySnippet = memory.getRules().map((rule) => '- ' + rule).join('\n').slice(0, 500);

    // `@agent` mentions: one routes the task, two or more make those agents the team.
    const mentions = extractMentionedAgents(opts.prompt);
    const mentioned = { agent: mentions.leading[0] };
    const effectivePrompt = mentions.cleanPrompt;
    const mentionedTeam = mentions.agents.length >= 2 ? mentions.agents : undefined;
    /** The user's pick for a seat (or its agent); in fast mode a quick model replaces "default". */
    const modelFor = (a: ChatAgentId, key: string = a): AgentModelChoice => {
      const picked = opts.teamModels?.[key] ?? opts.teamModels?.[a] ?? {};
      const isDefault = !picked.model || picked.model === 'default';
      return opts.fast && isDefault && FAST_MODELS[a] ? { ...picked, model: FAST_MODELS[a] } : picked;
    };

    // Compact recent history (last 4 turns, max 160 chars each) so context never explodes
    const recentTurns = (opts.history ?? [])
      .filter((h) => !h.session || h.session.sessionId === ref?.sessionId)
      .slice(-4)
      .map((h) => `${h.role === 'user' ? 'User' : (h.agent || 'Agent').toUpperCase()}: ${h.text.slice(0, 180)}`)
      .join('\n');
    // Only planning or a solo turn needs the recent conversation.
    const compactHistory = [recentTurns, opts.teamTalk?.slice(0, 1600)].filter(Boolean).join('\n\n');

    if (opts.mode === 'solo' && !mentionedTeam) {
      const agent: ChatAgentId = mentioned.agent || opts.soloAgent || 'claude';
      if (mentioned.agent && mentioned.agent !== opts.soloAgent) {
        opts.onEvent({
          type: 'system_note',
          badge: `@${mentioned.agent.toUpperCase()}`,
          text: isTr
            ? `Görev kullanıcı isteği üzerine @${mentioned.agent.toUpperCase()} ajanına yönlendirildi.`
            : `Task routed to @${mentioned.agent.toUpperCase()} per user request.`,
        });
      }
      const roleLabel = isTr ? 'Tekli Ajan' : 'Solo Agent';
      await this.runSingleAgentTurn({
        agent,
        model: opts.soloModel,
        effort: opts.soloEffort,
        roleLabel,
        prompt: [
          memorySnippet ? `[Workspace Rules]\n${memorySnippet}` : '',
          compactHistory ? `[Recent Context]\n${compactHistory}` : '',
          effectivePrompt,
        ]
          .filter(Boolean)
          .join('\n\n'),
        cwd: opts.cwd,
        allowEdits: true,
        onEvent: opts.onEvent,
        isTr,
      });
      opts.onEvent({ type: 'done' });
      return;
    }

    const configured = buildTeamMembers(opts.teamAgents ?? [], opts.teamRoles);
    const requested = mentionedTeam
      ? selectMentionedSeats(mentionedTeam, configured, opts.teamRoles)
      : configured;
    const entitlements = getEntitlements();
    const { seats: members, dropped } = capTeamSeats(requested, entitlements.maxTeamRoles);
    if (!members.length) throw new Error(isTr ? 'Takım için ajan seçin.' : 'Select agents for the team.');
    const unavailable = await Promise.all([...new Set(members.map((member) => member.agent))].map(async (agent) => {
      try {
        return await AdapterFactory.getAdapter(agent).isAvailable() ? null : agent;
      } catch {
        return agent;
      }
    }));
    const missing = unavailable.filter(Boolean);
    if (missing.length) throw new Error(`${isTr ? 'Çalıştırılamayan takım ajanları' : 'Unavailable team agents'}: ${missing.join(', ')}`);
    if (this.aborted) return;

    if (dropped.length) {
      opts.onEvent({
        type: 'system_note',
        kind: 'team-limit',
        badge: isTr ? 'Takım' : 'Team',
        text: isTr
          ? `Takım ${members.length} ajanla çalışıyor (${members.map((m) => m.name).join(' · ')}). Team mode en fazla ${members.length} rol alır.`
          : `The team runs with ${members.length} agents (${members.map((m) => m.name).join(' · ')}). Team mode seats up to ${members.length} roles.`,
      });
    }
    opts.onEvent({
      type: 'system_note',
      badge: isTr ? 'Ortak Çalışma' : 'Team Chat',
      text: members.map((member) => `${member.name} · ${member.role}`).join(' / '),
    });

    this.pipelineManager = new ThreadPipelineManager();
    const threadContext: ThreadRunContext = {
      images: opts.images,
      cwd: opts.cwd,
      isTr,
      signal: this.abortController.signal,
      onEvent: opts.onEvent,
      onToolApproval: this.approve,
    };

    try {
      await this.pipelineManager.runPipeline(
        { members, effectivePrompt, memorySnippet, compactHistory, modelFor, maxParallel: entitlements.maxParallelAgents },
        threadContext
      );
    } finally {
      this.pipelineManager = null;
    }
    if (this.aborted) return;

    opts.onEvent({ type: 'done' });
  }

  private async runSingleAgentTurn(params: {
    agent: ChatAgentId;
    model?: string;
    effort?: string;
    roleLabel: string;
    prompt: string;
    cwd: string;
    allowEdits: boolean;
    onEvent: (event: TeamChatEvent) => void;
    isTr: boolean;
    display?: (text: string) => string;
    replyTo?: ChatAgentId;
    member?: string;
    replyToMember?: string;
    isSummary?: boolean;
    threadId?: string;
  }): Promise<string> {
    const res = await executeAgentTurn({
      ...params,
      images: this.images,
      signal: this.abortController.signal,
      onToolApproval: this.approve,
    });
    return res.text;
  }
}
