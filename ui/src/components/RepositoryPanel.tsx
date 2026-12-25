import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence } from 'motion/react';
import { toast } from 'sonner';
import { FolderGit2, RefreshCw } from 'lucide-react';
import type { GitHubRepositoryStatus, PullChecks, PullDetail, RepositoryActivity, RepositoryPull, SubchatProfile, SubchatSource, WorkflowJob, WorkflowRun } from '../../../src/types/subchat.js';
import { ToolButton, ToolEmpty, ToolError, ToolIconButton } from './ToolParts.js';
import { CHROME_ROW, DRAG, NO_DRAG, PanelCloseButton } from './WindowChrome.js';
import { BranchChip, LANE_COLORS } from './GitParts.js';
import { IssueTimeline } from './IssueTimeline.js';
import { LinearTimeline, useLinear } from './LinearTimeline.js';
import type { PullState } from './PullRequestCard.js';
import { PullRequestReview } from './PullRequestReview.js';
import { PullRequestTimeline } from './PullRequestTimeline.js';
import { DeckTabs, RepositoryDeck, type Section, sectionName, type Tile, useScrolledPast } from './RepositoryDeck.js';
import { pullKeys, RailEmpty, RowsWaiting, runState, since, useColors } from './RepositoryParts.js';
import { RunTimeline } from './RunTimeline.js';
import { subchatError } from './subchatCopy.js';

/** Pull requests returned with a note, by repository, number and commit; new commits take them off the list. */
const returned = new Set<string>();
/** Pull requests merged from here, by repository and number: GitHub's list can still have them for a moment. */
const merged = new Map<string, RepositoryPull>();
/** What was read of a pull request is good for this long. */
const DETAIL_KEPT_MS = 30_000;

type Delegate = (source: SubchatSource, title: string, summary: string, profile?: SubchatProfile) => void;

export function SubchatProfileSelect({ value, onChange, profiles, tr }: {
  value: string;
  onChange: (id: string) => void;
  profiles: SubchatProfile[];
  tr: boolean;
}) {
  return (
    <select
      aria-label={tr ? 'Subchat ajanı' : 'Subchat agent'}
      className="h-[28px] max-w-[180px] rounded-[8px] border border-fg/[0.1] bg-popover px-2 text-[13px] text-zinc-200 outline-none focus-visible:border-fg/[0.25]"
      value={value} onChange={(event) => onChange(event.target.value)}
    >
      <option value="">{tr ? 'Varsayılan ajan' : 'Default agent'}</option>
      {profiles.map((profile) => <option key={profile.id} value={profile.id}>{profile.name}</option>)}
    </select>
  );
}

/**
 * The project's repository, in the window's main panel: its parts as live pictures along the top, and
 * the one that is chosen as a list on the line that comes down from it.
 */
