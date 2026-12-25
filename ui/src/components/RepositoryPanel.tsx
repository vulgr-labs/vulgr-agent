import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';
import { AlertCircle, CheckCircle2, ChevronRight, CircleDot, ExternalLink, FolderGit2, GitPullRequest, KeyRound, ListTodo, LoaderCircle, RefreshCw, Workflow } from 'lucide-react';
import type { GitHubRepositoryStatus, LinearIssue, LinearStatus, PullChecks, PullDetail, RepositoryActivity, RepositoryPull, SubchatProfile, SubchatSource, WorkflowJob, WorkflowRun } from '../../../src/types/subchat.js';
import { workflowFailed } from '../../../src/types/subchat.js';
import { TOOL_BODY, ToolBar, ToolButton, ToolEmpty, ToolError, ToolHeader, ToolIconButton, ToolList, ToolRow, ToolTabs, toolField } from './ToolParts.js';
import { LANE_COLORS } from './GitParts.js';
import type { PullState } from './PullRequestCard.js';
import { PullRequestReview } from './PullRequestReview.js';
import { PullRequestTimeline } from './PullRequestTimeline.js';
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
      className="h-[30px] max-w-[200px] rounded-[8px] border border-fg/[0.1] bg-popover px-2 text-[13px] text-zinc-200 outline-none focus-visible:border-fg/[0.25]"
      value={value} onChange={(event) => onChange(event.target.value)}
    >
      <option value="">{tr ? 'Varsayılan ajan' : 'Default agent'}</option>
      {profiles.map((profile) => <option key={profile.id} value={profile.id}>{profile.name}</option>)}
    </select>
  );
}

const statusLabels: Record<string, [string, string]> = {
  success: ['Başarılı', 'Passed'],
  failure: ['Başarısız', 'Failed'],
  timed_out: ['Zaman aşımı', 'Timed out'],
  startup_failure: ['Başlatma hatası', 'Startup failure'],
  in_progress: ['Çalışıyor', 'Running'],
  queued: ['Kuyrukta', 'Queued'],
  completed: ['Tamamlandı', 'Completed'],
  action_required: ['Eylem gerekli', 'Action required'],
  cancelled: ['İptal edildi', 'Cancelled'],
  skipped: ['Atlandı', 'Skipped'],
  neutral: ['Nötr', 'Neutral'],
  waiting: ['Bekliyor', 'Waiting'],
  pending: ['Bekliyor', 'Pending'],
  stale: ['Güncel değil', 'Stale'],
};

const when = (date: string, tr: boolean) => new Date(date).toLocaleString(tr ? 'tr' : 'en', { dateStyle: 'medium', timeStyle: 'short' });
/** The number before a title, quieter than the title. */
const Tag = ({ children }: { children: React.ReactNode }) => <span className="mr-1.5 text-zinc-500">{children}</span>;

function RunStatus({ status, conclusion, tr }: { status: string; conclusion: string | null; tr: boolean }) {
  const label = statusLabels[conclusion || status]?.[tr ? 0 : 1] || (conclusion || status).replaceAll('_', ' ');
  const icon = conclusion === 'success'
    ? <CheckCircle2 size={15} className="text-emerald-500" />
    : workflowFailed(conclusion) || conclusion === 'action_required'
      ? <AlertCircle size={15} className="text-rose-500" />
      : status === 'in_progress'
        ? <LoaderCircle size={15} className="animate-spin text-amber-500 motion-reduce:animate-none" />
        : <CircleDot size={15} className={conclusion ? 'text-fg/50' : 'text-amber-500'} />;
  return <span className="inline-flex shrink-0 items-center gap-1.5 text-[12px] text-zinc-400">{icon}{label}</span>;
}

function GitHubLink({ url, tr }: { url: string; tr: boolean }) {
  return (
    <ToolIconButton label={tr ? 'GitHub’da aç' : 'Open on GitHub'} onClick={() => void window.warpApi.openGitHubProfile(url)}>
      <ExternalLink size={14} />
    </ToolIconButton>
  );
}

