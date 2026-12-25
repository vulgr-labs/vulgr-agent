import { execFile } from 'node:child_process';
import { foldChecks, type BotPull } from './bot.js';
import { promisify, stripVTControlCharacters } from 'node:util';
import {
  workflowFailed,
  type GitHubRepositoryStatus,
  type GitHubSource,
  type IssueLabel,
  type PullChecks,
  type PullDetail,
  type RepositoryIssue,
  type RepositoryPull,
  type WorkflowJob,
  type WorkflowRun,
} from '../types/subchat.js';

const exec = promisify(execFile);
const API = 'https://api.github.com';
const PAGE_SIZE = 25;
const LOG_BYTES = 512 * 1024;
const LOG_EXCERPT = 4500;
/** Pull requests whose checks are asked for at a time, and how long finished checks are taken as final. */
const CHECKED_PULLS = 12;
const CHECKS_KEPT_MS = 5 * 60_000;
const DIFF_CHARS = 3 * 1024 * 1024;
/** How much of an issue's description comes with the list. */
const ISSUE_CHARS = 20_000;
const SHA = /^[a-f0-9]{40}$/i;

interface LocalRepository {
  root: string;
  name: string;
  remote: string;
  branch: string | null;
}

interface RemoteUser {
  login: string;
  avatar_url?: string;
}

interface RemoteIssue {
  number: number;
  title: string;
  body: string | null;
  updated_at: string;
  created_at?: string;
  user?: RemoteUser | null;
  labels?: Array<string | { name?: string; color?: string | null }>;
  assignees?: RemoteUser[] | null;
  comments?: number;
  pull_request?: object;
}

interface RemotePull {
  number: number;
  title: string;
  body: string | null;
  draft?: boolean;
  state: string;
  updated_at: string;
  created_at?: string;
  user?: RemoteUser | null;
  head: { ref: string; sha: string };
  base: { ref: string };
}

/** What GitHub adds when one pull request is asked for by itself. */
interface RemotePullDetail extends RemotePull {
  mergeable?: boolean | null;
  commits?: number;
  additions?: number;
  deletions?: number;
  changed_files?: number;
  requested_teams?: Array<{ name: string }>;
  requested_reviewers?: Array<{ login: string }>;
}

interface RemoteComment {
  id?: number;
  body: string | null;
  user: { login: string; type?: string } | null;
  /** What the writer is to the repository: OWNER, MEMBER, COLLABORATOR, CONTRIBUTOR, NONE… */
  author_association?: string;
  created_at?: string;
  submitted_at?: string;
  pull_request_review_id?: number | null;
  path?: string;
  line?: number | null;
  original_line?: number | null;
  state?: string;
}

interface RemoteRun {
  id: number;
  run_number: number;
  run_attempt: number;
  name: string;
  display_title?: string;
  event?: string;
  actor?: RemoteUser | null;
  triggering_actor?: RemoteUser | null;
  head_branch: string | null;
  head_sha: string;
  status: string;
  conclusion: string | null;
  created_at?: string;
  run_started_at?: string;
  updated_at: string;
}

interface RemoteJob {
  id: number;
  name: string;
  status: string;
  conclusion: string | null;
  started_at?: string | null;
  completed_at?: string | null;
  steps?: Array<{ name: string; status?: string; conclusion: string | null; started_at?: string | null; completed_at?: string | null }>;
}

export function githubRepositoryName(remote: string): string | null {
  const match = /^(?:(?:https:\/\/(?:[^\/@\s]+@)?|ssh:\/\/git@)github\.com(?::\d+)?\/|git@github\.com:)([a-z\d][a-z\d-]*)\/([a-z\d_.-]+?)\/?$/i.exec(remote.trim());
  const name = match?.[2].replace(/\.git$/i, '');
  return match && name && name !== '.' && name !== '..' ? (match[1] + '/' + name) : null;
}

const git = async (cwd: string, args: string[]) =>
  (await exec('git', args, { cwd, encoding: 'utf8', windowsHide: true, timeout: 10_000 })).stdout.trim();

