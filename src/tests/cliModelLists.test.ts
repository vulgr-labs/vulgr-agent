import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { claudeModels, codexModels, listClaudeModels, listCodexModels } from '../engine/cliModelLists.js';

test('Claude models keep their id, name and effort levels; "default" is the app\'s own entry', () => {
  assert.deepEqual(claudeModels([
    { value: 'default', displayName: 'Default (recommended)' },
    { value: 'opus', displayName: 'Opus 5.6', supportsEffort: true, supportedEffortLevels: ['low', 'high'] },
    { value: 'claude-haiku-4-5-20251001', displayName: 'Haiku 4.5' },
  ]), [
    { id: 'opus', label: 'Opus 5.6', efforts: ['low', 'high'], source: 'cli' },
    { id: 'claude-haiku-4-5-20251001', label: 'Haiku 4.5', efforts: [], source: 'cli' },
  ]);
  assert.deepEqual(claudeModels(undefined), []);
});

test('Codex models leave out hidden ones and are named alike', () => {
  assert.deepEqual(codexModels([
    { model: 'gpt-6.2-sol', displayName: 'GPT-6.2-Sol', supportedReasoningEfforts: [{ reasoningEffort: 'low' }] },
    { model: 'gpt-6.1-terra', displayName: 'GPT-6.1 Terra' },
    { model: 'internal', displayName: 'Internal', hidden: true },
  ]).map(({ id, label, efforts }) => ({ id, label, efforts })), [
    { id: 'gpt-6.2-sol', label: 'GPT-6.2 Sol', efforts: ['low'] },
    { id: 'gpt-6.1-terra', label: 'GPT-6.1 Terra', efforts: [] },
  ]);
});

test('the lists are read over stdio, page by page, and a CLI that exits is an error', { skip: process.platform === 'win32' }, async () => {
  const dir = mkdtempSync(join(tmpdir(), 'vulgr-models-'));
  const cli = (name: string, body: string) => {
    const file = join(dir, name);
    writeFileSync(file, `#!${process.execPath}\nconst out = (m) => process.stdout.write(JSON.stringify(m) + '\\n');\n`
      + `require('node:readline').createInterface({ input: process.stdin }).on('line', (l) => { const m = JSON.parse(l); ${body} });\n`);
    chmodSync(file, 0o755);
    return file;
  };
  try {
    const claude = cli('claude', `out({ type: 'system' }); out({ type: 'control_response', response: { response: { models: [{ value: 'opus', displayName: 'Opus' }] } } });`);
    assert.deepEqual((await listClaudeModels(claude, process.env, 5000)).map((m) => m.id), ['opus']);
    const codex = cli('codex', `if (m.method === 'initialize') out({ id: m.id, result: {} });
      if (m.method === 'model/list') out({ id: m.id, result: m.params.cursor ? { data: [{ model: 'b' }], nextCursor: null } : { data: [{ model: 'a' }], nextCursor: 'next' } });`);
    assert.deepEqual((await listCodexModels(codex, process.env, 5000)).map((m) => m.id), ['a', 'b']);
    await assert.rejects(listClaudeModels(cli('gone', 'process.exit(1);'), process.env, 5000), /closed before/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
