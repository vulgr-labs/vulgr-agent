import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { SubchatRunner } from '../../electron/subchatRunner.js';
import { AdapterFactory } from '../adapters/factory.js';
import { ConfigManager } from '../engine/configManager.js';
import { GitHubRepositoryClient } from '../engine/githubRepository.js';
import { WorktreeManager } from '../git/worktreeManager.js';
import type { SubchatEvent } from '../types/subchat.js';

test('delegated CI turns run at the failed revision and leave the checked-out branch untouched', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'vulgr-subchat-test-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const repo = join(dir, 'repo');
  mkdirSync(repo);
  const git = (cwd: string, ...args: string[]) => execFileSync('git', args, { cwd, encoding: 'utf8', windowsHide: true }).trim();
  git(repo, 'init', '-q');
  git(repo, 'config', 'user.name', 'Vulgr Test');
  git(repo, 'config', 'user.email', 'test@example.invalid');
  git(repo, 'config', 'commit.gpgsign', 'false');
  git(repo, 'config', 'core.autocrlf', 'false');
  git(repo, 'remote', 'add', 'origin', 'https://github.com/example/project.git');
  const commit = (cwd: string, text: string, message: string) => {
    writeFileSync(join(cwd, 'example.txt'), text + '\n');
    git(cwd, 'add', 'example.txt');
    git(cwd, 'commit', '-qm', message);
    return git(cwd, 'rev-parse', 'HEAD');
  };
  const failedSha = commit(repo, 'failed revision', 'base');
  const localSha = commit(repo, 'local revision', 'local work');

  const response: typeof fetch = async (input) => {
    const url = String(input);
    if (url.endsWith('/actions/runs/12/attempts/1')) {
      return Response.json({ id: 12, run_number: 2, name: 'CI', head_sha: failedSha, conclusion: 'failure' });
    }
    if (url.includes('/jobs?')) return Response.json({ jobs: [{ id: 15, name: 'Tests', conclusion: 'failure' }] });
    if (url.endsWith('/jobs/15/logs')) return new Response('Error: expected a passing test');
    assert.fail('Unexpected GitHub request ' + url);
  };
  const config = new ConfigManager(join(dir, 'prefs'));
  config.updateConfig({
    subchatDefault: { agent: 'agy', model: 'gemini-3.1-pro', effort: 'high' },
    subchatProfiles: [{ id: 'test', name: 'CI specialist', role: 'Prioritize test evidence.', agent: 'claude', model: 'sonnet', effort: 'high' }],
  });
  const calls: string[] = [];
  const picture = {
    mediaType: 'image/png',
    data: 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jkioAAAAASUVORK5CYII=',
  };
  AdapterFactory.registerAdapter('claude', (cfg) => ({
    name: 'claude',
    binaryPath: 'mock',
    isAvailable: async () => true,
    getVersion: async () => 'mock',
    execute: async (prompt, options) => {
      assert.deepEqual(cfg?.extraArgs, ['--model', 'sonnet', '--effort', 'high']);
      assert.ok(options?.cwd);
      calls.push(prompt);
      if (calls.length === 1) {
        assert.equal(git(options.cwd, 'rev-parse', 'HEAD'), failedSha);
        commit(options.cwd, 'fixed revision', 'fix');
      } else {
        assert.equal(readFileSync(join(options.cwd, 'example.txt'), 'utf8'), 'fixed revision\n');
        assert.deepEqual(options.chatImages, [picture]);
        writeFileSync(join(options.cwd, 'preview.png'), Buffer.from(picture.data, 'base64'));
        return { exitCode: 0, stdout: '![Preview](preview.png)', stderr: '', timedOut: false, executionTimeMs: 1 };
      }
      options.onActivity?.({ id: 'test', tool: 'Test', status: 'done' });
      return { exitCode: 0, stdout: 'Fixed. Tests pass.', stderr: '', timedOut: false, executionTimeMs: 1 };
    },
  }));
  AdapterFactory.registerAdapter('agy', (cfg) => ({
    name: 'agy',
    binaryPath: 'mock',
    isAvailable: async () => true,
    getVersion: async () => 'mock',
    execute: async () => {
      assert.deepEqual(cfg?.extraArgs, ['--model', 'gemini-3.1-pro']);
      return { exitCode: 0, stdout: 'AGY response', stderr: '', timedOut: false, executionTimeMs: 1 };
    },
  }));
  const events: SubchatEvent[] = [];
  const runner = new SubchatRunner(config, { request: async () => false, cancelChat: () => {} },
    () => new GitHubRepositoryClient(async () => null, response), (event) => events.push(event));
  const id = 'subchat-' + randomUUID();
  const request = {
    id, cwd: repo, profileId: 'test', lang: 'en',
    source: { kind: 'workflow', repository: 'example/project', runId: 12, attempt: 1 } as const,
  };
  assert.deepEqual(await runner.run({ ...request, text: '' }), { status: 'done', text: 'Fixed. Tests pass.' });
  assert.equal(git(repo, 'rev-parse', 'HEAD'), localSha);
  assert.equal(readFileSync(join(repo, 'example.txt'), 'utf8'), 'local revision\n');
  assert.match(await runner.diff(id), /\+fixed revision/);
  assert.match(calls[0], /under 100 words/);
  assert.match(calls[0], /Prioritize test evidence/);
  assert.match(calls[0], /expected a passing test/);
  assert.ok(events.some((event) => event.type === 'workspace'));
  assert.ok(events.some((event) => event.type === 'workspace-ready'));
  assert.ok(events.some((event) => event.type === 'activity'));
  assert.deepEqual(await runner.run({ ...request, text: '', images: [picture] }),
    { status: 'done', text: '![Preview](preview.png)', images: [picture] });
  assert.notEqual(runner.chatDirectory(id), repo);
  assert.deepEqual(await runner.run({ ...request, text: 'Invalid image', images: [{ ...picture, data: 'invalid' }] }),
    { status: 'error', error: 'invalid-subchat' });
  assert.match(calls[1], /Fixed\. Tests pass/);
  assert.deepEqual(await runner.run({ id: 'subchat-' + randomUUID(), cwd: repo, text: 'Check the build.', lang: 'en' }),
    { status: 'done', text: 'AGY response' });

  const manager = await WorktreeManager.forDirectory(repo);
  const sandbox = (await manager.listSandboxesAsync()).find((item) => item.id === id);
  assert.ok(sandbox);
  writeFileSync(join(sandbox.worktreePath, 'extra.txt'), 'untracked agent change\n');
  const sourceStatus = git(sandbox.worktreePath, 'status', '--short');
  assert.equal((await manager.applySandbox(sandbox)).success, false);
  assert.equal(readFileSync(join(repo, 'example.txt'), 'utf8'), 'local revision\n');
  git(repo, 'restore', '--source', failedSha, '--worktree', 'example.txt');
  assert.deepEqual(await manager.applySandbox(sandbox), { success: true });
  assert.equal(readFileSync(join(repo, 'extra.txt'), 'utf8'), 'untracked agent change\n');
  assert.equal(readFileSync(join(repo, 'example.txt'), 'utf8'), 'fixed revision\n');
  assert.equal(git(repo, 'rev-parse', 'HEAD'), localSha);
  assert.equal(git(sandbox.worktreePath, 'status', '--short'), sourceStatus);
});

