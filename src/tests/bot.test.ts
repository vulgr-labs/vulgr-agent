import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { BotFleet, type FleetBotView } from '../../electron/botFleet.js';
import { BotManager, type BotHost, type BotView } from '../../electron/botManager.js';
import { cleanProfile, cleanState, foldChecks, mentionedRequest, needsUser, parsePlan, plannerPrompt, pullTransition, readyToMerge, type BotPull, type BotTask } from '../engine/bot.js';
import type { SubchatResult, SubchatTurn } from '../types/subchat.js';

const APP = join(tmpdir(), 'vulgr-bot-app');
const API = join(tmpdir(), 'vulgr-bot-api');
const ID = 'subchat-11111111-1111-1111-1111-111111111111';

test('the plan keeps only listed projects and known tasks, and survives prose around the JSON', () => {
  const answer = 'Sure:\n```json\n' + JSON.stringify({
    reply: 'Started two',
    tasks: [
      { project: APP, title: 'Fix login', prompt: 'Fix the redirect loop' },
      { project: 'vulgr-bot-api', title: 'By name', prompt: 'Matched by folder name' },
      { project: '/etc', title: 'Nope', prompt: 'Not a listed project' },
      { project: APP, title: '', prompt: 'No title' },
    ],
    followUps: [{ task: ID, message: 'Also add a test' }, { task: 'subchat-unknown', message: 'x' }],
    stop: [ID, 'other'],
  }) + '\n```\nDone {not json}';
  const plan = parsePlan(answer, [APP, API], [ID]);
  assert.equal(plan.reply, 'Started two');
  assert.deepEqual(plan.tasks.map((t) => [t.project, t.title]), [[APP, 'Fix login'], [API, 'By name']]);
  assert.deepEqual(plan.followUps, [{ task: ID, message: 'Also add a test' }]);
  assert.deepEqual(plan.stop, [ID]);
});

test('an answer without JSON becomes a plain reply', () => {
  const plan = parsePlan('Which project do you mean?', [APP], []);
  assert.equal(plan.reply, 'Which project do you mean?');
  assert.equal(plan.tasks.length, 0);
});

test('the planner prompt lists projects, tasks and the focused task', () => {
  const task: BotTask = { id: ID, title: 'Fix login', cwd: APP, prompt: 'p', status: 'done', fixes: 0, createdAt: Date.now(), updatedAt: Date.now() };
  const prompt = plannerPrompt({ tr: true, projects: [APP], tasks: [task], history: [], message: 'şunu da ekle', focusTask: task });
  assert.match(prompt, /Turkish/);
  assert.ok(prompt.includes(APP));
  assert.ok(prompt.includes(ID + ' | vulgr-bot-app | done'));
  assert.ok(prompt.includes('replying about task ' + ID));
});

test('checks fold into one state, and pull request changes become events', () => {
  assert.equal(foldChecks([]), 'none');
  assert.equal(foldChecks([{ status: 'completed', conclusion: 'success' }, { status: 'in_progress', conclusion: null }]), 'pending');
  assert.equal(foldChecks([{ status: 'completed', conclusion: 'failure' }, { status: 'queued', conclusion: null }]), 'failing');
  assert.equal(foldChecks([{ status: 'completed', conclusion: 'success' }, { status: 'completed', conclusion: 'skipped' }]), 'passing');

  const open: BotPull = { url: 'u', number: 3, state: 'open', checks: 'pending', mergeable: null, headSha: 'a' };
  assert.equal(pullTransition(open, { ...open, checks: 'passing', mergeable: true }), 'ready');
  assert.equal(pullTransition({ ...open, checks: 'passing' }, { ...open, checks: 'passing' }), null);
  assert.equal(pullTransition(open, { ...open, checks: 'failing' }), 'checks-failed');
  assert.equal(pullTransition({ ...open, checks: 'failing' }, { ...open, checks: 'failing' }), null);
  assert.equal(pullTransition({ ...open, checks: 'failing' }, { ...open, checks: 'failing', headSha: 'b' }), 'checks-failed');
  assert.equal(pullTransition(open, { ...open, state: 'merged' }), 'merged');
  assert.equal(readyToMerge({ ...open, checks: 'passing', mergeable: false }), false);
});

