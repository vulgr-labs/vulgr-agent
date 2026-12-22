import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { ReviewLoopThread } from '../engine/threads/ReviewLoopThread.js';
import type { TeamMember } from '../engine/teamChat.js';
import type { SubagentTask, ThreadRunContext } from '../engine/threads/types.js';

describe('ReviewLoopThread', () => {
  const worker: TeamMember = {
    key: 'agy-1',
    agent: 'agy',
    name: 'AGY-1',
    role: 'Backend Dev',
    roleCategory: 'worker',
  };
  const reviewer: TeamMember = {
    key: 'agy-2',
    agent: 'agy',
    name: 'AGY-2',
    role: 'Reviewer / QA',
    roleCategory: 'reviewer',
  };
  const task: SubagentTask = {
    id: 't1',
    title: 'Add endpoint',
    description: 'Add /ping endpoint',
    role: 'Backend Dev',
    assigneeKey: 'agy-1',
    targetFiles: ['ping.ts'],
    dependsOn: [],
    status: 'pending',
  };

  it('completes with approved status when reviewer approves', async () => {
    const thread = new ReviewLoopThread({
      task,
      worker,
      reviewer,
      modelFor: () => ({ model: 'gemini-3.8-flash-high' }),
      maxRounds: 3,
    });

    const events: any[] = [];
    const context: ThreadRunContext = {
      cwd: process.cwd(),
      isTr: true,
      signal: new AbortController().signal,
      onEvent: (e) => events.push(e),
    };

    thread.setReviewExecutorForTest(async () => ({
      approved: true,
      issues: [],
      summary: 'All good',
    }));

    const result = await thread.run(context);
    assert.equal(result.approved, true);
    assert.equal(result.rounds, 1);
  });

  it('stops when maxRounds limit is exceeded if reviewer keeps rejecting', async () => {
    const thread = new ReviewLoopThread({
      task,
      worker,
      reviewer,
      modelFor: () => ({ model: 'gemini-3.8-flash-high' }),
      maxRounds: 2,
    });

    const events: any[] = [];
    const context: ThreadRunContext = {
      cwd: process.cwd(),
      isTr: true,
      signal: new AbortController().signal,
      onEvent: (e) => events.push(e),
    };

    thread.setReviewExecutorForTest(async () => ({
      approved: false,
      issues: ['[ping.ts:L10]: Syntax error'],
      summary: 'Syntax error found',
    }));
    thread.setFixExecutorForTest(async () => {});

    const result = await thread.run(context);
    assert.equal(result.approved, false);
    assert.equal(result.rounds, 2);
  });
});