export async function localGitHubRepository(cwd: string): Promise<LocalRepository> {
  const root = await git(cwd, ['rev-parse', '--show-toplevel']).catch(() => '');
  if (!root) throw new Error('not-a-git-repository');
  const [remotes, branch] = await Promise.all([
    git(root, ['remote']),
    git(cwd, ['symbolic-ref', '--quiet', '--short', 'HEAD']).catch(() => ''),
  ]);
  const names = remotes.split(/\r?\n/).filter(Boolean);
  const ordered = [...new Set(['origin', ...names])];
  for (const remote of ordered) {
    const name = githubRepositoryName(await git(root, ['config', '--get', 'remote.' + remote + '.url']).catch(() => ''));
    if (name) return { root, name, remote, branch: branch || null };
  }
  throw new Error('no-github-remote');
}

async function localGhToken(): Promise<string | null> {
  const result = await exec('gh', ['auth', 'token', '--hostname', 'github.com'], {
    encoding: 'utf8', windowsHide: true, timeout: 4_000,
  }).catch(() => null);
  return result?.stdout.trim() || null;
}

function validId(id: number): boolean {
  return Number.isSafeInteger(id) && id > 0;
}

export function safeGitHubContext(text: string): string {
  return stripVTControlCharacters(text)
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '')
    .replace(/\b(?:github_pat_[a-z\d_]{20,}|gh[pousr]_[a-z\d]{20,}|(?:sk|sk-proj)-[a-z\d_-]{20,}|AKIA[A-Z0-9]{16})\b/gi, '[redacted]')
    .replace(/(\b(?:authorization:\s*(?:basic|bearer)\s+|(?:api[_-]?key|password|access[_-]?token|secret)\s*=\s*))\S+/gi, '$1[redacted]');
}

/** Someone's picture, only from GitHub itself. */
const picture = (user?: RemoteUser | null) => (user?.avatar_url?.startsWith('https://avatars.githubusercontent.com/') ? user.avatar_url : undefined);

/** A label's colour, or none when it isn't six hex digits. */
export const labelColor = (color?: string | null) => (/^#?[\da-f]{6}$/i.test(color ?? '') ? '#' + color!.replace('#', '').toLowerCase() : undefined);

function mapRun(repository: string, row: RemoteRun): WorkflowRun {
  const by = row.triggering_actor ?? row.actor;
  return {
    id: row.id, number: row.run_number, attempt: row.run_attempt || 1, name: row.name,
    title: row.display_title || row.name, event: row.event ?? '', author: by?.login, avatar: picture(by),
    branch: row.head_branch, sha: row.head_sha, status: row.status, conclusion: row.conclusion,
    startedAt: row.run_started_at ?? row.created_at ?? row.updated_at, updatedAt: row.updated_at,
    url: 'https://github.com/' + repository + '/actions/runs/' + row.id,
  };
}

function mapIssue(repository: string, row: RemoteIssue): RepositoryIssue {
  const labels = (row.labels ?? []).flatMap((label): IssueLabel[] => {
    const { name, color } = typeof label === 'string' ? { name: label, color: undefined } : label;
    return name ? [{ name, color: labelColor(color) }] : [];
  });
  return {
    number: row.number, title: row.title, author: row.user?.login, avatar: picture(row.user),
    labels, assignees: (row.assignees ?? []).map((person) => person.login), comments: row.comments ?? 0,
    ...description(row.body, ISSUE_CHARS), createdAt: row.created_at ?? row.updated_at, updatedAt: row.updated_at,
    url: 'https://github.com/' + repository + '/issues/' + row.number,
  };
}

function mapPull(repository: string, row: RemotePull): RepositoryPull {
  return {
    number: row.number, title: row.title, branch: row.head.ref, draft: !!row.draft, updatedAt: row.updated_at,
    url: 'https://github.com/' + repository + '/pull/' + row.number,
    author: row.user?.login, base: row.base?.ref, createdAt: row.created_at, sha: row.head.sha,
    avatar: picture(row.user),
  };
}

/** The hints a template leaves in comments, which GitHub doesn't show either. */
const withoutNotes = (body: string) => body.replace(/<!--[\s\S]*?-->/g, '');

/** The start of a description without its Markdown: the text up to the second heading, on one line. */
export function plainSummary(body: string): string {
  const lines: string[] = [];
  const text = withoutNotes(body).replace(/^(```|~~~)[\s\S]*?^\1.*$/gm, '');
  for (const line of text.split(/\r?\n/)) {
    if (/^\s{0,3}#{1,6}\s/.test(line)) {
      if (lines.length) break;
      continue;
    }
    // Pictures, tables, rules, and the lines tools sign with.
    if (/^\s*(?:!\[|\||<|[-*_]{3,}\s*$|🤖|[A-Z][\w-]*-(?:By|Session|Id):)/.test(line)) continue;
    const plain = line
      .replace(/^\s*(?:>\s*)*(?:(?:[-*+]|\d+[.)])\s+)?(?:\[[ xX]\]\s*)?/, '')
      .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
      .replace(/(\*\*|__|~~|`)(.+?)\1/g, '$2')
      .trim();
    if (plain) lines.push(plain);
  }
  const whole = lines.join(' ');
  return whole.length > 420 ? whole.slice(0, 420).replace(/\s+\S*$/, '') + '…' : whole;
}

