import { parseReviewVerdict } from '../../utils/reviewVerdict.js';
import type { TeamMember } from '../teamChat.js';
import type { SubagentTask, TaskPlan, ReviewFeedback, TeamTaskResult, TeamTestResult } from './types.js';

export const ZERO_CHAT_DIRECTIVE = `[CRITICAL DIRECTIVE: ZERO CHATTER MACHINE-TO-MACHINE PROTOCOL]
- YOU ARE COMMUNICATING DIRECTLY WITH ANOTHER AUTOMATED AGENT.
- FORBIDDEN: Greetings ("Hi", "Hello", "Sure"), conversational filler, polite remarks, congratulations, or tutorial explanations.
- REQUIRED: Pure technical statements, exact file edits, and structured outputs only.`;

export function buildLeadPlanningPrompt(params: {
  request: string;
  members: TeamMember[];
  rules?: string;
  history?: string;
  attachments?: string[];
  isTr: boolean;
}): string {
  const lead = params.members.find((m) => m.roleCategory === 'lead') || params.members[0];
  const workers = params.members.filter((m) => m.key !== lead.key);
  const workerList = workers.map((w) => `- ${w.name} (Key: "${w.key}", Role: "${w.role}")`).join('\n');
  const attachmentList = params.attachments?.map((name, index) => `${index + 1}. ${name}`).join('\n');
  const twins = params.members.filter((m) => m.agent === lead.agent && m.key !== lead.key);
  const twinNote =
    twins.length > 0
      ? params.isTr
        ? `${twins.map((t) => t.name).join(', ')} seninle aynı ajan ama ayrı bir ekip üyesi.`
        : `${twins.map((t) => t.name).join(', ')} is the same agent as you but a separate team member.`
      : '';

  if (params.isTr) {
    return `${ZERO_CHAT_DIRECTIVE}

Sen ${lead.name}'sin (${lead.role}).
${twinNote}
Kullanıcının isteğini analiz et ve ekip için görevleri ayrıştır.

Kullanıcı İsteği: "${params.request}"
${params.rules ? `Çalışma Alanı Kuralları:\n${params.rules}\n` : ''}
${params.history ? `Önceki Sohbet ve Proje Bağlamı:\n${params.history}\n` : ''}
Ekip Üyeleri:
${workerList}
${attachmentList ? `Ekler (sadece gerekli görevlere numaralarını ver):\n${attachmentList}` : ''}

Görev Dağılımı ve Uzmanlık Kuralları:
1. Görevleri ekip üyelerinin rollerine ve uzmanlıklarına göre ata:
   - Frontend / UI / Ekran görevlerini MUTLAKA Frontend uzmanına (Frontend Dev / UI) ata.
   - Backend / API / Veritabanı görevlerini MUTLAKA Backend uzmanına (Backend Dev) ata.
   - Proje Lideri veya Backend Dev, ekipte Frontend uzmanı varken frontend kodlamasını üstlenmemelidir.
2. Eğer önceki konuşmalarda bazı adımlar (örneğin backend) zaten tamamlandıysa, yalnızca henüz tamamlanmamış veya yeni talep edilen görevleri (örneğin frontend) planla.
3. Üretim kodunu geliştiriciye (kind: "code"), salt okumayı ilgili üyeye (kind: "read"), yalnız test değişikliklerini Reviewer'a (kind: "test") ata. Reviewer her kod görevini doğrular. Roller yetersizse tasks: [] ve blockedReason döndür.
4. İstek bu turda doğrudan cevaplanabiliyorsa tasks: [] ve answer döndür. Önceki ekip konuşmasından yalnızca gerekli kararları görev gereksinimlerine taşı.

SADECE aşağıdaki şemaya uygun bir JSON bloğu üret:
\`\`\`json
{
  "architectureSummary": "kısa teknik yaklaşım özeti",
  "tasks": [
    {
      "id": "task-1",
      "title": "kısa görev başlığı",
      "description": "yapılacak teknik değişiklikler",
      "role": "atanan rol",
      "assigneeKey": "yukarıdaki listeden seçilen ekip üyesinin key'i",
      "kind": "code",
      "specialty": "general",
      "acceptanceCriteria": ["doğrulanabilir davranış"],
      "attachments": [],
      "targetFiles": ["hedef/dosya.ts"],
      "dependsOn": []
    }
  ]
}
\`\`\`
specialty değeri frontend, backend veya general olmalı. Bağımsız görevlerin dependsOn alanını boş bırak. Ek numaraları 1'den başlar.`;
  }

  return `${ZERO_CHAT_DIRECTIVE}

You are ${lead.name} (${lead.role}).
${twinNote}
Analyze the user request and decompose it into discrete tasks for the team.

User Request: "${params.request}"
${params.rules ? `Workspace Rules:\n${params.rules}\n` : ''}
${params.history ? `Recent Conversation / Project Context:\n${params.history}\n` : ''}
Available Team Workers:
${workerList}
${attachmentList ? `Attachments (give IDs only to tasks that need them):\n${attachmentList}` : ''}

Role Assignment and Specialization Directives:
1. Assign tasks strictly according to team member roles and expertise:
   - Frontend and UI tasks MUST be assigned to Frontend specialists (Frontend Dev / UI).
   - Backend, API, and Database tasks MUST be assigned to Backend specialists (Backend Dev).
   - The Project Lead or Backend Dev must not write frontend UI code when a Frontend specialist is in the team.
2. If previous context shows tasks were already completed (e.g. backend is done), plan ONLY the remaining or newly requested tasks (e.g. frontend).
3. Assign production changes to a developer (kind: "code"), read-only work to the relevant seat (kind: "read"), and test-only changes to the reviewer (kind: "test"). A reviewer verifies every code task. If a required role is missing, return tasks: [] and blockedReason.
4. If you can answer directly in this turn, return tasks: [] and answer. Carry only applicable decisions from the conversation into each task.

Output ONLY a JSON block with the following schema:
\`\`\`json
{
  "architectureSummary": "concise technical approach summary",
  "tasks": [
    {
      "id": "task-1",
      "title": "short task title",
      "description": "exact technical implementation requirements",
      "role": "assigned worker role",
      "assigneeKey": "key of chosen team worker from list above",
      "kind": "code",
      "specialty": "general",
      "acceptanceCriteria": ["observable behavior"],
      "attachments": [],
      "targetFiles": ["path/to/file1.ts"],
      "dependsOn": []
    }
  ]
}
\`\`\`
Use specialty "frontend", "backend", or "general". Assign independent tasks with empty dependsOn: [] and use one-based attachment IDs.`;
}

