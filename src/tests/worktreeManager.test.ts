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
    const repo = realpathSync(mkdtempSync(join(tmpdir(), 'vulgr-chat-worktree-')));
    const run = (cwd: string, ...args: string[]) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', ...args], { cwd, encoding: 'utf-8' }).trim();
    try {
      run(repo, 'init', '-q', '-b', 'main');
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
});