/** A description as it is read in the app: whole, up to `most` characters, and how it starts. */
export const description = (body: string | null | undefined, most: number) => ({
  body: withoutNotes(body || '').trim().slice(0, most),
  summary: plainSummary(body || ''),
});

/** Finished checks by repository and commit, so a list that refreshes every minute doesn't ask for them each time. */
const settledChecks = new Map<string, { at: number; checks: PullChecks }>();

async function section<T>(request: Promise<T[]>): Promise<{ items: T[]; error?: string }> {
  try {
    return { items: await request };
  } catch (error) {
    return { items: [], error: error instanceof Error ? error.message : 'github-network' };
  }
}

export class GitHubRepositoryClient {
  private appToken?: Promise<string | null>;
  private cliToken?: Promise<string | null>;

  constructor(
    private readonly getAppToken: () => Promise<string | null>,
    private readonly fetchImpl: typeof fetch = fetch,
    private readonly getCliToken: () => Promise<string | null> = localGhToken,
  ) {}

  private async request(path: string, signal?: AbortSignal, acceptRedirect = false, accept = 'application/vnd.github+json'): Promise<Response> {
    const send = async (token: string | null) => {
      const timeout = AbortSignal.timeout(12_000);
      const options: RequestInit = {
        headers: {
          Accept: accept,
          'X-GitHub-Api-Version': '2022-11-28',
          'User-Agent': 'Vulgr',
          ...(token ? { Authorization: 'Bearer ' + token } : {}),
        },
        redirect: 'manual',
        signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
      };
      let url = API + path;
      for (let hops = 0; hops <= 3; hops++) {
        const response = await this.fetchImpl(url, options).catch(() => { throw new Error('github-network'); });
        const location = response.headers.get('location');
        if (!location || ![301, 302, 307, 308].includes(response.status)) return response;
        const next = new URL(location, url);
        if (next.origin !== API || next.username || next.password) return response;
        await response.body?.cancel().catch(() => {});
        url = next.href;
      }
      throw new Error('github-request-failed');
    };
    const canRetry = (res: Response) => [401, 403, 404, 429].includes(res.status);
    const appToken = await (this.appToken ??= this.getAppToken().catch(() => null));
    let res = await send(appToken);
    if (canRetry(res)) {
      const cliToken = await (this.cliToken ??= this.getCliToken().catch(() => null));
      if (cliToken && cliToken !== appToken) {
        await res.body?.cancel().catch(() => {});
        res = await send(cliToken);
      }
      if (appToken && canRetry(res)) {
        await res.body?.cancel().catch(() => {});
        res = await send(null);
      }
    }
    if (res.ok || (acceptRedirect && res.status === 302)) return res;
    const limited = res.status === 429 || res.headers.get('x-ratelimit-remaining') === '0';
    await res.body?.cancel().catch(() => {});
    if (limited) throw new Error('github-rate-limited');
    if (canRetry(res)) throw new Error('github-repository-access');
    if (res.status === 410 && path.includes('/issues')) throw new Error('github-issues-disabled');
    throw new Error('github-request-failed');
  }

  private async json<T>(path: string, signal?: AbortSignal): Promise<T> {
    return (await this.request(path, signal)).json() as Promise<T>;
  }

