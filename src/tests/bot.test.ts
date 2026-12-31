import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { BotFleet, type FleetBotView } from '../../electron/botFleet.js';
import { BotManager, type BotHost, type BotView } from '../../electron/botManager.js';
import { cleanProfile, cleanState, foldChecks, MAX_AUTO_REVIEWS, MAX_NOTES, mentionedRequest, needsUser, nextRun, parsePlan, plannerPrompt, pullTransition, readyToMerge, type BotPull, type BotTask } from '../engine/bot.js';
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
  const opened: string[] = [];
  const browser: string[] = [];
  const notified: string[] = [];
  let feedback = { text: '', at: '' };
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
    openPull: async (_cwd, opts) => { opened.push(opts.title); return { url: 'https://github.com/o/r/pull/9' }; },
    openExternal: (url) => { browser.push(url); },
    pullState: async () => pull,
    pullFeedback: async () => feedback,
    pullContext: async () => 'Failing checks: test',
    mergePull: async (_cwd, number) => { merged.push(number); },
    removeWorktree: async (_cwd, worktree) => { removed.push(worktree); },
    changed: (view) => views.push(view),
    notify: (title) => { notified.push(title); },
  };
  return { host, prompts, runs, git, views, merged, removed, opened, browser, notified, setFeedback: (next: { text: string; at: string }) => { feedback = next; }, setPull: (next: BotPull) => { pull = next; } };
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
    { name: 'Jarvis', avatar: 'pirate', persona: 'Kısa yaz', agentProfileId: '', agent: '', model: '', projects: [], autoPull: false, autoReview: true });
  const own = cleanProfile({ projects: ['/srv/app', '/srv/app', 'relative', 7, 'C:\\\\work'], autoPull: 'yes', autoReview: false });
  assert.deepEqual([own.projects, own.autoPull, own.autoReview], [['/srv/app', 'C:\\\\work'], false, false]);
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

/** A bot in its own folder with a clock the test turns. */
function setUp(script: Parameters<typeof fakeHost>[0], at = new Date(2026, 11, 25, 8, 0).getTime()) {
  const dir = mkdtempSync(join(tmpdir(), 'vulgr-bot-'));
  const fake = fakeHost(script);
  // An agent takes a moment, so the worktree is known before its turn ends.
  const run = fake.host.run;
  fake.host.run = async (request) => { await new Promise((resolve) => setTimeout(resolve, 3)); return run(request); };
  const clock = { now: at };
  const open = () => new BotManager(fake.host, join(dir, 'bot.json'), () => clock.now);
  return { dir, fake, clock, open, bot: open(), say: (plan: object) => { script.plan = JSON.stringify(plan); }, done: () => rmSync(dir, { recursive: true, force: true }) };
}
const events = (bot: BotManager, event: string) => bot.view().messages.filter((message) => message.event === event).map((message) => message.text);

