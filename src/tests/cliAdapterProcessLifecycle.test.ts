import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { BaseCliAdapter } from '../adapters/base.js';
import { AgyAdapter } from '../adapters/agy.js';
import type { CliExecutionOptions } from '../types/index.js';
import type { OutputParser } from '../adapters/outputParsers.js';

it('rejects the Antigravity desktop launcher while accepting the AGY CLI', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'vulgr-agy-'));
  try {
    const desktop = join(dir, 'antigravity.exe');
    const cli = join(dir, 'agy.exe');
    await writeFile(desktop, '', { mode: 0o755 });
    const desktopAdapter = new AgyAdapter({ binaryPath: desktop });
    assert.equal(desktopAdapter.resolveBinary(), null);
    assert.equal(await desktopAdapter.resolveBinaryAsync(), null);

    if (process.platform !== 'win32') {
      await symlink(desktop, cli);
      assert.equal(await new AgyAdapter({ binaryPath: cli }).resolveBinaryAsync(), null);
      await rm(cli);
    }
    await writeFile(cli, '', { mode: 0o755 });
    assert.equal(await new AgyAdapter({ binaryPath: cli }).resolveBinaryAsync(), cli);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

it('reports the selected AGY executable when provider fallback is disabled', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'vulgr-agy-missing-'));
  try {
    const binaryPath = join(dir, 'agy');
    const agy = new AgyAdapter({ binaryPath, allowProviderFallback: false });
    const result = await agy.execute('hello', { cwd: dir });
    assert.equal(result.exitCode, 1);
    assert.equal(result.error?.message, `CLI executable not found: ${binaryPath}`);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

class TestAdapter extends BaseCliAdapter {
  readonly name = 'test-adapter';
  private customParser: OutputParser | null = null;

  protected override get promptVia(): 'stdin' | 'arg' {
    return 'arg';
  }

  constructor(parser: OutputParser | null = null) {
    super({ defaultTimeoutMs: 10_000 });
    this.customParser = parser;
  }

  protected getDefaultBinary(): string {
    return process.execPath;
  }

  protected buildArgs(prompt: string, _options?: CliExecutionOptions): string[] {
    return ['-e', prompt];
  }

  protected override createOutputParser(_options?: CliExecutionOptions): OutputParser | null {
    return this.customParser;
  }
}

describe('BaseCliAdapter Process Lifecycle & Stdio Drain Safeguards', () => {
  it('reports an unavailable working folder before starting the CLI', async () => {
    const root = await mkdtemp(join(tmpdir(), 'vulgr-cli-cwd-'));
    try {
      const adapter = new TestAdapter();
      const script = 'console.log("launched")';
      const missing = join(root, 'deleted-folder');
      const file = join(root, 'file.txt');
      await writeFile(file, 'not a folder');

      const missingResult = await adapter.execute(script, { cwd: missing });
      assert.equal(missingResult.exitCode, 1);
      assert.equal(missingResult.stderr, `Working folder no longer exists: ${missing}`);
      assert.equal(missingResult.stdout, '');
      const fileResult = await adapter.execute(script, { cwd: file });
      assert.equal(fileResult.stderr, `Working folder is not a directory: ${file}`);

      const existingResult = await adapter.execute(script, { cwd: root });
      assert.equal(existingResult.exitCode, 0);
      assert.match(existingResult.stdout, /launched/);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it('settles cleanly via exit grace timer when process exits but stdio pipe is held open', async () => {
    const adapter = new TestAdapter();

    // Node script that spawns a long-running grandchild process that inherits stdout
    // then immediately exits. Without the exitGraceTimer, this would hang indefinitely on Windows.
    const script = `
      const { spawn } = require('node:child_process');
      console.log('PARENT_START');
      // Spawn child that sleeps for 30s with inherited stdout
      const child = spawn(process.execPath, ['-e', 'setTimeout(() => {}, 30000)'], {
        stdio: ['ignore', 1, 'ignore'],
        detached: false
      });
      console.log('PARENT_DONE');
      process.exit(0);
    `;

    const start = Date.now();
    const result = await adapter.execute(script);
    const duration = Date.now() - start;

    assert.equal(result.exitCode, 0);
    assert.match(result.stdout, /PARENT_DONE/);
    // Should resolve in less than 3 seconds (grace period is 250ms), NOT 30 seconds!
    assert.ok(duration < 4000, `Execution took ${duration}ms, expected < 4000ms`);
  });

  it('settles immediately with code 130 when aborted via signal', async () => {
    const adapter = new TestAdapter();
    const ac = new AbortController();

    // Script that sleeps for 30 seconds
    const script = `setTimeout(() => { console.log('WOKE'); }, 30000);`;

    const execPromise = adapter.execute(script, { signal: ac.signal });

    // Abort after 100ms
    setTimeout(() => {
      ac.abort();
    }, 100);

    const start = Date.now();
    const result = await execPromise;
    const duration = Date.now() - start;

    assert.equal(result.exitCode, 130);
    assert.match(result.stderr, /\[Stopped\.\]/);
    assert.ok(duration < 2000, `Execution took ${duration}ms, expected < 2000ms`);
  });

  it('settles via doneTimer when parser signals isDone even if process lingers', async () => {
    let done = false;
    const mockParser: OutputParser = {
      push(chunk: string) {
        if (chunk.includes('ALL_DONE')) {
          done = true;
        }
        return chunk;
      },
      finish(rawStdout: string) {
        return { stdout: rawStdout };
      },
      get isDone() {
        return done;
      },
    };

    const adapter = new TestAdapter(mockParser);

    // Script that prints ALL_DONE then hangs for 30 seconds
    const script = `
      console.log('ALL_DONE');
      setInterval(() => {}, 1000);
    `;

    const start = Date.now();
    const result = await adapter.execute(script);
    const duration = Date.now() - start;

    assert.equal(result.exitCode, 0);
    assert.match(result.stdout, /ALL_DONE/);
    // doneTimer is 800ms; should resolve well within 3 seconds
    assert.ok(duration < 4000, `Execution took ${duration}ms, expected < 4000ms`);
  });
});

describe('BaseCliAdapter binary lookup on Windows', () => {
  it("picks npm's .cmd shim, not the extensionless sh script beside it", async () => {
    const { mkdtempSync, writeFileSync, rmSync } = await import('node:fs');
    const dir = mkdtempSync(join(tmpdir(), 'vulgr-bin-'));
    writeFileSync(join(dir, 'codex'), '#!/bin/sh\n', { mode: 0o755 });
    writeFileSync(join(dir, 'codex.cmd'), '@echo off\r\n', { mode: 0o755 });
    writeFileSync(join(dir, 'codex.ps1'), '', { mode: 0o755 });
    class NpmAdapter extends TestAdapter {
      protected override getDefaultBinary() {
        return 'codex';
      }
      protected override buildPath() {
        return dir;
      }
    }
    const platform = Object.getOwnPropertyDescriptor(process, 'platform')!;
    Object.defineProperty(process, 'platform', { value: 'win32' });
    try {
      assert.equal(new NpmAdapter().resolveBinary(), join(dir, 'codex.cmd'));
    } finally {
      Object.defineProperty(process, 'platform', platform);
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