  async status(repo: LocalRepository): Promise<GitHubRepositoryStatus> {
    const base = '/repos/' + repo.name;
    const [workflows, issues, pulls] = await Promise.all([
      section(this.json<{ workflow_runs: RemoteRun[] }>(base + '/actions/runs?per_page=' + PAGE_SIZE)
        .then((data) => data.workflow_runs.map((run) => mapRun(repo.name, run)))),
      section(this.json<RemoteIssue[]>(base + '/issues?state=open&sort=updated&per_page=50')
        .then((data) => data.filter((item) => !item.pull_request).slice(0, PAGE_SIZE).map((issue) => mapIssue(repo.name, issue)))),
      section(this.json<RemotePull[]>(base + '/pulls?state=open&sort=updated&direction=desc&per_page=' + PAGE_SIZE)
        .then((data) => data.map((pull) => mapPull(repo.name, pull)))),
    ]);
    return { repository: repo.name, branch: repo.branch, workflows, issues, pulls };
  }

  /** How far the checks of these commits (pull requests' newest) are; one without checks, or that can't be read, is left out. */
  async pullChecks(repo: LocalRepository, shas: string[]): Promise<Record<string, PullChecks>> {
    const found: Record<string, PullChecks> = {};
    await Promise.all([...new Set(shas)].filter((sha) => SHA.test(sha)).slice(0, CHECKED_PULLS).map(async (sha) => {
      const key = repo.name + ' ' + sha;
      const settled = settledChecks.get(key);
      if (settled && Date.now() - settled.at < CHECKS_KEPT_MS) {
        found[sha] = settled.checks;
        return;
      }
      const runs = await this.json<{ check_runs: Array<{ status: string; conclusion: string | null }> }>(
        '/repos/' + repo.name + '/commits/' + sha + '/check-runs?per_page=100').then((data) => data.check_runs, () => []);
      if (!runs.length) return;
      const checks = {
        total: runs.length,
        done: runs.filter((run) => run.status === 'completed').length,
        failed: runs.filter((run) => workflowFailed(run.conclusion) || run.conclusion === 'action_required').length,
      };
      found[sha] = checks;
      if (checks.done === checks.total) settledChecks.set(key, { at: Date.now(), checks });
    }));
    return found;
  }

  /** A pull request with its description and diff, for reading it in the app. */
  async pullDetail(repo: LocalRepository, number: number): Promise<PullDetail> {
    if (!validId(number)) throw new Error('invalid-pull');
    const path = '/repos/' + repo.name + '/pulls/' + number;
    const [row, diff] = await Promise.all([
      this.json<RemotePullDetail>(path),
      // GitHub refuses diffs past its own limit; the rest of the pull request is still worth showing.
      this.request(path, undefined, false, 'application/vnd.github.diff').then((res) => res.text(), () => null),
    ]);
    if (row.state !== 'open') throw new Error('pull-not-open');
    return {
      pull: mapPull(repo.name, row),
      ...description(row.body, 60_000),
      commits: row.commits ?? 0,
      additions: row.additions ?? 0,
      deletions: row.deletions ?? 0,
      files: row.changed_files ?? 0,
      reviewers: [...(row.requested_teams ?? []).map((team) => team.name), ...(row.requested_reviewers ?? []).map((person) => person.login)],
      diff: diff !== null && diff.length <= DIFF_CHARS ? diff : null,
      mergeable: typeof row.mergeable === 'boolean' ? row.mergeable : null,
    };
  }

  async jobs(repo: LocalRepository, runId: number, attempt: number, signal?: AbortSignal): Promise<WorkflowJob[]> {
    if (!validId(runId) || !validId(attempt)) throw new Error('invalid-workflow');
    const path = '/repos/' + repo.name + '/actions/runs/' + runId + '/attempts/' + attempt + '/jobs?per_page=100';
    const data = await this.json<{ jobs: RemoteJob[] }>(path, signal);
    return data.jobs.map((job) => ({
      id: job.id, name: job.name, status: job.status, conclusion: job.conclusion,
      startedAt: job.started_at ?? undefined, completedAt: job.completed_at ?? undefined,
      steps: (job.steps || []).map((step) => ({
        name: step.name, status: step.status ?? 'completed', conclusion: step.conclusion,
        startedAt: step.started_at ?? undefined, completedAt: step.completed_at ?? undefined,
      })),
      failedSteps: (job.steps || []).filter((step) => workflowFailed(step.conclusion)).map((step) => step.name),
    }));
  }

