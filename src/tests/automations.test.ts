import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { cleanAutomation, githubEvents, scheduleDue, unseenEvents, type Automation } from '../engine/automations.js';
import { AutomationScheduler } from '../../electron/automationScheduler.js';
import type { GitHubRepositoryStatus, SubchatTurn } from '../types/subchat.js';

const id = 'auto-' + '1'.repeat(8) + '-1111-1111-1111-' + '1'.repeat(12);
const at = (text: string) => new Date(text);
const base = (trigger: Automation['trigger'], createdAt = at('2026-12-14T00:00:00').getTime()): Automation =>
  ({ id, name: 'Nightly', cwd: '/repo', prompt: 'Do it', trigger, enabled: true, createdAt });

test('automations are cleaned before they are saved', () => {
  assert.equal(cleanAutomation({ ...base({ kind: 'daily', time: '25:00', weekdaysOnly: false }) }), null);
  assert.equal(cleanAutomation({ ...base({ kind: 'daily', time: '09:00', weekdaysOnly: false }), prompt: ' ' }), null, 'scheduled runs need a prompt');
  assert.ok(cleanAutomation({ ...base({ kind: 'pull-opened' }), prompt: '' }), 'GitHub triggers bring their own task');
  assert.equal(cleanAutomation({ ...base({ kind: 'interval', hours: 0 }) }), null);
  assert.equal(cleanAutomation({ ...base({ kind: 'interval', hours: 2 }), id: 'x' }), null);
});

test('a daily automation runs once per slot, skips weekends when asked, and does not run hours late', () => {
  const daily = base({ kind: 'daily', time: '09:00', weekdaysOnly: true });
  assert.ok(scheduleDue(daily, undefined, at('2026-12-15T09:00:30')));
  assert.ok(!scheduleDue(daily, at('2026-12-15T09:00:30').getTime(), at('2026-12-15T09:20:00')), 'already ran this slot');
  assert.ok(!scheduleDue(daily, undefined, at('2026-12-15T08:59:00')), 'yesterday\'s slot is long past');
  assert.ok(!scheduleDue(daily, undefined, at('2026-12-15T11:30:00')), 'missed by over an hour');
  assert.ok(!scheduleDue(daily, undefined, at('2026-12-19T09:05:00')), 'Saturday');
  const interval = base({ kind: 'interval', hours: 6 }, at('2026-12-15T00:00:00').getTime());
  assert.ok(!scheduleDue(interval, undefined, at('2026-12-15T05:59:00')));
  assert.ok(scheduleDue(interval, undefined, at('2026-12-15T06:00:00')));
});

const status = (pulls: number[], failed: number[]): GitHubRepositoryStatus => ({
  repository: 'o/r', branch: 'main',
  pulls: { items: pulls.map((number) => ({ number, title: 't', branch: 'b', draft: false, updatedAt: '', url: '' })) },
  issues: { items: [] },
  workflows: { items: failed.map((n) => ({ id: n, number: n, attempt: 1, name: 'CI', title: 'Add search', event: 'push', branch: 'main', sha: 'a', startedAt: '', status: 'completed', conclusion: 'failure', updatedAt: '', url: '' })) },
});

test('GitHub triggers record what is open first, then react only to new items', () => {
  const first = unseenEvents(githubEvents({ kind: 'pull-opened' }, status([1, 2], []))!, undefined);
  assert.deepEqual(first.fresh, []);
  const second = unseenEvents(githubEvents({ kind: 'pull-opened' }, status([3, 1], []))!, first.seen);
  assert.deepEqual(second.fresh.map((event) => event.subject), ['PR #3']);
  assert.deepEqual(second.fresh[0].source, { kind: 'pull', repository: 'o/r', number: 3 });
  const ci = githubEvents({ kind: 'ci-failed' }, status([], [9]))!;
  assert.deepEqual(ci[0].source, { kind: 'workflow', repository: 'o/r', runId: 9, attempt: 1 });
  assert.equal(githubEvents({ kind: 'pull-opened' }, { ...status([], []), pulls: { items: [], error: 'x' } }), null);
});

test('the scheduler starts due runs in their own task, records results, and reacts to new pull requests', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'vulgr-automation-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  let now = at('2026-12-15T09:00:10').getTime();
  let pulls = [1];
  const requests: SubchatTurn[] = [];
  const finished: string[] = [];
  const automations: Automation[] = [
    base({ kind: 'daily', time: '09:00', weekdaysOnly: false }),
    { ...base({ kind: 'pull-opened' }), id: id.replace(/1/g, '2'), name: 'Review', prompt: '' },
  ];
  const scheduler = new AutomationScheduler({
    automations: () => automations,
    run: async (request) => { requests.push(request); return { status: 'done', text: 'ok ' + request.source?.kind }; },
    stop: () => {},
    repositoryStatus: async () => status(pulls, []),
    notify: (run) => finished.push(run.subject),
    changed: () => {},
    lang: () => 'en',
  }, join(dir, 'state.json'), () => now);

  await scheduler.tick();
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(requests.map((r) => r.source), [{ kind: 'task', title: 'Nightly' }], 'open PRs are only recorded on the first look');
  assert.equal(scheduler.runs()[0].status, 'done');
  assert.equal(scheduler.runs()[0].text, 'ok task');

  now += 6 * 60_000;
  pulls = [2, 1];
  await scheduler.tick();
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(requests.slice(1).map((r) => r.source), [{ kind: 'pull', repository: 'o/r', number: 2 }]);
  assert.deepEqual(finished, ['Daily 09:00', 'PR #2']);
  assert.match(requests[1].id, /^subchat-[a-f0-9-]{36}$/);
});
