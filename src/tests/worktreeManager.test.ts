import { describe, it, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { WorktreeManager, type SandboxSession } from '../git/worktreeManager.js';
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
