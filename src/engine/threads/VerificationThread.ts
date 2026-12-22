import { AgentThread } from './AgentThread.js';
import type { ThreadRunContext, ThreadStatus } from './types.js';
import { executeAgentTurn } from './agentTurnWorker.js';
import { detectTestCommand } from '../testPlan.js';
import { ContextOptimizer } from '../contextOptimizer.js';
import {
  type ChatAgentId,
  type TeamMember,
  type AgentModelChoice,
  runZeroTokenVerify,
} from '../teamChat.js';

export interface VerificationThreadOptions {
  id?: string;
  fixerMember?: TeamMember;
  modelFor?: (agent: ChatAgentId, key?: string) => AgentModelChoice;
}

export interface VerificationThreadResult {
  verified: boolean;
  testCmd?: string;
  output?: string;
  repairAttempted: boolean;
  status: ThreadStatus;
}

export class VerificationThread extends AgentThread<VerificationThreadResult> {
  private readonly fixerMember?: TeamMember;
  private readonly modelFor?: (agent: ChatAgentId, key?: string) => AgentModelChoice;

  constructor(options: VerificationThreadOptions = {}) {
    super({
      id: options.id,
      type: 'verification',
      title: 'Zero-Token Local Verification & Repair',
    });
    this.fixerMember = options.fixerMember;
    this.modelFor = options.modelFor;
  }

  async run(context: ThreadRunContext): Promise<VerificationThreadResult> {
    this.status = 'running';
    const isTr = context.isTr;
    const testCmd = detectTestCommand(context.cwd);

    if (!testCmd) {
      this.status = 'completed';
      return {
        verified: true,
        repairAttempted: false,
        status: this.status,
      };
    }

    context.onEvent({
      type: 'thread_start',
      threadId: this.id,
      threadType: 'verification',
      title: isTr ? 'Yerel Test Doğrulama İşçisi' : 'Local Verification Worker',
      agents: this.fixerMember ? [this.fixerMember.agent] : [],
      timestamp: new Date().toISOString(),
    } as any);

    const verifyRes = await runZeroTokenVerify(testCmd, context.cwd);
    let repairAttempted = false;

    if (verifyRes.ok) {
      this.status = 'completed';
      const detail = isTr
        ? 'AI kotası harcamadan yerel testler doğrulandı.'
        : 'Verified locally without spending agent tokens.';
      context.onEvent({
        type: 'tool_card',
        agent: this.fixerMember?.agent ?? 'claude',
        title: isTr
          ? `0-Token Yerel Doğrulama Geçti (${testCmd})`
          : `0-Token Local Verification Passed (${testCmd})`,
        detail,
        threadId: this.id,
      } as any);
      this.recordItem({ kind: 'tool', text: `${testCmd}: OK` });
    } else {
      const compressedErr = ContextOptimizer.optimizeTerminalLog(verifyRes.output, { maxLines: 25 }).slice(0, 1200);
      context.onEvent({
        type: 'tool_card',
        agent: this.fixerMember?.agent ?? 'claude',
        title: isTr ? `Doğrulama Uyarısı (${testCmd})` : `Verification Issue (${testCmd})`,
        detail: compressedErr.slice(0, 300),
        isError: true,
        threadId: this.id,
      } as any);
      this.recordItem({ kind: 'tool', text: `${testCmd}: FAIL\n${compressedErr}` });

      // 1 surgical repair round if fixer member is available and thread is not aborted
      if (!this.aborted && !context.signal.aborted && this.fixerMember && this.modelFor) {
        repairAttempted = true;
        const fixer = this.fixerMember;
        const fixerChoice = this.modelFor(fixer.agent, fixer.key);
        const seatName = fixer.key === fixer.agent ? undefined : fixer.name;
        const fixPrompt = isTr
          ? `Takım çalışması sonrası "${testCmd}" komutu şu hatayı verdi:\n${compressedErr}\n\nSadece bu hatayı düzeltecek minimal yamayı uygula ve 2 cümleyle açıkla.`
          : `After team changes, "${testCmd}" failed with:\n${compressedErr}\n\nApply the minimal fix and explain in 2 sentences.`;

        await executeAgentTurn({
          agent: fixer.agent,
          member: seatName,
          model: fixerChoice.model,
          effort: fixerChoice.effort,
          roleLabel: isTr ? 'Onarım & Doğrulama' : 'Surgical Fixer',
          prompt: fixPrompt,
          cwd: context.cwd,
          images: context.images,
          allowEdits: true,
          onEvent: context.onEvent,
          isTr,
          threadId: this.id,
          signal: context.signal,
          onToolApproval: context.onToolApproval,
        });

        this.status = 'completed';
      } else {
        this.status = this.aborted || context.signal.aborted ? 'aborted' : 'failed';
      }
    }

    context.onEvent({
      type: 'thread_done',
      threadId: this.id,
      threadType: 'verification',
      status: this.status,
      summary: verifyRes.ok
        ? isTr
          ? 'Doğrulama başarıyla geçti.'
          : 'Verification passed successfully.'
        : isTr
        ? 'Doğrulama hataları tespit edildi.'
        : 'Verification issues detected.',
      timestamp: new Date().toISOString(),
    } as any);

    return {
      verified: verifyRes.ok,
      testCmd,
      output: verifyRes.output,
      repairAttempted,
      status: this.status,
    };
  }
}