export function RepositoryPanel({ cwd, profiles, tr, lead, canDelegate, working, onDelegate, onCreatePull, onClose }: {
  cwd: string;
  profiles: SubchatProfile[];
  tr: boolean;
  /** Window buttons and the sidebar's switch, while the sidebar is hidden. */
  lead?: React.ReactNode;
  canDelegate: boolean;
  /** Agents at work on the project right now. */
  working: number;
  onDelegate: Delegate;
  onCreatePull?: () => void;
  onClose: () => void;
}) {
  const [tab, setTab] = useState<Section>('pulls');
  const [activity, setActivity] = useState<RepositoryActivity | null>(null);
  const [checks, setChecks] = useState<Record<string, PullChecks>>({});
  /** The pull request whose card is open, and the one whose changes fill the window. */
  const [openPull, setOpenPull] = useState<number | null>(null);
  const [reading, setReading] = useState<{ pull: RepositoryPull; file?: string } | null>(null);
  const [details, setDetails] = useState<Record<number, PullState>>({});
  const [mergedCount, setMergedCount] = useState(merged.size);
  const [openRun, setOpenRun] = useState<number | null>(null);
  const [openIssue, setOpenIssue] = useState<number | null>(null);
  const [openLinear, setOpenLinear] = useState<string | null>(null);
  const [profileId, setProfileId] = useState('');
  const [snapshot, setSnapshot] = useState<GitHubRepositoryStatus | null>(null);
  const [error, setError] = useState('');
  /** The project isn't on GitHub, which is no fault. */
  const [elsewhere, setElsewhere] = useState(false);
  const [loading, setLoading] = useState(false);
  const [refresh, setRefresh] = useState(0);

  useEffect(() => {
    if (!cwd || !window.warpApi?.getRepositoryStatus) return;
    let active = true;
    let loading = false;
    const load = async () => {
      if (loading) return;
      loading = true;
      setLoading(true);
      // The branches come from this computer alone, so they are there before GitHub has answered.
      void window.warpApi.getRepositoryActivity(cwd)
        .then((next: RepositoryActivity) => { if (active) setActivity(next); }, () => {});
      try {
        const next: GitHubRepositoryStatus = await window.warpApi.getRepositoryStatus(cwd);
        if (active) { setSnapshot(next); setError(''); setElsewhere(false); }
      } catch (err) {
        if (active) { setError(subchatError(err, tr)); setElsewhere(/no-github-remote|not-a-git-repository/.test(String(err))); }
      } finally {
        loading = false;
        if (active) setLoading(false);
      }
    };
    void load();
    const timer = window.setInterval(() => void load(), 60_000);
    return () => { active = false; window.clearInterval(timer); };
  }, [cwd, refresh, tr]);

  const listed = snapshot?.pulls?.items;
  const repository = snapshot?.repository;
  // The oldest first, as they lead up to now.
  const pulls = useMemo(() => {
    const opened = (pull: RepositoryPull) => Date.parse(pull.createdAt ?? pull.updatedAt);
    return (listed ?? []).filter((pull) => !merged.has(repository + '#' + pull.number)).sort((a, b) => opened(a) - opened(b));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- mergedCount stands for `merged`
  }, [listed, mergedCount, repository]);
  // A branch squashed into the base looks unfinished to git, as its own commits never got there.
  const shownActivity = useMemo(() => {
    const over = new Set([...merged].filter(([key]) => key.startsWith(repository + '#')).map(([, pull]) => pull.branch));
    return activity && over.size
      ? { ...activity, branches: activity.branches.filter(({ name }) => !over.has(name) || name === activity.base || name === activity.current) }
      : activity;
    // eslint-disable-next-line react-hooks/exhaustive-deps -- as above
  }, [activity, mergedCount, repository]);
  const heads = useMemo(() => pulls.flatMap((pull) => pull.sha ?? []).join(' '), [pulls]);
  useEffect(() => {
    if (!heads || !repository) return;
    let active = true;
    const load = () => void window.warpApi.getPullChecks({ cwd, repository, shas: heads.split(' ') })
      .then((next: Record<string, PullChecks>) => { if (active) setChecks(next); }, () => {});
    load();
    const timer = window.setInterval(load, 30_000);
    return () => { active = false; window.clearInterval(timer); };
  }, [cwd, heads, refresh, repository]);

  const delegate = useCallback<Delegate>((source, title, summary) => {
    onDelegate(source, title, summary, profiles.find((item) => item.id === profileId));
  }, [onDelegate, profileId, profiles]);
  const fixPull = useCallback((pull: RepositoryPull) => {
    if (repository) delegate({ kind: 'pull', repository, number: pull.number }, 'PR #' + pull.number, pull.title);
  }, [delegate, repository]);
  const openUrl = useCallback((url: string) => void window.warpApi.openGitHubProfile(url), []);
  const back = useCallback(() => setReading(null), []);

  const asked = useRef(new Map<number, { sha?: string; at: number }>());
  const readDetail = useCallback((pull: RepositoryPull, again = false) => {
    const before = asked.current.get(pull.number);
    if (!repository || (!again && before && before.sha === pull.sha && Date.now() - before.at < DETAIL_KEPT_MS)) return;
    asked.current.set(pull.number, { sha: pull.sha, at: Date.now() });
    if (again) setDetails((all) => ({ ...all, [pull.number]: { detail: all[pull.number]?.detail } }));
    void window.warpApi.getPullDetail({ cwd, repository, number: pull.number })
      .then((detail: PullDetail) => setDetails((all) => ({ ...all, [pull.number]: { detail } })))
      .catch((err: unknown) => {
        asked.current.delete(pull.number);
        setDetails((all) => ({ ...all, [pull.number]: { detail: all[pull.number]?.detail, error: subchatError(err, tr) } }));
      });
  }, [cwd, repository, tr]);
  const retryDetail = useCallback((pull: RepositoryPull) => readDetail(pull, true), [readDetail]);
  const showPull = useCallback((pull: RepositoryPull | null) => {
    setOpenPull(pull?.number ?? null);
    if (pull) readDetail(pull);
  }, [readDetail]);
  // New commits while it is open: what it says and changes is read again.
  const opened = pulls.find((pull) => pull.number === openPull);
  const openedSha = opened?.sha;
  useEffect(() => {
    if (opened) readDetail(opened);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only for another pull request or commit
  }, [openPull, openedSha]);

  // The commit that was read is the one that is merged, not one that came in since.
  const merge = useCallback(async (pull: RepositoryPull) => {
    const sha = details[pull.number]?.detail?.pull.sha ?? pull.sha;
    if (!repository || !sha) throw new Error('invalid-pull');
    await window.warpApi.mergePull({ cwd, repository, number: pull.number, sha });
  }, [cwd, details, repository]);
  const afterMerge = useCallback((pull: RepositoryPull) => {
    setReading(null);
    setOpenPull(null);
    merged.set(repository + '#' + pull.number, pull);
    setMergedCount(merged.size);
    setRefresh((count) => count + 1);
  }, [repository]);
  const returnKey = useCallback((pull: RepositoryPull) => `${repository}#${pull.number}:${pull.sha}`, [repository]);
  const isReturned = useCallback((pull: RepositoryPull) => returned.has(returnKey(pull)), [returnKey]);
  const sendBack = useCallback(async (pull: RepositoryPull, note: string) => {
    if (!repository) throw new Error('invalid-pull');
    const as: 'review' | 'comment' = await window.warpApi.sendBackPull({ cwd, repository, number: pull.number, note });
    returned.add(returnKey(pull));
    setOpenPull(null);
    toast.success(as === 'review' ? (tr ? 'Değişiklik istendi' : 'Changes requested') : (tr ? 'Not yorum olarak eklendi' : 'Note added as a comment'), {
      description: as === 'comment' ? (tr ? 'GitHub kendi pull request’inde değişiklik istemene izin vermiyor.' : 'GitHub doesn’t let you request changes on your own pull request.') : undefined,
      action: canDelegate ? { label: tr ? 'Ajana düzelttir' : 'Fix with an agent', onClick: () => fixPull(pull) } : undefined,
    });
  }, [canDelegate, cwd, fixPull, repository, returnKey, tr]);
  const readPull = useCallback((pull: RepositoryPull, file?: string) => setReading({ pull, file }), []);
  const fixRun = useCallback((run: WorkflowRun, job?: WorkflowJob) => {
    if (repository) delegate({ kind: 'workflow', repository, runId: run.id, attempt: run.attempt, jobId: job?.id }, 'CI #' + run.number, run.name + (job ? ' · ' + job.name : ''));
  }, [delegate, repository]);
  const linear = useLinear(refresh, tr);
  const { current } = activity ?? {};
  const base = activity?.base ?? 'main';
  const canCreate = !!onCreatePull && !!repository && !!current && !!activity?.base && current !== base && !pulls.some((pull) => pull.branch === current);

  // A branch has one colour in all of the lists.
  const colorsFor = useColors();
  const colorOf = useMemo(() => {
    const keys = pullKeys(pulls, base);
    const colors = colorsFor(keys.slice(0, LANE_COLORS.length));
    return (pull: RepositoryPull, i: number) => colors.get(keys[pulls.indexOf(pull)]) ?? LANE_COLORS[i % LANE_COLORS.length];
  }, [base, colorsFor, pulls]);

  // Escape leaves the page once no card, question or menu is open; those take the key before it gets here.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !event.defaultPrevented && !document.querySelector('[data-row-menu], [role="dialog"], [role="listbox"]') && !(event.target as Element).closest?.('input, textarea')) onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const scroller = useRef<HTMLDivElement>(null);
  const deck = useRef<HTMLDivElement>(null);
  const past = useScrolledPast(deck, !reading && !!cwd);
  const show = useCallback((section: Section) => {
    setReading(null);
    setTab(section);
    // From the header the pictures stay out of sight, and the list starts at its top.
    const el = scroller.current;
    if (el && deck.current && el.scrollTop > deck.current.offsetHeight) el.scrollTop = deck.current.offsetHeight;
  }, []);

  const runs = snapshot?.workflows.items ?? [];
  const issues = useMemo(() => [...(snapshot?.issues.items ?? [])].sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt)), [snapshot]);
  const problemOf = (section: Exclude<Section, 'linear'>) => error || (snapshot?.[section].error ? subchatError(snapshot[section].error!, tr) : '');

  const tiles = useMemo((): Tile[] => {
    const asking = tr ? 'GitHub’a soruluyor…' : 'Asking GitHub…';
    const unread = elsewhere ? (tr ? 'GitHub’a bağlı değil' : 'Not on GitHub') : tr ? 'Okunamadı' : 'Couldn’t be read';
    const wait = (section: Exclude<Section, 'linear'>) => (error || snapshot?.[section].error ? unread : !snapshot ? asking : '');
    const failing = pulls.filter((pull) => pull.sha && checks[pull.sha]?.failed).length;
    const checking = pulls.filter((pull) => { const state = pull.sha ? checks[pull.sha] : undefined; return !!state && state.done < state.total; }).length;
    const busy = runs.filter((run) => !run.conclusion).length;
    const over = runs.filter((run) => ['passed', 'failed'].includes(runState(run.status, run.conclusion)));
    const passed = over.length ? Math.round((over.filter((run) => run.conclusion === 'success').length / over.length) * 100) : null;
    const last = over[0] && runState(over[0].status, over[0].conclusion);
    const started = linear.issues?.filter((issue) => issue.stateType === 'started').length ?? 0;
    return [
      {
        id: 'pulls', count: snapshot && !wait('pulls') ? String(pulls.length) : undefined, countLabel: tr ? `${pulls.length} açık` : `${pulls.length} open`,
        note: wait('pulls') || (failing ? (tr ? `${failing} tanesinde kontrol düştü` : `${failing} with failing checks`) : checking ? (tr ? `${checking} tanesinde kontroller sürüyor` : `${checking} still being checked`)
          : pulls.length ? (tr ? 'Hepsi incelenmeyi bekliyor' : 'All waiting for review') : (tr ? 'Bekleyen yok' : 'Nothing waiting')),
        tone: failing ? 'bad' : checking ? 'busy' : undefined,
      },
      {
        id: 'workflows', count: passed === null ? undefined : tr ? `%${passed}` : `${passed}%`, countLabel: passed === null ? undefined : tr ? `yüzde ${passed} geçti` : `${passed} percent passed`,
        note: wait('workflows') || (busy ? (tr ? `${busy} tanesi çalışıyor` : `${busy} running now`) : last ? (last === 'failed' ? (tr ? 'Son çalıştırma başarısız' : 'The last run failed') : (tr ? 'Son çalıştırma geçti' : 'The last run passed')) : (tr ? 'Henüz çalıştırma yok' : 'No runs yet')),
        tone: busy ? 'busy' : last === 'failed' ? 'bad' : undefined,
      },
      {
        id: 'issues', count: snapshot && !wait('issues') ? String(issues.length) : undefined, countLabel: tr ? `${issues.length} açık` : `${issues.length} open`,
        note: wait('issues') || (issues.length ? (tr ? `En yenisi ${since(issues[0].createdAt, tr)}` : `Newest ${since(issues[0].createdAt, tr)}`) : (tr ? 'Açık issue yok' : 'None open')),
      },
      {
        id: 'linear', count: linear.issues ? String(linear.issues.length) : undefined, countLabel: linear.issues ? (tr ? `${linear.issues.length} iş` : `${linear.issues.length} issues`) : undefined,
        note: linear.error && linear.status?.connected ? (tr ? 'Okunamadı' : 'Couldn’t be read') : !linear.status?.connected ? (linear.status ? (tr ? 'Bağlamak için tıkla' : 'Click to connect') : '')
          : !linear.issues ? (tr ? 'Linear’a soruluyor…' : 'Asking Linear…') : started ? (tr ? `${started} tanesi sürüyor` : `${started} in progress`) : linear.issues.length ? (tr ? 'Başlanan yok' : 'None started') : (tr ? 'Sana atanan yok' : 'None assigned'),
      },
    ];
  }, [checks, elsewhere, error, issues, linear, pulls, runs, snapshot, tr]);

  const problem = tab === 'linear' ? '' : problemOf(tab);
  const name = (repository ?? cwd).split(/[\\/]/).pop();
  return (
    // The lists cover what passes behind them in the colour of what they lie on: here the panel's own.
    <div data-repository className="@container flex h-full min-h-0 flex-col text-[13px]" style={{ '--popover': 'var(--base-app)' } as React.CSSProperties}>
      <header className={`${CHROME_ROW} flex flex-shrink-0 items-center justify-between gap-4 pr-3 ${lead ? '' : 'pl-5'}`} style={DRAG}>
        <span className="flex min-w-0 flex-1 items-center gap-2.5">
          {lead}
          <h1 className="min-w-0 truncate font-medium text-zinc-100" title={repository ?? cwd}>{name || (tr ? 'Depo' : 'Repository')}</h1>
          {current && <span className="hidden min-w-0 @2xl:flex"><BranchChip name={current} icon color={current === base ? undefined : colorsFor([current]).get(current)} className="!max-w-[180px]" /></span>}
        </span>
        <span className="flex flex-shrink-0 justify-center" style={NO_DRAG}>
          <AnimatePresence>{past && <DeckTabs section={tab} tiles={tiles} tr={tr} onSection={show} />}</AnimatePresence>
        </span>
        <span className="flex min-w-0 flex-1 items-center justify-end gap-2" style={NO_DRAG}>
          {working > 0 && (
            <span className="flex min-w-0 items-center gap-2 text-[12px] text-zinc-400">
              <span className="flex gap-1" aria-hidden>
                {LANE_COLORS.slice(0, Math.min(working, 5)).map((color) => <span key={color} className="size-1.5 animate-pulse rounded-full motion-reduce:animate-none" style={{ background: color }} />)}
              </span>
              <span className="truncate">{tr ? `${working} ajan çalışıyor` : `${working} ${working === 1 ? 'agent' : 'agents'} working`}</span>
            </span>
          )}
          {canDelegate && !!profiles.length && <SubchatProfileSelect value={profileId} onChange={setProfileId} profiles={profiles} tr={tr} />}
          <ToolIconButton label={tr ? 'Yenile' : 'Refresh'} disabled={loading || !cwd} onClick={() => setRefresh((count) => count + 1)}>
            <RefreshCw size={14} className={loading ? 'animate-spin motion-reduce:animate-none' : ''} />
          </ToolIconButton>
          <PanelCloseButton label={tr ? 'Depoyu kapat' : 'Close repository'} run={onClose} />
        </span>
      </header>
      {!cwd ? <ToolEmpty icon={<FolderGit2 />} title={tr ? 'Proje seçilmedi' : 'No project selected'} hint={tr ? 'Kenar çubuğundan bir proje seçince deposu burada açılır.' : 'Pick a project in the sidebar to see its repository here.'} />
        : reading && repository ? (
          <PullRequestReview pull={reading.pull} file={reading.file} state={details[reading.pull.number]} checks={reading.pull.sha ? checks[reading.pull.sha] : undefined} tr={tr}
            canDelegate={canDelegate} onRetry={retryDetail} onMerge={merge} onMerged={afterMerge} onFix={fixPull} onOpen={openUrl} onBack={back} />
        ) : (
          <div ref={scroller} className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-6 pb-12 pt-2 [scrollbar-gutter:stable]">
            <div className="mx-auto max-w-[1080px]">
              <div ref={deck}>
                <RepositoryDeck section={tab} tiles={tiles} pulls={pulls} checks={checks} runs={runs} issues={issues} linear={linear} colorOf={colorOf} tr={tr} onSection={show}
                  onPull={(pull) => { show('pulls'); showPull(pull); }}
                  onRun={(run) => { show('workflows'); setOpenRun(run.id); }}
                  onIssue={(issue) => { show('issues'); setOpenIssue(issue.number); }} />
              </div>
              <section key={tab} aria-label={sectionName(tab, tr)}>
                {tab === 'linear' ? (
                  <LinearTimeline linear={linear} open={openLinear} tr={tr} canDelegate={canDelegate} onOpenIssue={setOpenLinear} onOpen={openUrl}
                    onDelegate={(issue) => delegate({ kind: 'linear', identifier: issue.identifier }, issue.identifier, issue.title)} />
                ) : tab === 'pulls' && shownActivity ? (
                  <PullRequestTimeline activity={shownActivity} pulls={pulls} checks={checks} repository={repository} colorsFor={colorsFor} tr={tr} canDelegate={canDelegate}
                    problem={problem || (!snapshot ? (tr ? 'GitHub’a soruluyor…' : 'Asking GitHub…') : undefined)}
                    open={openPull} states={details} sentBack={isReturned} onOpenPull={showPull} onNear={readDetail} onRetry={retryDetail}
                    onMerge={merge} onMerged={afterMerge} onSendBack={sendBack} onRead={readPull} onFix={fixPull} onOpen={openUrl} onCreate={canCreate ? onCreatePull : undefined} />
                ) : elsewhere ? (
                  <RailEmpty title={tr ? 'Bu proje GitHub’a bağlı değil' : 'This project isn’t on GitHub'} hint={tr ? 'Projeye bir GitHub uzak deposu eklediğinde burası dolar.' : 'Add a GitHub remote to the project and this fills up.'} />
                ) : problem ? (
                  <div className="pt-4"><ToolError action={<ToolButton variant="ghost" onClick={() => setRefresh((count) => count + 1)}>{tr ? 'Yeniden dene' : 'Retry'}</ToolButton>}>{problem}</ToolError></div>
                ) : !snapshot ? <RowsWaiting label={tr ? 'Depo durumu yükleniyor' : 'Loading the repository'} />
                  : tab === 'workflows' ? (
                    <RunTimeline runs={runs} base={base} cwd={cwd} repository={snapshot.repository} open={openRun} colorsFor={colorsFor} tr={tr} canDelegate={canDelegate} onOpenRun={setOpenRun} onFix={fixRun} onOpen={openUrl} />
                  ) : tab === 'issues' ? (
                    <IssueTimeline issues={issues} open={openIssue} tr={tr} canDelegate={canDelegate} onOpenIssue={setOpenIssue} onOpen={openUrl}
                      onDelegate={(issue) => delegate({ kind: 'issue', repository: snapshot.repository, number: issue.number }, '#' + issue.number, issue.title)} />
                  ) : null}
              </section>
            </div>
          </div>
        )}
    </div>
  );
}
