import { useCallback, useEffect, useState } from 'react';
import { AlertCircle, CheckCircle2, ChevronRight, CircleDot, ExternalLink, GitBranch, GitPullRequest, KeyRound, ListTodo, LoaderCircle, RefreshCw, Workflow } from 'lucide-react';
import type { GitHubRepositoryStatus, LinearIssue, LinearStatus, SubchatProfile, SubchatSource, WorkflowJob, WorkflowRun } from '../../../src/types/subchat.js';
import { workflowFailed } from '../../../src/types/subchat.js';
import { Button } from './ui/button.js';
import { subchatError } from './subchatCopy.js';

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
      className="h-8 max-w-full rounded-md border border-fg/15 bg-base-inset px-2 text-xs text-fg focus-visible:outline focus-visible:outline-ring"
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

function RunStatus({ status, conclusion, tr }: { status: string; conclusion: string | null; tr: boolean }) {
  const label = statusLabels[conclusion || status]?.[tr ? 0 : 1] || (conclusion || status).replaceAll('_', ' ');
  const icon = conclusion === 'success'
    ? <CheckCircle2 size={15} className="text-emerald-500" />
    : workflowFailed(conclusion) || conclusion === 'action_required'
      ? <AlertCircle size={15} className="text-rose-500" />
      : status === 'in_progress'
        ? <LoaderCircle size={15} className="animate-spin text-amber-500 motion-reduce:animate-none" />
        : <CircleDot size={15} className={conclusion ? 'text-fg/50' : 'text-amber-500'} />;
  return <span className="inline-flex shrink-0 items-center gap-1.5 text-xs text-fg/70">{icon}{label}</span>;
}