  private async log(repo: LocalRepository, jobId: number, signal: AbortSignal): Promise<string> {
    let response = await this.request('/repos/' + repo.name + '/actions/jobs/' + jobId + '/logs', signal, true);
    if (response.status === 302) {
      const location = new URL(response.headers.get('location') || '');
      if (location.protocol !== 'https:' || location.username || location.password ||
        !/\.(actions\.githubusercontent\.com|blob\.core\.windows\.net|githubusercontent\.com)$/i.test(location.hostname)) {
        throw new Error('invalid-log-url');
      }
      response = await this.fetchImpl(location, {
        redirect: 'error',
        signal: AbortSignal.any([signal, AbortSignal.timeout(10_000)]),
      });
    }
    if (!response.ok || !response.body) throw new Error('logs-unavailable');
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let text = '';
    let bytes = 0;
    try {
      while (bytes < LOG_BYTES) {
        const chunk = await reader.read();
        if (chunk.done) break;
        const part = chunk.value.subarray(0, LOG_BYTES - bytes);
        bytes += part.byteLength;
        text += decoder.decode(part, { stream: true });
      }
    } finally {
      await reader.cancel().catch(() => {});
    }
    const clean = safeGitHubContext(text + decoder.decode());
    const lines = clean.split(/\r?\n/);
    const matched = new Set<number>();
    lines.forEach((line, index) => {
      if (/##\[error\]|\berror\b|\bFAIL(?:ED)?\b|^Traceback|^AssertionError/i.test(line)) {
        for (let i = Math.max(0, index - 2); i <= Math.min(lines.length - 1, index + 4); i++) matched.add(i);
      }
    });
    const errors = [...matched].map((index) => lines[index]).join('\n').slice(-3200);
    const tail = clean.slice(errors ? -1200 : -LOG_EXCERPT);
    return [errors, tail, bytes >= LOG_BYTES ? '[log download limited]' : ''].filter(Boolean).join('\n').slice(0, LOG_EXCERPT);
  }

  /** A pull request with its review comments, reviews, discussion and failing checks, for an agent to address. */
  private async pullTask(repo: LocalRepository, number: number, signal: AbortSignal): Promise<{ context: string; revision: string }> {
    if (!validId(number)) throw new Error('invalid-pull');
    const base = '/repos/' + repo.name;
    const pull = await this.json<RemotePull>(base + '/pulls/' + number, signal);
    if (pull.state !== 'open') throw new Error('pull-not-open');
    if (!/^[a-f0-9]{40}$/i.test(pull.head.sha)) throw new Error('invalid-pull');
    const optional = <T>(path: string, fallback: T) => this.json<T>(path, signal).catch(() => fallback);
    const [lineComments, reviews, discussion, checks] = await Promise.all([
      optional<RemoteComment[]>(base + '/pulls/' + number + '/comments?per_page=100', []),
      optional<RemoteComment[]>(base + '/pulls/' + number + '/reviews?per_page=100', []),
      optional<RemoteComment[]>(base + '/issues/' + number + '/comments?per_page=50', []),
      optional<{ check_runs: Array<{ name: string; conclusion: string | null }> }>(
        base + '/commits/' + pull.head.sha + '/check-runs?per_page=100', { check_runs: [] }),
    ]);
    const who = (item: RemoteComment) => '@' + (item.user?.login || 'unknown');
    const text = (body: string | null | undefined, limit: number) => (body || '').trim().slice(0, limit);
    const failing = checks.check_runs.filter((run) => workflowFailed(run.conclusion)).map((run) => run.name);
    const sections = [
      'Pull request #' + pull.number + ' · ' + pull.title,
      mapPull(repo.name, pull).url,
      'Branch: ' + pull.head.ref + ' into ' + pull.base.ref,
      'Head commit: ' + pull.head.sha,
      text(pull.body, 3000),
      failing.length ? 'Failing checks: ' + failing.join(', ') : '',
      ...reviews.filter((review) => text(review.body, 1) || review.state === 'CHANGES_REQUESTED')
        .map((review) => 'Review by ' + who(review) + ' (' + (review.state || 'COMMENTED').toLowerCase().replace('_', ' ') + '):\n' + text(review.body, 1500)),
      ...lineComments.map((comment) => 'Comment by ' + who(comment) + ' on ' + (comment.path || '?') +
        ((comment.line ?? comment.original_line) ? ':' + (comment.line ?? comment.original_line) : '') + ':\n' + text(comment.body, 1200)),
      ...discussion.map((comment) => 'Comment by ' + who(comment) + ':\n' + text(comment.body, 1200)),
    ];
    return { revision: pull.head.sha, context: safeGitHubContext(sections.filter(Boolean).join('\n\n')).slice(0, 14_000) };
  }

