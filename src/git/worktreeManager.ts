import { execFile, execFileSync } from 'node:child_process';
import { promisify } from 'node:util';
import { existsSync, mkdirSync, copyFileSync, symlinkSync, lstatSync, readlinkSync, unlinkSync, rmdirSync } from 'node:fs';
import { basename, dirname, join, resolve, sep } from 'node:path';
import { randomBytes } from 'node:crypto';
import { GitUtils, excludeFromGit, type GitDiffResult } from './gitUtils.js';
import { mkdtemp, rmdir, unlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';

const execFileAsync = promisify(execFile);

export interface SandboxSession {
  id: string;
  branchName: string;
  baseBranch: string;
  worktreePath: string;
  createdAt: string;
  active: boolean;
}

export interface SandboxMergeResult {
  success: boolean;
  mergedCommit?: string;
  conflict?: boolean;
  conflictFiles?: string[];
  error?: string;
}

/** The project a path belongs to: for a folder inside one of the app's worktrees, the repository that has them. */
export const projectOfWorktree = (path: string): string => path.replace(/[\\/]\.(?:vulgr|warp)-worktrees(?:[\\/].*)?$/, '');

export class WorktreeManager {
  private readonly mainCwd: string;
  private readonly git: GitUtils;
  private readonly worktreesDir: string;

  constructor(mainCwd: string = process.cwd()) {
    this.mainCwd = resolve(mainCwd);
    this.git = new GitUtils(this.mainCwd);
    this.worktreesDir = join(this.mainCwd, '.vulgr-worktrees');
  }

  static async forDirectory(cwd: string): Promise<WorktreeManager> {
    const { stdout } = await execFileAsync('git', ['rev-parse', '--show-toplevel'], {
      cwd, encoding: 'utf-8', windowsHide: true, timeout: 10_000,
    });
    return new WorktreeManager(stdout.trim());
  }

  /**
   * A worktree of the repository `cwd` is in. `manager` works on `cwd`'s own folder; `home` on the folder the
   * worktree was made in (the project, or another worktree for one made there), which is where it is merged.
   * `nested` are the worktrees inside it, which would be deleted with it.
   */
  static async findSandbox(cwd: string, path: string) {
    const manager = await WorktreeManager.forDirectory(cwd);
    const sandboxes = await manager.listSandboxesAsync();
    const sandbox = sandboxes.find((item) => resolve(item.worktreePath) === resolve(path));
    if (!sandbox) throw new Error('Worktree not found in the selected repository.');
    const holder = dirname(sandbox.worktreePath);
    const folder = /^\.(vulgr|warp)-worktrees$/.test(basename(holder)) ? dirname(holder) : projectOfWorktree(manager.mainCwd);
    const home = new WorktreeManager(existsSync(folder) ? folder : projectOfWorktree(folder));
    const nested = sandboxes.filter((item) => resolve(item.worktreePath).startsWith(resolve(path) + sep));
    return { manager, sandbox, home, nested };
  }

  /**
   * A worktree for a chat or terminal that works in `cwd`: it starts at that folder's last commit
   * and `folder` is the same place inside the copy (`cwd` may be a subfolder of the repository).
   */
  static async createFor(cwd: string, runId?: string): Promise<SandboxSession & { folder: string }> {
    const options = { cwd, encoding: 'utf-8' as const, windowsHide: true, timeout: 10_000 };
    const { mainCwd } = await WorktreeManager.forDirectory(cwd).catch(() => {
      throw new Error('This folder is not in a Git repository.');
    });
    // Beside the project's other worktrees, also when made from inside one.
    const manager = new WorktreeManager(projectOfWorktree(mainCwd));
    const head = await execFileAsync('git', ['rev-parse', '--verify', 'HEAD'], options).catch(() => {
      throw new Error('The repository has no commits yet.');
    });
    const prefix = (await execFileAsync('git', ['rev-parse', '--show-prefix'], options)).stdout.trim();
    const sandbox = await manager.createSandbox(runId, head.stdout.trim());
    const folder = resolve(sandbox.worktreePath, prefix);
    return { ...sandbox, folder: existsSync(folder) ? folder : sandbox.worktreePath };
  }

  /** Keeps .vulgr-worktrees out of `git status` without editing the user's .gitignore. */
  private ensureGitignored(): void {
    excludeFromGit(this.mainCwd, '.vulgr-worktrees/');
  }

  /** Runs git without a shell and without blocking (names with quotes or spaces are safe). */
  private async run(args: string[], cwd: string = this.mainCwd): Promise<string> {
    const { stdout } = await execFileAsync('git', args, { cwd, encoding: 'utf-8', maxBuffer: 20 * 1024 * 1024, windowsHide: true, timeout: 120_000 });
    return stdout;
  }

  /**
   * Creates an isolated git worktree branch for autonomous agents.
   */
  async createSandbox(runId?: string, baseBranch?: string, { copyEnvExample = true } = {}): Promise<SandboxSession> {
    if (!(await this.git.isGitRepoAsync())) {
      throw new Error('Cannot create worktree sandbox outside of a Git repository');
    }

    this.ensureGitignored();
    if (!existsSync(this.worktreesDir)) {
      mkdirSync(this.worktreesDir, { recursive: true });
    }

    const currentBranch = (await this.git.getBranchAsync()) || 'master';
    const base = baseBranch || currentBranch;
    const rawId = runId || `sandbox-${Date.now()}-${randomBytes(3).toString('hex')}`;
    const id = rawId.replace(/[^a-zA-Z0-9._-]/g, '-');
    const branchName = `vulgr-agent/${id}`;
    const worktreePath = join(this.worktreesDir, id);

    if (existsSync(worktreePath)) {
      throw new Error(`A sandbox already exists at ${worktreePath}`);
    }

    try {
      // 1. Create worktree on a new branch branched from HEAD
      await this.run(['worktree', 'add', '-b', branchName, worktreePath, base]);
      const baseCommit = (await this.run(['rev-parse', 'HEAD'], worktreePath)).trim();
      await this.run(['config', '--local', 'branch.' + branchName + '.vulgr-base', baseCommit]).catch(() => {});

      // 2. Copy non-secret template (.env.example) if present; never copy live .env secrets into agent sandboxes
      const envExample = join(this.mainCwd, '.env.example');
      if (copyEnvExample && existsSync(envExample)) {
        try {
          copyFileSync(envExample, join(worktreePath, '.env.example'));
        } catch {}
      }

      // 3. Share the installed dependencies, so tests run in the copy without
      // a fresh install. The link stays out of git like the folder itself.
      const modules = join(this.mainCwd, 'node_modules');
      const linked = join(worktreePath, 'node_modules');
      if (existsSync(modules) && !existsSync(linked)) {
        try {
          symlinkSync(modules, linked, process.platform === 'win32' ? 'junction' : 'dir');
          excludeFromGit(this.mainCwd, 'node_modules');
        } catch {}
      }

      return {
        id,
        branchName,
        baseBranch: base,
        worktreePath,
        createdAt: new Date().toISOString(),
        active: true,
      };
    } catch (err: any) {
      throw new Error(`Failed to create Git worktree at ${worktreePath}: ${err.message || err}`);
    }
  }

  async getSandboxBase(sandbox: SandboxSession): Promise<string | undefined> {
    const recorded = (await this.run(['config', '--local', '--get', 'branch.' + sandbox.branchName + '.vulgr-base']).catch(() => '')).trim();
    if (/^[a-f0-9]{40,64}$/.test(recorded)) return recorded;
    // Older agent branches were created at the delegated revision and may still have uncommitted changes.
    const creation = (await this.run(['reflog', 'show', '--format=%H', sandbox.branchName]).catch(() => '')).trim().split(/\r?\n/).at(-1);
    return creation || undefined;
  }

  async applySandbox(sandbox: SandboxSession): Promise<{ success: boolean; error?: string }> {
    const temp = await mkdtemp(join(tmpdir(), 'vulgr-sandbox-patch-'));
    try {
      if (resolve(sandbox.worktreePath) === this.mainCwd) throw new Error('Switch to the destination worktree first.');
      const base = await this.getSandboxBase(sandbox) || 'HEAD';
      const options = {
        cwd: sandbox.worktreePath, windowsHide: true, timeout: 120_000, maxBuffer: 20 * 1024 * 1024,
        env: { ...process.env, GIT_INDEX_FILE: join(temp, 'index') },
      };
      await execFileAsync('git', ['read-tree', 'HEAD'], options);
      await execFileAsync('git', ['add', '-A', '--', '.'], options);
      const { stdout: patch } = await execFileAsync('git', ['diff', '--cached', '--binary', '--no-ext-diff', base], {
        ...options, encoding: 'buffer',
      });
      if (!patch.length) return { success: false, error: 'No changes to apply.' };
      const patchFile = join(temp, 'worktree.patch');
      await writeFile(patchFile, patch);
      // git apply checks all hunks before writing; a conflict leaves the destination intact.
      await this.run(['apply', '--binary', '--whitespace=nowarn', '--', patchFile]);
      return { success: true };
    } catch (error: any) {
      return { success: false, error: String(error.stderr || error.message || error).trim() };
    } finally {
      await Promise.all(['index', 'index.lock', 'worktree.patch'].map((name) => unlink(join(temp, name)).catch(() => {})));
      await rmdir(temp).catch(() => {});
    }
  }

  /**
   * Returns a unified diff of all changes made inside the sandbox relative to baseBranch.
   */
  async getSandboxDiff(worktreePath: string, baseBranch?: string): Promise<GitDiffResult> {
    if (!existsSync(worktreePath)) {
      return { hasChanges: false, diff: '', filesChanged: [] };
    }

    const sandboxGit = new GitUtils(worktreePath);
    // Unstaged + staged changes in the worktree
    const localDiff = await sandboxGit.getDiffAsync();

    if (!baseBranch) {
      return localDiff;
    }

    try {
      // Also diff committed changes between baseBranch and sandbox HEAD
      const range = baseBranch + '...HEAD';
      const [branchDiff, committedFiles] = await Promise.all([
        this.run(['diff', range], worktreePath),
        this.run(['diff', '--name-only', '-z', range], worktreePath),
      ]);

      const combined = [branchDiff, localDiff.diff].filter(Boolean).join('\n');
      return {
        hasChanges: combined.trim().length > 0,
        diff: combined,
        filesChanged: Array.from(new Set([...localDiff.filesChanged, ...committedFiles.split('\0').filter(Boolean)])),
      };
    } catch {
      return localDiff;
    }
  }

  /**
   * Merges all work from the sandbox branch back into targetBranch.
   */
  async mergeSandbox(
    worktreePath: string,
    branchName: string,
    targetBranch?: string,
    commitMsg?: string
  ): Promise<SandboxMergeResult> {
    const sandboxGit = new GitUtils(worktreePath);
    const target = targetBranch || (await this.git.getBranchAsync()) || 'master';
    const message = commitMsg || `feat(agent): merge autonomous solution from ${branchName}`;

    // 1. Commit any remaining uncommitted work in the worktree
    if (existsSync(worktreePath)) {
      try {
        await sandboxGit.commitAllAsync(message);
      } catch {}
    }

    // 2. In primary workspace, merge the agent branch
    try {
      await this.run(['merge', '--no-ff', branchName, '-m', message]);

      const commitHash = (await this.run(['rev-parse', 'HEAD'])).trim();

      // Clean up sandbox post-merge
      await this.destroySandbox(worktreePath, branchName, true);

      return {
        success: true,
        mergedCommit: commitHash,
      };
    } catch (err: any) {
      const errOutput = (err.stdout || err.stderr || err.message || '').toString();
      const isConflict = errOutput.includes('CONFLICT') || errOutput.includes('Automatic merge failed');

      let conflictFiles: string[] = [];
      if (isConflict) {
        try {
          const status = await this.run(['status', '--porcelain']);
          conflictFiles = status
            .split('\n')
            .filter((l) => l.startsWith('UU ') || l.startsWith('AA '))
            .map((l) => l.substring(3).trim());
        } catch {}
      }

      return {
        success: false,
        conflict: isConflict,
        conflictFiles,
        error: errOutput,
      };
    }
  }

  /**
   * Cleans up and destroys an isolated worktree and its ephemeral branch.
   */
  async destroySandbox(worktreePath: string, branchName: string, force = true): Promise<boolean> {
    try {
      if (existsSync(worktreePath)) {
        await this.run(['worktree', 'remove', ...(force ? ['--force'] : []), worktreePath]);
        // Git for Windows can unregister the worktree and leave its dependency junction behind.
        const linked = join(worktreePath, 'node_modules');
        if (process.platform === 'win32' && !existsSync(join(worktreePath, '.git'))
          && lstatSync(linked, { throwIfNoEntry: false })?.isSymbolicLink()
          && readlinkSync(linked) === join(this.mainCwd, 'node_modules')) {
          unlinkSync(linked);
          rmdirSync(worktreePath);
        }
      }
      await this.run(['worktree', 'prune']).catch(() => {});
      await this.run(['branch', '-D', branchName]).catch(() => {});
      return true;
    } catch {
      return false;
    }
  }

  /**
   * Lists all currently active worktrees created under .vulgr-worktrees
   * (or .warp-worktrees, by versions before the rename)
   */
  listSandboxes(): SandboxSession[] {
    if (!this.git.isGitRepo()) return [];

    try {
      const output = execFileSync('git', ['worktree', 'list', '--porcelain'], {
        cwd: this.mainCwd,
        encoding: 'utf-8',
        windowsHide: true,
      });
      return this.parseWorktreeList(output);
    } catch {
      return [];
    }
  }

  /** Non-blocking listSandboxes(), for the UI's periodic refresh. */
  async listSandboxesAsync(): Promise<SandboxSession[]> {
    try {
      const { stdout } = await execFileAsync('git', ['worktree', 'list', '--porcelain'], {
        cwd: this.mainCwd,
        encoding: 'utf-8',
        windowsHide: true,
      });
      return this.parseWorktreeList(stdout);
    } catch {
      return [];
    }
  }

  private parseWorktreeList(output: string): SandboxSession[] {
    const lines = output.split('\n');
    const sessions: SandboxSession[] = [];
    let currentPath = '';
    let currentBranch = '';

    for (const line of lines) {
      if (line.startsWith('worktree ')) {
        currentPath = line.substring(9).trim();
      } else if (line.startsWith('branch ')) {
        currentBranch = line.substring(7).replace('refs/heads/', '').trim();
      } else if (line.trim().length === 0 && currentPath) {
        if (
          currentPath.includes('.vulgr-worktrees') ||
          currentBranch.startsWith('vulgr-agent/') ||
          currentPath.includes('.warp-worktrees') ||
          currentBranch.startsWith('warp-agent/')
        ) {
          const id = currentPath.split(/[/\\]/).pop() || currentBranch;
          sessions.push({
            id,
            branchName: currentBranch,
            baseBranch: 'HEAD',
            worktreePath: currentPath,
            createdAt: new Date().toISOString(),
            active: true,
          });
        }
        currentPath = '';
        currentBranch = '';
      }
    }

    return sessions;
  }

  /** Prune registrations for directories Git can no longer find. Existing worktrees may contain recoverable work. */
  async pruneOrphanedSandboxes(): Promise<{ prunedCount: number; errors: string[] }> {
    try {
      await this.run(['worktree', 'prune']);
      return { prunedCount: 0, errors: [] };
    } catch (error) {
      return { prunedCount: 0, errors: [String(error)] };
    }
  }

  pruneOrphanedSandboxesSync(): { prunedCount: number } {
    try {
      execFileSync('git', ['worktree', 'prune'], { cwd: this.mainCwd, windowsHide: true, timeout: 2_000 });
    } catch {}
    return { prunedCount: 0 };
  }
}
