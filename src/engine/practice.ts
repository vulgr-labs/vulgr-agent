import { execFile } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, extname, isAbsolute, join, relative, resolve } from 'node:path';
import { promisify } from 'node:util';
import type { ICliAdapter } from '../types/index.js';
import { firstInstalledAgent } from './commitMessage.js';
import { LANG_NAMES, type EngineLang } from './engineLang.js';
import { PRACTICE_PROBLEMS, type PracticeProblem, type PracticeText } from './practiceProblems.js';
import { describeTest, PRACTICE_LANGS, solutionCode, starterCode, type PracticeLang, type PracticeRunResult } from './practiceRunner.js';

/*
 * Practice: short exercises for the time an agent is working, so the person at the keyboard
 * doesn't lose the language or the shape of their own project. Two kinds:
 *
 *   problems   small functions to write in the project's language, checked by tests
 *   questions  about this project's architecture, written by an installed agent on request
 *
 * What was solved comes back after a growing pause; what wasn't comes back the next day.
 */

const git = async (cwd: string, args: string[]) =>
  (await promisify(execFile)('git', args, { cwd, encoding: 'utf-8', maxBuffer: 20 * 1024 * 1024 })).stdout;

// --- The project's language ----------------------------------------------------------------

const LANG_OF: Record<string, PracticeLang> = {
  '.ts': 'ts', '.tsx': 'ts', '.mts': 'ts', '.cts': 'ts',
  '.js': 'js', '.jsx': 'js', '.mjs': 'js', '.cjs': 'js',
  '.py': 'py',
};
/** Languages there are no problems for yet, by name, so the panel can say so. */
const OTHER_LANGS: Record<string, string> = {
  '.go': 'Go', '.rs': 'Rust', '.java': 'Java', '.kt': 'Kotlin', '.swift': 'Swift', '.rb': 'Ruby', '.php': 'PHP',
  '.cs': 'C#', '.cpp': 'C++', '.cc': 'C++', '.c': 'C', '.dart': 'Dart', '.ex': 'Elixir', '.scala': 'Scala',
};

/** The most common language among the files: one Practice has, or the name of one it doesn't. */
export function languageOfFiles(files: string[]): { lang?: PracticeLang; other?: string } {
  const counts = new Map<string, number>();
  for (const file of files) {
    const ext = extname(file).toLowerCase();
    const name = LANG_OF[ext] ?? OTHER_LANGS[ext];
    if (name && !file.endsWith('.d.ts')) counts.set(name, (counts.get(name) ?? 0) + 1);
  }
  const top = [...counts].sort((a, b) => b[1] - a[1])[0]?.[0];
  if (!top) return {};
  return PRACTICE_LANGS.includes(top as PracticeLang) ? { lang: top as PracticeLang } : { other: top };
}

const changedFiles = async (cwd: string) =>
  (await git(cwd, ['-c', 'core.quotePath=false', 'status', '--porcelain', '-uall']).catch(() => ''))
    .split('\n')
    .map((line) => line.slice(3).split(' -> ').pop()!)
    .filter(Boolean);

/** The language being written right now: that of the uncommitted files, else of the whole project. */
export async function detectPracticeLanguage(cwd: string): Promise<{ lang?: PracticeLang; other?: string }> {
  const changed = languageOfFiles(await changedFiles(cwd));
  if (changed.lang || changed.other) return changed;
  const tracked = await git(cwd, ['ls-files']).catch(() => '');
  if (tracked) return languageOfFiles(tracked.split('\n'));
  try {
    return languageOfFiles(readdirSync(cwd));
  } catch {
    return {};
  }
}

// --- What to repeat, and when --------------------------------------------------------------

const DAY = 24 * 60 * 60 * 1000;
/** Days until an exercise returns, by how many times in a row it was solved without help. */
const PAUSES = [1, 3, 7, 16, 35, 90];

/** 'helped': solved, but after the hint. 'missed': gave up or answered wrong. */
export type PracticeOutcome = 'solved' | 'helped' | 'missed';

export interface PracticeCard {
  /** Index into PAUSES. */
  step: number;
  due: number;
  last: PracticeOutcome;
}

/** The card after an outcome. Solving one again before it is due changes nothing: that is no test of memory. */
export function nextCard(card: PracticeCard | undefined, outcome: PracticeOutcome, now: number): PracticeCard {
  if (card && outcome !== 'missed' && now < card.due) return card;
  const step = outcome !== 'solved' ? 0 : card ? Math.min(card.step + 1, PAUSES.length - 1) : 1;
  return { step, due: now + PAUSES[step] * DAY, last: outcome };
}

export interface ProjectQuestion {
  id: string;
  question: string;
  options: string[];
  /** Index into options. */
  answer: number;
  explanation: string;
  /** The file the answer is in, relative to the project. */
  file?: string;
}

interface PracticeData {
  cards: Record<string, PracticeCard>;
  /** By project folder. */
  questions: Record<string, ProjectQuestion[]>;
}

const MAX_QUESTIONS = 60;

/** Progress and project questions, in one JSON file on this computer. */
export class PracticeStore {
  constructor(private readonly file: string, private readonly now: () => number = Date.now) {}