test('a task needs the user when it failed, has changes without a pull request, or is ready to merge', () => {
  const base: BotTask = { id: ID, title: 't', cwd: APP, prompt: 'p', status: 'done', fixes: 0, createdAt: 0, updatedAt: 0 };
  assert.equal(needsUser({ ...base, changed: true }), true);
  assert.equal(needsUser({ ...base, changed: false }), false);
  assert.equal(needsUser({ ...base, status: 'error' }), true);
  assert.equal(needsUser({ ...base, pull: { url: 'u', number: 1, state: 'open', checks: 'pending', mergeable: null } }), false);
  assert.equal(needsUser({ ...base, pull: { url: 'u', number: 1, state: 'open', checks: 'passing', mergeable: true } }), true);
});

test('saved state is cleaned: running tasks become stopped, junk is dropped', () => {
  const state = cleanState({
    messages: [{ id: 'm', at: 1, role: 'user', text: 'hi' }, { id: 'x', role: 'hacker', text: 'no', at: 1 }],
    tasks: [{ id: ID, title: 't', cwd: APP, status: 'running' }, { id: '../etc', title: 't', cwd: APP }],
  });
  assert.equal(state.messages.length, 1);
  assert.equal(state.tasks.length, 1);
  assert.equal(state.tasks[0].status, 'stopped');
  assert.equal(state.tasks[0].fixes, 0);
});

/** A host whose agent, git and GitHub are scripted. */
function fakeHost(script: { plan: string; run?: (request: SubchatTurn) => SubchatResult }) {
  const runs: SubchatTurn[] = [];
  const prompts: string[] = [];
  const git: string[][] = [];
  const views: BotView[] = [];
  let pull: BotPull = { url: 'https://github.com/o/r/pull/9', number: 9, state: 'open', checks: 'failing', mergeable: true, headSha: 'a' };
  const merged: number[] = [];
  const removed: string[] = [];
  const host: BotHost = {
    projects: () => [APP],
    lang: () => 'en',
    plan: async (prompt) => { prompts.push(prompt); return script.plan; },
    run: async (request) => { runs.push(request); return script.run ? script.run(request) : { status: 'done', text: 'Changed login.ts; tests pass.' }; },
    stop: () => {},
    remembers: () => true,
    git: async (_cwd, args) => {
      git.push(args);
      if (args[0] === 'rev-parse') return 'vulgr-agent/x\n';
      if (args[0] === 'status') return '';
      if (args[0] === 'config') return 'base123\n';
      if (args[0] === 'rev-list') return '2\n';
      if (args[0] === 'symbolic-ref') return 'origin/main\n';
      return '';
    },
    openPull: async () => ({ url: 'https://github.com/o/r/pull/9' }),
    openExternal: () => {},
    pullState: async () => pull,
    pullContext: async () => 'Failing checks: test',
    mergePull: async (_cwd, number) => { merged.push(number); },
    removeWorktree: async (_cwd, worktree) => { removed.push(worktree); },
    changed: (view) => views.push(view),
    notify: () => {},
  };
  return { host, prompts, runs, git, views, merged, removed, setPull: (next: BotPull) => { pull = next; } };
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 20));

