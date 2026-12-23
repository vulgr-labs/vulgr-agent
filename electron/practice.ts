import { ipcMain } from 'electron';
import { toEngineLang } from '../src/engine/engineLang.js';
import {
  answerOf,
  askProjectQuestions,
  detectPracticeLanguage,
  findProblem,
  toExercise,
  type AskResult,
  type PracticeAnswered,
  type PracticeCard,
  type PracticeChecked,
  type PracticeNext,
  type PracticeQuestions,
  type PracticeStore,
} from '../src/engine/practice.js';
import { PRACTICE_LANGS, runPractice, type PracticeLang } from '../src/engine/practiceRunner.js';

const DAY = 24 * 60 * 60 * 1000;
const MAX_CODE = 100_000;

const daysLeft = (card: PracticeCard) => Math.max(1, Math.round((card.due - Date.now()) / DAY));

export function registerPractice(store: PracticeStore, currentCwd: () => string): void {
  const isLang = (value: unknown): value is PracticeLang => PRACTICE_LANGS.includes(value as PracticeLang);

  ipcMain.handle('practice:next', async (_, { cwd, lang, skip }: { cwd?: string; lang?: string; skip?: string[] } = {}): Promise<PracticeNext> => {
    // A language picked by hand wins over the project's.
    const detected = isLang(lang) ? { lang } : await detectPracticeLanguage(cwd || currentCwd());
    const chosen = detected.lang ?? 'ts';
    const { problem, state } = store.nextProblem(chosen, Array.isArray(skip) ? skip : []);
    return { exercise: toExercise(problem, chosen, state), progress: store.progress(chosen), unsupported: 'other' in detected ? detected.other : undefined };
  });

  ipcMain.handle('practice:run', async (_, { id, lang, code, helped }: { id: string; lang: string; code: string; helped?: boolean }): Promise<PracticeChecked | null> => {
    const problem = findProblem(id);
    if (!problem || !isLang(lang) || typeof code !== 'string' || code.length > MAX_CODE) return null;
    const run = await runPractice(problem, lang, code);
    if (run.passed < run.total) return { run };
    const card = store.record(`${lang}:${id}`, helped ? 'helped' : 'solved');
    return { run, solved: { idea: problem.idea, returnsInDays: daysLeft(card), progress: store.progress(lang) } };
  });

  ipcMain.handle('practice:solution', (_, { id, lang }: { id: string; lang: string }) => {
    const problem = findProblem(id);
    if (!problem || !isLang(lang)) return null;
    store.record(`${lang}:${id}`, 'missed');
    return answerOf(problem, lang);
  });

  // One request per project at a time; the panel may close and come back to the same one.
  const asking = new Map<string, Promise<AskResult>>();

  ipcMain.handle('practice:questions', (_, { cwd }: { cwd?: string } = {}): PracticeQuestions => {
    const dir = cwd || currentCwd();
    const due = store.dueQuestions(dir).map(({ id, question, options }) => ({ id, question, options }));
    return { due, total: store.questions(dir).length, asking: asking.has(dir) };
  });

  ipcMain.handle('practice:ask', (_, { cwd, lang }: { cwd?: string; lang?: string } = {}): Promise<AskResult> => {
    const dir = cwd || currentCwd();
    let pending = asking.get(dir);
    if (!pending) {
      pending = askProjectQuestions(store, dir, { lang: toEngineLang(lang) })
        .catch((err): AskResult => ({ added: 0, error: 'failed', detail: String(err?.message || err) }))
        .finally(() => asking.delete(dir));
      asking.set(dir, pending);
    }
    return pending;
  });

  ipcMain.handle('practice:answer', (_, { cwd, id, choice }: { cwd?: string; id: string; choice: number }): PracticeAnswered | null => {
    const question = store.questions(cwd || currentCwd()).find((q) => q.id === id);
    if (!question) return null;
    const correct = choice === question.answer;
    const card = store.record(`q:${id}`, correct ? 'solved' : 'missed');
    return { correct, answer: question.answer, explanation: question.explanation, file: question.file, returnsInDays: daysLeft(card) };
  });
}
