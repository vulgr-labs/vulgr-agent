import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Check, CircleAlert, CircleCheck, Lightbulb, LoaderCircle, PanelRightClose, Play, X } from 'lucide-react';
import type { AskResult, PracticeAnswered, PracticeChecked, PracticeExercise, PracticeNext, PracticeQuestions } from '../../../src/engine/practice.js';
import type { PracticeText } from '../../../src/engine/practiceProblems.js';
import type { PracticeLang, PracticeTestResult } from '../../../src/engine/practiceRunner.js';
import { Button } from '@/components/ui/button.js';
import { Switch } from '@/components/ui/switch.js';
import { useI18n } from '../i18n/index.js';
import { displayCombo } from '../shortcuts.js';
import { CodeEditor, type CodeEditorHandle } from './CodeEditor.js';
import { OptionSelect } from './OptionSelect.js';
import { usePracticeOffer } from './PracticeOffer.js';
import { ThinkingMark } from './micro/ThinkingMark.js';
import { CHROME_ROW, DRAG, iconBtn, NO_DRAG, WindowControls } from './WindowChrome.js';

/** What the chat's agents are up to, so practising never means missing them. */
export interface ChatAgentStatus {
  running: boolean;
  /** An agent is stopped at an approval. */
  waiting: boolean;
  failed: boolean;
}

const LANGUAGES: Array<{ value: PracticeLang; label: string; file: string }> = [
  { value: 'ts', label: 'TypeScript', file: 'solution.ts' },
  { value: 'js', label: 'JavaScript', file: 'solution.js' },
  { value: 'py', label: 'Python', file: 'solution.py' },
];

/** Problems skipped since the app started, so closing the panel doesn't bring one straight back. */
const skipped = new Set<string>();

/** An unfinished answer, kept so the panel can be closed the moment the agent needs you. */
interface Draft {
  code: string;
  /** The hint was opened, so solving it counts as solved with help. */
  helped: boolean;
}
const draftKey = (exercise: PracticeExercise) => `vulgr.practice.draft.${exercise.lang}.${exercise.id}`;
const readDraft = (exercise: PracticeExercise): Draft | null => {
  try {
    const saved = JSON.parse(localStorage.getItem(draftKey(exercise)) ?? 'null');
    return typeof saved?.code === 'string' ? { code: saved.code, helped: !!saved.helped } : null;
  } catch {
    return null;
  }
};
const writeDraft = (exercise: PracticeExercise, draft: Draft | null) => {
  try {
    if (draft) localStorage.setItem(draftKey(exercise), JSON.stringify(draft));
    else localStorage.removeItem(draftKey(exercise));
  } catch {
    // Private mode or a full store: the answer just isn't kept.
  }
};

/** Text with `code` in backticks. */
const Prose: React.FC<{ text: string; className?: string }> = ({ text, className = '' }) => (
  <p className={`text-[13px] leading-[1.6] select-text ${className}`}>
    {text.split('`').map((part, i) =>
      i % 2 ? <code key={i} className="rounded bg-fg/[0.07] px-1 py-px font-mono text-[12px] text-zinc-200">{part}</code> : part
    )}
  </p>
);

const CODE = 'whitespace-pre-wrap break-words font-mono text-[12px] leading-5 select-text';

/** The agent's state, in one line above the exercise. */
const AgentStrip: React.FC<{ activity: ChatAgentStatus; onGoToChat: () => void }> = ({ activity, onGoToChat }) => {
  const { t } = useI18n();
  // "Done" is only news for a run that was seen working while the panel was open.
  const [sawRun, setSawRun] = useState(activity.running);
  useEffect(() => {
    if (activity.running) setSawRun(true);
  }, [activity.running]);
  if (!activity.running && !activity.waiting && !sawRun) return null;
  const [icon, label] = activity.waiting
    ? [<CircleAlert size={14} className="text-amber-400" />, t.practice.agentWaiting]
    : activity.running
      ? [<ThinkingMark working size={14} />, t.practice.agentWorking]
      : activity.failed
        ? [<CircleAlert size={14} className="text-red-400" />, t.practice.agentFailed]
        : [<CircleCheck size={14} className="text-emerald-400" />, t.practice.agentDone];
  const quiet = activity.running && !activity.waiting;
  return (
    <div role="status" className="flex h-10 flex-shrink-0 items-center gap-2 border-b border-line px-4 text-[12.5px]">
      {icon}
      <span className={`min-w-0 flex-1 truncate ${quiet ? 'text-zinc-500' : 'text-zinc-100'}`}>{label}</span>
      {!quiet && (
        <Button type="button" size="xs" onClick={onGoToChat}>
          {t.practice.backToChat}
        </Button>
      )}
    </div>
  );
};