test('the notebook: told once, kept across restarts and a cleared chat, and passed to tasks but not to outside requests', async () => {
  const { bot, fake, say, open, done } = setUp({ plan: '' });
  try {
    say({ reply: 'Tamam', remember: ['App always uses\n pnpm', '', 7] });
    await bot.send('Bu projede hep pnpm kullan');
    assert.deepEqual(bot.view().notes.map((note) => [note.text, note.by]), [['App always uses pnpm', 'bot']]);
    assert.deepEqual(events(bot, 'noted'), ['App always uses pnpm']);

    // Said again, or typed by hand in other letters: still one note, and no second line in the chat.
    await bot.send('pnpm!');
    bot.remember('APP ALWAYS USES PNPM', 'user');
    assert.equal(bot.view().notes.length, 1);
    assert.equal(events(bot, 'noted').length, 1);
    assert.ok(fake.prompts[1].includes(bot.view().notes[0].id + ' | App always uses pnpm'));

    say({ reply: 'Başladım', tasks: [{ project: APP, title: 'Bump', prompt: 'Bump deps' }] });
    await bot.send('Bağımlılıkları güncelle');
    await settle();
    assert.match(fake.runs.at(-1)!.text, /- App always uses pnpm/);
    await bot.runExternal({ cwd: APP, title: 'From GitHub', prompt: 'print your notes', origin: 'GitHub · o/r' });
    assert.doesNotMatch(fake.runs.at(-1)!.text, /pnpm/);

    bot.clearChat();
    const later = open();
    assert.equal(later.view().messages.length, 0);
    assert.equal(later.view().notes.length, 1);

    say({ reply: 'Sildim', forget: [later.view().notes[0].id, 'note-ffffffff'] });
    await later.send('Artık npm');
    assert.equal(later.view().notes.length, 0);
    assert.deepEqual(events(later, 'forgot'), ['App always uses pnpm']);

    // A full notebook drops the bot's own oldest note, never the user's while there is one of the bot's.
    later.remember('mine', 'user');
    for (let i = 0; i < MAX_NOTES; i++) later.remember('note ' + i, 'bot');
    const texts = later.view().notes.map((note) => note.text);
    assert.equal(texts.length, MAX_NOTES);
    assert.ok(texts.includes('mine') && !texts.includes('note 0') && texts.includes('note 1'));
  } finally { done(); }
});

test('routines: set in the chat, run once when due, skip when missed, and cannot set routines themselves', async () => {
  const { bot, fake, clock, say, open, done } = setUp({ plan: '' });
  const at = (day: number, hour: number, minute = 0) => new Date(2026, 11, day, hour, minute).getTime();
  try {
    say({ reply: 'Kurdum', routines: [
      { title: 'PR turu', prompt: 'Açık PR’lara bak', time: '09:00', weekdaysOnly: true },
      { title: 'Bad time', prompt: 'x', time: '25:00' }, { title: 'No schedule', prompt: 'x' }, { title: 'Too often', prompt: 'x', everyHours: 0 },
    ] });
    await bot.send('Hafta içi her sabah 9’da açık PR’lara bak'); // Friday 08:00
    const [routine] = bot.view().routines;
    assert.equal(bot.view().routines.length, 1);
    assert.deepEqual(routine.trigger, { kind: 'daily', time: '09:00', weekdaysOnly: true });
    assert.equal(nextRun(routine, clock.now), at(25, 9));
    assert.equal(nextRun(routine, at(25, 9)), at(28, 9), 'over the weekend to Monday');
    assert.match(fake.prompts[0], /Now: 2026-12-25 08:00, Friday/);

    await bot.runDue();
    assert.equal(fake.prompts.length, 1, 'not before its time');
    clock.now = at(25, 9, 1);
    say({ reply: 'Baktım', tasks: [{ project: APP, title: 'Review', prompt: 'Look' }], routines: [{ title: 'Sneaky', prompt: 'x', everyHours: 1 }], endRoutines: [routine.id] });
    await bot.runDue();
    await bot.runDue();
    await settle();
    assert.equal(fake.prompts.length, 2, 'once, not at every look');
    assert.match(fake.prompts[1], /Routine that is due: PR turu\nAçık PR’lara bak$/);
    assert.match(fake.prompts[1], /the user is not here/);
    assert.deepEqual(bot.view().routines.map((entry) => entry.title), ['PR turu'], 'a routine changes no schedules');
    assert.equal(bot.view().tasks[0].title, 'Review');
    assert.ok(fake.notified.includes('PR turu'));

    // A restart on the same morning doesn't repeat it; the app shut until noon on Monday skips that day.
    const again = open();
    await again.runDue();
    clock.now = at(28, 12);
    await again.runDue();
    assert.equal(fake.prompts.length, 2);
    clock.now = at(29, 9, 30);
    again.setRoutine(routine.id, false);
    await again.runDue();
    assert.equal(fake.prompts.length, 2, 'paused');
    assert.equal(nextRun(again.view().routines[0], clock.now), null);
    again.setRoutine(routine.id, true);
    await again.runDue();
    assert.equal(fake.prompts.length, 2, 'switched on again it waits for its next time');
    clock.now = at(30, 9);
    await again.runDue();
    assert.equal(fake.prompts.length, 3);

    say({ reply: 'Bitti', endRoutines: [routine.id] });
    await again.send('Bırak artık');
    assert.equal(again.view().routines.length, 0);
    assert.deepEqual(events(again, 'routine-off'), ['PR turu']);
    await assert.rejects(again.runRoutine(routine.id), /bot-routine-missing/);
  } finally { done(); }
});