export function parseTaskPlanJson(raw: string, members: TeamMember[]): TaskPlan {
  const fencedBlocks = Array.from(raw.matchAll(/```(?:json)?\s*([\s\S]*?)\s*```/gi), (match) => match[1]);
  // The CLI can prepend progress messages to an unfenced JSON plan.
  const embeddedPlan = raw.match(/^[ \t]*\{[\s\S]*\}/m)?.[0];
  const candidates = [...fencedBlocks, raw, ...(embeddedPlan ? [embeddedPlan] : [])];
  const validKeys = new Set(members.map((m) => m.key));
  for (const candidate of candidates) {
    try {
      const parsed = JSON.parse(candidate.trim());
      if (parsed && Array.isArray(parsed.tasks)) {
        if (!parsed.tasks.length) {
          const answer = typeof parsed.answer === 'string' ? parsed.answer.trim() : '';
          const blockedReason = typeof parsed.blockedReason === 'string' ? parsed.blockedReason.trim() : '';
          if (answer || blockedReason) return { architectureSummary: '', tasks: [], answer, blockedReason };
          continue;
        }
        const tasks: SubagentTask[] = parsed.tasks.map((t: any, idx: number) => ({
          id: String(t.id || `task-${idx + 1}`),
          title: String(t.title || `Task ${idx + 1}`),
          description: String(t.description || ''),
          role: String(t.role || 'Developer'),
          assigneeKey: validKeys.has(t.assigneeKey) ? t.assigneeKey : '',
          targetFiles: Array.isArray(t.targetFiles) ? t.targetFiles.map(String) : [],
          dependsOn: Array.isArray(t.dependsOn) ? t.dependsOn.map(String) : [],
          kind: t.kind === 'read' || t.kind === 'test' ? t.kind : 'code',
          specialty: t.specialty === 'frontend' || t.specialty === 'backend' ? t.specialty : 'general',
          acceptanceCriteria: Array.isArray(t.acceptanceCriteria)
            ? t.acceptanceCriteria.filter((item: unknown): item is string => typeof item === 'string').slice(0, 8).map((item: string) => item.slice(0, 300))
            : [],
          attachments: Array.isArray(t.attachments)
            ? [...new Set<number>(t.attachments.filter((id: unknown) => typeof id === 'number' && Number.isInteger(id) && id > 0 && id <= 4))]
            : [],
          status: 'pending',
        }));
        return {
          architectureSummary: String(parsed.architectureSummary || ''),
          tasks,
        };
      }
    } catch {
      // Keep looking if this candidate is not a valid plan.
    }
  }

  throw new Error('Project Lead did not return a valid task plan.');
}

