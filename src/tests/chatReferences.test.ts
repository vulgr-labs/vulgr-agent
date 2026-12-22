import assert from 'node:assert/strict';
import { test } from 'node:test';
import { chatFilePath, splitChatReferences } from '../types/chatReferences.js';

test('chat references distinguish commands, agents, local files and external links', () => {
  const message = '/compact @codex:alina. Read @src/main.ts:20 and [my file](<docs/My File.md>). [src/main.ts](https://example.com/main.ts)';
  assert.deepEqual(splitChatReferences(message).filter(({ kind }) => kind), [
    { kind: 'command', text: '/compact' },
    { kind: 'agent', text: '@codex:alina' },
    { kind: 'file', text: '@src/main.ts:20' },
    { kind: 'file', text: 'docs/My File.md', label: 'my file' },
  ]);
  assert.equal(splitChatReferences(message).at(-1)?.text, '. [src/main.ts](https://example.com/main.ts)');
});

test('workspace references accept line suffixes and reject URL schemes and Git metadata', () => {
  assert.equal(chatFilePath('C:\\project\\src\\main.ts:10:2'), 'C:\\project\\src\\main.ts');
  assert.equal(chatFilePath('src/main.ts#L10-L20'), 'src/main.ts');
  assert.equal(chatFilePath('https://example.com/photo.png'), null);
  assert.equal(chatFilePath('file:/project/main.ts'), null);
  assert.equal(chatFilePath('repo/.git/config.txt'), null);
});