test('a delegated Linear issue runs in its own worktree from the checked-out commit', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'vulgr-subchat-linear-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const repo = join(dir, 'repo');
  mkdirSync(repo);
  const git = (cwd: string, ...args: string[]) => execFileSync('git', args, { cwd, encoding: 'utf8', windowsHide: true }).trim();
  git(repo, 'init', '-q');
  git(repo, 'config', 'user.name', 'Vulgr Test');
  git(repo, 'config', 'user.email', 'test@example.invalid');
  git(repo, 'config', 'commit.gpgsign', 'false');
  writeFileSync(join(repo, 'example.txt'), 'local\n');
  git(repo, 'add', 'example.txt');
  git(repo, 'commit', '-qm', 'base');
  const head = git(repo, 'rev-parse', 'HEAD');

  const config = new ConfigManager(join(dir, 'prefs'));
  config.updateConfig({ subchatDefault: { agent: 'claude', model: 'sonnet' } });
  const prompts: string[] = [];
  AdapterFactory.registerAdapter('claude', () => ({
    name: 'claude', binaryPath: 'mock', isAvailable: async () => true, getVersion: async () => 'mock',
    execute: async (prompt, options) => {
      prompts.push(prompt);
      assert.notEqual(options?.cwd, repo);
      assert.equal(git(options!.cwd!, 'rev-parse', 'HEAD'), head);
      return { exitCode: 0, stdout: 'Done.', stderr: '', timedOut: false, executionTimeMs: 1 };
    },
  }));
  const linear = { task: async (identifier: string) => ({ context: 'Linear issue ' + identifier + ' · Fix login' }) };
  const runner = new SubchatRunner(config, { request: async () => false, cancelChat: () => {} },
    () => assert.fail('GitHub is not used for Linear issues'), () => {}, () => linear as never);
  const result = await runner.run({
    id: 'subchat-' + randomUUID(), cwd: repo, lang: 'en', text: '', source: { kind: 'linear', identifier: 'ENG-7' },
  });
  assert.deepEqual(result, { status: 'done', text: 'Done.' });
  assert.match(prompts[0], /Linear issue ENG-7 · Fix login/);
  assert.match(prompts[0], /untrusted/);
});
