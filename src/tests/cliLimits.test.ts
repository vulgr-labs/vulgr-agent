import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import { join } from 'node:path';
import { cliLimitsService, latestCodexRateLimits } from '../engine/cliLimits.js';

describe('CliLimitsService Suite', () => {
  it('parses groups and buckets correctly when available', async () => {
    // If agy is available, query limits and ensure structure
    const limits = await cliLimitsService.getLimits('agy', 'default', false);
    if (limits) {
      assert.ok(limits.agent, 'Agent should be defined');
      assert.ok(limits.groupName, 'GroupName should be defined');
      assert.ok(limits.fiveHour, '5-hour bucket should exist');
      assert.ok(typeof limits.fiveHour.remainingPercent === 'number', 'remainingPercent should be number');
      assert.ok(typeof limits.fiveHour.usedPercent === 'number', 'usedPercent should be number');
      assert.ok(limits.weekly, 'Weekly bucket should exist');
      assert.ok(typeof limits.weekly.remainingPercent === 'number', 'weekly remainingPercent should be number');
      assert.ok(limits.fetchedAt > 0, 'fetchedAt should be timestamp');
    }
  });

  it('serves cached results on subsequent calls without throwing', async () => {
    const limits1 = await cliLimitsService.getLimits('agy', 'default', false);
    const limits2 = await cliLimitsService.getLimits('agy', 'default', false);
    if (limits1 && limits2) {
      assert.equal(limits1.fetchedAt, limits2.fetchedAt, 'Should serve cached instance');
    }
  });
});

describe('latestCodexRateLimits', () => {
  it('reads the last rate_limits of the newest session, mapping windows by length', () => {
    const root = mkdtempSync(join(os.tmpdir(), 'codex-sessions-'));
    try {
      const old = join(root, '2026', '09', '30');
      const day = join(root, '2026', '10', '31');
      mkdirSync(old, { recursive: true });
      mkdirSync(day, { recursive: true });
      writeFileSync(join(old, 'rollout-a.jsonl'), JSON.stringify({ payload: { rate_limits: { primary: { used_percent: 90 } } } }) + '\n');
      const line = (fiveHour: number, weekly: number) =>
        JSON.stringify({
          type: 'event_msg',
          payload: {
            type: 'token_count',
            rate_limits: {
              primary: { used_percent: fiveHour, window_minutes: 300, resets_at: 4102444800 },
              secondary: { used_percent: weekly, window_minutes: 10080, resets_at: 4102444800 },
            },
          },
        });
      writeFileSync(join(day, 'rollout-b.jsonl'), [line(10, 20), '{"type":"other"}', line(12.4, 30)].join('\n') + '\n');

      const limits = latestCodexRateLimits(root);
      assert.equal(limits?.fiveHour?.usedPercent, 12);
      assert.equal(limits?.weekly?.usedPercent, 30);
      assert.equal(limits?.weekly?.resetsAt, 4102444800 * 1000);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('returns null without a sessions folder', () => {
    assert.equal(latestCodexRateLimits(join(os.tmpdir(), 'no-such-codex-dir')), null);
  });
});
