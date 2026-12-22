import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { VerificationThread } from '../engine/threads/VerificationThread.js';
import { SynthesisThread } from '../engine/threads/SynthesisThread.js';
import { AdapterFactory } from '../adapters/factory.js';
import { MockCliAdapter } from '../adapters/mock.js';
import { buildTeamMembers } from '../engine/teamChat.js';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const scratchDir = () => mkdtempSync(join(tmpdir(), 'thread-test-'));

describe('VerificationThread & SynthesisThread Suite', () => {
  it('VerificationThread completes cleanly when no test command detected', async () => {
    const thread = new VerificationThread();
    const abortCtrl = new AbortController();
    const events: any[] = [];

    const result = await thread.run({
      cwd: scratchDir(),
      isTr: true,
      signal: abortCtrl.signal,
      onEvent: (e) => events.push(e),
    });

    assert.strictEqual(result.status, 'completed');
    assert.strictEqual(result.verified, true);
    assert.strictEqual(result.repairAttempted, false);
  });

  it('SynthesisThread consolidates discussion and generates clean final summary', async () => {
    AdapterFactory.registerAdapter('claude', () => new MockCliAdapter('claude'));

    const members = buildTeamMembers(['claude', 'agy']);
    const byKey = new Map(members.map((m) => [m.key, m]));
    const thread = new SynthesisThread({
      openerSeat: members[0],
      effectivePrompt: 'Explain how authentication works',
      conversation: [
        { agent: 'claude', text: 'I examined auth.ts and JWT tokens are verified.', files: [] },
        { agent: 'agy', text: 'Looks good, refresh tokens are also supported.', files: ['auth.ts'] },
      ],
      allTouchedFiles: ['auth.ts'],
      byKey,
      modelFor: () => ({ model: 'default' }),
    });

    const abortCtrl = new AbortController();
    const events: any[] = [];

    const result = await thread.run({
      cwd: scratchDir(),
      isTr: true,
      signal: abortCtrl.signal,
      onEvent: (e) => events.push(e),
    });

    assert.strictEqual(result.status, 'completed');
    assert.ok(result.summary.length > 0);

    const startEvent = events.find((e) => e.type === 'thread_start');
    const doneEvent = events.find((e) => e.type === 'thread_done');
    const agentDone = events.find((e) => e.type === 'agent_done');

    assert.ok(startEvent, 'emits thread_start');
    assert.strictEqual(startEvent.threadType, 'synthesis');
    assert.ok(doneEvent, 'emits thread_done');
    assert.strictEqual(doneEvent.threadType, 'synthesis');
    assert.ok(agentDone?.isSummary, 'summary agent_done flag preserved');
  });
});