function taskRequirements(task: SubagentTask): string {
  return [
    task.description,
    task.acceptanceCriteria?.length ? `Acceptance criteria:\n- ${task.acceptanceCriteria.join('\n- ')}` : '',
    task.targetFiles.length ? `Target files: ${task.targetFiles.join(', ')}` : '',
  ].filter(Boolean).join('\n');
}

const developerScope = 'Edit production code only. Leave tests, fixtures, snapshots, and test configuration to the reviewer.';

export function buildWorkerTaskPrompt(params: {
  task: SubagentTask;
  worker: TeamMember;
  rules?: string;
  dependencies?: string[];
  isTr: boolean;
}): string {
  return `${ZERO_CHAT_DIRECTIVE}

You are ${params.worker.name} (${params.worker.role}).
Task Objective: ${params.task.title}
Requirements: ${taskRequirements(params.task)}
${params.rules ? `Workspace Rules:\n${params.rules}\n` : ''}
${params.dependencies?.length ? `Relevant dependency results:\n${params.dependencies.join('\n')}` : ''}

${params.task.kind === 'read' ? 'Inspect the relevant files without editing. Report the findings and file references.' : developerScope}
Return a short handoff with the outcome, decisions that affect dependent tasks, and any open items.`;
}

export function buildReviewerPrompt(params: {
  task: SubagentTask;
  reviewer: TeamMember;
  worker: TeamMember;
  diff: string;
  testOutput?: string;
  round?: number;
  maxRounds?: number;
  previousIssues?: string[];
  dependencyResults?: string[];
  isTr: boolean;
}): string {
  const isVerificationRound = (params.round ?? 1) > 1 && params.previousIssues && params.previousIssues.length > 0;

  if (isVerificationRound) {
    const issueList = params.previousIssues!.map((iss) => `- ${iss}`).join('\n');
    return `${ZERO_CHAT_DIRECTIVE}

You are ${params.reviewer.name} (${params.reviewer.role}).
This is VERIFICATION ROUND ${params.round} of ${params.maxRounds ?? 2} for task: "${params.task.title}".
In the previous round, you requested the following surgical fixes from ${params.worker.name}:
${issueList}

Changes since the previous review:
${params.diff || '(No file changes detected)'}

${params.testOutput ? `Verification Test Output:\n${params.testOutput.slice(0, 1500)}\n` : ''}

VERIFICATION DIRECTIVES:
You own the tests. You may correct test files, fixtures, and snapshots. Leave production code to the developer.
1. Verify ONLY whether the previous issues listed above were addressed.
2. If the previous issues were resolved and no syntax errors or breaking regressions were introduced, you MUST output:
VERDICT: APPROVED
3. STRICTLY FORBIDDEN: Raising new minor issues, stylistic preferences, or micro-optimizations that were not in the previous round.
4. If and only if a previous critical flaw was ignored or a new fatal error/crash was introduced:
ISSUES:
- [file:line]: exact description of the remaining critical flaw
VERDICT: REJECTED`;
  }

  return `${ZERO_CHAT_DIRECTIVE}

You are ${params.reviewer.name} (${params.reviewer.role}).
${params.task.kind === 'test'
  ? `Implement and verify the requested tests for "${params.task.title}".`
  : `Review the changes applied by ${params.worker.name} for "${params.task.title}".`}

Task Requirements:
${taskRequirements(params.task)}
${params.dependencyResults?.length ? `Dependency results:\n${params.dependencyResults.join('\n')}\n` : ''}

Git Diff:
${params.diff || '(No file changes detected)'}

${params.testOutput ? `Verification Test Output:\n${params.testOutput.slice(0, 1500)}\n` : ''}

Own verification: add or update focused tests for uncovered acceptance criteria. Reuse sufficient existing tests. Edit only tests, fixtures, snapshots, and test configuration. Report production issues back to the developer.

REVIEW DIRECTIVES & THRESHOLD:
- Reject ONLY for genuine critical showstoppers:
  1. Syntax errors, build crashes, or unhandled runtime exceptions.
  2. Severe security vulnerabilities (e.g. unauthenticated routes, IDOR, SQL injection, secrets leakage).
  3. Missing core functional requirements explicitly defined in the task description.
- DO NOT reject for:
  - Minor stylistic preferences, code formatting, or naming conventions.
  - Non-blocking micro-optimizations or theoretical edge cases that do not cause crashes.
  - Premature refactorings or suggestions outside the scope of this specific task.

Format your review EXACTLY as:
VERDICT: APPROVED
or
ISSUES:
- [file:line]: exact description of critical flaw and required fix
VERDICT: REJECTED`;
}

