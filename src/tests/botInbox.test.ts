import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BotInbox, type BotTask } from '../engine/botInbox.js';

const task = (id: string, hookId: string): BotTask => ({
  id, hookId, provider: 'slack', title: 'bump deps', text: 'bump deps', url: null, repository: null, author: 'sam', createdAt: 1,
});

test('the inbox claims only tasks for hooks linked here and reports each result', async () => {
  const calls: string[] = [];
  const results: unknown[] = [];
  const fetchImpl: typeof fetch = async (input, init) => {
    const path = String(input).replace('https://sync.test/v1/bots', '');
    calls.push((init?.method || 'GET') + ' ' + path);
    if (path === '/tasks') return Response.json({ tasks: [task('bt_1', 'bh_here'), task('bt_2', 'bh_elsewhere'), task('bt_3', 'bh_here')] });
    if (path === '/tasks/bt_3/claim') return Response.json({ error: 'task already taken' }, { status: 409 });
    if (path.endsWith('/result')) results.push(JSON.parse(String(init?.body)));
    return Response.json({ ok: true });
  };
  const ran: string[] = [];
  const inbox = new BotInbox({
    baseUrl: () => 'https://sync.test/', token: async () => 'gho_x', fetchImpl,
    projectFor: (hookId) => (hookId === 'bh_here' ? '/repo' : null),
    run: async (t, cwd) => { ran.push(t.id + '@' + cwd); return { status: 'done', text: 'ok' }; },
  });
  assert.equal(await inbox.poll(), 1);
  await new Promise((resolve) => setTimeout(resolve, 10));
  assert.deepEqual(ran, ['bt_1@/repo']);
  assert.ok(!calls.includes('POST /tasks/bt_2/claim'), 'tasks for other computers stay queued');
  assert.deepEqual(results, [{ status: 'done', text: 'ok' }]);
});

test('the inbox stays quiet when sync is off', async () => {
  const inbox = new BotInbox({
    baseUrl: () => '', token: async () => null, projectFor: () => '/repo',
    run: async () => assert.fail('nothing to run'), fetchImpl: async () => assert.fail('no request'),
  });
  assert.equal(await inbox.poll(), 0);
  await assert.rejects(inbox.hooks(), /sync-off/);
});