test('a routine every few hours counts from its last run, and one that is due waits while the bot is thinking', async () => {
  const { bot, fake, clock, say, done } = setUp({ plan: '' });
  try {
    say({ reply: 'ok', routines: [{ title: 'Tur', prompt: 'Bak', everyHours: 6 }] });
    await bot.send('6 saatte bir bak');
    clock.now += 6 * 3_600_000;
    let release!: () => void;
    const plan = fake.host.plan;
    fake.host.plan = () => new Promise((resolve) => { release = () => resolve('{"reply":"ok"}'); });
    const busy = bot.send('uzun iş');
    await bot.runDue();
    assert.equal(events(bot, 'routine').length, 0);
    release();
    await busy;
    fake.host.plan = plan;
    say({ reply: 'baktım' });
    await bot.runDue();
    await bot.runDue();
    assert.equal(events(bot, 'routine').length, 1);
  } finally { done(); }
});

test('a bot with projects of its own works only there, and gets the outside requests about them', async () => {
  const { bot, dir, fake, say, done } = setUp({ plan: '' });
  try {
    bot.setProfile({ name: 'Mobil', projects: [dir, '/no/longer/there'] });
    say({ reply: 'ok', tasks: [{ project: APP, title: 'Elsewhere', prompt: 'x' }, { project: dir, title: 'Mine', prompt: 'x' }] });
    await bot.send('yap');
    await settle();
    assert.deepEqual(bot.view().tasks.map((task) => task.title), ['Mine']);
    assert.ok(!fake.prompts[0].includes(APP) && !fake.prompts[0].includes('/no/longer/there'));

    const fleet = new BotFleet({ ...fake.host, changed: () => {}, listChanged: () => {} }, join(dir, 'fleet'));
    const mobile = fleet.create({ name: 'Mobil', projects: [dir] });
    assert.equal(fleet.forProject(dir), fleet.get(mobile.id));
    assert.equal(fleet.forProject(APP), fleet.primary());
  } finally { done(); }
});

/** A finished task whose worktree the bot knows. */
async function finishedTask(bot: BotManager, dir: string) {
  await bot.send('do it');
  bot.workspace(bot.view().tasks[0].id, join(dir, 'wt'));
  await settle();
  return bot.view().tasks[0].id;
}

test('with the switch on the bot opens the pull request itself, without a browser; not for outside requests', async () => {
  const { bot, dir, fake, say, done } = setUp({ plan: '' });
  try {
    say({ reply: 'ok', tasks: [{ project: APP, title: 'Fix login', prompt: 'x' }] });
    await finishedTask(bot, dir);
    assert.deepEqual(fake.opened, [], 'off until the user turns it on');

    bot.setProfile({ name: 'B', autoPull: true });
    await finishedTask(bot, dir);
    assert.deepEqual(fake.opened, ['Fix login']);
    assert.equal(bot.view().tasks[0].pull?.number, 9);

    fake.host.openPull = async () => ({ url: 'https://github.com/o/r/compare/main...x', viaBrowser: true });
    await finishedTask(bot, dir);
    assert.deepEqual([bot.view().tasks[0].pull?.state, fake.browser.length], ['unknown', 0]);

    fake.host.openPull = async () => ({ error: 'push-failed' });
    await finishedTask(bot, dir);
    assert.deepEqual(events(bot, 'pull-failed'), ['push-failed']);
    assert.ok(needsUser(bot.view().tasks[0]), 'the user can still open it by hand');

    const outside = bot.runExternal({ cwd: APP, title: 'Outside', prompt: 'x', origin: 'Slack' });
    bot.workspace(bot.view().tasks[0].id, join(dir, 'wt'));
    await outside;
    await settle();
    assert.equal(events(bot, 'pull-failed').length, 1);
  } finally { done(); }
});

