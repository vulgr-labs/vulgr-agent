import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { TEAM_FEATURES_API, isCompatibleTeamModule, isTeamChannel } from '../plugins/teamFeatures.js';

describe('Team features plugin seam', () => {
  it('only lets the package use team: channels', () => {
    assert.equal(isTeamChannel('team:billing:refresh'), true);
    assert.equal(isTeamChannel('team:'), false);
    assert.equal(isTeamChannel('teamchat:run'), false);
    assert.equal(isTeamChannel('config:get'), false);
    assert.equal(isTeamChannel(42), false);
  });

  it('accepts only a package built for this API version', () => {
    const activate = () => ({});
    assert.equal(isCompatibleTeamModule({ apiVersion: TEAM_FEATURES_API, activate }), true);
    assert.equal(isCompatibleTeamModule({ apiVersion: TEAM_FEATURES_API + 1, activate }), false);
    assert.equal(isCompatibleTeamModule({ apiVersion: TEAM_FEATURES_API }), false);
    assert.equal(isCompatibleTeamModule(null), false);
  });
});
