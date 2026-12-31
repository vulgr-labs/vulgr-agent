import { execFile, spawn } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { isDeepStrictEqual, promisify } from 'node:util';
import { agentSearchPath } from '../utils/agentSearchPath.js';
import { isolateProcessGroup, killProcessTree } from '../utils/processTree.js';
import type { PracticeProblem } from './practiceProblems.js';

const exec = promisify(execFile);

export type PracticeLang = 'ts' | 'js' | 'py';
export const PRACTICE_LANGS: PracticeLang[] = ['ts', 'js', 'py'];

/** Long enough for a slow start, short enough that an endless loop doesn't feel stuck. */
const TIMEOUT_MS = 8_000;
const MAX_PRINTED = 4_000;
const MAX_VALUE = 300;

export interface PracticeTestResult {
  /** The call as written in the language, e.g. `firstRepeat(["a","b"])`. */
  call: string;
  expected: string;
  /** What the code returned, or null when it threw or never got here. */
  actual: string | null;
  pass: boolean;
  error?: string;
  /** The line of the answer the error came from. */
  line?: number;
}

export interface PracticeRunResult {
  /** 'failed-to-load': a syntax error or a missing function, so no test ran. */
  status: 'done' | 'timeout' | 'failed-to-load' | 'no-runtime' | 'crashed';
  passed: number;
  total: number;
  results: PracticeTestResult[];
  /** What the code printed. */
  printed: string;
  error?: string;
  line?: number;
}

const snake = (name: string) => name.replace(/[A-Z]/g, (c) => `_${c.toLowerCase()}`);

/** TypeScript's name for a type, as Python writes it. */
export function pythonType(type: string): string {
  if (type.endsWith('[]')) return `list[${pythonType(type.slice(0, -2))}]`;
  const record = /^Record<string, (.+)>$/.exec(type);
  if (record) return `dict[str, ${pythonType(record[1])}]`;
  return { number: 'int', string: 'str', boolean: 'bool' }[type] ?? 'object';
}

export const functionName = (problem: PracticeProblem, lang: PracticeLang) => (lang === 'py' ? snake(problem.fn) : problem.fn);

/** The function's opening and closing lines in a language, around `body`. */
function wrap(problem: PracticeProblem, lang: PracticeLang, body: string): string {
  const name = functionName(problem, lang);
  const indented = (by: string) => body.split('\n').map((line) => (line ? by + line : line)).join('\n');
  if (lang === 'py') {
    const params = problem.params.map(([param, type]) => `${snake(param)}: ${pythonType(type)}`).join(', ');
    return `def ${name}(${params}) -> ${pythonType(problem.returns)}:\n${indented('    ')}\n`;
  }
  if (lang === 'ts') {
    const params = problem.params.map(([param, type]) => `${param}: ${type}`).join(', ');
    return `function ${name}(${params}): ${problem.returns} {\n${indented('  ')}\n}\n`;
  }
  const doc = ['/**', ...problem.params.map(([param, type]) => ` * @param {${type}} ${param}`), ` * @returns {${problem.returns}}`, ' */'].join('\n');
  return `${doc}\nfunction ${name}(${problem.params.map(([param]) => param).join(', ')}) {\n${indented('  ')}\n}\n`;
}

/** The empty function the editor starts with. */
export const starterCode = (problem: PracticeProblem, lang: PracticeLang) =>
  lang === 'py' ? wrap(problem, lang, 'pass') : wrap(problem, lang, '').replace('{\n\n}', '{\n  \n}');

export const solutionCode = (problem: PracticeProblem, lang: PracticeLang) => wrap(problem, lang, lang === 'py' ? problem.solution.py : problem.solution.js);

const clip = (text: string, max: number) => (text.length > max ? `${text.slice(0, max)}…` : text);

/** A JSON value the way the language writes it. */
function literal(value: unknown, lang: PracticeLang): string {
  if (Array.isArray(value)) return `[${value.map((v) => literal(v, lang)).join(', ')}]`;
  if (value && typeof value === 'object') return `{${Object.entries(value).map(([k, v]) => `${JSON.stringify(k)}: ${literal(v, lang)}`).join(', ')}}`;
  if (lang === 'py' && typeof value === 'boolean') return value ? 'True' : 'False';
  return JSON.stringify(value);
}

export const describeTest = (problem: PracticeProblem, lang: PracticeLang, test: PracticeProblem['tests'][number]) => ({
  call: `${functionName(problem, lang)}(${test.args.map((arg) => literal(arg, lang)).join(', ')})`,
  expected: literal(test.expected, lang),
});

