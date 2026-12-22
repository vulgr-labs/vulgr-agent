import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { buildTeamMembers, type ChatAgentId } from '../engine/teamChat.js';

describe('Team Roles Assignment & buildTeamMembers', () => {
  it('assigns default roles when no roles are specified (1st lead, last reviewer, middle worker)', () => {
    const agents: ChatAgentId[] = ['agy', 'agy', 'agy'];
    const members = buildTeamMembers(agents);

    assert.equal(members.length, 3);
    assert.equal(members[0].roleCategory, 'lead');
    assert.equal(members[0].role, 'Project Lead');
    assert.equal(members[1].roleCategory, 'worker');
    assert.equal(members[1].role, 'Developer');
    assert.equal(members[2].roleCategory, 'reviewer');
    assert.equal(members[2].role, 'Reviewer / QA');
  });

  it('assigns custom specified roles per seat key', () => {
    const agents: ChatAgentId[] = ['agy', 'agy', 'agy'];
    const roles = {
      'agy-1': 'Project Lead',
      'agy-2': 'Backend Dev',
      'agy-3': 'Reviewer / QA',
    };
    const members = buildTeamMembers(agents, roles);

    assert.equal(members[0].role, 'Project Lead');
    assert.equal(members[0].roleCategory, 'lead');
    assert.equal(members[1].role, 'Backend Dev');
    assert.equal(members[1].roleCategory, 'worker');
    assert.equal(members[2].role, 'Reviewer / QA');
    assert.equal(members[2].roleCategory, 'reviewer');
  });

  it('keeps both Antigravity specialties when they precede the selected Codex lead', () => {
    const members = buildTeamMembers(['agy', 'agy', 'codex'], {
      'agy-1': 'Backend Dev',
      'agy-2': 'Frontend Dev',
      codex: 'Project Lead',
    });
    assert.deepEqual(members.map(({ key, role, roleCategory }) => [key, role, roleCategory]), [
      ['agy-1', 'Backend Dev', 'worker'],
      ['agy-2', 'Frontend Dev', 'worker'],
      ['codex', 'Project Lead', 'lead'],
    ]);
  });

  it('does not give an unassigned first seat priority over an explicit lead', () => {
    const members = buildTeamMembers(['agy', 'codex'], { codex: 'Project Lead' });
    assert.deepEqual(members.map(({ roleCategory }) => roleCategory), ['worker', 'lead']);
  });

  it('handles 2-seat teams by assigning lead to first and worker to second', () => {
    const agents: ChatAgentId[] = ['claude', 'codex'];
    const members = buildTeamMembers(agents);

    assert.equal(members[0].roleCategory, 'lead');
    assert.equal(members[1].roleCategory, 'worker');
  });

  it('supports more than 3 seats from the same CLI', () => {
    const agents: ChatAgentId[] = ['agy', 'agy', 'agy', 'agy', 'agy'];
    const members = buildTeamMembers(agents);

    assert.equal(members.length, 5);
    assert.equal(members[4].key, 'agy-5');
    assert.equal(members[4].roleCategory, 'reviewer');
  });
});