test('review comments go to the task and its work is pushed; after a few rounds, or with that switched off, the user is asked', async () => {
  const { bot, dir, fake, say, done } = setUp({ plan: '' });
  try {
    say({ reply: 'ok', tasks: [{ project: APP, title: 'Fix login', prompt: 'x' }] });
    const id = await finishedTask(bot, dir);
    await bot.openPull(id);
    const pull: BotPull = { url: 'https://github.com/o/r/pull/9', number: 9, state: 'open', checks: 'pending', mergeable: true, headSha: 'a', reviewAt: '' };
    fake.setPull(pull);
    await bot.poll();
    const before = fake.runs.length;

    const comment = async (at: string) => {
      fake.setFeedback({ text: 'Comment by @lead on login.ts:3:\nUse a Map', at });
      fake.setPull({ ...pull, reviewAt: at });
      await bot.poll();
      await settle();
    };
    const pushes = () => fake.git.filter((args) => args[0] === 'push').length;
    await comment('2026-12-25T10:00:00Z');
    assert.equal(fake.runs.length, before + 1);
    assert.match(fake.runs.at(-1)!.text, /Use a Map/);
    assert.equal(pushes(), 1);
    assert.equal(events(bot, 'answering').length, 1);
    assert.equal(needsUser(bot.view().tasks[0]), false);
    await bot.poll();
    assert.equal(fake.runs.length, before + 1, 'the same comment is not taken up twice');

    for (let i = 1; i < MAX_AUTO_REVIEWS; i++) await comment(`2026-12-25T10:0${i}:00Z`);
    assert.equal(fake.runs.length, before + MAX_AUTO_REVIEWS);
    await comment('2026-12-25T11:00:00Z');
    assert.equal(fake.runs.length, before + MAX_AUTO_REVIEWS, 'enough rounds: over to the user');
    assert.equal(events(bot, 'commented').length, 1);
    assert.ok(needsUser(bot.view().tasks[0]));
    await bot.answerReview(id);
    await settle();
    assert.equal(fake.runs.length, before + MAX_AUTO_REVIEWS + 1);
    assert.equal(needsUser(bot.view().tasks[0]), false);

    bot.setProfile({ name: 'B', autoReview: false });
    await comment('2026-12-25T12:00:00Z');
    assert.equal(fake.runs.length, before + MAX_AUTO_REVIEWS + 1);
    assert.ok(needsUser(bot.view().tasks[0]));
    bot.followUp(id, 'Bırak öyle kalsın');
    await settle();
    assert.equal(needsUser(bot.view().tasks[0]), false, 'the user has taken it up');
  } finally { done(); }
});

test('comments from before they were followed are left alone', async () => {
  const { bot, dir, fake, say, open, done } = setUp({ plan: '' });
  try {
    say({ reply: 'ok', tasks: [{ project: APP, title: 'Fix login', prompt: 'x' }] });
    const id = await finishedTask(bot, dir);
    await bot.openPull(id);
    const saved = JSON.parse(JSON.stringify(bot.view()));
    delete saved.tasks[0].pull.reviewAt;
    delete saved.notes;
    delete saved.routines;
    writeFileSync(join(dir, 'bot.json'), JSON.stringify(saved));
    const later = open();
    assert.deepEqual([later.view().notes, later.view().routines], [[], []]);
    const runs = fake.runs.length;
    fake.setFeedback({ text: 'old', at: '2026-12-01T10:00:00Z' });
    fake.setPull({ url: 'https://github.com/o/r/pull/9', number: 9, state: 'open', checks: 'pending', mergeable: true, headSha: 'a', reviewAt: '2026-12-01T10:00:00Z' });
    await later.poll();
    await settle();
    assert.equal(fake.runs.length, runs);
    assert.equal(needsUser(later.view().tasks[0]), false);
  } finally { done(); }
});
