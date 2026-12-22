import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { ThreadPipelineManager } from '../engine/threads/ThreadPipelineManager.js';
import { buildTeamMembers, type ChatAgentId } from '../engine/teamChat.js';
import type { SubagentTask } from '../engine/threads/types.js';

describe('ThreadPipelineManager with Role-Based Concurrency & Review Loop', () => {
  it('executes tasks in dependency order and produces pipeline result', async () => {
    const agents: ChatAgentId[] = ['agy', 'agy', 'agy'];
    const members = buildTeamMembers(agents, {
      'agy-1': 'Project Lead',
      'agy-2': 'Backend Dev',
      'agy-3': 'Reviewer / QA',
    });

    const pipeline = new ThreadPipelineManager();

    // Hook test planning and execution hooks
    pipeline.setPlanningExecutorForTest(async () => ({
      architectureSummary: 'Build auth and test',
      tasks: [
        {
          id: 'task-1',
          title: 'Implement DB Schema',
          description: 'Create user schema in db.ts',
          role: 'Backend Dev',
          assigneeKey: 'agy-2',
          targetFiles: ['src/db.ts'],
          dependsOn: [],
          status: 'pending',
        },
        {
          id: 'task-2',
          title: 'Implement Route',
          description: 'Create login route in route.ts',
          role: 'Backend Dev',
          assigneeKey: 'agy-2',
          targetFiles: ['src/route.ts'],
          dependsOn: ['task-1'],
          status: 'pending',
        },
      ],
    }));

    pipeline.setWorkerExecutorForTest(async (task: SubagentTask) => {
      return { text: `Implemented ${task.title}`, touchedFiles: task.targetFiles };
    });

    pipeline.setReviewExecutorForTest(async () => ({
      approved: true,
      issues: [],
      summary: 'Task reviewed and verified cleanly',
    }));

    pipeline.setSynthesisExecutorForTest(async () => {
      return 'Proje başarıyla tamamlandı. Veritabanı ve rota dosyaları hazırlandı.';
    });

    const events: any[] = [];
    const result = await pipeline.runPipeline(
      {
        members,
        effectivePrompt: 'Kullanıcı giriş sistemini kur',
        memorySnippet: '',
        compactHistory: '',
        modelFor: () => ({ model: 'gemini-3.8-flash-high' }),
      },
      {
        cwd: process.cwd(),
        isTr: true,
        signal: new AbortController().signal,
        onEvent: (e) => events.push(e),
      }
    );

    assert.ok(result);
    assert.equal(result.tasks?.length, 2);
    assert.deepEqual(result.allTouchedFiles.sort(), ['src/db.ts', 'src/route.ts']);
    assert.match(result.finalSummary ?? '', /başarıyla tamamlandı/);
    assert.ok(events.some((e) => e.type === 'task_plan'));
  });
});
