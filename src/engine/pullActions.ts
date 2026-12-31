import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

/* What is done to an open pull request from the app. Both go through gh, so as whoever is signed in there. */

const exec = promisify(execFile);
const SHA = /^[a-f0-9]{40}$/i;
const NOTE_CHARS = 10_000;

interface PullRepository {
  root: string;
  /** owner/name on GitHub. */
  name: string;
  /** What git calls its remote. */
  remote: string;
}

type Run = (command: 'gh' | 'git', args: string[], cwd: string) => Promise<unknown>;
const run: Run = (command, args, cwd) => exec(command, args, {
  cwd, encoding: 'utf8', windowsHide: true, timeout: 60_000,
  env: { ...process.env, GIT_TERMINAL_PROMPT: '0', GCM_INTERACTIVE: 'never' },
});

function checked(number: number): string {
  if (!Number.isSafeInteger(number) || number <= 0) throw new Error('invalid-pull');
  return String(number);
}

/** What gh said went wrong, short enough for a toast. */
function problem(error: { code?: unknown; stderr?: string }, otherwise: string): Error {
  const said = String(error.stderr ?? '').trim();
  if (error.code === 'ENOENT' || /gh auth login/.test(said)) return new Error('pull-needs-gh');
  return new Error((said || otherwise).split('\n').slice(-2).join(' ').slice(0, 300));
}

/** Squash-merges a pull request, but only if `sha`, the commit that was on screen, is still its newest. */
export async function mergePull(repo: PullRepository, number: number, sha: string, base: string | null, runner: Run = run): Promise<void> {
  if (!SHA.test(sha)) throw new Error('invalid-pull');
  await runner('gh', ['pr', 'merge', checked(number), '--repo', repo.name, '--squash', '--match-head-commit', sha], repo.root)
    .catch((error) => { throw problem(error, 'bot-merge-failed'); });
  // Brings the remote's branch up to date here, so the merge shows among the commits; the files stay as they are.
  if (base) {
    await runner('git', ['fetch', '--no-tags', '--no-recurse-submodules', '--no-write-fetch-head', '--', repo.remote, 'refs/heads/' + base], repo.root).catch(() => {});
  }
}

/** Asks for changes with a note. GitHub allows that only on other people's pull requests; on one's own it is left as a comment. */
export async function sendBackPull(repo: PullRepository, number: number, note: string, runner: Run = run): Promise<'review' | 'comment'> {
  const body = note.trim();
  if (!body || body.length > NOTE_CHARS) throw new Error('invalid-pull-note');
  const about = [checked(number), '--repo', repo.name];
  try {
    await runner('gh', ['pr', 'review', ...about, '--request-changes', '--body', body], repo.root);
    return 'review';
  } catch (error) {
    if (!/request changes on your own/i.test(String((error as { stderr?: string }).stderr))) throw problem(error as { stderr?: string }, 'pull-note-failed');
  }
  await runner('gh', ['pr', 'comment', ...about, '--body', body], repo.root).catch((error) => { throw problem(error, 'pull-note-failed'); });
  return 'comment';
}