test('a message starts tasks; a finished task opens a pull request, fixes failing checks once, then merges', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'vulgr-bot-'));
  try {
    const fake = fakeHost({ plan: JSON.stringify({ reply: 'On it', tasks: [{ project: APP, title: 'Fix login', prompt: 'Fix the loop' }] }) });
    const bot = new BotManager(fake.host, join(dir, 'bot.json'));
    await bot.send('Fix the login loop');
    await settle();
    const [task] = bot.view().tasks;
    assert.equal(fake.runs.length, 1);
    assert.equal(fake.runs[0].source?.kind, 'task');
    assert.match(fake.runs[0].text, /Task: Fix login/);
    bot.workspace(task.id, join(dir, 'wt'));
    // The worktree path arrives while the turn runs; here it lands after, so finish the next turn with it known.
    assert.equal(bot.view().messages.find((m) => m.role === 'bot')?.text, 'On it');

    bot.followUp(task.id, 'Also cover the logout path');
    await settle();
    const done = bot.view().tasks[0];
    assert.equal(done.status, 'done');
    assert.equal(done.changed, true);

    await bot.openPull(task.id);
    assert.equal(bot.view().tasks[0].pull?.number, 9);
    assert.ok(fake.git.some((args) => args[0] === 'symbolic-ref'));

    await bot.poll();
    await settle();
    assert.equal(bot.view().tasks[0].fixes, 1, 'failing checks go back to the task');
    assert.ok(fake.runs.at(-1)?.text.includes('Checks failed'));
    assert.ok(fake.git.some((args) => args[0] === 'push'), 'the fix is pushed to the pull request');

    fake.setPull({ url: 'https://github.com/o/r/pull/9', number: 9, state: 'open', checks: 'passing', mergeable: true, headSha: 'b' });
    await bot.poll();
    assert.ok(bot.view().messages.some((m) => m.event === 'ready'));

    await bot.merge(task.id);
    assert.deepEqual(fake.merged, [9]);
    assert.deepEqual(fake.removed, [join(dir, 'wt')]);
    assert.equal(bot.view().tasks[0].status, 'merged');

    const reloaded = new BotManager(fake.host, join(dir, 'bot.json'));
    assert.equal(reloaded.view().tasks[0].status, 'merged', 'state survives a restart');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('an outside request runs as a task and resolves with its result', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'vulgr-bot-'));
  try {
    const fake = fakeHost({ plan: '{}', run: () => ({ status: 'error', error: 'subchat-agent-unavailable' }) });
    const bot = new BotManager(fake.host, join(dir, 'bot.json'));
    const result = await bot.runExternal({ cwd: APP, title: '#7 Add a greeting', prompt: 'Add hello.txt', origin: 'GitHub · o/r' });
    assert.deepEqual(result, { status: 'error', error: 'subchat-agent-unavailable' });
    const [task] = bot.view().tasks;
    assert.equal(task.origin, 'GitHub · o/r');
    assert.equal(task.status, 'error');
    assert.ok(bot.view().messages.some((m) => m.event === 'failed' && m.taskId === task.id));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('a second message waits for the planner to answer', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'vulgr-bot-'));
  try {
    let release!: () => void;
    const fake = fakeHost({ plan: '{"reply":"ok"}' });
    fake.host.plan = () => new Promise((resolve) => { release = () => resolve('{"reply":"ok"}'); });
    const bot = new BotManager(fake.host, join(dir, 'bot.json'));
    const first = bot.send('one');
    await assert.rejects(bot.send('two'), /bot-busy/);
    release();
    await first;
    assert.equal(bot.view().thinking, false);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('the profile is cleaned, and @Name pulls out the request', () => {
  assert.deepEqual(cleanProfile({ name: '  Jarvis\u0007 ', avatar: 'pirate', color: 'sky', persona: 'Kısa yaz', agentProfileId: '../x' }),
    { name: 'Jarvis', avatar: 'pirate', persona: 'Kısa yaz', agentProfileId: '', agent: '', model: '' });
  assert.deepEqual([cleanProfile({ agent: 'codex', model: 'gpt-5.5' }).agent, cleanProfile({ agent: 'codex', model: 'gpt-5.5' }).model], ['codex', 'gpt-5.5']);
  assert.equal(cleanProfile({ agent: 'rm -rf' }).agent, '');
  assert.equal(cleanProfile({ agent: 'claude', model: '--dangerous flag' }).model, '');
  assert.equal(cleanProfile({ agent: '', model: 'opus' }).model, '');
  // Faces from before the octopuses become one of them; anything else becomes the default.
  assert.deepEqual(['axolotl', 'cat', 'rocket', 'ghost'].map((avatar) => cleanProfile({ avatar }).avatar), ['party', 'fish', 'astronaut', 'ghost']);
  assert.deepEqual(['dragon', 'constructor', 7, undefined].map((avatar) => cleanProfile({ avatar }).avatar), ['octo', 'octo', 'octo', 'octo']);
  assert.equal(cleanProfile({}).name, 'Vulgr Bot');
  assert.equal(mentionedRequest('@jarvis fix the build', 'Jarvis'), 'fix the build');
  assert.equal(mentionedRequest('@Vulgr Bot, update deps', 'Vulgr Bot'), 'update deps');
  assert.equal(mentionedRequest('@VulgrBot update deps', 'Vulgr Bot'), 'update deps');
  assert.equal(mentionedRequest('@jarvisx fix', 'Jarvis'), null);
  assert.equal(mentionedRequest('hey @jarvis fix', 'Jarvis'), null);
  assert.equal(mentionedRequest('@jarvis', 'Jarvis'), null);
});

test('the bot plans under its own name and persona', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'vulgr-bot-'));
  try {
    const fake = fakeHost({ plan: '{"reply":"ok"}' });
    const bot = new BotManager(fake.host, join(dir, 'bot.json'));
    bot.setProfile({ name: 'Jarvis', avatar: 'wizard', persona: 'Always add tests' });
    await bot.send('hi');
    assert.match(fake.prompts[0], /You are Jarvis/);
    assert.ok(fake.prompts[0].includes(JSON.stringify('Always add tests')));
    assert.equal(new BotManager(fake.host, join(dir, 'bot.json')).view().profile.avatar, 'wizard');

    // With its own CLI chosen, the bot's tasks run on it.
    bot.setProfile({ name: 'Jarvis', agent: 'codex', model: 'gpt-5.5' });
    fake.host.plan = async () => JSON.stringify({ reply: 'ok', tasks: [{ project: APP, title: 'T', prompt: 'P' }] });
    await bot.send('do it');
    await settle();
    assert.deepEqual(fake.runs.at(-1)?.engine, { agent: 'codex', model: 'gpt-5.5' });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('bots are many: the old chat stays as the first, new ones get their own file, the last one stays', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'vulgr-bot-'));
  try {
    writeFileSync(join(dir, 'bot-state.json'), JSON.stringify({ profile: { name: 'Jarvis' }, messages: [], tasks: [] }));
    const fake = fakeHost({ plan: '{"reply":"ok"}' });
    const changed: FleetBotView[] = [];
    const lists: FleetBotView[][] = [];
    const host = { ...fake.host, changed: (view: FleetBotView) => changed.push(view), listChanged: (views: FleetBotView[]) => lists.push(views) };
    const fleet = new BotFleet(host, dir);
    assert.deepEqual(fleet.list().map((bot) => [bot.id, bot.profile.name]), [['main', 'Jarvis']]);

    const pixel = fleet.create({ name: 'Pixel', avatar: 'detective' });
    assert.match(pixel.id, /^bot-[a-f0-9]{12}$/);
    assert.ok(existsSync(join(dir, 'bots', pixel.id + '.json')));
    assert.equal(lists.at(-1)?.length, 2);

    await fleet.get(pixel.id).send('hi');
    assert.ok(changed.some((view) => view.id === pixel.id && view.messages.length === 2));
    assert.equal(fleet.get('main').view().messages.length, 0);

    // A restart finds both, in order.
    const again = new BotFleet(host, dir);
    assert.deepEqual(again.list().map((bot) => bot.profile.name), ['Jarvis', 'Pixel']);
    assert.equal(again.primary().view().profile.name, 'Jarvis');

    again.remove('main');
    assert.equal(again.primary().view().profile.name, 'Pixel');
    assert.ok(!existsSync(join(dir, 'bot-state.json')));
    assert.throws(() => again.get('main'), /bot-missing/);
    // The last bot goes too: a fresh, untouched one takes its place.
    again.remove(pixel.id);
    assert.deepEqual(again.list().map((bot) => bot.id), ['main']);
    assert.equal(again.primary().view().profile.name, 'Vulgr Bot');
    assert.equal(again.primary().view().messages.length, 0);
    assert.ok(!existsSync(join(dir, 'bots', pixel.id + '.json')));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
