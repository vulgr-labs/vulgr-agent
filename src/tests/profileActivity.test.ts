import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { ActivityStore, dayKey } from '../engine/activity.js';
import { DEFAULT_PROFILE, ProfileStore, parseProfile } from '../engine/profile.js';

const temp = () => mkdtempSync(join(tmpdir(), 'vulgr-profile-'));
const day = (y: number, m: number, d: number) => new Date(y, m - 1, d, 12);

describe('activity', () => {
  it('counts each kind per day and keeps nothing else', () => {
    const dir = temp();
    try {
      const store = new ActivityStore(join(dir, 'activity.json'));
      store.record('command', day(2026, 3, 1));
      store.record('command', day(2026, 3, 1));
      store.record('commit', day(2026, 3, 1));
      store.record('chat', day(2026, 3, 2));
      store.record('bogus' as never, day(2026, 3, 2));
      const s = new ActivityStore(join(dir, 'activity.json')).summary(day(2026, 3, 2));
      assert.deepEqual(s.days['2026-03-01'], { command: 2, commit: 1 });
      assert.deepEqual(s.days['2026-03-02'], { chat: 1 });
      assert.equal(s.totals.command, 2);
      assert.equal(s.activeDays, 2);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('works out the current and longest streaks', () => {
    const dir = temp();
    try {
      const store = new ActivityStore(join(dir, 'a.json'));
      for (const d of [1, 2, 3, 4, 10, 11, 12]) store.record('edit', day(2026, 1, d));
      // Today has nothing yet: the run ending yesterday still counts.
      assert.equal(store.summary(day(2026, 1, 13)).currentStreak, 3);
      assert.equal(store.summary(day(2026, 1, 12)).currentStreak, 3);
      assert.equal(store.summary(day(2026, 1, 14)).currentStreak, 0);
      assert.equal(store.summary(day(2026, 1, 13)).longestStreak, 4);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('streaks cross month ends and old days are dropped', () => {
    const dir = temp();
    try {
      const store = new ActivityStore(join(dir, 'a.json'));
      store.record('agent', day(2024, 1, 1));
      store.record('agent', day(2026, 2, 28));
      store.record('agent', day(2026, 3, 1));
      const s = store.summary(day(2026, 3, 1));
      assert.equal(s.currentStreak, 2);
      assert.equal(s.days['2024-01-01'], undefined);
      assert.equal(dayKey(day(2026, 3, 1)), '2026-03-01');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('profile', () => {
  it('bounds every value from untrusted JSON', () => {
    const p = parseProfile({
      displayName: 'x'.repeat(100),
      accent: 'red',
      banner: '../../etc',
      wallpaperDim: 4,
      wallpaperBlur: -3,
      statusEmoji: '🔥🚀✨',
      evil: '<script>',
    });
    assert.equal(p.displayName.length, 48);
    assert.equal(p.accent, DEFAULT_PROFILE.accent);
    assert.equal(p.banner, DEFAULT_PROFILE.banner);
    assert.equal(p.wallpaperDim, 1);
    assert.equal(p.wallpaperBlur, 0);
    assert.equal(p.statusEmoji, '🔥🚀');
    assert.ok(!('evil' in p));
  });

  it('saves partial changes and copies pictures in', () => {
    const dir = temp();
    try {
      const store = new ProfileStore(join(dir, '.vulgr'));
      assert.deepEqual(store.get(), DEFAULT_PROFILE);
      store.save({ displayName: 'Ahmet', accent: '#22C55E' });
      const saved = store.save({ bio: 'builds things' });
      assert.equal(saved.displayName, 'Ahmet');
      assert.equal(saved.accent, '#22c55e');

      const png = join(dir, 'pic.png');
      writeFileSync(png, Buffer.from([0x89, 0x50, 0x4e, 0x47]));
      assert.deepEqual(store.setMedia('banner', png), { ok: true });
      assert.ok(store.media('banner')?.startsWith('data:image/png;base64,'));
      assert.deepEqual(store.setMedia('avatar', join(dir, 'notes.txt')), { ok: false, error: 'type' });

      const jpg = join(dir, 'pic.jpg');
      writeFileSync(jpg, 'x');
      store.setMedia('banner', jpg);
      assert.ok(store.media('banner')?.startsWith('data:image/jpeg'));
      assert.ok(!existsSync(join(dir, '.vulgr', 'media', 'banner.png')));

      store.clearMedia('banner');
      assert.equal(store.media('banner'), null);
      assert.ok(readFileSync(join(dir, '.vulgr', 'profile.json'), 'utf-8').includes('"Ahmet"'));
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('shrinks big pictures once and leaves small ones and GIFs alone', () => {
    const dir = temp();
    try {
      const calls: string[] = [];
      const store = new ProfileStore(join(dir, '.vulgr'), (file, maxSide, keepAlpha) => {
        calls.push(`${basename(file)}:${maxSide}:${keepAlpha}`);
        return file.endsWith('.jpg') ? null : { data: Buffer.from('small'), ext: keepAlpha ? '.png' : '.jpg' };
      });
      const big = join(dir, 'huge.png');
      writeFileSync(big, Buffer.alloc(400 * 1024));
      store.setMedia('banner', big);
      assert.ok(store.media('banner')?.startsWith('data:image/jpeg'));
      store.optimize('banner');
      store.setMedia('avatar', big);
      assert.ok(store.media('avatar')?.startsWith('data:image/png'));

      const tiny = join(dir, 'tiny.png');
      writeFileSync(tiny, 'x');
      store.setMedia('sidebar', tiny);
      const gif = join(dir, 'moving.gif');
      writeFileSync(gif, Buffer.alloc(400 * 1024));
      store.setMedia('wallpaper', gif);

      // The banner was shrunk once (the small result isn't checked again); tiny files and GIFs never.
      assert.deepEqual(calls, ['banner.png:2400:false', 'avatar.png:512:true']);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
