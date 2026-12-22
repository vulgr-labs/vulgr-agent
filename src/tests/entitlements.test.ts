import { afterEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { FREE_ENTITLEMENTS, getEntitlements, setEntitlementsSource } from '../engine/entitlements.js';

describe('entitlements', () => {
  afterEach(() => setEntitlementsSource(null));

  it('defaults to full-size Team mode with the server team features off', () => {
    assert.deepEqual(getEntitlements(), {
      maxTeamRoles: 12,
      maxParallelAgents: 3,
      sharedRules: false,
      runHistory: false,
      cloudRuns: false,
    });
  });

  it('returns a copy the caller cannot use to change the defaults', () => {
    const e = getEntitlements();
    e.maxTeamRoles = 99;
    assert.equal(getEntitlements().maxTeamRoles, FREE_ENTITLEMENTS.maxTeamRoles);
  });

  it('takes raised limits and features from an installed source', () => {
    setEntitlementsSource(() => ({ maxTeamRoles: 12, maxParallelAgents: 5, sharedRules: true, runHistory: true, cloudRuns: true }));
    assert.deepEqual(getEntitlements(), { maxTeamRoles: 12, maxParallelAgents: 5, sharedRules: true, runHistory: true, cloudRuns: true });
  });

  it('never goes below the free limits or above the hard caps', () => {
    setEntitlementsSource(() => ({ maxTeamRoles: 0, maxParallelAgents: Infinity }));
    const e = getEntitlements();
    assert.equal(e.maxTeamRoles, 12);
    assert.equal(e.maxParallelAgents, 3); // Infinity is not finite: falls back to free
    setEntitlementsSource(() => ({ maxTeamRoles: 1000, maxParallelAgents: 1000 }));
    assert.deepEqual([getEntitlements().maxTeamRoles, getEntitlements().maxParallelAgents], [12, 6]);
  });

  it('treats a throwing or empty source as absent', () => {
    setEntitlementsSource(() => { throw new Error('license server down'); });
    assert.deepEqual(getEntitlements(), { ...FREE_ENTITLEMENTS });
    setEntitlementsSource(() => null);
    assert.deepEqual(getEntitlements(), { ...FREE_ENTITLEMENTS });
  });

  it('only turns a feature on for a literal true', () => {
    setEntitlementsSource(() => ({ sharedRules: 'yes' as unknown as boolean }));
    assert.equal(getEntitlements().sharedRules, false);
  });
});
