import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { readRunnerConfig } from '../cli/runner.js';

/** Absolute on every platform (a bare /srv/app becomes D:\\srv\\app on Windows). */
const APP = join(tmpdir(), 'vulgr-runner-app');

test('the runner config is checked before anything starts', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'vulgr-runner-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = join(dir, 'runner.json');
  const write = (value: unknown) => writeFileSync(file, JSON.stringify(value));
  const hook = 'bh_' + 'a'.repeat(32);
  const automation = {
    id: 'auto-' + '1'.repeat(8) + '-1111-1111-1111-' + '1'.repeat(12), name: 'Nightly', cwd: APP, prompt: 'Bump deps',
    trigger: { kind: 'daily', time: '03:00', weekdaysOnly: false }, enabled: true, createdAt: 1,
  };

  assert.deepEqual(readRunnerConfig(join(dir, 'missing.json')).projects, {}, 'no file: nothing to do');
  write({ projects: { [hook]: APP }, automations: [automation], agent: { agent: 'claude', model: 'sonnet' } });
  const config = readRunnerConfig(file);
  assert.equal(config.projects[hook], APP);
  assert.equal(config.automations[0].name, 'Nightly');

  write({ projects: { [hook]: 'relative/path' } });
  assert.throws(() => readRunnerConfig(file), /absolute folder/);
  write({ automations: [{ ...automation, prompt: '' }] });
  assert.throws(() => readRunnerConfig(file), /automation is invalid/);
  write({ automations: [{ ...automation, cwd: 'app' }] });
  assert.throws(() => readRunnerConfig(file), /absolute/);
  write({ agent: { agent: 'nope', model: 'x' } });
  assert.throws(() => readRunnerConfig(file), /unknown agent/);
});