  card(key: string): PracticeCard | undefined {
    return this.read().cards[key];
  }

  record(key: string, outcome: PracticeOutcome): PracticeCard {
    const data = this.read();
    const card = nextCard(data.cards[key], outcome, this.now());
    data.cards[key] = card;
    this.write(data);
    return card;
  }

  /** The next problem: one due for repeating, then a new one, then whichever is due soonest. */
  nextProblem(lang: PracticeLang, skip: string[] = []): { problem: PracticeProblem; state: 'repeat' | 'new' | 'early' } {
    const { cards } = this.read();
    const now = this.now();
    const left = PRACTICE_PROBLEMS.filter((p) => !skip.includes(p.id));
    const pool = left.length ? left : PRACTICE_PROBLEMS;
    const due = (p: PracticeProblem) => cards[`${lang}:${p.id}`]?.due ?? Infinity;
    const byDue = pool.filter((p) => due(p) < Infinity).sort((a, b) => due(a) - due(b));
    if (byDue.length && due(byDue[0]) <= now) return { problem: byDue[0], state: 'repeat' };
    const fresh = pool.find((p) => due(p) === Infinity);
    if (fresh) return { problem: fresh, state: 'new' };
    return { problem: byDue[0], state: 'early' };
  }

  progress(lang: PracticeLang): { solved: number; total: number } {
    const { cards } = this.read();
    return { solved: PRACTICE_PROBLEMS.filter((p) => cards[`${lang}:${p.id}`]?.last === 'solved').length, total: PRACTICE_PROBLEMS.length };
  }

  /** The project's questions, except ones about files that are gone. */
  questions(cwd: string): ProjectQuestion[] {
    return (this.read().questions[resolve(cwd)] ?? []).filter((q) => !q.file || existsSync(join(cwd, q.file)));
  }

  /** Questions to answer now: new ones and ones due for repeating, the longest waiting first. */
  dueQuestions(cwd: string): ProjectQuestion[] {
    const { cards } = this.read();
    const due = (q: ProjectQuestion) => cards[`q:${q.id}`]?.due ?? 0;
    return this.questions(cwd).filter((q) => due(q) <= this.now()).sort((a, b) => due(a) - due(b));
  }

  /** Adds questions, letting go of the oldest and their cards when there are too many. */
  addQuestions(cwd: string, added: ProjectQuestion[]): void {
    const data = this.read();
    const all = [...this.questions(cwd), ...added];
    data.questions[resolve(cwd)] = all.slice(-MAX_QUESTIONS);
    for (const dropped of all.slice(0, -MAX_QUESTIONS)) delete data.cards[`q:${dropped.id}`];
    this.write(data);
  }

  private read(): PracticeData {
    try {
      const data = JSON.parse(readFileSync(this.file, 'utf-8'));
      return { cards: data?.cards ?? {}, questions: data?.questions ?? {} };
    } catch {
      return { cards: {}, questions: {} };
    }
  }

  private write(data: PracticeData): void {
    mkdirSync(dirname(this.file), { recursive: true });
    writeFileSync(this.file, JSON.stringify(data, null, 2), 'utf-8');
  }
}

// --- Problems, as the panel shows them -----------------------------------------------------

export interface PracticeExercise {
  id: string;
  lang: PracticeLang;
  level: PracticeProblem['level'];
  title: PracticeText;
  body: PracticeText;
  hint: PracticeText;
  starter: string;
  examples: Array<{ call: string; expected: string }>;
  /** 'early': everything is solved and nothing is due yet. */
  state: 'repeat' | 'new' | 'early';
}

export function toExercise(problem: PracticeProblem, lang: PracticeLang, state: PracticeExercise['state']): PracticeExercise {
  const { id, level, title, body, hint } = problem;
  return { id, lang, level, title, body, hint, state, starter: starterCode(problem, lang), examples: problem.tests.slice(0, 2).map((test) => describeTest(problem, lang, test)) };
}

export const findProblem = (id: unknown) => PRACTICE_PROBLEMS.find((p) => p.id === id);

export const answerOf = (problem: PracticeProblem, lang: PracticeLang) => ({ code: solutionCode(problem, lang), idea: problem.idea });

// --- Questions about the project -----------------------------------------------------------

const QUESTIONS_PER_ASK = 4;

/** Files worked on lately, most recent first: what the developer should still know about. */
export async function recentFiles(cwd: string): Promise<string[]> {
  const committed = await git(cwd, ['-c', 'core.quotePath=false', 'log', '-15', '--name-only', '--format=']).catch(() => '');
  return [...new Set([...(await changedFiles(cwd)), ...committed.split('\n').filter(Boolean)])].slice(0, 30);
}