function WorkflowRow({ run, cwd, repository, tr, canDelegate, delegate }: {
  run: WorkflowRun;
  cwd: string;
  repository: string;
  tr: boolean;
  canDelegate: boolean;
  delegate: Delegate;
}) {
  const [open, setOpen] = useState(false);
  const [jobs, setJobs] = useState<WorkflowJob[] | null>(null);
  const [error, setError] = useState('');
  const [reload, setReload] = useState(0);
  useEffect(() => {
    if (!open) return;
    let active = true;
    setError('');
    void window.warpApi.getWorkflowJobs({ cwd, repository, runId: run.id, attempt: run.attempt })
      .then((items: WorkflowJob[]) => { if (active) setJobs(items); })
      .catch((err: unknown) => { if (active) setError(subchatError(err, tr)); });
    return () => { active = false; };
  }, [cwd, repository, run.id, run.attempt, run.status, open, reload, tr]);
  const send = (job?: WorkflowJob) => delegate({
    kind: 'workflow', repository, runId: run.id, attempt: run.attempt, jobId: job?.id,
  }, 'CI #' + run.number, run.name + (job ? ' · ' + job.name : ''));

  return (
    <li>
      <ToolRow
        title={
          <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="flex w-full items-center gap-2 text-left outline-none focus-visible:underline">
            <ChevronRight size={14} className={'shrink-0 text-zinc-500 transition-transform ' + (open ? 'rotate-90' : '')} />
            <span className="min-w-0 truncate"><Tag>#{run.number}</Tag>{run.name}</span>
          </button>
        }
        note={<span className="truncate pl-[22px]">{run.branch || 'HEAD'} · {run.sha.slice(0, 7)} · {when(run.updatedAt, tr)}</span>}
      >
        <RunStatus status={run.status} conclusion={run.conclusion} tr={tr} />
        {canDelegate && workflowFailed(run.conclusion) && <ToolButton onClick={() => send()}>{tr ? 'Ajana devret' : 'Delegate'}</ToolButton>}
        <GitHubLink url={run.url} tr={tr} />
      </ToolRow>
      {open && (
        <div className="border-t border-fg/[0.07] bg-fg/[0.02] py-1 pl-[34px] pr-3 text-[12px] text-zinc-400">
          {error ? (
            <div className="flex items-center justify-between gap-2 py-1">
              <span role="alert">{error}</span>
              <ToolButton variant="ghost" onClick={() => setReload((n) => n + 1)}>{tr ? 'Yeniden dene' : 'Retry'}</ToolButton>
            </div>
          ) : !jobs ? <p role="status" className="py-1.5">{tr ? 'CI işleri yükleniyor…' : 'Loading jobs…'}</p>
            : !jobs.length ? <p className="py-1.5">{tr ? 'Henüz bir CI işi yok.' : 'No jobs yet.'}</p>
              : (
                <ul>
                  {jobs.map((job) => (
                    <li key={job.id} className="flex min-h-[32px] flex-wrap items-center gap-2 py-1">
                      <div className="min-w-36 flex-1">
                        <div className="break-words text-zinc-200">{job.name}</div>
                        {!!job.failedSteps.length && <div className="break-words text-red-400 light:text-red-600">{job.failedSteps.join(' · ')}</div>}
                      </div>
                      <RunStatus status={job.status} conclusion={job.conclusion} tr={tr} />
                      {canDelegate && workflowFailed(job.conclusion) && <ToolButton variant="ghost" onClick={() => send(job)}>{tr ? 'Ajana devret' : 'Delegate'}</ToolButton>}
                    </li>
                  ))}
                </ul>
              )}
        </div>
      )}
    </li>
  );
}