/*
 * The harnesses run in a process of their own, in an empty temp folder. They read the answer and
 * the tests from job.json and append one JSON line per test to results.jsonl, so whatever the
 * answer prints can't be mistaken for a result, and an endless loop still leaves the earlier ones.
 */
const JS_HARNESS = `
const { appendFileSync, readFileSync } = require('node:fs');
const { inspect, isDeepStrictEqual } = require('node:util');
const vm = require('node:vm');
const job = JSON.parse(readFileSync('job.json', 'utf-8'));
const report = (entry) => appendFileSync('results.jsonl', JSON.stringify(entry) + '\\n');
let lines = true;
const describe = (err) => {
  const stack = String((err && err.stack) || '');
  const at = /solution\\.js:(\\d+)/.exec(stack) || /^[^\\n]*:(\\d+)\\n/.exec(stack);
  const name = err && err.name ? err.name.replace(/ \\[.*\\]$/, '') + ': ' : '';
  return { error: err && err.message !== undefined ? name + err.message : inspect(err), line: lines && at ? Number(at[1]) : undefined };
};
(async () => {
  let fn;
  try {
    let code = job.code;
    if (job.lang === 'ts') {
      const { stripTypeScriptTypes } = require('node:module');
      try {
        code = stripTypeScriptTypes(code);
      } catch (err) {
        if (err.code !== 'ERR_UNSUPPORTED_TYPESCRIPT_SYNTAX') throw err;
        // Enums and the like are rewritten rather than blanked out, which moves the lines.
        code = stripTypeScriptTypes(code, { mode: 'transform' });
        lines = false;
      }
    }
    fn = new vm.Script("'use strict';" + code + '\\n;typeof ' + job.fn + " === 'function' ? " + job.fn + ' : undefined;', { filename: 'solution.js' }).runInThisContext();
  } catch (err) {
    return report({ fatal: true, ...describe(err) });
  }
  if (!fn) return report({ fatal: true, missing: true });
  for (let i = 0; i < job.tests.length; i++) {
    try {
      const value = await fn(...job.tests[i]);
      // A Map or NaN has a JSON form too, but not one that says what was returned.
      const json = JSON.stringify(value);
      const plain = json !== undefined && isDeepStrictEqual(JSON.parse(json), value);
      report({ i, json: plain ? json : null, text: inspect(value, { depth: 6, breakLength: Infinity }) });
    } catch (err) {
      report({ i, ...describe(err) });
    }
  }
  // A timer the answer left running must not keep this process alive.
  process.stdout.write('', () => process.exit(0));
})();
`;

const PY_HARNESS = `
import __future__, json, traceback
with open('job.json', encoding='utf-8') as f:
    job = json.load(f)
def report(entry):
    with open('results.jsonl', 'a', encoding='utf-8') as f:
        f.write(json.dumps(entry) + '\\n')
def describe(err):
    line = err.lineno if isinstance(err, SyntaxError) else None
    for frame in traceback.extract_tb(err.__traceback__):
        if frame.filename == 'solution.py':
            line = frame.lineno
    message = err.msg if isinstance(err, SyntaxError) else str(err)
    return {'error': type(err).__name__ + (': ' + message if message else ''), 'line': line}
def main():
    scope = {'__name__': 'solution'}
    try:
        exec(compile(job['code'], 'solution.py', 'exec', flags=__future__.annotations.compiler_flag), scope)
    except Exception as err:
        return report({'fatal': True, **describe(err)})
    fn = scope.get(job['fn'])
    if not callable(fn):
        return report({'fatal': True, 'missing': True})
    for i, args in enumerate(job['tests']):
        try:
            value = fn(*args)
        except Exception as err:
            report({'i': i, **describe(err)})
            continue
        try:
            encoded = json.dumps(value, allow_nan=False)
        except (TypeError, ValueError):
            encoded = None
        report({'i': i, 'json': encoded, 'text': repr(value)})
main()
`;

/** The first Python 3 on this computer; the Windows Store's placeholder answers nothing and is passed over. */
async function findPython(env: NodeJS.ProcessEnv): Promise<string[] | null> {
  const candidates = process.platform === 'win32' ? [['py', '-3'], ['python'], ['python3']] : [['python3'], ['python']];
  for (const [command, ...args] of candidates) {
    try {
      const { stdout } = await exec(command, [...args, '--version'], { env, timeout: 5_000, windowsHide: true });
      if (/^Python 3\./.test(stdout)) return [command, ...args];
    } catch {
      // Not installed under this name.
    }
  }
  return null;
}

