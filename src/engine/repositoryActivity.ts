import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { detectBase } from './pullRequest.js';
import type { ActivityBranch, ActivityCommit, RepositoryActivity } from '../types/subchat.js';

const exec = promisify(execFile);
const git = async (cwd: string, args: string[]) =>
  (await exec('git', args, { cwd, encoding: 'utf8', windowsHide: true, timeout: 10_000, maxBuffer: 10 * 1024 * 1024 })).stdout;

const TRUNK_COMMITS = 24;
const BRANCH_COMMITS = 12;
/** Branches looked at, newest first, and how many of them are handed on. */
const CANDIDATES = 16;
const BRANCHES = 10;

const FIELD = '\x1f';
const RECORD = '\x1e';
const FORMAT = '--format=' + ['%H', '%P', '%an', '%ae', '%cI', '%s', '%b'].join('%x1f') + '%x1e';

interface LogEntry {
  sha: string;
  parents: string[];
  author: string;
  avatar?: string;
  at: string;
  subject: string;
  body: string;
}

/** The picture GitHub has for an address it made itself (12345+name@users.noreply.github.com); no other address is looked up. */
export function noreplyAvatar(email: string): string | undefined {
  const id = /^(\d+)\+[^@]+@users\.noreply\.github\.com$/i.exec(email.trim())?.[1];
  return id && `https://avatars.githubusercontent.com/u/${id}?s=64`;
}

export function parseLog(text: string): LogEntry[] {
  return text.split(RECORD).map((record) => record.replace(/^\s+/, '')).filter(Boolean).map((record) => {
    const [sha, parents, author, email, at, subject, body = ''] = record.split(FIELD);
    return { sha, parents: parents.split(' ').filter(Boolean), author, avatar: noreplyAvatar(email), at, subject, body: body.trim() };
  });
}

interface Branch {
  name: string;
  /** Its refs: the local one, and the remotes' of the same name. */
  refs: string[];
  local: boolean;
  worktree?: string;
}

