import { execFile } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';

const exec = promisify(execFile);

export async function teamGit(cwd: string, args: string[], env = process.env): Promise<string> {
  return (await exec('git', args, {
    cwd, env, encoding: 'utf8', maxBuffer: 20 * 1024 * 1024, timeout: 120_000, windowsHide: true,
  })).stdout;
}

/** Capture working files, including untracked files, without staging the user's changes. */
export async function captureTeamTree(cwd: string, sourceWorkspace = false): Promise<string> {
  const folder = await mkdtemp(join(tmpdir(), 'vulgr-team-index-'));
  const env = { ...process.env, GIT_INDEX_FILE: join(folder, 'index') };
  try {
    const index = (await teamGit(cwd, ['write-tree'])).trim();
    await teamGit(cwd, ['read-tree', index], env);
    const files = sourceWorkspace ? ['--', '.', ':(exclude,glob)**/.env', ':(exclude,glob)**/.env.*'] : [];
    await teamGit(cwd, ['add', '-A', ...files], env);
    return (await teamGit(cwd, ['write-tree'], env)).trim();
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
}

export const teamTreeFiles = async (cwd: string, before: string, after: string): Promise<string[]> =>
  (await teamGit(cwd, ['diff', '--name-only', '--no-renames', '-z', before, after])).split('\0').filter(Boolean);

export function isTeamTestFile(path: string): boolean {
  const segments = path.toLowerCase().split('/');
  const name = segments.pop() ?? '';
  return segments.some((part) => /^(?:__tests__|__mocks__|__fixtures__|__snapshots__|tests?|specs?|e2e|fixtures?|snapshots?|testdata)$/.test(part))
    || /^(?:test_|conftest\.|(?:jest|vitest|playwright|cypress|pytest)\.config\.|pytest\.ini$)/.test(name)
    || /(?:[._-](?:test|spec|snapshot)|\.snap)(?:\.|$)/.test(name);
}

export async function checkTeamEdits(cwd: string, before: string, after: string, role: 'developer' | 'reviewer' | 'read'): Promise<string[]> {
  const files = await teamTreeFiles(cwd, before, after);
  const forbidden = files.filter((file) => role === 'read' || isTeamTestFile(file) !== (role === 'reviewer'));
  if (forbidden.length) throw new Error(`${role} changed files outside its scope: ${forbidden.join(', ')}`);
  return files;
}

export async function reviewDelta(cwd: string, before: string, after: string): Promise<string> {
  const files = await teamTreeFiles(cwd, before, after);
  if (!files.length) return '';
  const patch = await teamGit(cwd, ['diff', '--no-ext-diff', '--no-textconv', '--no-renames', before, after]);
  const fileList = files.slice(0, 60).map((file) => JSON.stringify(file)).join('\n');
  const omitted = files.length > 60 ? `\n${files.length - 60} more. List them with git diff --name-only ${before} ${after}.` : '';
  return [
    `Changed files:\n${fileList}${omitted}`,
    patch.length > 3200
      ? `Patch excerpt (truncated). Inspect remaining files with git diff ${before} ${after} -- <path>:\n${patch.slice(0, 3200)}`
      : patch,
  ].join('\n\n');
}

export async function applyTeamPatch(cwd: string, patch: string): Promise<void> {
  if (!patch) return;
  const folder = await mkdtemp(join(tmpdir(), 'vulgr-team-patch-'));
  try {
    const file = join(folder, 'changes.patch');
    await writeFile(file, patch, { flag: 'wx' });
    await teamGit(cwd, ['apply', '--whitespace=nowarn', '--', file]);
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
}