const TestRow: React.FC<{ result: PracticeTestResult }> = ({ result }) => {
  const { t } = useI18n();
  const where = result.line ? ` (${t.practice.line(result.line)})` : '';
  return (
    <li className="flex gap-2 py-2">
      <span className="mt-[3px] flex-shrink-0">{result.pass ? <Check size={13} className="text-emerald-400" /> : <X size={13} className="text-red-400" />}</span>
      <div className="min-w-0 flex-1">
        <div className={`${CODE} text-zinc-300`}>{result.call}</div>
        {!result.pass && (
          <dl className={`mt-1 grid grid-cols-[auto_1fr] gap-x-3 ${CODE}`}>
            <dt className="font-sans text-zinc-500">{t.practice.expected}</dt>
            <dd className="text-zinc-300">{result.expected}</dd>
            <dt className="font-sans text-zinc-500">{t.practice.got}</dt>
            <dd className="text-red-400">{result.error ? result.error + where : result.actual ?? <span className="font-sans text-zinc-500">{t.practice.notRun}</span>}</dd>
          </dl>
        )}
      </div>
    </li>
  );
};

/** What came of a run: how many tests pass, what stopped it, and the tests, failing ones first. */
const RunReport: React.FC<{ checked: PracticeChecked; tx: (text: PracticeText) => string }> = ({ checked: { run, solved }, tx }) => {
  const { t } = useI18n();
  const why =
    run.status === 'timeout' ? t.practice.timedOut
    : run.status === 'no-runtime' ? t.practice.noPython
    : run.status === 'crashed' ? run.error ?? t.practice.crashed
    : run.status === 'failed-to-load' ? run.error ?? t.practice.missing
    : null;
  return (
    <div>
      <div className={`text-[13px] font-medium ${solved ? 'text-emerald-400' : 'text-zinc-100'}`}>
        {solved ? t.practice.allPassed
          : run.status === 'failed-to-load' ? `${t.practice.cannotLoad}${run.line ? ` (${t.practice.line(run.line)})` : ''}`
          : run.status === 'no-runtime' ? null
          : t.practice.passed(run.passed, run.total)}
      </div>
      {why && <p className={`mt-1 text-[12.5px] leading-relaxed text-red-400 select-text ${run.error ? 'font-mono' : ''}`}>{why}</p>}
      {solved && (
        <>
          <Prose text={tx(solved.idea)} className="mt-1.5 text-zinc-400" />
          <p className="mt-1.5 text-[12px] text-zinc-500">{t.practice.returns(solved.returnsInDays)}</p>
        </>
      )}
      {!solved && run.results.length > 0 && (
        <ul className="mt-1 divide-y divide-line">
          {[...run.results].sort((a, b) => Number(a.pass) - Number(b.pass)).map((result) => <TestRow key={result.call} result={result} />)}
        </ul>
      )}
      {run.printed && (
        <div className="mt-2">
          <div className="text-[12px] text-zinc-500">{t.practice.printed}</div>
          <pre className={`mt-1 ${CODE} text-zinc-400`}>{run.printed}</pre>
        </div>
      )}
    </div>
  );
};