function LinearPanel({ tr, canDelegate, delegate }: { tr: boolean; canDelegate: boolean; delegate: Delegate }) {
  const [status, setStatus] = useState<LinearStatus | null>(null);
  const [issues, setIssues] = useState<LinearIssue[] | null>(null);
  const [key, setKey] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [refresh, setRefresh] = useState(0);

  useEffect(() => {
    let active = true;
    void window.warpApi.getLinearStatus().then((next: LinearStatus) => { if (active) setStatus(next); });
    return () => { active = false; };
  }, []);
  useEffect(() => {
    if (!status?.connected) return;
    let active = true;
    setError('');
    void window.warpApi.getLinearIssues()
      .then((items: LinearIssue[]) => { if (active) setIssues(items); })
      .catch((err: unknown) => { if (active) setError(subchatError(err, tr)); });
    return () => { active = false; };
  }, [status?.connected, refresh, tr]);

  const connect = async () => {
    setBusy(true);
    setError('');
    try {
      setStatus(await window.warpApi.connectLinear(key.trim()));
      setKey('');
    } catch (err) {
      setError(subchatError(err, tr));
    } finally {
      setBusy(false);
    }
  };
  const disconnect = async () => {
    setStatus(await window.warpApi.disconnectLinear());
    setIssues(null);
  };

  if (!status) return <ToolEmpty title={tr ? 'Linear yükleniyor…' : 'Loading Linear…'} />;
  if (!status.connected) {
    return (
      <form className="mx-auto max-w-md space-y-3 py-8" onSubmit={(event) => { event.preventDefault(); void connect(); }}>
        <div>
          <p className="text-zinc-100">{tr ? 'Linear’ı bağla' : 'Connect Linear'}</p>
          <p className="mt-1 text-[12px] leading-relaxed text-zinc-500">
            {tr
              ? 'Sana atanmış Linear işlerini görmek ve ajana devretmek için bir Linear kişisel API anahtarı ekle. Anahtar bu bilgisayarın anahtar zincirinde saklanır.'
              : 'Add a Linear personal API key to see the issues assigned to you and hand them to an agent. The key stays in this computer’s keychain.'}
          </p>
        </div>
        <input type="password" autoComplete="off" spellCheck={false} value={key} onChange={(event) => setKey(event.target.value)}
          placeholder="lin_api_…" aria-label={tr ? 'Linear API anahtarı' : 'Linear API key'} className={toolField} />
        <div className="flex flex-wrap items-center justify-between gap-2">
          <ToolButton variant="ghost" className="-ml-2.5 text-zinc-400" onClick={() => void window.warpApi.openGitHubProfile('https://linear.app/settings/account/security')}>
            <ExternalLink />{tr ? 'Linear’da anahtar oluştur' : 'Create a key in Linear'}
          </ToolButton>
          <ToolButton type="submit" variant="default" disabled={busy || !key.trim()}>
            <KeyRound />{busy ? (tr ? 'Kontrol ediliyor…' : 'Checking…') : (tr ? 'Bağlan' : 'Connect')}
          </ToolButton>
        </div>
        {error && <ToolError>{error}</ToolError>}
      </form>
    );
  }
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2 text-[12px] text-zinc-500">
        <span>{tr ? 'Bağlı hesap: ' : 'Connected as '}{status.user}</span>
        <span className="flex gap-1">
          <ToolButton variant="ghost" onClick={() => setRefresh((n) => n + 1)}><RefreshCw />{tr ? 'İşleri yenile' : 'Refresh issues'}</ToolButton>
          <ToolButton variant="ghost" onClick={() => void disconnect()}>{tr ? 'Bağlantıyı kes' : 'Disconnect'}</ToolButton>
        </span>
      </div>
      {error && <ToolError>{error}</ToolError>}
      {!issues && !error && <ToolEmpty title={tr ? 'İşler yükleniyor…' : 'Loading issues…'} />}
      {issues && !issues.length && <ToolEmpty icon={<ListTodo />} title={tr ? 'Sana atanmış açık iş yok' : 'No open issues assigned to you'} />}
      {issues && !!issues.length && (
        <ToolList>
          {issues.map((issue) => (
            <li key={issue.identifier}>
              <ToolRow title={<><Tag>{issue.identifier}</Tag>{issue.title}</>} note={<span>{issue.state} · {when(issue.updatedAt, tr)}</span>}>
                {canDelegate && <ToolButton onClick={() => delegate(
                  { kind: 'linear', identifier: issue.identifier }, issue.identifier, issue.title,
                )}>{tr ? 'Ajana devret' : 'Delegate'}</ToolButton>}
                <ToolIconButton label={tr ? 'Linear’da aç' : 'Open in Linear'} onClick={() => void window.warpApi.openGitHubProfile(issue.url)}>
                  <ExternalLink size={14} />
                </ToolIconButton>
              </ToolRow>
            </li>
          ))}
        </ToolList>
      )}
    </div>
  );
}

