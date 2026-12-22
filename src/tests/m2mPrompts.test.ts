import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  parseTaskPlanJson,
  parseReviewOutput,
  buildLeadPlanningPrompt,
  buildWorkerTaskPrompt,
  buildReviewerPrompt,
} from '../engine/threads/m2mPrompts.js';
import type { TeamMember } from '../engine/teamChat.js';

describe('M2M Prompts and Protocol Parsers', () => {
  const members: TeamMember[] = [
    { key: 'agy-1', agent: 'agy', name: 'AGY-1', role: 'Project Lead', roleCategory: 'lead' },
    { key: 'agy-2', agent: 'agy', name: 'AGY-2', role: 'Backend Dev', roleCategory: 'worker' },
    { key: 'agy-3', agent: 'agy', name: 'AGY-3', role: 'Reviewer / QA', roleCategory: 'reviewer' },
  ];

  it('buildLeadPlanningPrompt injects zero-chatter directive, member specs, and context history', () => {
    const prompt = buildLeadPlanningPrompt({
      request: 'Add authentication',
      members,
      history: 'User previously completed db schema',
      isTr: true,
    });
    assert.match(prompt, /ZERO CHATTER/);
    assert.match(prompt, /AGY-2/);
    assert.match(prompt, /User previously completed db schema/);
    assert.match(prompt, /Frontend/);
    assert.match(prompt, /JSON/);
  });

  it('buildReviewerPrompt round 1 includes threshold directives preventing nitpick rejections', () => {
    const prompt = buildReviewerPrompt({
      task: {
        id: 't1',
        title: 'Auth API',
        description: 'Login route',
        role: 'Backend Dev',
        assigneeKey: 'agy-2',
        targetFiles: ['src/auth.ts'],
        dependsOn: [],
        status: 'pending',
      },
      reviewer: members[2],
      worker: members[1],
      diff: '+ const x = 1;',
      round: 1,
      maxRounds: 2,
      isTr: false,
    });
    assert.match(prompt, /REVIEW DIRECTIVES & THRESHOLD/);
    assert.match(prompt, /Reject ONLY for genuine critical showstoppers/);
    assert.match(prompt, /DO NOT reject for/);
  });

  it('buildReviewerPrompt round 2 switches to verification directives and forbids new issues', () => {
    const prompt = buildReviewerPrompt({
      task: {
        id: 't1',
        title: 'Auth API',
        description: 'Login route',
        role: 'Backend Dev',
        assigneeKey: 'agy-2',
        targetFiles: ['src/auth.ts'],
        dependsOn: [],
        status: 'pending',
      },
      reviewer: members[2],
      worker: members[1],
      diff: '+ const x = 2;',
      round: 2,
      maxRounds: 2,
      previousIssues: ['[src/auth.ts:L10]: Password hashing missing'],
      isTr: false,
    });
    assert.match(prompt, /VERIFICATION ROUND 2 of 2/);
    assert.match(prompt, /Verify ONLY whether the previous issues listed above were addressed/);
    assert.match(prompt, /STRICTLY FORBIDDEN: Raising new minor issues/);
  });

  it('parseTaskPlanJson parses valid markdown fenced JSON', () => {
    const raw = `Here is the plan:
\`\`\`json
{
  "architectureSummary": "Add auth endpoints",
  "tasks": [
    {
      "id": "t1",
      "title": "Create auth route",
      "description": "Implement /api/login in src/auth.ts",
      "role": "Backend Dev",
      "assigneeKey": "agy-2",
      "targetFiles": ["src/auth.ts"],
      "dependsOn": []
    }
  ]
}
\`\`\``;
    const plan = parseTaskPlanJson(raw, members);
    assert.equal(plan.tasks.length, 1);
    assert.equal(plan.tasks[0].id, 't1');
    assert.equal(plan.tasks[0].assigneeKey, 'agy-2');
  });

  it('parseTaskPlanJson keeps tasks and assignments after a CLI progress message', () => {
    const raw = `Çalışma alanı inceleniyor.

{
  "architectureSummary": "Shared application",
  "tasks": [
    { "id": "web", "assigneeKey": "agy-2", "description": "Use the {primary} token" },
    { "id": "review", "assigneeKey": "agy-3", "dependsOn": ["web"] }
  ]
}
`;
    const plan = parseTaskPlanJson(raw, members);
    assert.deepEqual(plan.tasks.map(({ id, assigneeKey, dependsOn }) => ({ id, assigneeKey, dependsOn })), [
      { id: 'web', assigneeKey: 'agy-2', dependsOn: [] },
      { id: 'review', assigneeKey: 'agy-3', dependsOn: ['web'] },
    ]);
  });

  it('parseReviewOutput correctly detects APPROVED', () => {
    const text = `STATUS: APPROVED\nAll tests passed and code conforms to requirements.`;
    const res = parseReviewOutput(text);
    assert.equal(res.approved, true);
    assert.equal(res.issues.length, 0);
  });

  it('parseReviewOutput correctly detects REJECTED and extracts issues', () => {
    const text = `STATUS: REJECTED\nISSUES:\n- [src/auth.ts:L45]: Password hashing algorithm must use bcrypt with salt.\n- [src/auth.ts:L80]: Missing input validation on email.`;
    const res = parseReviewOutput(text);
    assert.equal(res.approved, false);
    assert.equal(res.issues.length, 2);
    assert.match(res.issues[0], /Password hashing/);
  });
});
