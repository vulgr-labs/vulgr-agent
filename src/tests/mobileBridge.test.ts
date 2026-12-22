import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MobileBridge, projectKey } from '../engine/mobileBridge.js';

test('the bridge reports project names without paths and carries out answers from the phone', async () => {
  const sent: any[] = [];
  const approvals: Array<[string, boolean]> = [];
  const tasks: Array<[string, string]> = [];
  const fetchImpl: typeof fetch = async (input, init) => {
    const path = String(input).replace('https://sync.test/v1/mobile', '');
    if (path === '/feed') { sent.push(JSON.parse(String(init?.body)).feed); return Response.json({ devices: 1 }); }
    if (path === '/inbox') return Response.json({ items: [
      { kind: 'approval', requestId: 'appr-1', allow: true },
      { kind: 'task', project: projectKey('/Users/me/app'), text: 'run tests' },
      { kind: 'task', project: projectKey('/elsewhere'), text: 'ignored' },
    ] });
    return Response.json({});
  };
  const bridge = new MobileBridge({
    baseUrl: () => 'https://sync.test', token: async () => 'gho', fetchImpl,
    feed: () => ({ device: 'mac', approvals: [], runs: [], projects: ['/Users/me/app'] }),
    approve: (id, allow) => approvals.push([id, allow]),
    task: (cwd, text) => tasks.push([cwd, text]),
  });
  await bridge.tick();
  assert.deepEqual(sent[0].projects, [{ key: projectKey('/Users/me/app'), name: 'app' }]);
  assert.doesNotMatch(JSON.stringify(sent[0]), /\/Users\/me/);
  assert.deepEqual(approvals, [['appr-1', true]]);
  assert.deepEqual(tasks, [['/Users/me/app', 'run tests']]);
});

test('the bridge backs off when the server has no phone companion', async () => {
  let calls = 0;
  let now = 0;
  const bridge = new MobileBridge({
    baseUrl: () => 'https://sync.test', token: async () => 'gho',
    fetchImpl: async () => { calls++; return Response.json({ error: 'not found' }, { status: 404 }); },
    feed: () => ({ device: 'mac', approvals: [], runs: [], projects: [] }), approve: () => {}, task: () => {},
  }, () => now);
  await bridge.tick();
  now += 10_000;
  await bridge.tick();
  assert.equal(calls, 1);
});

test('the bridge speaks up when a phone is paired from somewhere else', async () => {
  let devices = 0;
  let now = 0;
  const added: number[] = [];
  const bridge = new MobileBridge({
    baseUrl: () => 'https://sync.test', token: async () => 'ghu',
    fetchImpl: async (input) => {
      const path = String(input).replace('https://sync.test/v1/mobile', '');
      if (path === '/feed') return Response.json({ devices });
      if (path === '/devices') return Response.json({ device: { id: 'md_1', name: 'Mine', createdAt: 0, lastSeenAt: null }, token: 'vm_x' }, { status: 201 });
      return Response.json({ items: [] });
    },
    feed: () => ({ device: 'mac', approvals: [], runs: [], projects: [] }), approve: () => {}, task: () => {},
    phoneAdded: (count) => added.push(count),
  }, () => now);
  const later = async () => { now += 10 * 60_000; await bridge.tick(); };
  await bridge.tick();            // first report: the baseline, no news
  devices = 1;
  await bridge.pair('Mine');      // paired here: no news either
  await later();
  assert.deepEqual(added, []);
  devices = 2;                    // paired by someone else
  await later();
  assert.deepEqual(added, [2]);
});
