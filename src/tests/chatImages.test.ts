import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { it } from 'node:test';
import type { ICliAdapter } from '../types/index.js';
import { CHAT_ATTACHMENT_BUDGET, readChatAttachments, readChatImages, type ChatFile } from '../types/parallelSession.js';
import { collectChatReplyImages, executeWithChatImages } from '../utils/chatImages.js';

const image = { mediaType: 'image/png', data: 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO6+uZYAAAAASUVORK5CYII=' };

it('validates attachments and captures fresh relative raster replies', () => {
  assert.deepEqual(readChatImages([image]), [image]);
  assert.equal(readChatImages([{ ...image, mediaType: 'image/svg+xml' }]), undefined);
  const dir = mkdtempSync(join(tmpdir(), 'vulgr-reply-'));
  try {
    const stale = join(dir, 'stale.png');
    writeFileSync(stale, Buffer.from(image.data, 'base64'));
    utimesSync(stale, new Date(0), new Date(0));
    const started = Date.now();
    writeFileSync(join(dir, 'output.png'), Buffer.from(image.data, 'base64'));
    assert.deepEqual(collectChatReplyImages('![output](output.png) ![again](output.png) ![old](stale.png) ![absolute](https://example.test/a.png)', dir, started), [image]);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

it('passes images natively to Claude and attaches temporary files to Codex', async () => {
  const cwd = mkdtempSync(join(tmpdir(), 'vulgr-reference-'));
  let path: string | undefined;
  try {
    for (const name of ['claude', 'codex', 'agy']) {
      const adapter: ICliAdapter = {
        name, binaryPath: name, isAvailable: async () => true, getVersion: async () => null,
        async execute(prompt, options) {
          if (name === 'claude') assert.deepEqual(options?.chatImages, [image]);
          else assert.match(prompt, /reference-1\.png/);
          if (name === 'codex') {
            path = options?.imagePaths?.[0];
            assert.ok(path && existsSync(path));
          }
          return { exitCode: 0, stdout: 'ok', stderr: '', executionTimeMs: 0, timedOut: false };
        },
      };
      await executeWithChatImages(adapter, 'Inspect the image', { cwd }, [image]);
    }
    assert.ok(path && !existsSync(path));
  } finally { rmSync(cwd, { recursive: true, force: true }); }
});


it('passes mixed files and images to the agent and removes the temporary copy on failure', async () => {
  const file: ChatFile = { name: 'Test data.csv', mediaType: 'application/octet-stream', data: 'YSxiCjEsMgo=' };
  assert.deepEqual(readChatAttachments([file, image]), [file, image]);
  assert.equal(readChatAttachments([{ ...file, name: '../Test data.csv' }]), undefined);
  assert.equal(readChatAttachments([{ ...file, data: 'A'.repeat(CHAT_ATTACHMENT_BUDGET + 4) }]), undefined);
  assert.equal(readChatImages([file]), undefined);
  let path: string | undefined;
  const adapter: ICliAdapter = {
    name: 'claude', binaryPath: 'mock', isAvailable: async () => true, getVersion: async () => null,
    async execute(prompt, options) {
      assert.deepEqual(options?.chatImages, [image]);
      const encoded = prompt.match(/temporary local files\): ("[^"\n]+")/)?.[1];
      assert.ok(encoded);
      const staged: string = JSON.parse(encoded);
      path = staged;
      assert.equal(readFileSync(staged).toString(), 'a,b\n1,2\n');
      throw new Error('agent failed');
    },
  };
  await assert.rejects(executeWithChatImages(adapter, 'Inspect the attachments', {}, [file, image]), /agent failed/);
  assert.ok(path && !existsSync(path));
});