export function parseReviewOutput(raw: string): ReviewFeedback {
  const isApproved = parseReviewVerdict(raw) === 'approved';
  const issues: string[] = [];

  if (!isApproved) {
    const lines = raw.split(/\r?\n/);
    let collecting = false;
    for (const line of lines) {
      if (/ISSUES:/i.test(line)) {
        collecting = true;
        continue;
      }
      if (/^\s*(?:STATUS|VERDICT):/i.test(line)) collecting = false;
      if (collecting && line.trim().startsWith('-')) {
        issues.push(line.trim().slice(1).trim().slice(0, 300));
      }
    }
  }

  return {
    approved: isApproved,
    issues: issues.slice(0, 8).filter(Boolean),
    summary: raw.trim().slice(0, 300),
  };
}

export function buildWorkerFixPrompt(params: {
  task: SubagentTask;
  worker: TeamMember;
  issues: string[];
  rules?: string;
  isTr: boolean;
}): string {
  return `${ZERO_CHAT_DIRECTIVE}

You are ${params.worker.name} (${params.worker.role}). Fix the production implementation for "${params.task.title}".
Requirements: ${taskRequirements(params.task)}
${params.rules ? `Workspace rules: ${params.rules}\n` : ''}
The Reviewer reported:
${params.issues.map((iss) => `- ${iss}`).join('\n')}

${developerScope}
Apply the minimal correction and return a short handoff.`;
}

export function formatTeamTest(result: TeamTestResult): string {
  return [result.command, result.status, result.detail].filter(Boolean).join(' · ');
}

export function buildLeadSynthesisPrompt(params: {
  effectivePrompt: string;
  leadMember: TeamMember;
  tasks: SubagentTask[];
  allTouchedFiles: string[];
  results?: ReadonlyMap<string, TeamTaskResult>;
  verification?: TeamTestResult;
  isTr: boolean;
}): string {
  const taskLines = params.tasks
    .map((t) => {
      const result = params.results?.get(t.id);
      return [
        `- [${t.status}] ${t.title} (${t.role})`,
        result?.summary,
        result?.review ? `Review: ${result.review}` : '',
        result?.tests ? `Tests: ${formatTeamTest(result.tests)}` : '',
        result?.files.length ? `Files: ${result.files.slice(0, 20).join(', ')}` : '',
      ].filter(Boolean).join('\n  ');
    })
    .join('\n');
  const verification = params.verification ? formatTeamTest(params.verification) : '';

  if (params.isTr) {
    return `Sen bu projenin liderisin ve bu ekip çalışmasını başlatan lidersin (${params.leadMember.name} - ${params.leadMember.role}).
Kullanıcının isteği:
"${params.effectivePrompt}"

Ekibin tamamladığı görevler:
${taskLines}
${verification ? `\nBirleştirilmiş değişikliklerin doğrulaması: ${verification}` : ''}
${params.allTouchedFiles.length > 0 ? `\nDeğiştirilen/üzerinde çalışılan dosyalar: ${params.allTouchedFiles.join(', ')}` : ''}

Şimdi ekibin vardığı sonuçları ve yapılan işleri doğrudan kullanıcıya hitap ederek açıkla.
Temiz, net, iyi yapılandırılmış, profesyonel bir Türkçe sonuç özeti yaz.
M2M protokol etiketleri (NEXT/DONE vb.) KULLANMA.`;
  }

  return `You lead this team and project (${params.leadMember.name} - ${params.leadMember.role}).
User's request:
"${params.effectivePrompt}"

Tasks completed by the team:
${taskLines}
${verification ? `\nIntegrated verification: ${verification}` : ''}
${params.allTouchedFiles.length > 0 ? `\nFiles touched: ${params.allTouchedFiles.join(', ')}` : ''}

Now synthesize the conclusions and provide the final complete answer directly to the user.
Address the user directly with a clean, well-structured, professional final answer.
Do NOT use internal protocol tags like NEXT or DONE.`;
}