const CodeTab: React.FC<{ cwd?: string }> = ({ cwd }) => {
  const { t, lang: uiLang } = useI18n();
  const tx = (text: PracticeText) => (uiLang === 'tr' ? text.tr : text.en);
  const [next, setNext] = useState<PracticeNext | null>(null);
  const [draft, setDraft] = useState<Draft>({ code: '', helped: false });
  const [checked, setChecked] = useState<PracticeChecked | null>(null);
  const [solution, setSolution] = useState<{ code: string; idea: PracticeText } | null>(null);
  const [running, setRunning] = useState(false);
  const [failed, setFailed] = useState(false);
  const editor = useRef<CodeEditorHandle>(null);
  const exercise = next?.exercise;
  // Which problem is on screen, to drop answers that arrive for an earlier one.
  const shown = useRef('');
  shown.current = exercise ? draftKey(exercise) : '';

  /** Without a language, the project's own. */
  const load = useCallback(
    async (lang?: PracticeLang) => {
      try {
        const got: PracticeNext = await window.warpApi.nextPractice({ cwd, lang, skip: [...skipped] });
        // Everything was skipped: go round again.
        if (skipped.has(got.exercise.id)) skipped.clear();
        setNext(got);
        setDraft(readDraft(got.exercise) ?? { code: got.exercise.starter, helped: false });
        setChecked(null);
        setSolution(null);
        setFailed(false);
      } catch {
        setFailed(true);
      }
    },
    [cwd]
  );
  useEffect(() => void load(), [load]);

  if (!exercise) return failed ? <p className="p-4 text-[13px] text-zinc-400">{t.practice.unavailable}</p> : null;
  const language = LANGUAGES.find((l) => l.value === exercise.lang)!;
  const finished = !!checked?.solved || !!solution;

  const keep = (change: Partial<Draft>) => {
    const updated = { ...draft, ...change };
    setDraft(updated);
    writeDraft(exercise, updated.code === exercise.starter && !updated.helped ? null : updated);
  };
  const run = async () => {
    if (running) return;
    const key = shown.current;
    setRunning(true);
    setFailed(false);
    try {
      const result: PracticeChecked | null = await window.warpApi.runPractice({ id: exercise.id, lang: exercise.lang, code: draft.code, helped: draft.helped });
      if (shown.current !== key) return;
      setChecked(result);
      setFailed(!result);
      if (result?.solved) {
        writeDraft(exercise, null);
        setNext({ ...next, progress: result.solved.progress });
      }
    } catch {
      if (shown.current === key) setFailed(true);
    } finally {
      setRunning(false);
    }
  };
  const showSolution = async () => {
    setSolution(await window.warpApi.getPracticeSolution({ id: exercise.id, lang: exercise.lang }));
    writeDraft(exercise, null);
  };
  const skip = () => {
    // Solving one before it is due doesn't move it, so it would come straight back too.
    if (!finished || exercise.state === 'early') skipped.add(exercise.id);
    void load(exercise.lang);
  };
  const startOver = () => {
    editor.current?.reset(shown.current, exercise.starter);
    keep({ code: exercise.starter });
    setChecked(null);
  };

  return (
    <>
      <div className="max-h-[45%] overflow-y-auto px-4 py-3">
        <div className="flex items-start gap-3">
          <div className="min-w-0 flex-1">
            <h3 className="text-[15px] font-medium text-zinc-100">{tx(exercise.title)}</h3>
            <p className="mt-0.5 text-[12px] text-zinc-500">
              {t.practice[exercise.level]} · {exercise.state === 'repeat' ? t.practice.repeat : t.practice.progress(next.progress.solved, next.progress.total)}
            </p>
          </div>
          <div className="w-32 flex-shrink-0" title={t.practice.language}>
            <OptionSelect value={exercise.lang} items={LANGUAGES} disabled={running} onValueChange={(value) => void load(value as PracticeLang)} />
          </div>
        </div>
        {next.unsupported && <p className="mt-2 text-[12px] text-amber-400">{t.practice.unsupported(next.unsupported)}</p>}
        {exercise.state === 'early' && <p className="mt-2 text-[12px] text-zinc-500">{t.practice.early}</p>}
        <Prose text={tx(exercise.body)} className="mt-2 text-zinc-300" />
        <div className="mt-2 space-y-1">
          {exercise.examples.map((example) => (
            <div key={example.call} className={`${CODE} text-zinc-500`}>
              {example.call} <span aria-hidden>→</span> <span className="text-zinc-300">{example.expected}</span>
            </div>
          ))}
        </div>
        {draft.helped && (
          <div className="mt-3 flex gap-2">
            <Lightbulb size={14} className="mt-[3px] flex-shrink-0 text-amber-400" />
            <Prose text={tx(exercise.hint)} className="text-zinc-400" />
          </div>
        )}
      </div>

      <div
        className="min-h-[140px] flex-1 border-y border-line"
        onKeyDownCapture={(e) => {
          if (e.key !== 'Enter' || !(e.ctrlKey || e.metaKey)) return;
          e.preventDefault();
          e.stopPropagation();
          void run();
        }}
      >
        <CodeEditor
          key={shown.current}
          ref={editor}
          fileKey={shown.current}
          initialText={draft.code}
          filename={language.file}
          wrap={false}
          onChange={(_, code) => keep({ code })}
          onSave={() => void run()}
        />
      </div>

      {(checked || solution || failed) && (
        <div className="max-h-[40%] overflow-y-auto border-b border-line px-4 py-3" aria-live="polite">
          {failed && <p className="text-[12.5px] text-red-400">{t.practice.unavailable}</p>}
          {solution ? (
            <>
              <div className="text-[13px] font-medium text-zinc-100">{t.practice.solution}</div>
              <pre className={`mt-1.5 ${CODE} text-zinc-300`}>{solution.code}</pre>
              <Prose text={tx(solution.idea)} className="mt-2 text-zinc-400" />
              <p className="mt-1.5 text-[12px] text-zinc-500">{t.practice.returns(1)}</p>
            </>
          ) : (
            checked && <RunReport checked={checked} tx={tx} />
          )}
        </div>
      )}

      <div className="flex flex-shrink-0 items-center gap-1 px-3 py-2.5">
        {!finished && !draft.helped && <Button type="button" size="sm" variant="ghost" onClick={() => keep({ helped: true })}>{t.practice.hint}</Button>}
        {!finished && draft.helped && <Button type="button" size="sm" variant="ghost" onClick={() => void showSolution()}>{t.practice.showSolution}</Button>}
        {!finished && draft.code !== exercise.starter && <Button type="button" size="sm" variant="ghost" onClick={startOver}>{t.practice.startOver}</Button>}
        <span className="flex-1" />
        {finished ? (
          <Button type="button" size="sm" onClick={skip}>{t.practice.next}</Button>
        ) : (
          <>
            <Button type="button" size="sm" variant="ghost" disabled={running} onClick={skip}>{t.practice.skip}</Button>
            <Button type="button" size="sm" disabled={running} onClick={() => void run()} title={displayCombo('Ctrl+Enter')}>
              {running ? <LoaderCircle className="animate-spin motion-reduce:animate-none" /> : <Play />}
              {running ? t.practice.running : t.practice.run}
            </Button>
          </>
        )}
      </div>
    </>
  );
};