  /** A pull request's state and its head commit's checks, for following a pull request the bot opened. */
  async pullState(repo: LocalRepository, number: number, before?: Pick<BotPull, 'updatedAt' | 'reviewAt'>, signal?: AbortSignal): Promise<BotPull> {
    if (!validId(number)) throw new Error('invalid-pull');
    const base = '/repos/' + repo.name;
    const pull = await this.json<RemotePull & { merged?: boolean; mergeable?: boolean | null; html_url?: string }>(base + '/pulls/' + number, signal);
    if (!/^[a-f0-9]{40}$/i.test(pull.head.sha)) throw new Error('invalid-pull');
    const checks = await this.json<{ check_runs: Array<{ status: string; conclusion: string | null }> }>(
      base + '/commits/' + pull.head.sha + '/check-runs?per_page=100', signal).catch(() => ({ check_runs: [] }));
    const moved = before?.reviewAt === undefined || !pull.updated_at || before.updatedAt !== pull.updated_at;
    const comments = moved && pull.state === 'open' ? await this.reviewComments(repo, pull, '', signal).catch(() => null) : null;
    return {
      url: mapPull(repo.name, pull).url,
      number: pull.number,
      // Comments that couldn't be read are asked for again next time.
      updatedAt: moved && !comments ? before?.updatedAt : pull.updated_at,
      reviewAt: comments ? comments.at(-1)?.at ?? '' : before?.reviewAt,
      state: pull.merged ? 'merged' : pull.state === 'open' ? 'open' : 'closed',
      checks: foldChecks(checks.check_runs),
      mergeable: typeof pull.mergeable === 'boolean' ? pull.mergeable : null,
      headSha: pull.head.sha,
    };
  }

  /** Review comments made after `since`, as text for an agent, and when the newest was made. */
  async pullFeedback(repo: LocalRepository, number: number, since: string, signal: AbortSignal): Promise<{ text: string; at: string }> {
    if (!validId(number)) throw new Error('invalid-pull');
    const pull = await this.json<RemotePull>('/repos/' + repo.name + '/pulls/' + number, signal);
    const comments = await this.reviewComments(repo, pull, since, signal);
    return { text: safeGitHubContext(comments.map((comment) => comment.text).join('\n\n')).slice(0, 14_000), at: comments.at(-1)?.at ?? '' };
  }

