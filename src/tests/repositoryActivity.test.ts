import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { noreplyAvatar, parseBranches, repositoryActivity } from '../engine/repositoryActivity.js';

/** A repository whose clock the test sets: each step happens a minute after the one before. */
function project() {
  const cwd = realpathSync(mkdtempSync(join(tmpdir(), 'vulgr-activity-')));
  let minute = 0;
  const git = (...args: string[]) => {
    const at = new Date(Date.UTC(2026, 10, 18, 10, minute++)).toISOString();
    return execFileSync('git', ['-c', 'commit.gpgsign=false', ...args], {
      cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'],
      env: {
        ...process.env, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1', GIT_AUTHOR_DATE: at, GIT_COMMITTER_DATE: at,
        GIT_AUTHOR_NAME: 'Maya', GIT_AUTHOR_EMAIL: '42+maya@users.noreply.github.com', GIT_COMMITTER_NAME: 'Maya', GIT_COMMITTER_EMAIL: 'maya@example.com',
      },
    }).trim();
  };
  const commit = (title: string) => {
    writeFileSync(join(cwd, title.replace(/\W+/g, '-') + '.txt'), title);
    git('add', '-A');
    git('commit', '-qm', title);
    return git('rev-parse', 'HEAD');
  };
  git('init', '-q', '-b', 'main');
  return { cwd, git, commit, remove: () => rmSync(cwd, { recursive: true, force: true }) };
}

test('activity lists each branch’s own commits, its start and the base taken in', async () => {
  const p = project();
  try {
    p.commit('First');
    p.git('switch', '-qc', 'ride-history');
    p.commit('Add the ride history screen');
    p.git('switch', '-q', 'main');
    p.commit('Fix the map (#12)');
    p.git('switch', '-q', 'ride-history');
    p.git('merge', '-q', '--no-edit', 'main');
    p.commit('Group rides by month');

    const activity = await repositoryActivity(p.cwd);
    assert.equal(activity.base, 'main');
    assert.equal(activity.current, 'ride-history');
    assert.deepEqual(activity.branches.map(({ name, whole }) => [name, whole]), [['main', false], ['ride-history', true]]);
    assert.deepEqual(activity.commits.map(({ branch, kind, title }) => [branch, kind, title]), [
      ['ride-history', 'commit', 'Group rides by month'],
      ['ride-history', 'sync', "Merge branch 'main' into ride-history"],
      ['main', 'merge', 'Fix the map'],
      ['ride-history', 'commit', 'Add the ride history screen'],
      ['ride-history', 'start', 'ride-history'],
      ['main', 'commit', 'First'],
    ]);
    assert.equal(activity.commits[2].pull, 12);
    assert.equal(activity.commits[0].avatar, 'https://avatars.githubusercontent.com/u/42?s=64');
    // Checked out in the project's own folder, which is no worktree.
    assert.ok(activity.branches.every(({ worktree }) => !worktree));
    // No remote: nothing to say about what is pushed.
    assert.ok(activity.commits.every(({ pushed }) => pushed === null));
  } finally {
    p.remove();
  }
});

test('activity tells pushed commits from local ones, and gives shared commits to the branch they were made on', async () => {
  const p = project();
  try {
    p.commit('First');
    p.git('switch', '-qc', 'login');
    const shared = p.commit('Add the login form');
    p.git('remote', 'add', 'origin', 'https://github.com/owner/project.git');
    p.git('update-ref', 'refs/remotes/origin/main', 'main');
    p.git('update-ref', 'refs/remotes/origin/login', shared);
    p.git('switch', '-qc', 'login-errors');
    p.commit('Say what went wrong');

    const { branches, commits } = await repositoryActivity(p.cwd);
    assert.deepEqual(branches.map(({ name }) => name).sort(), ['login', 'login-errors', 'main']);
    const find = (title: string) => commits.filter((commit) => commit.title === title);
    assert.deepEqual(find('Add the login form').map(({ branch, pushed }) => [branch, pushed]), [['login', true]]);
    assert.deepEqual(find('Say what went wrong').map(({ branch, pushed }) => [branch, pushed]), [['login-errors', false]]);
  } finally {
    p.remove();
  }
});

test('a branch without commits is listed while it is open in a folder of its own', async () => {
  const p = project();
  try {
    p.commit('First');
    p.git('branch', 'forgotten');
    p.git('worktree', 'add', '-q', '-b', 'idea', '.vulgr-worktrees/idea');
    const { branches, commits } = await repositoryActivity(p.cwd);
    assert.deepEqual(branches.map(({ name, worktree }) => [name, !!worktree]), [['main', false], ['idea', true]]);
    assert.deepEqual(commits.map(({ branch, kind }) => [branch, kind]).sort(), [['idea', 'start'], ['main', 'commit']]);
  } finally {
    p.remove();
  }
});

test('activity of a folder outside git, and of a repository without commits', async () => {
  const p = project();
  try {
    assert.deepEqual(await repositoryActivity(p.cwd), { base: null, current: 'main', branches: [], commits: [] });
    await assert.rejects(repositoryActivity(realpathSync(tmpdir())), /not-a-git-repository/);
  } finally {
    p.remove();
  }
});

test('a local branch and the remote one of the same name are one, and origin/HEAD is none', () => {
  const line = (...fields: string[]) => fields.join('\x1f');
  assert.deepEqual(parseBranches([
    line('refs/remotes/origin/feat/map', '', ''),
    line('refs/heads/feat/map', '', '/work/map'),
    line('refs/remotes/origin/HEAD', 'refs/remotes/origin/main', ''),
    line('refs/heads/main', '', ''),
  ].join('\n')), [
    { name: 'feat/map', refs: ['refs/remotes/origin/feat/map', 'refs/heads/feat/map'], local: true, worktree: '/work/map' },
    { name: 'main', refs: ['refs/heads/main'], local: true },
  ]);
});

test('only GitHub’s own addresses give a picture', () => {
  assert.equal(noreplyAvatar('42+maya@users.noreply.github.com'), 'https://avatars.githubusercontent.com/u/42?s=64');
  assert.equal(noreplyAvatar('maya@example.com'), undefined);
  assert.equal(noreplyAvatar('maya@users.noreply.github.com'), undefined);
});
