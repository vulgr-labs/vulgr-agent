import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildModelExtraArgs,
  extractMentionedAgent,
  extractMentionedAgents,
  isUsageLimitReply,
  buildTeamMembers,
  parseTurnControl,
  stripTurnControl,
  TeamChatCoordinator,
  capTeamSeats,
  type TeamChatEvent,
} from '../engine/teamChat.js';
import { pipelineBatchSize } from '../engine/threads/ThreadPipelineManager.js';
import { AdapterFactory } from '../adapters/factory.js';
import { MockCliAdapter } from '../adapters/mock.js';
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { CliExecutionOptions } from '../types/index.js';

/** An empty folder: no package.json, so a team run doesn't start this repo's own test suite. */
const scratchDir = () => mkdtempSync(join(tmpdir(), 'teamchat-'));

describe('TeamChatCoordinator Suite', () => {
  it('runs Solo mode with the selected agent and emits agent_start, agent_done, and done events', async () => {
    AdapterFactory.registerAdapter('agy', () => new MockCliAdapter('agy'));
    const coordinator = new TeamChatCoordinator();
    const events: TeamChatEvent[] = [];

    await coordinator.run({
      id: 'test-solo-1',
      prompt: 'Explain the project structure',
      cwd: scratchDir(),
      mode: 'solo',
      soloAgent: 'agy',
      soloModel: 'gemini-2.5-flash',
      lang: 'tr',
      onEvent: (e) => events.push(e),
    });

    assert.ok(events.some((e) => e.type === 'agent_start' && e.agent === 'agy'));
    assert.ok(events.some((e) => e.type === 'agent_done' && e.agent === 'agy'));
    assert.ok(events.some((e) => e.type === 'done'));
  });

  it('gives an agent the team talk as background, apart from its task and history', async () => {
    const prompts: string[] = [];
    class RecordingMock extends MockCliAdapter {
      override async execute(prompt: string, options: { onStdout?: (c: string) => void } = {}) {
        prompts.push(prompt);
        options.onStdout?.('ok');
        return { exitCode: 0, stdout: 'ok', stderr: '', executionTimeMs: 1, timedOut: false };
      }
    }
    AdapterFactory.registerAdapter('claude', () => new RecordingMock('claude'));
    const talk = '[Team conversation: background]\nsim-bob: login is broken';

    await new TeamChatCoordinator().run({
      id: 'test-team-talk-background',
      prompt: 'fix the login',
      cwd: scratchDir(),
      mode: 'solo',
      soloAgent: 'claude',
      history: [{ role: 'user', text: 'an earlier prompt' }],
      teamTalk: talk,
      lang: 'en',
      onEvent: () => {},
    });

    assert.strictEqual(prompts.length, 1);
    const [prompt] = prompts;
    assert.ok(prompt.includes(talk), 'the talk arrives whole, with its names');
    assert.ok(prompt.includes('User: an earlier prompt'), 'history still arrives');
    assert.ok(prompt.indexOf(talk) < prompt.indexOf('fix the login'), 'the task comes after the background');
  });

  it('lets the configured lead answer a simple question without a second model call', async () => {
    const events: TeamChatEvent[] = [];
    AdapterFactory.registerAdapter('claude', () => new MockCliAdapter('claude'));
    AdapterFactory.registerAdapter('agy', () => {
      const mock = new MockCliAdapter('agy');
      mock.execute = async () => ({
        exitCode: 0, stdout: '{"tasks":[],"answer":"Function summary."}', stderr: '', executionTimeMs: 1, timedOut: false,
      });
      return mock;
    });
    await new TeamChatCoordinator().run({
      id: 'test-team-direct',
      prompt: '@claude What does this function do?',
      cwd: scratchDir(),
      mode: 'team',
      teamAgents: ['claude', 'agy'],
      teamRoles: { claude: 'Backend Dev', agy: 'Project Lead' },
      onEvent: (event) => events.push(event),
    });
    assert.deepEqual(events.flatMap((event) => event.type === 'agent_start' ? [event.agent] : []), ['agy']);
    assert.ok(events.some((event) => event.type === 'agent_done' && event.text === 'Function summary.' && event.isSummary));
  });

  it('plans, delegates, reviews and sends the worker handoff to the lead', async () => {
    const said: string[] = [];
    class TalkingMock extends MockCliAdapter {
      override async execute(prompt: string, options: { onStdout?: (c: string) => void } = {}) {
        const isSummary = prompt.includes('lidersin') || prompt.includes('lead this team');
        const isPlan = prompt.includes('"architectureSummary"');
        if (isSummary) said.push(prompt);
        const out = isPlan
          ? JSON.stringify({ tasks: [{ id: 't1', title: 'Build profile', description: 'Build the profile module', assigneeKey: 'cursor' }] })
          : isSummary ? 'Ekip olarak modülü başarıyla tamamladık.'
          : this.name === 'agy' ? 'VERDICT: APPROVED' : 'Profile module is ready.';
        options.onStdout?.(out);
        return { exitCode: 0, stdout: out, stderr: '', executionTimeMs: 1, timedOut: false };
      }
    }
    AdapterFactory.registerAdapter('claude', () => new TalkingMock('claude'));
    AdapterFactory.registerAdapter('cursor', () => new TalkingMock('cursor'));
    AdapterFactory.registerAdapter('agy', () => new TalkingMock('agy'));
    const coordinator = new TeamChatCoordinator();
    const events: TeamChatEvent[] = [];

    await coordinator.run({
      id: 'test-team-talk',
      prompt: 'Kullanıcı profili için backend API servisi ve React arayüz modülünü baştan sona oluştur',
      cwd: scratchDir(),
      mode: 'team',
      teamAgents: ['claude', 'cursor', 'agy'],
      lang: 'tr',
      onEvent: (e) => events.push(e),
    });

    const starts = events.filter((e) => e.type === 'agent_start');
    assert.strictEqual(starts.length, 4, 'claude plans, cursor works, agy reviews, claude provides final summary');
    assert.ok(starts[1].type === 'agent_start' && starts[1].replyTo === 'claude');
    assert.ok(starts[3].type === 'agent_start' && starts[3].isSummary === true && starts[3].agent === 'claude');
    assert.strictEqual(starts[3].roleLabel, 'Sonuç Özeti');
    assert.match(said[0], /Profile module is ready/);
    assert.match(said[0], /VERDICT: APPROVED/);
    const done = events.filter((e) => e.type === 'agent_done');
    assert.ok(done.every((e) => e.type === 'agent_done' && !/NEXT:|DONE$/.test(e.text)));
    assert.ok(events.some((e) => e.type === 'done'));
  });

  it('keeps test edits with the reviewer and sends the revision delta in a fresh call', async () => {
    const cwd = scratchDir();
    writeFileSync(join(cwd, 'package.json'), JSON.stringify({ scripts: { test: 'node answer.test.mjs' } }));
    writeFileSync(join(cwd, 'user-notes.txt'), 'Existing user work');
    const calls: Array<{ agent: string; prompt: string }> = [];
    for (const id of ['claude', 'cursor', 'agy'] as const) {
      AdapterFactory.registerAdapter(id, () => {
        const mock = new MockCliAdapter(id);
        mock.execute = async (prompt, options: CliExecutionOptions = {}) => {
          calls.push({ agent: id, prompt });
          const path = options.cwd!;
          let stdout = 'Finished.';
          if (prompt.includes('"architectureSummary"')) {
            stdout = JSON.stringify({ tasks: [{ id: 'calc', title: 'Calculator', description: 'Return the answer', assigneeKey: 'cursor', attachments: [1] }] });
          } else if (id === 'cursor') {
            const fix = prompt.includes('The Reviewer reported:');
            writeFileSync(join(path, 'answer.mjs'), `export const answer = ${fix ? 42 : 41};\n`);
            if (!fix) writeFileSync(join(path, 'details.txt'), 'Unchanged after the first review');
          } else if (id === 'agy') {
            if (!existsSync(join(path, 'answer.test.mjs'))) {
              writeFileSync(join(path, 'answer.test.mjs'), "import assert from 'node:assert/strict';\nimport { answer } from './answer.mjs';\nassert.equal(answer, 42);\n");
            }
            stdout = 'VERDICT: APPROVED';
          }
          return { exitCode: 0, stdout, stderr: '', executionTimeMs: 1, timedOut: false };
        };
        return mock;
      });
    }
    const events: TeamChatEvent[] = [];
    await new TeamChatCoordinator().run({
      id: 'team-recheck',
      prompt: 'Implement the calculator',
      mode: 'team',
      teamAgents: ['claude', 'cursor', 'agy'],
      cwd,
      images: [{ name: 'requirements.txt', mediaType: 'application/octet-stream', data: 'dGVzdA==' }],
      onEvent: (event) => events.push(event),
    });
    const reviews = calls.filter((call) => call.agent === 'agy').map(({ prompt }) => prompt);
    assert.equal(reviews.length, 2);
    assert.match(reviews[0], /details\.txt/);
    assert.doesNotMatch(reviews[0], /user-notes\.txt/);
    assert.match(reviews[1], /Changes since the previous review:[\s\S]*answer\.mjs/);
    assert.doesNotMatch(reviews[1], /details\.txt/);
    assert.match(readFileSync(join(cwd, 'answer.mjs'), 'utf8'), /42/);
    assert.equal(readFileSync(join(cwd, 'user-notes.txt'), 'utf8'), 'Existing user work');
    assert.ok(existsSync(join(cwd, 'answer.test.mjs')));
    assert.deepEqual(events.flatMap((event) => event.type === 'agent_done' && event.contextUsage
      ? [[event.contextUsage.phase, event.contextUsage.attachments]] : []),
    [['plan', 1], ['worker', 1], ['review', 1], ['fix', 0], ['recheck', 0], ['summary', 0]]);
  });

  it('rejects developer test changes before applying anything to the user workspace', async () => {
    const cwd = scratchDir();
    for (const id of ['claude', 'cursor', 'agy'] as const) {
      AdapterFactory.registerAdapter(id, () => {
        const mock = new MockCliAdapter(id);
        mock.execute = async (_prompt, options: CliExecutionOptions = {}) => {
          if (id === 'cursor') writeFileSync(join(options.cwd!, 'feature.test.ts'), 'developer test');
          const stdout = id === 'claude'
            ? JSON.stringify({ tasks: [{ title: 'Add feature', assigneeKey: 'cursor' }] })
            : 'Finished.';
          return { exitCode: 0, stdout, stderr: '', executionTimeMs: 1, timedOut: false };
        };
        return mock;
      });
    }
    await assert.rejects(new TeamChatCoordinator().run({
      id: 'team-test-ownership', prompt: 'Add the feature', mode: 'team',
      teamAgents: ['claude', 'cursor', 'agy'], cwd, onEvent: () => {},
    }), /developer changed files outside its scope: feature\.test\.ts/);
    assert.ok(!existsSync(join(cwd, 'feature.test.ts')));
  });

  it('folds <think> blocks into a thinking event and keeps them out of the reply', async () => {
    class ThinkingMock extends MockCliAdapter {
      override async execute(_prompt: string, options: { onStdout?: (c: string) => void } = {}) {
        const out = '<think>check the index usage first</think>Indexes refactored.';
        options.onStdout?.(out);
        return { exitCode: 0, stdout: out, stderr: '', executionTimeMs: 1, timedOut: false };
      }
    }
    AdapterFactory.registerAdapter('cursor', () => new ThinkingMock('cursor'));
    const coordinator = new TeamChatCoordinator();
    const events: TeamChatEvent[] = [];

    await coordinator.run({
      id: 'test-solo-thinking',
      prompt: 'Refactor database indexing',
      cwd: scratchDir(),
      mode: 'solo',
      soloAgent: 'cursor',
      soloModel: 'claude-fable-5-1-thinking-max',
      lang: 'tr',
      onEvent: (e) => events.push(e),
    });

    const thinking = events.filter((e) => e.type === 'thinking');
    assert.ok(thinking.length > 0);
    assert.ok(thinking.every((e) => e.type === 'thinking' && e.text === 'check the index usage first'));
    const done = events.find((e) => e.type === 'agent_done');
    assert.ok(done && done.type === 'agent_done' && done.text === 'Indexes refactored.');
  });

  it('emits no thinking card when the agent did not reason out loud', async () => {
    AdapterFactory.registerAdapter('agy', () => new MockCliAdapter('agy'));
    const coordinator = new TeamChatCoordinator();
    const events: TeamChatEvent[] = [];

    await coordinator.run({
      id: 'test-solo-plain',
      prompt: 'Explain the project structure',
      cwd: scratchDir(),
      mode: 'solo',
      soloAgent: 'agy',
      lang: 'tr',
      onEvent: (e) => events.push(e),
    });

    assert.ok(!events.some((e) => e.type === 'thinking'));
  });

  it('passes effort the way each CLI expects it', () => {
    assert.deepStrictEqual(buildModelExtraArgs('claude', 'opus', 'high'), ['--model', 'opus', '--effort', 'high']);
    assert.deepStrictEqual(buildModelExtraArgs('codex', 'gpt-6.1-sol', 'max'), [
      '-m',
      'gpt-6.1-sol',
      '-c',
      'model_reasoning_effort=xhigh',
    ]);
    assert.deepStrictEqual(buildModelExtraArgs('cursor', 'gpt-5.3-codex-high', 'high'), ['--model', 'gpt-5.3-codex-high']);
    assert.deepStrictEqual(buildModelExtraArgs('agy', 'gemini-3.8-flash-low', 'medium'), ['--model', 'gemini-3.8-flash-low']);
    assert.deepStrictEqual(buildModelExtraArgs('agy', 'gemini-3.8-flash-high', 'low'), ['--model', 'gemini-3.8-flash-high']);
    assert.deepStrictEqual(buildModelExtraArgs('agy', 'gemini-3.8-flash', 'medium'), ['--model', 'gemini-3.8-flash', '--effort', 'medium']);
    assert.deepStrictEqual(buildModelExtraArgs('agy', 'default', 'low'), ['--effort', 'low']);
    assert.deepStrictEqual(buildModelExtraArgs('claude', 'default', 'bogus; rm'), []);
  });

  it('extracts mentioned agent from prompt start and cleans the prompt', () => {
    assert.deepStrictEqual(extractMentionedAgent('@cursor fix the button styles'), {
      agent: 'cursor',
      cleanPrompt: 'fix the button styles',
    });
    assert.deepStrictEqual(extractMentionedAgent('@claude: write tests'), {
      agent: 'claude',
      cleanPrompt: 'write tests',
    });
    assert.deepStrictEqual(extractMentionedAgent('@agy refactor this module'), {
      agent: 'agy',
      cleanPrompt: 'refactor this module',
    });
    assert.deepStrictEqual(extractMentionedAgent('just a normal message without mention'), {
      agent: undefined,
      cleanPrompt: 'just a normal message without mention',
    });
  });

  it('reads every @agent so two or more tags form a team', () => {
    assert.deepStrictEqual(extractMentionedAgents('@claude @cursor rate limiter yaz'), {
      agents: ['claude', 'cursor'],
      leading: ['claude', 'cursor'],
      cleanPrompt: 'rate limiter yaz',
    });
    assert.deepStrictEqual(extractMentionedAgents('@claude ve @cursor: birlikte tasarlayın'), {
      agents: ['claude', 'cursor'],
      leading: ['claude', 'cursor'],
      cleanPrompt: 'birlikte tasarlayın',
    });
    assert.deepStrictEqual(extractMentionedAgents('@codex write it, then @claude reviews it'), {
      agents: ['codex', 'claude'],
      leading: ['codex'],
      cleanPrompt: 'write it, then @claude reviews it',
    });
    assert.deepStrictEqual(extractMentionedAgents('mail me at a@b.com @unknown hi').agents, []);
  });

  it('runs tagged agents as a discussion with the models picked for each, even in solo mode', async () => {
    const calls: Array<{ agent: string; extraArgs: string[] }> = [];
    for (const id of ['claude', 'cursor'] as const) {
      AdapterFactory.registerAdapter(id, (opts?: any) => {
        const mock = new MockCliAdapter(id);
        const original = mock.execute.bind(mock);
        mock.execute = async (prompt: string, o: any) => {
          calls.push({ agent: id, extraArgs: opts?.extraArgs ?? [] });
          const res = await original(prompt, o);
          return {
            ...res,
            stdout: prompt.includes('"architectureSummary"')
              ? JSON.stringify({ tasks: [{ id: 't1', title: 'Inspect', description: 'Inspect the issue', kind: 'read', assigneeKey: 'cursor' }] })
              : `${id} reply`,
          };
        };
        return mock;
      });
    }
    const events: TeamChatEvent[] = [];
    await new TeamChatCoordinator().run({
      id: 't-multi',
      prompt: '@claude @cursor fix it',
      cwd: scratchDir(),
      mode: 'solo',
      soloAgent: 'claude',
      teamModels: { claude: { model: 'opus', effort: 'high' }, cursor: { model: 'gpt-5.3-codex' } },
      onEvent: (e) => events.push(e),
    });
    assert.deepStrictEqual(
      calls.slice(0, 2).map((c) => c.agent),
      ['claude', 'cursor']
    );
    assert.deepStrictEqual(calls[0].extraArgs, ['--model', 'opus', '--effort', 'high']);
    assert.deepStrictEqual(calls[1].extraArgs, ['--model', 'gpt-5.3-codex']);
    assert.ok(!events.some((e) => e.type === 'system_note' && /Kota Koruma/.test(e.badge ?? '')));
  });

  it('recognises a CLI quota notice so the team stops instead of talking on', () => {
    assert.ok(isUsageLimitReply("You've hit your session limit · resets 8:30pm (Europe/Istanbul)"));
    assert.ok(!isUsageLimitReply('Rate limiter now handles the session limit option.\n' + 'x'.repeat(400)));
    assert.ok(!isUsageLimitReply('CURSOR, I agree with the limit semantics.'));
  });

  it('numbers the seats of an agent that is in the team twice', () => {
    assert.deepStrictEqual(
      buildTeamMembers(['claude', 'cursor', 'claude']).map((m) => m.key),
      ['claude-1', 'cursor', 'claude-2']
    );
    assert.deepStrictEqual(parseTurnControl('ok\nNEXT: CLAUDE-2', ['claude-1', 'claude-2']), {
      next: 'claude-2',
      done: false,
    });
    assert.deepStrictEqual(extractMentionedAgents('@claude @claude bunu tartışın').agents, ['claude', 'claude']);
  });

  it('runs two seats of the same agent, each with its own model, and tells each about its twin', async () => {
    const calls: Array<{ extraArgs: string[]; prompt: string }> = [];
    AdapterFactory.registerAdapter('claude', (opts?: any) => {
      const mock = new MockCliAdapter('claude');
      mock.execute = async (prompt: string) => {
        calls.push({ extraArgs: opts?.extraArgs ?? [], prompt });
        const stdout = prompt.includes('"architectureSummary"')
          ? JSON.stringify({ tasks: [{ id: 't1', title: 'Inspect', description: 'Inspect the cache', kind: 'read', assigneeKey: 'claude-2' }] })
          : 'görüşüm';
        return { exitCode: 0, stdout, stderr: '', executionTimeMs: 1, timedOut: false };
      };
      return mock;
    });
    const events: TeamChatEvent[] = [];
    await new TeamChatCoordinator().run({
      id: 't-twins',
      prompt: '@claude @claude cache katmanını tasarlayın',
      cwd: scratchDir(),
      mode: 'team',
      teamModels: { 'claude-1': { model: 'opus' }, 'claude-2': { model: 'sonnet' } },
      onEvent: (e) => events.push(e),
    });
    assert.deepStrictEqual(calls.slice(0, 2).map((c) => c.extraArgs), [['--model', 'opus'], ['--model', 'sonnet']]);
    assert.match(calls[0].prompt, /Sen CLAUDE-1'sin/);
    assert.match(calls[0].prompt, /CLAUDE-2 seninle aynı ajan/);
    const starts = events.filter((e): e is Extract<TeamChatEvent, { type: 'agent_start' }> => e.type === 'agent_start');
    assert.deepStrictEqual(starts.slice(0, 2).map((e) => [e.member, e.replyToMember]), [
      ['CLAUDE-1', undefined],
      ['CLAUDE-2', 'CLAUDE-1'],
    ]);
  });

  it('gives agents left on default a fast model in fast mode, keeping explicit picks', async () => {
    const calls: Array<{ agent: string; extraArgs: string[] }> = [];
    for (const id of ['claude', 'cursor'] as const) {
      AdapterFactory.registerAdapter(id, (opts?: any) => {
        const mock = new MockCliAdapter(id);
        mock.execute = async (prompt) => {
          calls.push({ agent: id, extraArgs: opts?.extraArgs ?? [] });
          const stdout = prompt.includes('"architectureSummary"')
            ? JSON.stringify({ tasks: [{ id: 't1', title: 'Inspect', description: 'Inspect the issue', kind: 'read', assigneeKey: 'cursor' }] })
            : 'tamam';
          return { exitCode: 0, stdout, stderr: '', executionTimeMs: 1, timedOut: false };
        };
        return mock;
      });
    }
    await new TeamChatCoordinator().run({
      id: 't-fast',
      prompt: '@claude @cursor fix it',
      cwd: scratchDir(),
      mode: 'team',
      fast: true,
      teamModels: { claude: { model: 'opus' } },
      onEvent: () => {},
    });
    assert.deepStrictEqual(calls.slice(0, 2), [
      { agent: 'claude', extraArgs: ['--model', 'opus'] },
      { agent: 'cursor', extraArgs: ['--model', 'gpt-5.3-codex-low-fast'] },
    ]);
  });

  it('keeps the first seats when the team is larger than the limit', () => {
    assert.deepStrictEqual(capTeamSeats(['claude', 'codex', 'agy'], 2), { seats: ['claude', 'codex'], dropped: ['agy'] });
    assert.deepStrictEqual(capTeamSeats(['claude'], 2), { seats: ['claude'], dropped: [] });
    assert.deepStrictEqual(capTeamSeats(['claude', 'codex'], 0).seats, ['claude']);
  });

  it('runs one task at a time without worktrees, and up to the limit with them', () => {
    assert.strictEqual(pipelineBatchSize(undefined, true), 1);
    assert.strictEqual(pipelineBatchSize(3, false), 1);
    assert.strictEqual(pipelineBatchSize(3, true), 3);
  });

  const runThreeAgentTeam = async () => {
    for (const id of ['claude', 'cursor', 'codex'] as const) {
      AdapterFactory.registerAdapter(id, () => {
        const mock = new MockCliAdapter(id);
        mock.execute = async (_prompt: string, o: any = {}) => {
          const out = `${id} reply\nDONE`;
          o.onStdout?.(out);
          return { exitCode: 0, stdout: out, stderr: '', executionTimeMs: 1, timedOut: false };
        };
        return mock;
      });
    }
    const events: TeamChatEvent[] = [];
    // The mocks don't write a task plan, so the run stops after seating the team: enough here.
    await new TeamChatCoordinator().run({
      id: 't-limit',
      prompt: 'Kullanıcı profili için backend API servisi ve React arayüz modülünü baştan sona oluştur',
      cwd: scratchDir(),
      mode: 'team',
      teamAgents: ['claude', 'cursor', 'codex'],
      lang: 'en',
      onEvent: (e) => events.push(e),
    }).catch(() => {});
    return events;
  };

  it('seats the whole team without a limit note', async () => {
    const events = await runThreeAgentTeam();
    assert.ok(!events.some((e) => e.type === 'system_note' && e.kind === 'team-limit'));
    const seated = events.find((e) => e.type === 'system_note' && (e.badge === 'Team Chat' || e.badge === 'Ortak Çalışma'));
    assert.ok(seated && seated.type === 'system_note');
    for (const name of ['CLAUDE', 'CURSOR', 'CODEX']) assert.ok(seated.text.includes(name), `${name} gets a seat`);
  });
});