export function buildQuestionsPrompt(files: string[], asked: string[], lang: EngineLang): string {
  return [
    `Write ${QUESTIONS_PER_ASK} multiple-choice questions that help a developer keep the architecture of this project in their head. AI agents write much of its code, so the developer needs to stay sure of how it fits together.`,
    '',
    'Read the code before you write; every question must be answerable from it, with one answer that is clearly right.',
    'Ask about what matters when changing the project: which part is responsible for what, how data or a call travels between parts, why something is done the way it is, what breaks if a certain thing changes.',
    'Do not ask for trivia: no line numbers, exact names, counts, versions, or anything a search answers.',
    'Each question has 4 options of similar length. The wrong ones are plausible to someone who has forgotten the code. Never refer to options by letter or position.',
    'The explanation is one to three sentences: why the answer is right, naming the file or function to look at.',
    `Write the questions, options and explanations in ${LANG_NAMES[lang]}; keep names from the code as they are.`,
    '',
    files.length ? `Prefer these recently changed files and what they touch:\n${files.map((f) => `- ${f}`).join('\n')}` : '',
    asked.length ? `Already asked, so ask about something else:\n${asked.map((q) => `- ${q}`).join('\n')}` : '',
    '',
    'Do not change any file. Reply with only a JSON array, nothing before or after it:',
    '[{"question": "...", "options": ["...", "...", "...", "..."], "answer": <index of the right option, from 0>, "explanation": "...", "file": "<path of the most relevant file, relative to the project>"}]',
  ]
    .filter((line, i, all) => line !== '' || all[i - 1] !== '')
    .join('\n');
}

const text = (value: unknown, max: number) => (typeof value === 'string' ? value.trim().slice(0, max) : '');

/** The valid questions in an agent's reply, with the options shuffled: agents favour some positions. */
export function parseQuestions(reply: string, cwd: string, random: () => number = Math.random): ProjectQuestion[] {
  let list: unknown;
  try {
    list = JSON.parse(reply.slice(reply.indexOf('['), reply.lastIndexOf(']') + 1));
  } catch {
    return [];
  }
  if (!Array.isArray(list)) return [];
  return list.slice(0, 10).flatMap((item): ProjectQuestion[] => {
    const question = text(item?.question, 600);
    const explanation = text(item?.explanation, 1200);
    const options: string[] = Array.isArray(item?.options) ? item.options.map((o: unknown) => text(o, 300)) : [];
    const right = options[item?.answer];
    if (!question || !explanation || !right || options.length < 3 || options.length > 5 || options.includes('') || new Set(options).size < options.length) return [];
    const shuffled = [...options];
    for (let i = shuffled.length - 1; i > 0; i--) {
      const j = Math.floor(random() * (i + 1));
      [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
    }
    // Only a file that is really in the project.
    const path = text(item?.file, 300);
    const inside = path ? relative(cwd, resolve(cwd, path)) : '';
    const file = inside && !inside.startsWith('..') && !isAbsolute(inside) && existsSync(join(cwd, inside)) ? inside.replace(/\\/g, '/') : undefined;
    return [{ id: randomBytes(6).toString('hex'), question, options: shuffled, answer: shuffled.indexOf(right), explanation, file }];
  });
}

export interface AskResult {
  added: number;
  agent?: string;
  error?: 'no-agent' | 'failed';
  detail?: string;
}

/** Has the first installed agent (read-only) write questions about the project, and keeps them. */
export async function askProjectQuestions(
  store: PracticeStore,
  cwd: string,
  options: { lang?: EngineLang; adapter?: ICliAdapter } = {}
): Promise<AskResult> {
  const adapter = options.adapter ?? (await firstInstalledAgent());
  if (!adapter) return { added: 0, error: 'no-agent' };
  const asked = store.questions(cwd).slice(-20).map((q) => q.question);
  const res = await adapter.execute(buildQuestionsPrompt(await recentFiles(cwd), asked, options.lang ?? 'en'), {
    cwd,
    allowEdits: false,
    timeoutMs: 300_000,
    usageTag: 'practice',
    // It has to read and understand code, so not the smallest model; not the costliest one either.
    extraArgs: adapter.name === 'claude' ? ['--model', 'sonnet'] : undefined,
  });
  const questions = parseQuestions(res.stdout || '', cwd);
  if (!questions.length) {
    const detail = res.timedOut ? 'timed out' : (res.stderr || '').trim().split('\n').slice(-3).join('\n');
    return { added: 0, agent: adapter.name, error: 'failed', detail };
  }
  store.addQuestions(cwd, questions);
  return { added: questions.length, agent: adapter.name };
}

// --- What the panel gets (electron/practice.ts) ---------------------------------------------

export interface PracticeNext {
  exercise: PracticeExercise;
  progress: { solved: number; total: number };
  /** The project's language, when Practice has no problems for it. */
  unsupported?: string;
}

export interface PracticeChecked {
  run: PracticeRunResult;
  /** Set when every test passed. */
  solved?: { idea: PracticeText; returnsInDays: number; progress: { solved: number; total: number } };
}

export interface PracticeQuestions {
  /** Without the answers; those come back once one is chosen. */
  due: Array<Pick<ProjectQuestion, 'id' | 'question' | 'options'>>;
  total: number;
  /** An agent is writing new ones right now. */
  asking: boolean;
}

export interface PracticeAnswered {
  correct: boolean;
  answer: number;
  explanation: string;
  file?: string;
  returnsInDays: number;
}