  /**
   * Comments and reviews on a pull request, oldest first, from its author and people who can write to the
   * repository. An agent acts on them unasked, so strangers on a public repository and other bots are left out.
   */
  private async reviewComments(repo: LocalRepository, pull: RemotePull, since: string, signal?: AbortSignal): Promise<Array<{ at: string; text: string }>> {
    const base = '/repos/' + repo.name;
    const [lines, reviews, discussion] = await Promise.all([
      this.json<RemoteComment[]>(base + '/pulls/' + pull.number + '/comments?sort=created&direction=desc&per_page=100', signal),
      this.json<RemoteComment[]>(base + '/pulls/' + pull.number + '/reviews?per_page=100', signal),
      this.json<RemoteComment[]>(base + '/issues/' + pull.number + '/comments?per_page=100' + (since ? '&since=' + encodeURIComponent(since) : ''), signal),
    ]);
    const heard = (item: RemoteComment) => !!item.user && item.user.type !== 'Bot'
      && (item.user.login === pull.user?.login || ['OWNER', 'MEMBER', 'COLLABORATOR'].includes(item.author_association ?? ''));
    // A line comment written in a review counts from when the review was sent, not from when it was drafted.
    const sent = new Map(reviews.map((review) => [review.id, review.submitted_at]));
    const body = (item: RemoteComment) => (item.body || '').trim().slice(0, 1500);
    const by = (item: RemoteComment) => '@' + item.user!.login;
    return [
      ...reviews.filter((review) => heard(review) && review.submitted_at && (review.state === 'CHANGES_REQUESTED' || (review.state === 'COMMENTED' && body(review))))
        .map((review) => ({ at: review.submitted_at!, text: `Review by ${by(review)}${review.state === 'CHANGES_REQUESTED' ? ' (changes requested)' : ''}:\n${body(review) || '(no text)'}` })),
      ...lines.filter((line) => heard(line) && body(line)).map((line) => ({
        at: sent.get(line.pull_request_review_id ?? undefined) ?? line.created_at ?? '',
        text: `Comment by ${by(line)} on ${line.path || '?'}${(line.line ?? line.original_line) ? ':' + (line.line ?? line.original_line) : ''}:\n${body(line)}`,
      })),
      ...discussion.filter((comment) => heard(comment) && body(comment)).map((comment) => ({ at: comment.created_at ?? '', text: `Comment by ${by(comment)}:\n${body(comment)}` })),
    ].filter((comment) => comment.at > since).sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0));
  }

  async task(repo: LocalRepository, source: GitHubSource, signal: AbortSignal): Promise<{ context: string; revision?: string }> {
    if (source.repository.toLowerCase() !== repo.name.toLowerCase()) throw new Error('repository-changed');
    const base = '/repos/' + repo.name;
    if (source.kind === 'pull') return this.pullTask(repo, source.number, signal);
    if (source.kind === 'issue') {
      if (!validId(source.number)) throw new Error('invalid-issue');
      const issue = await this.json<RemoteIssue>(base + '/issues/' + source.number, signal);
      if (issue.pull_request) throw new Error('invalid-issue');
      return {
        context: safeGitHubContext([
          'Issue #' + issue.number + ' · ' + issue.title,
          mapIssue(repo.name, issue).url,
          (issue.body || '').slice(0, 8000),
        ].join('\n')),
      };
    }
    if (!validId(source.runId) || !validId(source.attempt) || (source.jobId !== undefined && !validId(source.jobId))) {
      throw new Error('invalid-workflow');
    }
    const [run, jobs] = await Promise.all([
      this.json<RemoteRun>(base + '/actions/runs/' + source.runId + '/attempts/' + source.attempt, signal),
      this.jobs(repo, source.runId, source.attempt, signal),
    ]);
    const selected = jobs.filter((job) => workflowFailed(job.conclusion) && (source.jobId === undefined || job.id === source.jobId));
    if ((source.jobId !== undefined && selected.length !== 1) || (source.jobId === undefined && !workflowFailed(run.conclusion))) {
      throw new Error('workflow-not-failed');
    }
    if (!/^[a-f0-9]{40}$/i.test(run.head_sha)) throw new Error('invalid-workflow');
    const logIds = new Set(selected.slice(0, 2).map((job) => job.id));
    const details = await Promise.all(selected.slice(0, 10).map(async (job) => {
      const log = logIds.has(job.id) ? await this.log(repo, job.id, signal).catch(() => '') : '';
      return [
        'Job: ' + job.name + ' (' + job.conclusion + ')',
        job.failedSteps.length ? 'Failed steps: ' + job.failedSteps.join(', ') : '',
        log ? 'Log excerpt:\n' + log : '',
      ].filter(Boolean).join('\n');
    }));
    return {
      revision: run.head_sha,
      context: safeGitHubContext([
        'GitHub Actions: ' + run.name + ' #' + run.run_number + ', attempt ' + source.attempt,
        mapRun(repo.name, run).url,
        'Commit: ' + run.head_sha,
        'Branch: ' + (run.head_branch || '(detached)'),
        'Conclusion: ' + run.conclusion,
        ...details,
      ].join('\n')).slice(0, 14_000),
    };
  }
}
