import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { DiscussionThread } from '../engine/threads/DiscussionThread.js';
import { AdapterFactory } from '../adapters/factory.js';
import { MockCliAdapter } from '../adapters/mock.js';
import { buildTeamMembers, type TeamChatEvent } from '../engine/teamChat.js';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const scratchDir = () => mkdtempSync(join(tmpdir(), 'disc-thread-'));

describe('DiscussionThread Suite', () => {
  it('runs multi-turn collaborative discussion and emits thread lifecycle events', async () => {
    AdapterFactory.registerAdapter('claude', () => new MockCliAdapter('claude'));
    AdapterFactory.registerAdapter('agy', () => new MockCliAdapter('agy'));

    const members = buildTeamMembers(['claude', 'agy']);
    const thread = new DiscussionThread({
      members,
      effectivePrompt: 'Build a login system',
      memorySnippet: '',
      compactHistory: '',
      modelFor: () => ({ model: 'default' }),
      maxTurns: 2,
    });

    const events: any[] = [];
    const abortCtrl = new AbortController();

    const result = await thread.run({
      cwd: scratchDir(),
      isTr: true,
      signal: abortCtrl.signal,
      onEvent: (e) => events.push(e),
    });

    assert.strictEqual(result.status, 'completed');
    assert.strictEqual(result.conversation.length, 2);
    assert.strictEqual(thread.getItems().length, 2);

    const startEvent = events.find((e) => e.type === 'thread_start');
    const doneEvent = events.find((e) => e.type === 'thread_done');

    assert.ok(startEvent, 'thread_start event emitted');
    assert.strictEqual(startEvent.threadId, thread.id);
    assert.strictEqual(startEvent.threadType, 'discussion');

    assert.ok(doneEvent, 'thread_done event emitted');
    assert.strictEqual(doneEvent.threadId, thread.id);
    assert.strictEqual(doneEvent.status, 'completed');
  });

  it('aborts discussion cleanly when signal is aborted', async () => {
    AdapterFactory.registerAdapter('claude', () => new MockCliAdapter('claude'));
    AdapterFactory.registerAdapter('agy', () => new MockCliAdapter('agy'));

    const members = buildTeamMembers(['claude', 'agy']);
    const thread = new DiscussionThread({
      members,
      effectivePrompt: 'Test task',
      memorySnippet: '',
      compactHistory: '',
      modelFor: () => ({ model: 'default' }),
      maxTurns: 4,
    });

    const events: any[] = [];
    const abortCtrl = new AbortController();
    abortCtrl.abort();

    const result = await thread.run({
      cwd: scratchDir(),
      isTr: true,
      signal: abortCtrl.signal,
      onEvent: (e) => events.push(e),
    });

    assert.strictEqual(result.status, 'aborted');
    assert.strictEqual(result.conversation.length, 0);
  });
});