export function RepositoryPanel({ cwd, profiles, tr, canDelegate, working, onDelegate, onCreatePull }: {
  cwd: string;
  profiles: SubchatProfile[];
  tr: boolean;
  canDelegate: boolean;
  /** Agents at work on the project right now. */
  working: number;
  onDelegate: Delegate;
  onCreatePull?: () => void;
}) {
  const [tab, setTab] = useState<'pulls' | 'workflows' | 'issues' | 'linear'>('pulls');
  const [activity, setActivity] = useState<RepositoryActivity | null>(null);
  const [checks, setChecks] = useState<Record<string, PullChecks>>({});
  /** The pull request whose card is open, and the one whose changes fill the window. */
  const [openPull, setOpenPull] = useState<number | null>(null);
  const [reading, setReading] = useState<{ pull: RepositoryPull; file?: string } | null>(null);
  const [details, setDetails] = useState<Record<number, PullState>>({});
  const [mergedCount, setMergedCount] = useState(merged.size);
  const [profileId, setProfileId] = useState('');
  const [snapshot, setSnapshot] = useState<GitHubRepositoryStatus | null>(null);
  const [error, setError] = useState('');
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
        if (active) { setSnapshot(next); setError(''); }
      } catch (err) {
        if (active) setError(subchatError(err, tr));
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
    if (tab !== 'pulls' || !heads || !repository) return;
    let active = true;
    const load = () => void window.warpApi.getPullChecks({ cwd, repository, shas: heads.split(' ') })
      .then((next: Record<string, PullChecks>) => { if (active) setChecks(next); }, () => {});
    load();
    const timer = window.setInterval(load, 30_000);
    return () => { active = false; window.clearInterval(timer); };
  }, [cwd, heads, refresh, repository, tab]);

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
  const section = tab === 'linear' ? undefined : snapshot?.[tab];
  const problem = tab === 'linear' ? '' : error || (section?.error ? subchatError(section.error, tr) : '');
  const empty = {
    workflows: tr ? 'GitHub Actions çalıştırması yok' : 'No GitHub Actions runs',
    issues: tr ? 'Açık issue yok' : 'No open issues',
    pulls: '',
    linear: '',
  }[tab];
  const { current, base } = activity ?? {};
  const canCreate = !!onCreatePull && !!repository && !!current && !!base && current !== base && !pulls.some((pull) => pull.branch === current);

  if (reading && repository) {
    return (
      <PullRequestReview pull={reading.pull} file={reading.file} state={details[reading.pull.number]} checks={reading.pull.sha ? checks[reading.pull.sha] : undefined} tr={tr}
        canDelegate={canDelegate} onRetry={retryDetail} onMerge={merge} onMerged={afterMerge} onFix={fixPull} onOpen={openUrl} onBack={back} />
    );
  }

  return (
    <>
      <ToolHeader
        icon={<FolderGit2 />}
        title={(repository ?? cwd).split(/[\\/]/).pop() || (tr ? 'Depo' : 'Repository')}
        detail={[repository || cwd || (tr ? 'Proje seçilmedi' : 'No project selected'), snapshot?.branch ?? current].filter(Boolean).join(' · ')}
        closeLabel={tr ? 'Kapat' : 'Close'}
      >
        {working > 0 && (
          <span className="mr-1 flex flex-shrink-0 items-center gap-2 text-[12px] text-zinc-400">
            <span className="flex gap-1" aria-hidden>
              {LANE_COLORS.slice(0, Math.min(working, 5)).map((color) => <span key={color} className="size-1.5 animate-pulse rounded-full motion-reduce:animate-none" style={{ background: color }} />)}
            </span>
            {tr ? `${working} ajan çalışıyor` : `${working} ${working === 1 ? 'agent' : 'agents'} working`}
          </span>
        )}
        <ToolIconButton label={tr ? 'Yenile' : 'Refresh'} disabled={loading || !cwd} onClick={() => setRefresh((count) => count + 1)}>
          <RefreshCw size={14} className={loading ? 'animate-spin motion-reduce:animate-none' : ''} />
        </ToolIconButton>
      </ToolHeader>
      <ToolBar>
        <ToolTabs
          label={tr ? 'Depo görünümleri' : 'Repository views'}
          value={tab}
          onChange={setTab}
          tabs={[
            { id: 'pulls', label: tr ? 'Pull request’ler' : 'Pull requests', icon: <GitPullRequest /> },
            { id: 'workflows', label: 'CI/CD', icon: <Workflow /> },
            { id: 'issues', label: tr ? 'Issue’lar' : 'Issues', icon: <CircleDot /> },
            { id: 'linear', label: 'Linear', icon: <ListTodo /> },
          ]}
        />
        {canDelegate && <SubchatProfileSelect value={profileId} onChange={setProfileId} profiles={profiles} tr={tr} />}
      </ToolBar>
      <div className={TOOL_BODY}>
        {tab === 'linear' && <LinearPanel tr={tr} canDelegate={canDelegate} delegate={delegate} />}
        {problem && !(tab === 'pulls' && activity) && <div className="mb-3"><ToolError>{problem}</ToolError></div>}
        {tab !== 'linear' && !snapshot && loading && !(tab === 'pulls' && activity) && <ToolEmpty title={tr ? 'Depo durumu yükleniyor…' : 'Loading repository status…'} />}
        {section && !section.error && !section.items.length && tab !== 'pulls' && <ToolEmpty title={empty} />}
        {tab === 'pulls' && shownActivity && (
          <PullRequestTimeline activity={shownActivity} pulls={pulls} checks={checks} repository={repository} tr={tr} canDelegate={canDelegate}
            problem={problem || (!snapshot ? (tr ? 'GitHub’a soruluyor…' : 'Asking GitHub…') : undefined)}
            open={openPull} states={details} sentBack={isReturned} onOpenPull={showPull} onNear={readDetail} onRetry={retryDetail}
            onMerge={merge} onMerged={afterMerge} onSendBack={sendBack} onRead={readPull} onFix={fixPull} onOpen={openUrl} onCreate={canCreate ? onCreatePull : undefined} />
        )}
        {snapshot && tab === 'workflows' && !!snapshot.workflows.items.length && (
          <ToolList>
            {snapshot.workflows.items.map((run) => <WorkflowRow key={run.id + ':' + run.attempt} run={run} cwd={cwd}
              repository={snapshot.repository} canDelegate={canDelegate} tr={tr} delegate={delegate} />)}
          </ToolList>
        )}
        {snapshot && tab === 'issues' && !!snapshot.issues.items.length && (
          <ToolList>
            {snapshot.issues.items.map((issue) => (
              <li key={issue.number}>
                <ToolRow title={<><Tag>#{issue.number}</Tag>{issue.title}</>} note={<span>{when(issue.updatedAt, tr)}</span>}>
                  {canDelegate && <ToolButton onClick={() => delegate(
                    { kind: 'issue', repository: snapshot.repository, number: issue.number }, '#' + issue.number, issue.title,
                  )}>{tr ? 'Ajana devret' : 'Delegate'}</ToolButton>}
                  <GitHubLink url={issue.url} tr={tr} />
                </ToolRow>
              </li>
            ))}
          </ToolList>
        )}
      </div>
    </>
  );
}