interface HarnessLine {
  i?: number;
  fatal?: boolean;
  missing?: boolean;
  /** The returned value, when it is plain data. */
  json?: string | null;
  /** The language's own way of showing it, for when it isn't. */
  text?: string;
  error?: string;
  line?: number | null;
}

/** Runs an answer against the problem's tests, on this computer and with a time limit. */
export async function runPractice(
  problem: PracticeProblem,
  lang: PracticeLang,
  code: string,
  options: { timeoutMs?: number } = {}
): Promise<PracticeRunResult> {
  const total = problem.tests.length;
  const nothing = { passed: 0, total, results: [], printed: '' };
  const env: NodeJS.ProcessEnv = { ...process.env };
  // Windows may spell it "Path"; two spellings at once would leave it to chance which one counts.
  const pathKey = Object.keys(env).find((key) => key.toLowerCase() === 'path') ?? 'PATH';
  env[pathKey] = agentSearchPath();
  delete env.NODE_OPTIONS;

  let command: string[];
  if (lang === 'py') {
    const python = await findPython(env);
    if (!python) return { ...nothing, status: 'no-runtime' };
    // Isolated, so a json.py lying around or PYTHONPATH can't get in the way.
    command = [...python, '-I', '-X', 'utf8', 'harness.py'];
  } else {
    // This app's own Electron as Node, so no separate Node install is needed.
    env.ELECTRON_RUN_AS_NODE = '1';
    command = [process.execPath, '--no-warnings', '--max-old-space-size=512', 'harness.cjs'];
  }

  const dir = await mkdtemp(join(tmpdir(), 'vulgr-practice-'));
  try {
    const job = { lang, code, fn: functionName(problem, lang), tests: problem.tests.map((test) => test.args) };
    await writeFile(join(dir, 'job.json'), JSON.stringify(job), 'utf-8');
    await writeFile(join(dir, lang === 'py' ? 'harness.py' : 'harness.cjs'), lang === 'py' ? PY_HARNESS : JS_HARNESS, 'utf-8');

    let printed = '';
    let timedOut = false;
    const failure = await new Promise<string | null>((resolve) => {
      const child = spawn(command[0], command.slice(1), { cwd: dir, env, detached: isolateProcessGroup, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
      const timer = setTimeout(() => {
        timedOut = true;
        if (child.pid) void killProcessTree(child.pid);
      }, options.timeoutMs ?? TIMEOUT_MS);
      for (const stream of [child.stdout, child.stderr]) {
        stream.setEncoding('utf-8').on('data', (chunk: string) => {
          if (printed.length <= MAX_PRINTED) printed += chunk;
        });
      }
      child.once('error', (err) => {
        clearTimeout(timer);
        resolve(err.message);
      });
      child.once('close', () => {
        clearTimeout(timer);
        resolve(null);
      });
    });
    printed = clip(printed.trim(), MAX_PRINTED);
    if (failure) return { ...nothing, printed, status: 'crashed', error: failure };

    const lines = (await readFile(join(dir, 'results.jsonl'), 'utf-8').catch(() => ''))
      .split('\n')
      .flatMap((line): HarnessLine[] => {
        try {
          return line ? [JSON.parse(line)] : [];
        } catch {
          // Cut off by the time limit while it was being written.
          return [];
        }
      });

    const fatal = lines.find((line) => line.fatal);
    if (fatal) return { ...nothing, printed, status: 'failed-to-load', error: fatal.missing ? undefined : fatal.error, line: fatal.line ?? undefined };

    const results = problem.tests.map((test, i): PracticeTestResult => {
      const told = describeTest(problem, lang, test);
      const line = lines.find((entry) => entry.i === i);
      if (!line) return { ...told, actual: null, pass: false };
      if (line.error !== undefined) return { ...told, actual: null, pass: false, error: clip(line.error, MAX_VALUE), line: line.line ?? undefined };
      if (line.json == null) return { ...told, actual: clip(line.text ?? '', MAX_VALUE), pass: false };
      const value: unknown = JSON.parse(line.json);
      return { ...told, actual: clip(literal(value, lang), MAX_VALUE), pass: isDeepStrictEqual(value, test.expected) };
    });
    const status = timedOut ? 'timeout' : lines.length < total ? 'crashed' : 'done';
    return { status, passed: results.filter((r) => r.pass).length, total, results, printed };
  } finally {
    await rm(dir, { recursive: true, force: true, maxRetries: 3 }).catch(() => {});
  }
}
