import { AgentThread } from './AgentThread.js';
import type { ThreadRunContext, ThreadStatus } from './types.js';
import { executeAgentTurn } from './agentTurnWorker.js';
import {
  type ChatAgentId,
  type TeamMember,
  type AgentModelChoice,
  buildConversationPrompt,
  isUsageLimitReply,
  stripTurnControl,
  parseTurnControl,
  nextSpeaker,
} from '../teamChat.js';
import { GitUtils } from '../../git/gitUtils.js';

export interface DiscussionTurnData {
  agent: string;
  text: string;
  files: string[];
}

export interface DiscussionThreadOptions {
  id?: string;
  members: TeamMember[];
  effectivePrompt: string;
  memorySnippet: string;
  compactHistory: string;
  modelFor: (agent: ChatAgentId, key?: string) => AgentModelChoice;
  maxTurns?: number;
}

export interface DiscussionThreadResult {
  conversation: DiscussionTurnData[];
  allTouchedFiles: string[];
  stoppedByUsageLimit: boolean;
  status: ThreadStatus;
}

export class DiscussionThread extends AgentThread<DiscussionThreadResult> {
  private readonly members: TeamMember[];
  private readonly effectivePrompt: string;
  private readonly memorySnippet: string;
  private readonly compactHistory: string;
  private readonly modelFor: (agent: ChatAgentId, key?: string) => AgentModelChoice;
  private readonly maxTurns: number;

  constructor(options: DiscussionThreadOptions) {
    super({
      id: options.id,
      type: 'discussion',
      title: 'Agent Collaborative Discussion',
    });
    this.members = options.members;
    this.effectivePrompt = options.effectivePrompt;
    this.memorySnippet = options.memorySnippet;
    this.compactHistory = options.compactHistory;
    this.modelFor = options.modelFor;
    this.maxTurns = options.maxTurns ?? Math.min(10, 3 + options.members.length * 2);
  }

  async run(context: ThreadRunContext): Promise<DiscussionThreadResult> {
    this.status = 'running';
    const isTr = context.isTr;
    const gitUtils = new GitUtils(context.cwd);
    const keys = this.members.map((m) => m.key);
    const byKey = new Map(this.members.map((m) => [m.key, m]));
    const seatName = (m: TeamMember) => (m.key === m.agent ? undefined : m.name);

    context.onEvent({
      type: 'thread_start',
      threadId: this.id,
      threadType: 'discussion',
      title: isTr ? 'Ajan Tartışması & İş Bölümü' : 'Agent Discussion & Work',
      agents: this.members.map((m) => m.agent),
      timestamp: new Date().toISOString(),
    } as any);

    const conversation: DiscussionTurnData[] = [];
    const spoken = new Set<string>();
    let speakerKey = keys[0];
    let stoppedByUsageLimit = false;

    for (let turn = 0; turn < this.maxTurns; turn++) {
      if (this.aborted || context.signal.aborted) {
        this.status = 'aborted';
        break;
      }

      const seat = byKey.get(speakerKey)!;
      const speaker = seat.agent;
      const previous = conversation[conversation.length - 1];
      const prevSeat = previous ? byKey.get(previous.agent) : undefined;
      const prompt = buildConversationPrompt({
        isTr,
        request: this.effectivePrompt,
        rules: this.memorySnippet,
        history: this.compactHistory,
        team: keys,
        speaker: seat.key,
        conversation,
        lastTurn: turn === this.maxTurns - 1,
        twins: this.members.filter((m) => m.agent === seat.agent && m.key !== seat.key).map((m) => m.key),
      });

      const filesBefore = new Set(await gitUtils.getChangedFilesAsync());
      const choice = this.modelFor(speaker, seat.key);

      const turnExec = await executeAgentTurn({
        agent: speaker,
        member: seatName(seat),
        model: choice.model,
        effort: choice.effort,
        roleLabel: prevSeat
          ? isTr
            ? `${prevSeat.name}'a yanıt`
            : `to ${prevSeat.name}`
          : isTr
          ? 'Konuşmayı açıyor'
          : 'Opens the discussion',
        replyTo: prevSeat?.agent,
        replyToMember: prevSeat ? seatName(prevSeat) : undefined,
        prompt,
        display: stripTurnControl,
        cwd: context.cwd,
        images: context.images,
        allowEdits: true,
        onEvent: context.onEvent,
        isTr,
        threadId: this.id,
        signal: context.signal,
        onToolApproval: context.onToolApproval,
      });

      if (this.aborted || context.signal.aborted) {
        this.status = 'aborted';
        break;
      }

      const reply = turnExec.text;

      // Out of quota: the reply isn't an answer, and talking on would only repeat it.
      if (isUsageLimitReply(reply)) {
        stoppedByUsageLimit = true;
        context.onEvent({
          type: 'tool_card',
          agent: speaker,
          title: isTr
            ? `${seat.name} kullanım limitine takıldı; ekip sohbeti burada durdu`
            : `${seat.name} hit its usage limit; the team chat stopped here`,
          detail: reply.trim().slice(0, 200),
          isError: true,
          threadId: this.id,
        } as any);
        break;
      }

      const afterFiles = await gitUtils.getChangedFilesAsync();
      const touched = afterFiles.filter((f: string) => !filesBefore.has(f));
      if (touched.length > 0) {
        context.onEvent({
          type: 'tool_card',
          agent: speaker,
          title: isTr
            ? `${seat.name} → ${touched.length} dosya üzerinde çalıştı`
            : `${seat.name} → updated ${touched.length} file(s)`,
          detail: touched.join(', '),
          threadId: this.id,
        } as any);
      }

      const cleanReply = stripTurnControl(reply);
      conversation.push({ agent: seat.key, text: cleanReply, files: touched });
      this.recordItem({
        kind: 'message',
        agent: speaker,
        member: seatName(seat),
        text: cleanReply,
      });

      spoken.add(seat.key);

      const control = parseTurnControl(reply, keys);
      // Only stop once everyone has had a say, so no agent's objection is skipped.
      if (control.done && keys.every((k) => spoken.has(k))) break;
      speakerKey = control.next && control.next !== seat.key ? control.next : nextSpeaker(keys, seat.key);
    }

    if (this.status !== 'aborted') {
      this.status = 'completed';
    }

    const allTouchedFiles = Array.from(new Set(conversation.flatMap((c) => c.files)));

    context.onEvent({
      type: 'thread_done',
      threadId: this.id,
      threadType: 'discussion',
      status: this.status,
      summary: isTr
        ? `${conversation.length} tur tamamlandı (${allTouchedFiles.length} dosya düzenlendi).`
        : `${conversation.length} turns completed (${allTouchedFiles.length} files modified).`,
      touchedFiles: allTouchedFiles,
      timestamp: new Date().toISOString(),
    } as any);

    return {
      conversation,
      allTouchedFiles,
      stoppedByUsageLimit,
      status: this.status,
    };
  }
}