function GitHubLink({ url, tr }: { url: string; tr: boolean }) {
  return (
    <Button type="button" size="icon-sm" variant="ghost" title={tr ? 'GitHub’da aç' : 'Open on GitHub'}
      aria-label={tr ? 'GitHub’da aç' : 'Open on GitHub'} onClick={() => void window.warpApi.openGitHubProfile(url)}>
      <ExternalLink size={14} />
    </Button>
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
    <li className="rounded-lg border border-fg/10 bg-base-inset">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 p-2">
        <button type="button" aria-expanded={open} onClick={() => setOpen(!open)}
          className="flex min-w-40 flex-1 items-center gap-2 rounded-md p-1 text-left hover:bg-fg/5">
          <ChevronRight size={15} className={'shrink-0 text-fg/45 transition-transform ' + (open ? 'rotate-90' : '')} />
          <span className="min-w-0">
            <span className="block truncate text-sm font-medium">{run.name} <span className="font-normal text-fg/50">#{run.number}</span></span>
            <span className="block truncate font-mono text-[11px] text-fg/55">
              {run.branch || 'HEAD'} · {run.sha.slice(0, 7)} · {new Date(run.updatedAt).toLocaleString()}
            </span>
          </span>
        </button>
        <RunStatus status={run.status} conclusion={run.conclusion} tr={tr} />
        {canDelegate && workflowFailed(run.conclusion) && (
          <Button type="button" size="sm" variant="outline" onClick={() => send()}>{tr ? 'Ajana devret' : 'Delegate'}</Button>
        )}
        <GitHubLink url={run.url} tr={tr} />
      </div>
      {open && (
        <div className="border-t border-fg/10 px-3 py-2 text-xs text-fg/65">
          {error ? (
            <div className="flex items-center justify-between gap-2">
              <span role="alert">{error}</span>
              <Button type="button" size="sm" variant="ghost" onClick={() => setReload((n) => n + 1)}>{tr ? 'Yeniden dene' : 'Retry'}</Button>
            </div>
          ) : !jobs ? <p role="status">{tr ? 'CI işleri yükleniyor…' : 'Loading jobs…'}</p>
            : !jobs.length ? <p>{tr ? 'Henüz bir CI işi yok.' : 'No jobs yet.'}</p>
              : (
                <ul className="divide-y divide-fg/10">
                  {jobs.map((job) => (
                    <li key={job.id} className="flex flex-wrap items-center gap-2 py-2">
                      <div className="min-w-36 flex-1">
                        <div className="break-words font-medium text-fg">{job.name}</div>
                        {!!job.failedSteps.length && <div className="break-words text-rose-500">{job.failedSteps.join(' · ')}</div>}
                      </div>
                      <RunStatus status={job.status} conclusion={job.conclusion} tr={tr} />
                      {canDelegate && workflowFailed(job.conclusion) && (
                        <Button type="button" size="sm" variant="ghost" onClick={() => send(job)}>{tr ? 'Ajana devret' : 'Delegate'}</Button>
                      )}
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

  if (!status) return <p role="status" className="text-sm text-fg/60">{tr ? 'Linear yükleniyor…' : 'Loading Linear…'}</p>;
  if (!status.connected) {
    return (
      <form className="space-y-3 text-sm" onSubmit={(event) => { event.preventDefault(); void connect(); }}>
        <p className="text-fg/70">
          {tr
            ? 'Sana atanmış Linear işlerini görmek ve ajana devretmek için bir Linear kişisel API anahtarı ekle. Anahtar bu bilgisayarın anahtar zincirinde saklanır.'
            : 'Add a Linear personal API key to see the issues assigned to you and hand them to an agent. The key stays in this computer’s keychain.'}
        </p>
        <Button type="button" size="sm" variant="ghost"
          onClick={() => void window.warpApi.openGitHubProfile('https://linear.app/settings/account/security')}>
          <ExternalLink size={14} />{tr ? 'Linear’da anahtar oluştur' : 'Create a key in Linear'}
        </Button>
        <div className="flex flex-wrap gap-2">
          <input type="password" autoComplete="off" spellCheck={false} value={key} onChange={(event) => setKey(event.target.value)}
            placeholder="lin_api_…" aria-label={tr ? 'Linear API anahtarı' : 'Linear API key'}
            className="h-8 min-w-48 flex-1 rounded-md border border-fg/15 bg-base-inset px-2 font-mono text-xs text-fg focus-visible:outline focus-visible:outline-ring" />
          <Button type="submit" size="sm" disabled={busy || !key.trim()}>
            <KeyRound size={14} />{busy ? (tr ? 'Kontrol ediliyor…' : 'Checking…') : (tr ? 'Bağlan' : 'Connect')}
          </Button>
        </div>
        {error && <p role="alert" className="text-rose-500">{error}</p>}
      </form>
    );
  }
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-fg/60">
        <span>{tr ? 'Bağlı hesap: ' : 'Connected as '}{status.user}</span>
        <span className="flex gap-1">
          <Button type="button" size="sm" variant="ghost" onClick={() => setRefresh((n) => n + 1)}><RefreshCw size={14} />{tr ? 'Yenile' : 'Refresh'}</Button>
          <Button type="button" size="sm" variant="ghost" onClick={() => void disconnect()}>{tr ? 'Bağlantıyı kes' : 'Disconnect'}</Button>
        </span>
      </div>
      {error && <p role="alert" className="flex gap-2 rounded-md border border-rose-500/20 bg-rose-500/5 p-3 text-sm text-fg"><AlertCircle size={16} className="mt-0.5 shrink-0 text-rose-500" />{error}</p>}
      {!issues && !error && <p role="status" className="text-sm text-fg/60">{tr ? 'İşler yükleniyor…' : 'Loading issues…'}</p>}
      {issues && !issues.length && <p className="text-sm text-fg/60">{tr ? 'Sana atanmış açık iş yok.' : 'No open issues assigned to you.'}</p>}
      {issues && !!issues.length && (
        <ul className="space-y-2">
          {issues.map((issue) => (
            <li key={issue.identifier} className="flex flex-wrap items-center gap-2 rounded-lg border border-fg/10 bg-base-inset p-2 pl-3">
              <div className="min-w-40 flex-1">
                <p className="break-words text-sm font-medium"><span className="text-fg/50">{issue.identifier}</span> {issue.title}</p>
                <p className="text-[11px] text-fg/55">{issue.state} · {new Date(issue.updatedAt).toLocaleString()}</p>
              </div>
              {canDelegate && <Button type="button" size="sm" variant="outline" onClick={() => delegate(
                { kind: 'linear', identifier: issue.identifier }, issue.identifier, issue.title,
              )}>{tr ? 'Ajana devret' : 'Delegate'}</Button>}
              <Button type="button" size="icon-sm" variant="ghost" title={tr ? 'Linear’da aç' : 'Open in Linear'}
                aria-label={tr ? 'Linear’da aç' : 'Open in Linear'} onClick={() => void window.warpApi.openGitHubProfile(issue.url)}>
                <ExternalLink size={14} />
              </Button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export function RepositoryPanel({ cwd, profiles, tr, canDelegate, onDelegate }: {
  cwd: string;
  profiles: SubchatProfile[];
  tr: boolean;
  canDelegate: boolean;
  onDelegate: Delegate;
}) {
  const [tab, setTab] = useState<'workflows' | 'issues' | 'pulls' | 'linear'>('workflows');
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

  const delegate = useCallback<Delegate>((source, title, summary) => {
    onDelegate(source, title, summary, profiles.find((item) => item.id === profileId));
  }, [onDelegate, profileId, profiles]);
  const section = tab === 'workflows' || tab === 'issues' || tab === 'pulls' ? snapshot?.[tab] : undefined;

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <div className="truncate text-sm font-medium">{snapshot?.repository || cwd || (tr ? 'Proje seçilmedi' : 'No project selected')}</div>
          {snapshot?.branch && <div className="mt-1 flex items-center gap-1.5 text-xs text-fg/55"><GitBranch size={13} />{snapshot.branch}</div>}
        </div>
        <Button type="button" size="sm" variant="outline" disabled={loading || !cwd} onClick={() => setRefresh((count) => count + 1)}>
          <RefreshCw size={14} className={loading ? 'animate-spin motion-reduce:animate-none' : ''} />{tr ? 'Yenile' : 'Refresh'}
        </Button>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-fg/10 pb-2">
        <div className="flex flex-wrap gap-1" aria-label={tr ? 'Depo görünümleri' : 'Repository views'}>
          <Button type="button" size="sm" variant={tab === 'workflows' ? 'secondary' : 'ghost'} aria-pressed={tab === 'workflows'} onClick={() => setTab('workflows')}>
            <Workflow size={15} />CI/CD
          </Button>
          <Button type="button" size="sm" variant={tab === 'issues' ? 'secondary' : 'ghost'} aria-pressed={tab === 'issues'} onClick={() => setTab('issues')}>
            <CircleDot size={15} />Issues
          </Button>
          <Button type="button" size="sm" variant={tab === 'pulls' ? 'secondary' : 'ghost'} aria-pressed={tab === 'pulls'} onClick={() => setTab('pulls')}>
            <GitPullRequest size={15} />{tr ? 'PR’lar' : 'Pull requests'}
          </Button>
          <Button type="button" size="sm" variant={tab === 'linear' ? 'secondary' : 'ghost'} aria-pressed={tab === 'linear'} onClick={() => setTab('linear')}>
            <ListTodo size={15} />Linear
          </Button>
        </div>
        {canDelegate && <SubchatProfileSelect value={profileId} onChange={setProfileId} profiles={profiles} tr={tr} />}
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain pr-1">
        {tab === 'linear' && <LinearPanel tr={tr} canDelegate={canDelegate} delegate={delegate} />}
        {(tab === 'workflows' || tab === 'issues' || tab === 'pulls') && (error || section?.error) && (
          <p role="alert" className="mb-3 flex gap-2 rounded-md border border-rose-500/20 bg-rose-500/5 p-3 text-sm text-fg">
            <AlertCircle size={16} className="mt-0.5 shrink-0 text-rose-500" />{error || subchatError(section?.error, tr)}
          </p>
        )}
        {(tab === 'workflows' || tab === 'issues' || tab === 'pulls') && !snapshot && loading && <p role="status" className="text-sm text-fg/60">{tr ? 'Depo durumu yükleniyor…' : 'Loading repository status…'}</p>}
        {snapshot && section && !section.error && !section.items.length && (
          <p className="text-sm text-fg/60">{tab === 'workflows' ? (tr ? 'GitHub Actions çalıştırması bulunamadı.' : 'No GitHub Actions runs found.')
            : tab === 'pulls' ? (tr ? 'Açık pull request yok.' : 'No open pull requests.')
              : (tr ? 'Açık Issue bulunamadı.' : 'No open issues found.')}</p>
        )}
        {snapshot && tab === 'pulls' && (
          <ul className="space-y-2">
            {(snapshot.pulls?.items ?? []).map((pull) => (
              <li key={pull.number} className="flex flex-wrap items-center gap-2 rounded-lg border border-fg/10 bg-base-inset p-2 pl-3">
                <div className="min-w-40 flex-1">
                  <p className="break-words text-sm font-medium"><span className="text-fg/50">#{pull.number}</span> {pull.title}</p>
                  <p className="truncate font-mono text-[11px] text-fg/55">
                    {pull.branch}{pull.draft ? (tr ? ' · taslak' : ' · draft') : ''} · {new Date(pull.updatedAt).toLocaleString()}
                  </p>
                </div>
                {canDelegate && <Button type="button" size="sm" variant="outline" title={tr ? 'Review yorumlarını ve düşen kontrolleri ajana gönder' : 'Send review comments and failing checks to an agent'}
                  onClick={() => delegate({ kind: 'pull', repository: snapshot.repository, number: pull.number }, 'PR #' + pull.number, pull.title)}>
                  {tr ? 'Yorumları düzelt' : 'Fix feedback'}
                </Button>}
                <GitHubLink url={pull.url} tr={tr} />
              </li>
            ))}
          </ul>
        )}
        {snapshot && tab === 'workflows' && (
          <ul className="space-y-2">
            {snapshot.workflows.items.map((run) => <WorkflowRow key={run.id + ':' + run.attempt} run={run} cwd={cwd}
              repository={snapshot.repository} canDelegate={canDelegate} tr={tr} delegate={delegate} />)}
          </ul>
        )}
        {snapshot && tab === 'issues' && (
          <ul className="space-y-2">
            {snapshot.issues.items.map((issue) => (
              <li key={issue.number} className="flex flex-wrap items-center gap-2 rounded-lg border border-fg/10 bg-base-inset p-2 pl-3">
                <div className="min-w-40 flex-1">
                  <p className="break-words text-sm font-medium"><span className="text-fg/50">#{issue.number}</span> {issue.title}</p>
                  <p className="text-[11px] text-fg/55">{new Date(issue.updatedAt).toLocaleString()}</p>
                </div>
                {canDelegate && <Button type="button" size="sm" variant="outline" onClick={() => delegate(
                  { kind: 'issue', repository: snapshot.repository, number: issue.number }, '#' + issue.number, issue.title,
                )}>{tr ? 'Ajana devret' : 'Delegate'}</Button>}
                <GitHubLink url={issue.url} tr={tr} />
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
