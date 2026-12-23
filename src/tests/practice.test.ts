import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { ICliAdapter } from '../types/index.js';
import {
  askProjectQuestions,
  detectPracticeLanguage,
  findProblem,
  languageOfFiles,
  nextCard,
  parseQuestions,
  PracticeStore,
  toExercise,
} from '../engine/practice.js';
import { PRACTICE_PROBLEMS } from '../engine/practiceProblems.js';
import { PRACTICE_LANGS, pythonType, runPractice, solutionCode, starterCode } from '../engine/practiceRunner.js';

const DAY = 24 * 60 * 60 * 1000;
const problem = findProblem('first-repeat')!;

async function withDir(fn: (dir: string) => unknown) {
  const dir = mkdtempSync(join(tmpdir(), 'vulgr-practice-test-'));
  try {
    await fn(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const reply = (over: object = {}) =>
  JSON.stringify([{ question: 'Who starts it?', options: ['The store', 'The runner', 'The panel', 'The agent'], answer: 1, explanation: 'runner.ts does.', file: 'src/runner.ts', ...over }]);

describe('practice problems', () => {
  it('have unique ids and two examples each', () => {
    assert.equal(new Set(PRACTICE_PROBLEMS.map((p) => p.id)).size, PRACTICE_PROBLEMS.length);
    for (const p of PRACTICE_PROBLEMS) assert.ok(p.tests.length >= 2, p.id);
  });

  for (const lang of PRACTICE_LANGS) {
    it(`the ${lang} solutions pass their own tests and the starters don't`, async () => {
      // A few at a time: each one is a process of its own.
      for (let i = 0; i < PRACTICE_PROBLEMS.length; i += 4) {
        await Promise.all(
          PRACTICE_PROBLEMS.slice(i, i + 4).map(async (p) => {
            const solved = await runPractice(p, lang, solutionCode(p, lang), { timeoutMs: 60_000 });
            assert.equal(solved.status, 'done', `${p.id}: ${solved.error ?? solved.printed}`);
            assert.deepEqual(solved.results.filter((r) => !r.pass), [], p.id);
            const empty = await runPractice(p, lang, starterCode(p, lang), { timeoutMs: 60_000 });
            assert.equal(empty.status, 'done', `${p.id} starter: ${empty.error}`);
            assert.ok(empty.passed < empty.total, `${p.id} starter passes`);
          })
        );
      }
    });
  }

  it('starters are written the way each language writes them', () => {
    const limit = findProblem('rate-limit')!;
    assert.equal(starterCode(limit, 'ts'), 'function rateLimit(times: number[], limit: number, windowMs: number): boolean[] {\n  \n}\n');
    assert.equal(starterCode(limit, 'py'), 'def rate_limit(times: list[int], limit: int, window_ms: int) -> list[bool]:\n    pass\n');
    assert.match(starterCode(limit, 'js'), /@param \{number\[\]\} times\n[\s\S]*function rateLimit\(times, limit, windowMs\) \{/);
    assert.equal(pythonType('Record<string, string[]>'), 'dict[str, list[str]]');
  });
});

describe('runPractice', () => {
  it('reports wrong answers and keeps what the code printed apart from the results', async () => {
    const run = await runPractice(problem, 'ts', 'function firstRepeat(ids: string[]): string {\n  console.log("looking");\n  return "b";\n}');
    assert.equal(run.status, 'done');
    assert.equal(run.passed, 1);
    assert.deepEqual(run.results[1], { call: 'firstRepeat(["x", "y", "z"])', expected: '""', actual: '"b"', pass: false });
    assert.match(run.printed, /looking/);
  });

  it('does not take a Map for the object it would serialize to', async () => {
    const run = await runPractice(findProblem('count-extensions')!, 'js', 'function countExtensions() { return new Map(); }');
    assert.equal(run.passed, 0);
    assert.equal(run.results[0].actual, 'Map(0) {}');
  });

  it('names the line of an error, in every language', async () => {
    const js = await runPractice(problem, 'js', 'function firstRepeat(ids) {\n  return ids.missing.length;\n}');
    assert.equal(js.results[0].line, 2);
    assert.match(js.results[0].error!, /TypeError/);
    const ts = await runPractice(problem, 'ts', 'function firstRepeat(ids: string[]) {\n  return ids +;\n}');
    assert.equal(ts.status, 'failed-to-load');
    assert.equal(ts.line, 2);
    const py = await runPractice(problem, 'py', 'def first_repeat(ids):\n    x = 1\n    return ids[99]');
    assert.equal(py.results[0].line, 3);
    assert.match(py.results[0].error!, /IndexError/);
    const pySyntax = await runPractice(problem, 'py', 'def first_repeat(ids):\n    return (');
    assert.equal(pySyntax.status, 'failed-to-load');
    assert.equal(pySyntax.line, 2);
  });

  it('says when the function is missing', async () => {
    for (const [lang, code] of [['js', 'const other = 1;'], ['py', 'other = 1']] as const) {
      const run = await runPractice(problem, lang, code);
      assert.equal(run.status, 'failed-to-load');
      assert.equal(run.error, undefined);
    }
  });

  it('stops an endless loop and keeps the tests that finished before it', async () => {
    const code = 'let calls = 0;\nfunction firstRepeat(ids) {\n  if (++calls > 1) while (true) {}\n  return "b";\n}';
    const run = await runPractice(problem, 'js', code, { timeoutMs: 2_500 });
    assert.equal(run.status, 'timeout');
    assert.equal(run.passed, 1);
    assert.equal(run.results[1].actual, null);
  });

  it('does not wait for timers left running, and runs enums and async functions', async () => {
    const code = 'enum Found { No = "" }\nasync function firstRepeat(ids: string[]) {\n  setInterval(() => {}, 1000);\n  return Found.No;\n}';
    const run = await runPractice(problem, 'ts', code);
    assert.equal(run.status, 'done');
    assert.equal(run.passed, 2);
  });
});

describe('practice schedule', () => {
  it('waits longer after each solve, and starts over after help or a miss', () => {
    let card = nextCard(undefined, 'solved', 0);
    assert.equal(card.due, 3 * DAY);
    // Again on the same day: not a test of memory.
    assert.deepEqual(nextCard(card, 'solved', DAY), card);
    card = nextCard(card, 'solved', 3 * DAY);
    assert.equal(card.due, 10 * DAY);
    assert.equal(nextCard(card, 'helped', 10 * DAY).due, 11 * DAY);
    assert.equal(nextCard(card, 'missed', 4 * DAY).due, 5 * DAY);
  });

  it('offers what is due first, then new problems, then the soonest due', () =>
    withDir((dir) => {
      let now = 0;
      const store = new PracticeStore(join(dir, 'practice.json'), () => now);
      const [first, second] = PRACTICE_PROBLEMS;
      assert.equal(store.nextProblem('ts').problem.id, first.id);
      store.record(`ts:${first.id}`, 'solved');
      assert.equal(store.nextProblem('ts').problem.id, second.id);
      assert.notEqual(store.nextProblem('ts', [second.id]).problem.id, second.id);
      // Each language is remembered on its own.
      assert.equal(store.nextProblem('py').problem.id, first.id);
      assert.deepEqual(store.progress('ts'), { solved: 1, total: PRACTICE_PROBLEMS.length });
      now = 3 * DAY;
      assert.deepEqual([store.nextProblem('ts').problem.id, store.nextProblem('ts').state], [first.id, 'repeat']);
      for (const p of PRACTICE_PROBLEMS) store.record(`ts:${p.id}`, 'solved');
      assert.equal(store.nextProblem('ts').state, 'early');
    }));

  it('starts afresh from a damaged file', () =>
    withDir((dir) => {
      writeFileSync(join(dir, 'practice.json'), '{"cards":');
      const store = new PracticeStore(join(dir, 'practice.json'));
      assert.equal(store.nextProblem('js').state, 'new');
      store.record('js:first-repeat', 'solved');
      assert.equal(store.progress('js').solved, 1);
    }));

  it('gives the panel the examples but not the solution', () => {
    const exercise = toExercise(problem, 'py', 'new');
    assert.deepEqual(exercise.examples[0], { call: 'first_repeat(["a", "b", "c", "b", "a"])', expected: '"b"' });
    assert.ok(!('solution' in exercise) && !('idea' in exercise));
  });
});

describe('practice language', () => {
  it('is the most common one, or named when there are no problems for it', () => {
    assert.deepEqual(languageOfFiles(['a.ts', 'b.tsx', 'c.py', 'types.d.ts', 'x.md']), { lang: 'ts' });
    assert.deepEqual(languageOfFiles(['main.go', 'b.go', 'c.py']), { other: 'Go' });
    assert.deepEqual(languageOfFiles(['README.md']), {});
  });

  it('follows the uncommitted files before the rest of the project', () =>
    withDir(async (dir) => {
      const git = (...args: string[]) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', ...args], { cwd: dir });
      git('init', '-q');
      for (const name of ['a.ts', 'b.ts']) writeFileSync(join(dir, name), '');
      git('add', '-A');
      git('commit', '-qm', 'x', '--no-gpg-sign');
      assert.deepEqual(await detectPracticeLanguage(dir), { lang: 'ts' });
      writeFileSync(join(dir, 'tool.py'), '');
      assert.deepEqual(await detectPracticeLanguage(dir), { lang: 'py' });
    }));

  it('works in a folder without git', () =>
    withDir(async (dir) => {
      writeFileSync(join(dir, 'tool.py'), '');
      assert.deepEqual(await detectPracticeLanguage(dir), { lang: 'py' });
    }));
});

describe('project questions', () => {
  it('are read from a reply, shuffled with the answer kept right, and only name real files', () =>
    withDir((dir) => {
      mkdirSync(join(dir, 'src'));
      writeFileSync(join(dir, 'src', 'runner.ts'), '');
      const [q] = parseQuestions(`Here you go:\n\`\`\`json\n${reply()}\n\`\`\``, dir, () => 0);
      assert.equal(q.options[q.answer], 'The runner');
      assert.notDeepEqual(q.options, ['The store', 'The runner', 'The panel', 'The agent']);
      assert.equal(q.file, 'src/runner.ts');
      assert.equal(parseQuestions(reply({ file: '../outside.ts' }), dir)[0].file, undefined);
      assert.equal(parseQuestions(reply({ file: 'src/gone.ts' }), dir)[0].file, undefined);
    }));

  it('are dropped when they are not usable', () => {
    for (const bad of [{ answer: 7 }, { answer: 'one' }, { options: ['a', 'a', 'b', 'c'] }, { question: '' }, { explanation: 4 }, { options: 'abcd' }]) {
      assert.deepEqual(parseQuestions(reply(bad), '/'), [], JSON.stringify(bad));
    }
    assert.deepEqual(parseQuestions('I could not read the project.', '/'), []);
    assert.deepEqual(parseQuestions('[null, 3]', '/'), []);
  });

  it('are asked read-only, kept per project and repeated until answered right', () =>
    withDir(async (dir) => {
      let now = 0;
      const store = new PracticeStore(join(dir, 'practice.json'), () => now);
      const calls: Array<{ prompt: string; allowEdits?: boolean }> = [];
      const adapter = {
        name: 'fake',
        execute: async (prompt: string, options: { allowEdits?: boolean }) => {
          calls.push({ prompt, allowEdits: options.allowEdits });
          return { stdout: reply({ file: undefined }), stderr: '', exitCode: 0, executionTimeMs: 1, timedOut: false };
        },
      } as unknown as ICliAdapter;
      assert.deepEqual(await askProjectQuestions(store, dir, { adapter, lang: 'tr' }), { added: 1, agent: 'fake' });
      assert.equal(calls[0].allowEdits, false);
      assert.match(calls[0].prompt, /in Turkish/);

      const [q] = store.dueQuestions(dir);
      store.record(`q:${q.id}`, 'missed');
      assert.equal(store.dueQuestions(dir).length, 0);
      now = DAY;
      assert.equal(store.dueQuestions(dir).length, 1);
      assert.equal(store.dueQuestions(join(dir, 'other')).length, 0);

      await askProjectQuestions(store, dir, { adapter });
      assert.match(calls[1].prompt, /Already asked[\s\S]*Who starts it\?/);
    }));

  it('say what went wrong when the agent gives none', () =>
    withDir(async (dir) => {
      const store = new PracticeStore(join(dir, 'practice.json'));
      const adapter = { name: 'fake', execute: async () => ({ stdout: 'Sorry', stderr: 'not signed in', timedOut: false }) } as unknown as ICliAdapter;
      assert.deepEqual(await askProjectQuestions(store, dir, { adapter }), { added: 0, agent: 'fake', error: 'failed', detail: 'not signed in' });
      assert.equal(store.questions(dir).length, 0);
    }));
});
