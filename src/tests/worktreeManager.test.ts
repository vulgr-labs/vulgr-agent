import { describe, it, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { projectOfWorktree, WorktreeManager, type SandboxSession } from '../git/worktreeManager.js';
import { GitUtils } from '../git/gitUtils.js';

describe('WorktreeManager Suite', () => {
  const manager = new WorktreeManager(process.cwd());
  const git = new GitUtils(process.cwd());
  let createdSandbox: SandboxSession | null = null;

  afterEach(async () => {
    if (createdSandbox) {
      await manager.destroySandbox(createdSandbox.worktreePath, createdSandbox.branchName, true);
      createdSandbox = null;
    }
  });

  it('creates an isolated git worktree sandbox with an ephemeral branch', async () => {
    if (!git.isGitRepo()) {
      return; // Skip if not in a git repo
    }

    const runId = `test-run-${Date.now()}`;
    createdSandbox = await manager.createSandbox(runId);

    assert.ok(createdSandbox);
    assert.strictEqual(createdSandbox.id, runId);
    assert.strictEqual(createdSandbox.branchName, `vulgr-agent/${runId}`);
    assert.ok(existsSync(createdSandbox.worktreePath));
    assert.strictEqual(createdSandbox.active, true);
  });

  it('detects changes made inside the sandbox without contaminating the main repository', async () => {
    if (!git.isGitRepo()) {
      return;
    }

    const runId = `test-diff-${Date.now()}`;
    createdSandbox = await manager.createSandbox(runId);

    // Modify a file strictly inside the sandbox worktree
    const testFile = join(createdSandbox.worktreePath, 'sandbox-test-sample.txt');
    writeFileSync(testFile, 'isolated agent modification', 'utf-8');

    // Main workspace diff must NOT have this file
    const mainDiff = git.getDiff();
    assert.ok(!mainDiff.filesChanged.includes('sandbox-test-sample.txt'));

    // Sandbox diff MUST have this file
    const sandboxDiff = await manager.getSandboxDiff(createdSandbox.worktreePath);
    assert.strictEqual(sandboxDiff.hasChanges, true);
    assert.ok(sandboxDiff.filesChanged.some((f) => f.includes('sandbox-test-sample.txt')));
  });

  it('lists active sandboxes and removes them upon destruction', async () => {
    if (!git.isGitRepo()) {
      return;
    }

    const runId = `test-list-${Date.now()}`;
    createdSandbox = await manager.createSandbox(runId);

    const list = manager.listSandboxes();
    assert.ok(list.some((s) => s.id === runId));

    // Destroy sandbox
    const destroyed = await manager.destroySandbox(createdSandbox.worktreePath, createdSandbox.branchName, true);
    assert.strictEqual(destroyed, true);
    assert.ok(!existsSync(createdSandbox.worktreePath));

    createdSandbox = null;
  });

  it('preserves worktrees with uncommitted changes when pruning registrations', async () => {
    if (!git.isGitRepo()) return;

    createdSandbox = await manager.createSandbox(`test-orphan-${Date.now()}`);
    const file = join(createdSandbox.worktreePath, 'recoverable-work.txt');
    writeFileSync(file, 'work in progress', 'utf-8');

    const result = await manager.pruneOrphanedSandboxes();
    assert.deepEqual(result.errors, []);
    assert.equal(readFileSync(file, 'utf-8'), 'work in progress');
  });

  it('starts a chat’s worktree at the last commit of its folder, also from a subfolder or another worktree', async () => {
    const repo = realpathSync.native(mkdtempSync(join(tmpdir(), 'vulgr-chat-worktree-')));
    const run = (cwd: string, ...args: string[]) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', ...args], { cwd, encoding: 'utf-8' }).trim();
    try {
      run(repo, 'init', '-q', '-b', 'main');
      // Merging commits too, without the names run() gives.
      run(repo, 'config', 'user.name', 't');
      run(repo, 'config', 'user.email', 't@example.com');
      await assert.rejects(WorktreeManager.createFor(repo), /no commits/);
      mkdirSync(join(repo, 'app'));
      writeFileSync(join(repo, 'app', 'a.txt'), 'one');
      run(repo, 'add', '-A');
      run(repo, 'commit', '-q', '-m', 'one');

      const first = await WorktreeManager.createFor(join(repo, 'app'), 'first');
      assert.equal(first.folder, join(repo, '.vulgr-worktrees', 'first', 'app'));
      writeFileSync(join(first.folder, 'b.txt'), 'two');
      run(first.folder, 'add', '-A');
      run(first.folder, 'commit', '-q', '-m', 'two');

      // Made from inside a worktree, it lands beside it, not in it, and goes on from its commit.
      const second = await WorktreeManager.createFor(first.folder, 'second');
      assert.equal(second.folder, join(repo, '.vulgr-worktrees', 'second', 'app'));
      assert.ok(existsSync(join(second.folder, 'b.txt')));
      assert.equal(projectOfWorktree(second.folder), repo);
      assert.equal(projectOfWorktree(repo), repo);

      // An agent's worktree made inside a chat's worktree is merged there, not into the project.
      const inner = await (await WorktreeManager.forDirectory(first.folder)).createSandbox('inner');
      writeFileSync(join(inner.worktreePath, 'app', 'c.txt'), 'three');
      const outerFound = await WorktreeManager.findSandbox(repo, first.worktreePath);
      assert.deepEqual(outerFound.nested.map((item) => item.worktreePath), [inner.worktreePath]);

      // The overview says what is in each, and where it goes back to.
      const statuses = await (await WorktreeManager.forDirectory(repo)).overview();
      const status = (path: string) => statuses.find((item) => item.path === path)!;
      assert.equal(status(first.worktreePath).into, 'main');
      assert.equal(status(first.worktreePath).commits, 1);
      assert.equal(status(first.worktreePath).nested, 1);
      assert.deepEqual(status(first.worktreePath).changes, [{ file: 'app/b.txt', additions: 1, deletions: 0 }]);
      assert.equal(status(inner.worktreePath).into, first.branchName);
      assert.equal(status(inner.worktreePath).commits, 0);
      assert.deepEqual(status(inner.worktreePath).changes, [{ file: 'app/c.txt', additions: 1, deletions: 0 }]);
      const innerFound = await WorktreeManager.findSandbox(repo, inner.worktreePath);
      const innerMerged = await innerFound.home.mergeSandbox(inner.worktreePath, inner.branchName);
      assert.equal(innerMerged.success, true, innerMerged.error);
      assert.ok(existsSync(join(first.folder, 'c.txt')));
      assert.equal(existsSync(join(repo, 'app', 'c.txt')), false);

      // The chat's own worktree is merged into the project, also when asked from inside it.
      const { home, nested } = await WorktreeManager.findSandbox(first.folder, first.worktreePath);
      assert.equal(nested.length, 0);
      const merged = await home.mergeSandbox(first.worktreePath, first.branchName);
      assert.equal(merged.success, true, merged.error);
      assert.ok(existsSync(join(repo, 'app', 'b.txt')) && existsSync(join(repo, 'app', 'c.txt')));
      assert.equal(existsSync(first.worktreePath), false);
    } finally {
      rmSync(repo, { recursive: true, force: true });
    }
  });

  it('counts the work in each worktree, committed or not, with the newest first', async () => {
    const repo = realpathSync.native(mkdtempSync(join(tmpdir(), 'vulgr-overview-')));
    const run = (cwd: string, ...args: string[]) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', ...args], { cwd, encoding: 'utf-8' }).trim();
    try {
      run(repo, 'init', '-q', '-b', 'main');
      writeFileSync(join(repo, 'old.txt'), 'one\ntwo\nthree\n');
      writeFileSync(join(repo, 'gone.txt'), 'bye\n');
      run(repo, 'add', '-A');
      run(repo, 'commit', '-q', '-m', 'one');
      const main = await WorktreeManager.forDirectory(repo);
      const idle = await main.createSandbox('idle');
      await new Promise((r) => setTimeout(r, 30));
      const busy = await main.createSandbox('busy');
      const folder = busy.worktreePath;
      writeFileSync(join(folder, 'old.txt'), 'one\n2\nthree\nfour\n');
      run(folder, 'commit', '-q', '-a', '-m', 'two');
      rmSync(join(folder, 'gone.txt'));
      writeFileSync(join(folder, 'yeni dosya ğ.txt'), 'a\nb\nc');
      writeFileSync(join(folder, 'picture.bin'), Buffer.from([0, 1, 2]));
      // Commits made in the project since then aren't the worktree's work.
      writeFileSync(join(repo, 'later.txt'), 'later\n');
      run(repo, 'add', 'later.txt');
      run(repo, 'commit', '-q', '-m', 'later');

      const statuses = await main.overview();
      assert.deepEqual(statuses.map((item) => item.path), [folder, idle.worktreePath]);
      const [status, other] = statuses;
      assert.equal(status.commits, 1);
      assert.equal(status.into, 'main');
      assert.deepEqual(status.changes, [
        { file: 'old.txt', additions: 2, deletions: 1 },
        { file: 'yeni dosya ğ.txt', additions: 3, deletions: 0 },
        { file: 'gone.txt', additions: 0, deletions: 1 },
        { file: 'picture.bin', additions: 1, deletions: 0 },
      ].sort((a, b) => b.additions + b.deletions - a.additions - a.deletions || a.file.localeCompare(b.file)));
      assert.deepEqual([other.commits, other.changes, other.nested], [0, [], 0]);
      assert.ok(Math.abs(Date.now() - Date.parse(status.createdAt)) < 60_000);
      // What the diff shows and what is counted are the same files.
      const { diff } = await main.getSandboxDiff(folder, await main.getSandboxBase(busy));
      for (const { file } of status.changes) assert.equal(diff.split(`diff --git a/${file} b/${file}\n`).length > 1, true, file);
      assert.equal(diff.split('diff --git a/old.txt').length, 2);
    } finally {
      rmSync(repo, { recursive: true, force: true });
    }
  });

  it('leaves the project as it was when a merge conflicts, and never deletes work it could not commit', async () => {
    const repo = realpathSync.native(mkdtempSync(join(tmpdir(), 'vulgr-conflict-')));
    const run = (cwd: string, ...args: string[]) => execFileSync('git', args, { cwd, encoding: 'utf-8' }).trim();
    try {
      run(repo, 'init', '-q', '-b', 'main');
      run(repo, 'config', 'user.name', 't');
      run(repo, 'config', 'user.email', 't@example.com');
      writeFileSync(join(repo, 'renk ğ.txt'), 'red\n');
      run(repo, 'add', '-A');
      run(repo, 'commit', '-q', '-m', 'one');
      const main = await WorktreeManager.forDirectory(repo);
      const made = await main.createSandbox('colour');
      writeFileSync(join(made.worktreePath, 'renk ğ.txt'), 'green\n');
      writeFileSync(join(repo, 'renk ğ.txt'), 'blue\n');
      run(repo, 'commit', '-q', '-a', '-m', 'two');
      const head = run(repo, 'rev-parse', 'HEAD');

      const result = await main.mergeSandbox(made.worktreePath, made.branchName);
      assert.equal(result.success, false);
      assert.equal(result.conflict, true);
      assert.deepEqual(result.conflictFiles, ['renk ğ.txt']);
      assert.equal(run(repo, 'rev-parse', 'HEAD'), head);
      assert.equal(run(repo, 'status', '--porcelain'), '');
      assert.equal(readFileSync(join(made.worktreePath, 'renk ğ.txt'), 'utf-8').trim(), 'green');

      // A hook that refuses the commit keeps the worktree and what is in it.
      const other = await main.createSandbox('hooked');
      writeFileSync(join(other.worktreePath, 'new.txt'), 'only here\n');
      writeFileSync(join(repo, '.git', 'hooks', 'pre-commit'), '#!/bin/sh\necho "lint failed" >&2\nexit 1\n', { mode: 0o755 });
      const refused = await main.mergeSandbox(other.worktreePath, other.branchName);
      assert.equal(refused.success, false);
      assert.match(refused.error ?? '', /lint failed/);
      assert.equal(readFileSync(join(other.worktreePath, 'new.txt'), 'utf-8').trim(), 'only here');
      assert.equal(existsSync(join(repo, 'new.txt')), false);
    } finally {
      rmSync(repo, { recursive: true, force: true });
    }
  });

  it('creates a sandbox off any branch, in a repository without a master branch', async () => {
    const repo = mkdtempSync(join(tmpdir(), 'vulgr-detached-'));
    const run = (cwd: string, ...args: string[]) =>
      execFileSync('git', ['-c', 'user.name=Test', '-c', 'user.email=test@example.com', ...args], { cwd, encoding: 'utf-8' }).trim();
    try {
      run(repo, 'init', '-q', '-b', 'main');
      writeFileSync(join(repo, 'a.txt'), 'one\n');
      run(repo, 'add', '-A');
      run(repo, 'commit', '-q', '-m', 'first');
      run(repo, 'checkout', '-q', '--detach');

      const detached = new WorktreeManager(repo);
      const sandbox = await detached.createSandbox('detached');
      assert.equal(sandbox.baseBranch, run(repo, 'rev-parse', 'HEAD'));

      // Work committed in the sandbox still shows against that base.
      writeFileSync(join(sandbox.worktreePath, 'b.txt'), 'two\n');
      run(sandbox.worktreePath, 'add', '-A');
      run(sandbox.worktreePath, 'commit', '-q', '-m', 'second');
      const diff = await detached.getSandboxDiff(sandbox.worktreePath, sandbox.baseBranch);
      assert.ok(diff.filesChanged.includes('b.txt'));
    } finally {
      rmSync(repo, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
    }
  });
});
