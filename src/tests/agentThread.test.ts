import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { AgentThread } from '../engine/threads/AgentThread.js';
import type { ThreadRunContext } from '../engine/threads/types.js';

class MockTestThread extends AgentThread<{ result: string }> {
  constructor() {
    super({ type: 'discussion', title: 'Mock Test Discussion' });
  }

  async run(context: ThreadRunContext): Promise<{ result: string }> {
    this.status = 'running';
    this.recordItem({ kind: 'message', text: 'Hello from mock thread' });
    if (this.aborted) {
      this.status = 'aborted';
      return { result: 'aborted' };
    }
    this.status = 'completed';
    return { result: 'ok' };
  }
}

describe('AgentThread Base Suite', () => {
  it('initializes with pending status and generates a thread id', () => {
    const thread = new MockTestThread();
    assert.strictEqual(thread.type, 'discussion');
    assert.strictEqual(thread.getStatus(), 'pending');
    assert.ok(thread.id.startsWith('thread-discussion-'));
    assert.strictEqual(thread.getItems().length, 0);
  });

  it('runs to completion and records items', async () => {
    const thread = new MockTestThread();
    const abortCtrl = new AbortController();
    const res = await thread.run({
      cwd: process.cwd(),
      isTr: true,
      signal: abortCtrl.signal,
      onEvent: () => {},
    });

    assert.strictEqual(res.result, 'ok');
    assert.strictEqual(thread.getStatus(), 'completed');
    assert.strictEqual(thread.getItems().length, 1);
    assert.strictEqual(thread.getItems()[0].text, 'Hello from mock thread');
    assert.strictEqual(thread.getItems()[0].threadId, thread.id);
  });

  it('handles abort correctly', () => {
    const thread = new MockTestThread();
    thread.abort();
    assert.strictEqual(thread.getStatus(), 'aborted');
  });
});
