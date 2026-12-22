import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { UserThemeStore, parseUserTheme, themeSlug } from '../engine/userThemes.js';

describe('user themes', () => {
  it('keeps only known keys with hex colors', () => {
    const t = parseUserTheme({
      name: '  Gece  ',
      kind: 'dark',
      bg: '#0F1720',
      fg: '#fff',
      syntax: { keyword: '#ff7b72', string: 'red', evil: '#000000' },
      terminal: { red: '#abc', background: 'url(x)' },
      css: 'body{display:none}',
    });
    assert.deepEqual(t, {
      id: '',
      name: 'Gece',
      kind: 'dark',
      bg: '#0f1720',
      fg: '#ffffff',
      syntax: { keyword: '#ff7b72' },
      terminal: { red: '#aabbcc' },
    });
  });

  it('rejects a theme without a name, kind, background or text color', () => {
    assert.equal(parseUserTheme({ kind: 'dark', bg: '#000000', fg: '#ffffff' }), null);
    assert.equal(parseUserTheme({ name: 'x', kind: 'dim', bg: '#000000', fg: '#ffffff' }), null);
    assert.equal(parseUserTheme({ name: 'x', kind: 'dark', bg: 'black', fg: '#ffffff' }), null);
    assert.equal(parseUserTheme('nope'), null);
  });

  it('names files after the theme', () => {
    assert.equal(themeSlug('Gece Mavisi'), 'gece-mavisi');
    assert.equal(themeSlug('Işıklı Çay Ö'), 'isikli-cay-o');
    assert.equal(themeSlug('!!!'), 'theme');
  });

  it('saves, lists, updates and removes themes on disk', () => {
    const dir = mkdtempSync(join(tmpdir(), 'vulgr-themes-'));
    try {
      const store = new UserThemeStore(join(dir, 'themes'));
      const a = store.save({ name: 'Gece', kind: 'dark', bg: '#000000', fg: '#ffffff' });
      const b = store.save({ name: 'Gece', kind: 'light', bg: '#ffffff', fg: '#000000' });
      assert.equal(a?.id, 'user:gece');
      assert.equal(b?.id, 'user:gece-2');
      assert.equal(store.save({ id: 'user:gece', name: 'Gece 2', kind: 'dark', bg: '#111111', fg: '#eeeeee' })?.id, 'user:gece');
      assert.equal(store.get('user:gece')?.bg, '#111111');
      assert.ok(!readFileSync(join(dir, 'themes', 'gece.json'), 'utf-8').includes('"id"'));

      writeFileSync(join(dir, 'themes', 'broken.json'), '{ nope');
      assert.deepEqual(store.list().map((t) => t.id), ['user:gece-2', 'user:gece']);

      assert.equal(store.remove('user:../../etc'), false);
      assert.equal(store.remove('user:gece'), true);
      assert.deepEqual(store.list().map((t) => t.id), ['user:gece-2']);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
