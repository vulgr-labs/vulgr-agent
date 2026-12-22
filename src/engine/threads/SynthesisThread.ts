import { AgentThread } from './AgentThread.js';
import type { ThreadRunContext, ThreadStatus } from './types.js';
import { executeAgentTurn } from './agentTurnWorker.js';
import {
  type ChatAgentId,
  type TeamMember,
  type AgentModelChoice,
  stripTurnControl,
} from '../teamChat.js';
import type { DiscussionTurnData } from './DiscussionThread.js';

export interface SynthesisThreadOptions {
  id?: string;
  openerSeat: TeamMember;
  effectivePrompt: string;
  conversation: DiscussionTurnData[];
  allTouchedFiles: string[];
  byKey: Map<string, TeamMember>;
  modelFor: (agent: ChatAgentId, key?: string) => AgentModelChoice;
}

export interface SynthesisThreadResult {
  summary: string;
  status: ThreadStatus;
}

export class SynthesisThread extends AgentThread<SynthesisThreadResult> {
  private readonly openerSeat: TeamMember;
  private readonly effectivePrompt: string;
  private readonly conversation: DiscussionTurnData[];
  private readonly allTouchedFiles: string[];
  private readonly byKey: Map<string, TeamMember>;
  private readonly modelFor: (agent: ChatAgentId, key?: string) => AgentModelChoice;

  constructor(options: SynthesisThreadOptions) {
    super({
      id: options.id,
      type: 'synthesis',
      title: 'Final Synthesis & Leadership Summary',
    });
    this.openerSeat = options.openerSeat;
    this.effectivePrompt = options.effectivePrompt;
    this.conversation = options.conversation;
    this.allTouchedFiles = options.allTouchedFiles;
    this.byKey = options.byKey;
    this.modelFor = options.modelFor;
  }

  async run(context: ThreadRunContext): Promise<SynthesisThreadResult> {
    this.status = 'running';
    const isTr = context.isTr;
    const openerAgent = this.openerSeat.agent;
    const openerChoice = this.modelFor(openerAgent, this.openerSeat.key);
    const seatName = this.openerSeat.key === openerAgent ? undefined : this.openerSeat.name;

    context.onEvent({
      type: 'thread_start',
      threadId: this.id,
      threadType: 'synthesis',
      title: isTr ? 'Lider Özeti & Sentez' : 'Leadership Synthesis',
      agents: [openerAgent],
      timestamp: new Date().toISOString(),
    } as any);

    const discussionSummary = this.conversation
      .map((c) => {
        const m = this.byKey.get(c.agent);
        const name = m?.name || c.agent.toUpperCase();
        const filesNote =
          c.files.length > 0
            ? ` [${isTr ? 'düzenlenen dosyalar' : 'touched files'}: ${c.files.join(', ')}]`
            : '';
        return `${name}${filesNote}:\n${c.text.trim()}`;
      })
      .join('\n\n---\n\n');

    const summaryPrompt = isTr
      ? `Sen bu ekip çalışmasını başlatan lidersin (${this.openerSeat.name}).
Kullanıcının isteği:
"${this.effectivePrompt}"

Ekip üyelerinin tartışması ve gerçekleştirdiği adımlar:
${discussionSummary}
${this.allTouchedFiles.length > 0 ? `\nDeğiştirilen/üzerinde çalışılan dosyalar: ${this.allTouchedFiles.join(', ')}` : ''}

Şimdi ekibin vardığı sonuçları, yapılan işleri ve kullanıcının sorusunun/isteğinin nihai cevabını derle.
Doğrudan kullanıcıya hitap eden, temiz, net, iyi yapılandırılmış ve profesyonel bir sonuç özeti yaz.
Gereksiz protokol ifadeleri (NEXT/DONE vb.) KULLANMA.`
      : `You opened and lead this team discussion (${this.openerSeat.name}).
User's request:
"${this.effectivePrompt}"

The team discussion and steps taken:
${discussionSummary}
${this.allTouchedFiles.length > 0 ? `\nFiles touched: ${this.allTouchedFiles.join(', ')}` : ''}

Now synthesize the conclusions, work done, and provide the final complete answer to the user.
Address the user directly with a clean, well-structured, professional final answer.
Do NOT use internal protocol tags like NEXT or DONE.`;

    const execResult = await executeAgentTurn({
      agent: openerAgent,
      member: seatName,
      model: openerChoice.model,
      effort: openerChoice.effort,
      roleLabel: isTr ? 'Sonuç Özeti' : 'Final Summary',
      isSummary: true,
      display: stripTurnControl,
      prompt: summaryPrompt,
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
    } else {
      this.status = 'completed';
    }

    context.onEvent({
      type: 'thread_done',
      threadId: this.id,
      threadType: 'synthesis',
      status: this.status,
      summary: isTr ? 'Sonuç özeti tamamlandı.' : 'Final synthesis complete.',
      timestamp: new Date().toISOString(),
    } as any);

    return {
      summary: execResult.text,
      status: this.status,
    };
  }
}