const ProjectTab: React.FC<{ cwd?: string }> = ({ cwd }) => {
  const { t, lang } = useI18n();
  const [questions, setQuestions] = useState<PracticeQuestions | null>(null);
  const [asking, setAsking] = useState(false);
  const [error, setError] = useState('');
  const [answered, setAnswered] = useState<{ choice: number; result: PracticeAnswered } | null>(null);
  const live = useRef(true);
  useEffect(() => {
    live.current = true;
    return () => {
      live.current = false;
    };
  }, []);

  const load = useCallback(async (): Promise<PracticeQuestions | null> => {
    const got: PracticeQuestions | null = await window.warpApi.getPracticeQuestions({ cwd }).catch(() => null);
    if (!live.current) return null;
    setAnswered(null);
    setQuestions(got ?? { due: [], total: 0, asking: false });
    return got;
  }, [cwd]);

  const ask = useCallback(async () => {
    setAsking(true);
    setError('');
    const result: AskResult = await window.warpApi.askPracticeQuestions({ cwd, lang }).catch((err: unknown) => ({ added: 0, error: 'failed', detail: String(err) }));
    if (!live.current) return;
    setAsking(false);
    if (result.error) setError(result.error === 'no-agent' ? t.practice.askNoAgent : t.practice.askFailed(result.detail ?? ''));
    await load();
  }, [cwd, lang, load, t]);

  // Opening the tab while questions are still being written picks the same request up again.
  useEffect(() => {
    void load().then((got) => got?.asking && void ask());
    // Only when the project changes; a language switch must not ask again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cwd]);

  if (!questions) return null;
  const question = questions.due[0];

  if (asking || !question) {
    return (
      <div className="flex-1 overflow-y-auto px-4 py-4">
        {asking ? (
          <p className="flex items-start gap-2 text-[13px] leading-[1.6] text-zinc-400" role="status">
            <LoaderCircle size={14} className="mt-[3px] flex-shrink-0 animate-spin motion-reduce:animate-none" />
            {t.practice.asking}
          </p>
        ) : (
          <>
            <Prose text={questions.total ? t.practice.nothingDue(questions.total) : t.practice.projectIntro} className="text-zinc-400" />
            {error && <p className="mt-3 text-[12.5px] leading-relaxed text-red-400 select-text" role="alert">{error}</p>}
            <Button type="button" size="sm" className="mt-4" onClick={() => void ask()}>
              {questions.total ? t.practice.askMore : t.practice.ask}
            </Button>
          </>
        )}
      </div>
    );
  }

  const choose = async (choice: number) => {
    if (answered) return;
    const result: PracticeAnswered | null = await window.warpApi.answerPracticeQuestion({ cwd, id: question.id, choice });
    if (!live.current) return;
    if (result) setAnswered({ choice, result });
    else void load();
  };
  return (
    <>
      <div className="flex-1 overflow-y-auto px-4 py-4">
        <p className="text-[12px] text-zinc-500">{t.practice.left(questions.due.length)}</p>
        <Prose text={question.question} className="mt-1 !text-[14px] text-zinc-100" />
        <div className="mt-3 space-y-1.5">
          {question.options.map((option, i) => {
            const right = answered?.result.answer === i;
            const wrong = answered?.choice === i && !right;
            return (
              <button
                key={option}
                type="button"
                disabled={!!answered}
                onClick={() => void choose(i)}
                className={`flex w-full items-start gap-2 rounded-lg border px-3 py-2 text-left transition-colors ${
                  right ? 'border-emerald-400/50' : wrong ? 'border-red-400/50' : 'border-line enabled:hover:bg-fg/[0.05]'
                }`}
              >
                <Prose text={option} className={`min-w-0 flex-1 ${answered && !right && !wrong ? 'text-zinc-500' : 'text-zinc-200'}`} />
                {right && <Check size={14} className="mt-[3px] flex-shrink-0 text-emerald-400" />}
                {wrong && <X size={14} className="mt-[3px] flex-shrink-0 text-red-400" />}
              </button>
            );
          })}
        </div>
        {answered && (
          <div className="mt-4" aria-live="polite">
            <div className={`text-[13px] font-medium ${answered.result.correct ? 'text-emerald-400' : 'text-zinc-100'}`}>
              {answered.result.correct ? t.practice.correct : t.practice.wrong}
            </div>
            <Prose text={answered.result.explanation} className="mt-1 text-zinc-400" />
            {answered.result.file && <div className={`mt-2 ${CODE} text-zinc-500`}>{answered.result.file}</div>}
            <p className="mt-2 text-[12px] text-zinc-500">{t.practice.returns(answered.result.returnsInDays)}</p>
          </div>
        )}
      </div>
      {answered && (
        <div className="flex flex-shrink-0 justify-end border-t border-line px-3 py-2.5">
          <Button type="button" size="sm" onClick={() => void load()}>
            {questions.due.length > 1 ? t.practice.nextQuestion : t.practice.finish}
          </Button>
        </div>
      )}
    </>
  );
};

/**
 * Practice, docked beside the workspace rather than over it: the chat and the terminals stay in
 * view and keep working while a problem is being solved.
 */
export const PracticePanel: React.FC<{
  /** A CSS width; the app leaves the same room free beside it. */
  width: string;
  cwd?: string;
  activity: ChatAgentStatus;
  onClose: () => void;
  onGoToChat: () => void;
}> = ({ width, cwd, activity, onClose, onGoToChat }) => {
  const { t } = useI18n();
  const [tab, setTab] = useState<'code' | 'project'>('code');
  const [offer, setOffer] = usePracticeOffer();
  return (
    <aside aria-label={t.practice.title} className="fixed inset-y-0 right-0 z-30 flex flex-col border-l border-line bg-shell" style={{ width }}>
      <div className={`${CHROME_ROW} flex items-center gap-1 border-b border-line pl-4 pr-2`} style={DRAG}>
        <div role="tablist" className="flex min-w-0 flex-1 items-center gap-4">
          {(['code', 'project'] as const).map((id) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={tab === id}
              onClick={() => setTab(id)}
              style={NO_DRAG}
              className={`h-7 truncate text-[13px] transition-colors ${tab === id ? 'font-medium text-zinc-100' : 'text-zinc-500 hover:text-zinc-200'}`}
            >
              {id === 'code' ? t.practice.tabCode : t.practice.tabProject}
            </button>
          ))}
        </div>
        <button type="button" onClick={onClose} style={NO_DRAG} className={iconBtn()} title={t.common.close} aria-label={`${t.common.close}: ${t.practice.title}`}>
          {/* Not an X: off macOS the window's own close button sits right beside it. */}
          <PanelRightClose size={14} />
        </button>
        <WindowControls />
      </div>
      <AgentStrip activity={activity} onGoToChat={onGoToChat} />
      {/* Both stay mounted, so looking at the other tab doesn't lose a result. */}
      <div role="tabpanel" className={tab === 'code' ? 'flex min-h-0 flex-1 flex-col' : 'hidden'}>
        <CodeTab key={cwd} cwd={cwd} />
      </div>
      <div role="tabpanel" className={tab === 'project' ? 'flex min-h-0 flex-1 flex-col' : 'hidden'}>
        <ProjectTab key={cwd} cwd={cwd} />
      </div>
      {/* At the left: the window's bottom right corner belongs to the sub-chat button. */}
      <label className="flex h-9 flex-shrink-0 items-center gap-2 border-t border-line px-4 text-[12px] text-zinc-500">
        <Switch size="sm" checked={offer} onCheckedChange={setOffer} />
        {t.practice.offerSetting}
      </label>
    </aside>
  );
};
