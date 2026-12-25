import React, { useCallback, useEffect, useState } from 'react';
import { AlertCircle, CheckCircle2, ChevronRight, CircleDot, ExternalLink, FolderGit2, GitPullRequest, KeyRound, ListTodo, LoaderCircle, RefreshCw, Workflow } from 'lucide-react';
import type { GitHubRepositoryStatus, LinearIssue, LinearStatus, SubchatProfile, SubchatSource, WorkflowJob, WorkflowRun } from '../../../src/types/subchat.js';
import { workflowFailed } from '../../../src/types/subchat.js';
import { TOOL_BODY, ToolBar, ToolButton, ToolEmpty, ToolError, ToolHeader, ToolIconButton, ToolList, ToolRow, ToolTabs, toolField } from './ToolParts.js';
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
  const section = tab === 'linear' ? undefined : snapshot?.[tab];
  const problem = tab === 'linear' ? '' : error || (section?.error ? subchatError(section.error, tr) : '');
  const empty = {
    workflows: tr ? 'GitHub Actions çalıştırması yok' : 'No GitHub Actions runs',
    issues: tr ? 'Açık issue yok' : 'No open issues',
    pulls: tr ? 'Açık pull request yok' : 'No open pull requests',
    linear: '',
  }[tab];

  return (
    <>
      <ToolHeader
        icon={<FolderGit2 />}
        title={tr ? 'Depo' : 'Repository'}
        detail={[snapshot?.repository || cwd || (tr ? 'Proje seçilmedi' : 'No project selected'), snapshot?.branch].filter(Boolean).join(' · ')}
        closeLabel={tr ? 'Kapat' : 'Close'}
      >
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
            { id: 'workflows', label: 'CI/CD', icon: <Workflow /> },
            { id: 'issues', label: tr ? 'Issue’lar' : 'Issues', icon: <CircleDot /> },
            { id: 'pulls', label: tr ? 'PR’lar' : 'Pull requests', icon: <GitPullRequest /> },
            { id: 'linear', label: 'Linear', icon: <ListTodo /> },
          ]}
        />
        {canDelegate && <SubchatProfileSelect value={profileId} onChange={setProfileId} profiles={profiles} tr={tr} />}
      </ToolBar>
      <div className={TOOL_BODY}>
        {tab === 'linear' && <LinearPanel tr={tr} canDelegate={canDelegate} delegate={delegate} />}
        {problem && <div className="mb-3"><ToolError>{problem}</ToolError></div>}
        {tab !== 'linear' && !snapshot && loading && <ToolEmpty title={tr ? 'Depo durumu yükleniyor…' : 'Loading repository status…'} />}
        {section && !section.error && !section.items.length && <ToolEmpty title={empty} />}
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
        {snapshot && tab === 'pulls' && !!snapshot.pulls?.items.length && (
          <ToolList>
            {snapshot.pulls.items.map((pull) => (
              <li key={pull.number}>
                <ToolRow
                  title={<><Tag>#{pull.number}</Tag>{pull.title}</>}
                  note={<span className="truncate">{pull.branch}{pull.draft ? (tr ? ' · taslak' : ' · draft') : ''} · {when(pull.updatedAt, tr)}</span>}
                >
                  {canDelegate && <ToolButton title={tr ? 'Review yorumlarını ve düşen kontrolleri ajana gönder' : 'Send review comments and failing checks to an agent'}
                    onClick={() => delegate({ kind: 'pull', repository: snapshot.repository, number: pull.number }, 'PR #' + pull.number, pull.title)}>
                    {tr ? 'Yorumları düzelt' : 'Fix feedback'}
                  </ToolButton>}
                  <GitHubLink url={pull.url} tr={tr} />
                </ToolRow>
              </li>
            ))}
          </ToolList>
        )}
      </div>
    </>
  );
}