/** Branches from `git for-each-ref`, in its order; a local branch and the remotes' of the same name are one. */
export function parseBranches(text: string): Branch[] {
  const branches = new Map<string, Branch>();
  for (const line of text.split('\n')) {
    const [ref, symbolic, worktree] = line.split(FIELD);
    if (!ref || symbolic) continue;
    const local = ref.startsWith('refs/heads/');
    const name = local ? ref.slice('refs/heads/'.length) : ref.replace(/^refs\/remotes\/[^/]+\//, '');
    const branch = branches.get(name) ?? { name, refs: [], local: false };
    branch.refs.push(ref);
    branch.local ||= local;
    if (local && worktree) branch.worktree = worktree;
    branches.set(name, branch);
  }
  return [...branches.values()];
}

/** When a local branch was made, from its reflog; undefined once git has forgotten. */
async function startOf(cwd: string, name: string): Promise<string | undefined> {
  const log = await git(cwd, ['reflog', 'show', '--date=iso-strict', '--format=%gd%x1f%gs', 'refs/heads/' + name, '--']).catch(() => '');
  const [at, what] = log.trim().split('\n').pop()?.split(FIELD) ?? [];
  return what?.startsWith('branch: Created') ? /@\{(.+)\}$/.exec(at)?.[1] : undefined;
}

/** What a commit on the base branch says: a merged pull request goes by its own title. */
function trunkCommit({ subject, body, parents }: LogEntry): Pick<ActivityCommit, 'title' | 'kind' | 'pull'> {
  const merged = /^Merge pull request #(\d+) from /.exec(subject);
  if (merged) return { title: body.split('\n')[0] || subject, kind: 'merge', pull: Number(merged[1]) };
  const squashed = /^(.+) \(#(\d+)\)$/.exec(subject);
  if (squashed) return { title: squashed[1], kind: 'merge', pull: Number(squashed[2]) };
  return { title: subject, kind: parents.length > 1 ? 'merge' : 'commit' };
}

/** The base branch taken into this one. */
const isCatchUp = (entry: LogEntry, base: string) =>
  entry.parents.length > 1 && new RegExp(`^Merge (?:remote-tracking )?branch '(?:[^']*/)?${base.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}'`).test(entry.subject);

/**
 * What happened in a repository lately, branch by branch and newest first, for drawing it as lines that
 * leave the base branch. Only what this computer's git knows: nothing is fetched.
 */
export async function repositoryActivity(cwd: string): Promise<RepositoryActivity> {
  const root = (await git(cwd, ['rev-parse', '--show-toplevel']).catch(() => '')).trim();
  if (!root) throw new Error('not-a-git-repository');
  const [refs, current, detected, remotes, folders] = await Promise.all([
    git(root, ['for-each-ref', '--sort=-committerdate', '--format=%(refname)%1f%(symref)%1f%(worktreepath)', 'refs/heads', 'refs/remotes']),
    git(cwd, ['symbolic-ref', '--quiet', '--short', 'HEAD']).then((name) => name.trim() || null, () => null),
    detectBase(root),
    git(root, ['remote']).then((names) => !!names.trim(), () => false),
    git(root, ['worktree', 'list', '--porcelain']).catch(() => ''),
  ]);
  // The project's own folder is listed first; only the others are worktrees worth a word.
  const home = /^worktree (.+)$/m.exec(folders)?.[1];
  const all = parseBranches(refs).map((branch) => (branch.worktree === home ? { ...branch, worktree: undefined } : branch));
  const base = all.find((branch) => branch.name === detected) ?? all.find((branch) => branch.name === current);
  if (!base) return { base: null, current, branches: [], commits: [] };

  const others = all.filter((branch) => branch !== base).slice(0, CANDIDATES);
  const [trunk, local, ...lanes] = await Promise.all([
    git(root, ['log', '--first-parent', '-n', String(TRUNK_COMMITS), FORMAT, ...base.refs, '--']).then(parseLog),
    // Without a remote there is nowhere to push to, and nothing to say about it.
    remotes ? git(root, ['rev-list', '-n', '5000', '--branches', '--not', '--remotes']).then((shas) => new Set(shas.split('\n')), () => new Set<string>()) : null,
    ...others.map(async (branch) => {
      const [log, startedAt] = await Promise.all([
        git(root, ['log', '-n', String(BRANCH_COMMITS + 1), FORMAT, ...branch.refs, '--not', ...base.refs, '--']).then(parseLog),
        branch.local ? startOf(root, branch.name) : undefined,
      ]);
      return { branch, log, startedAt };
    }),
  ]);
  const pushed = (sha: string) => (local ? !local.has(sha) : null);

  const commits: ActivityCommit[] = trunk.map((entry) => ({
    sha: entry.sha, author: entry.author, avatar: entry.avatar, at: entry.at, branch: base.name, pushed: pushed(entry.sha), ...trunkCommit(entry),
  }));
  const branches: ActivityBranch[] = [{ name: base.name, whole: false, worktree: base.worktree }];
  const seen = new Set(commits.map((commit) => commit.sha));
  // A commit two branches share belongs to the one with fewer of its own: the other was started from it.
  const owner = new Map<string, string>();
  for (const { branch, log } of [...lanes].sort((a, b) => a.log.length - b.log.length)) {
    for (const { sha } of log) if (!owner.has(sha)) owner.set(sha, branch.name);
  }
  for (const { branch, log, startedAt } of lanes) {
    if (branches.length > BRANCHES) break;
    const own = log.filter((entry) => owner.get(entry.sha) === branch.name && !seen.has(entry.sha));
    // A branch without commits of its own is worth a line only while someone has it open.
    if (!own.length && !(startedAt && (branch.worktree || branch.name === current))) continue;
    const whole = log.length <= BRANCH_COMMITS;
    branches.push({ name: branch.name, whole, worktree: branch.worktree });
    for (const entry of own.slice(0, BRANCH_COMMITS)) {
      commits.push({
        sha: entry.sha, title: entry.subject, author: entry.author, avatar: entry.avatar, at: entry.at, branch: branch.name,
        kind: isCatchUp(entry, base.name) ? 'sync' : 'commit', pushed: pushed(entry.sha),
      });
    }
    if (startedAt && whole) {
      // Commits made before the branch had its name (moved over, or a clone) stay above its start.
      const oldest = own.at(-1)?.at;
      const at = oldest && Date.parse(oldest) < Date.parse(startedAt) ? oldest : startedAt;
      commits.push({ sha: 'start:' + branch.name, title: branch.name, author: '', at, branch: branch.name, kind: 'start', pushed: null });
    }
  }
  const order = new Map(commits.map((commit, i) => [commit, i]));
  commits.sort((a, b) => Date.parse(b.at) - Date.parse(a.at) || order.get(a)! - order.get(b)!);
  return { base: base.name, current, branches, commits };
}
