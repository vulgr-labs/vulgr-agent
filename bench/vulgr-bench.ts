/**
 * vulgr-bench: what a developer gains by running Claude Code / AGY inside
 * Vulgr instead of on their own. The model stays the same; only the tool
 * around it changes. Tasks come from SWE-bench Verified and are scored by the
 * official SWE-bench evaluation harness (on Modal), the same flow as mini-swe-agent.
 *
 *   node bench/vulgr-bench.ts prepare [--count 30] [--seed 42]
 *   node bench/vulgr-bench.ts run --name pilot [--arms claude,vulgr-claude,...] [--limit 3]
 *   node bench/vulgr-bench.ts report --name pilot [--eval claude=report.json ...]
 *
 * Runs on the user's own subscriptions: API key variables are cleared, runs
 * are sequential, and a run cut off by a usage limit is marked invalid so the
 * next `run` picks it up again.
 */
import { execFileSync } from 'node:child_process';
import { appendFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { AdapterFactory } from '../dist/src/adapters/factory.js';
import { MockCliAdapter } from '../dist/src/adapters/mock.js';
import { onAgentUsage } from '../dist/src/adapters/usageEvents.js';
import { TeamChatCoordinator, buildModelExtraArgs, isUsageLimitReply } from '../dist/src/engine/teamChat.js';
import type { ChatAgentId, TeamContextUsage } from '../src/engine/teamChat.ts';
import type { AgentUsage } from '../src/types/index.ts';

const BENCH_DIR = dirname(fileURLToPath(import.meta.url));
const CACHE_DIR = join(BENCH_DIR, '.cache');
const RESULTS_DIR = join(BENCH_DIR, 'results');
const TASKS_FILE = join(BENCH_DIR, 'tasks.json');
const DATASET = 'princeton-nlp/SWE-bench_Verified';
/** Same tasks, plus the prebuilt image and eval script swebench 5.x scores with. */
const EVAL_DATASET = 'SWE-bench/SWE-bench_Verified';

/** How much each token kind weighs against the quota, from API price ratios. */
const WEIGHTS = { input: 1, output: 5, cacheWrite: 1.25, cacheRead: 0.1 };

interface Task {
  instance_id: string;
  repo: string;
  base_commit: string;
  problem_statement: string;
}

interface AgentTokens {
  calls: number;
  input: number;
  output: number;
  cacheRead: number;
  cacheWrite: number;
  /** Calls whose CLI reported no usage, so Vulgr estimated it from text length. */
  estimatedCalls: number;
}

interface RunRecord {
  instance_id: string;
  arm: string;
  status: 'done' | 'limit' | 'timeout' | 'error';
  ms: number;
  tokens: Record<string, AgentTokens>;
  contextUsage?: TeamContextUsage[];
  weighted: number;
  patchLines: number;
  model: Record<string, string>;
  error?: string;
  at: string;
}

interface ArmContext {
  task: Task;
  prompt: string;
  cwd: string;
  signal: AbortSignal;
  models: Record<string, string | undefined>;
  effort?: string;
  dry: boolean;
  contextUsage: TeamContextUsage[];
}

// ---------- arms ----------

/** Plain CLI, as a developer runs it headless: one call, the prompt as is. */
function nativeArm(agent: ChatAgentId) {
  return async (ctx: ArmContext): Promise<string[]> => {
    const name = ctx.dry ? 'mock' : agent;
    const adapter = AdapterFactory.getAdapter(name, { extraArgs: buildModelExtraArgs(agent, ctx.models[agent], ctx.effort) });
    const res = await adapter.execute(ctx.prompt, {
      cwd: ctx.cwd,
      allowEdits: true,
      timeoutMs: 0,
      usageTag: 'bench',
      signal: ctx.signal,
      // Same tool access as the Vulgr arms, which approve every tool below.
      onToolApproval: async () => true,
    });
    return [res.stdout || res.stderr || ''];
  };
}

/** The Vulgr chat, driven exactly like the app drives it. */
function vulgrArm(mode: 'solo' | 'team', agents: ChatAgentId[]) {
  return async (ctx: ArmContext): Promise<string[]> => {
    const ids = (ctx.dry ? agents.map(() => 'mock') : agents) as ChatAgentId[];
    if (ctx.dry && mode === 'team') {
      AdapterFactory.registerAdapter('mock', () => {
        const mock = new MockCliAdapter();
        const execute = mock.execute.bind(mock);
        mock.execute = async (prompt, options) => {
          if (!prompt.includes('"architectureSummary"')) return execute(prompt, options);
          return { exitCode: 0, stdout: '{"tasks":[],"answer":"Dry run completed."}', stderr: '', executionTimeMs: 0, timedOut: false };
        };
        return mock;
      });
    }
    const replies: string[] = [];
    const coordinator = new TeamChatCoordinator();
    ctx.signal.addEventListener('abort', () => coordinator.stop(), { once: true });
    const teamModels = Object.fromEntries(agents.map((a) => [a, { model: ctx.models[a], effort: ctx.effort }]));
    await coordinator.run({
      id: `bench-${Date.now()}`,
      prompt: ctx.prompt,
      cwd: ctx.cwd,
      mode,
      soloAgent: ids[0],
      soloModel: ctx.models[agents[0]],
      soloEffort: ctx.effort,
      teamAgents: ids,
      teamModels,
      fast: false,
      history: [],
      lang: 'en',
      onToolApproval: async () => true,
      onEvent: (e) => {
        if (e.type === 'agent_done') replies.push(e.text);
        if ((e.type === 'agent_done' || e.type === 'agent_failed') && e.contextUsage) ctx.contextUsage.push(e.contextUsage);
        if (e.type === 'error') replies.push(e.message);
      },
    });
    return replies;
  };
}

const ARMS: Record<string, { agents: ChatAgentId[]; run: (ctx: ArmContext) => Promise<string[]> }> = {
  claude: { agents: ['claude'], run: nativeArm('claude') },
  'vulgr-claude': { agents: ['claude'], run: vulgrArm('solo', ['claude']) },
  agy: { agents: ['agy'], run: nativeArm('agy') },
  'vulgr-agy': { agents: ['agy'], run: vulgrArm('solo', ['agy']) },
  'vulgr-team': { agents: ['claude', 'agy', 'claude'], run: vulgrArm('team', ['claude', 'agy', 'claude']) },
};

// ---------- helpers ----------

function args(): { cmd: string; opts: Record<string, string[]> } {
  const [cmd = 'help', ...rest] = process.argv.slice(2);
  const opts: Record<string, string[]> = {};
  for (let i = 0; i < rest.length; i++) {
    const key = rest[i].replace(/^--/, '');
    const value = rest[i + 1] && !rest[i + 1].startsWith('--') ? rest[++i] : 'true';
    (opts[key] ??= []).push(value);
  }
  return { cmd, opts };
}

/** Deterministic shuffle, so the same seed always picks the same tasks and arm order. */
function shuffled<T>(items: T[], seed: number): T[] {
  let s = seed >>> 0;
  const rand = () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

function hashSeed(text: string): number {
  let h = 2166136261;
  for (const c of text) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  return h >>> 0;
}

const git = (cwd: string, ...a: string[]) => execFileSync('git', a, { cwd, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 });

function readJsonl<T>(file: string): T[] {
  if (!existsSync(file)) return [];
  return readFileSync(file, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l) as T);
}

function weighted(tokens: Record<string, AgentTokens>): number {
  return Object.values(tokens).reduce(
    (sum, t) =>
      sum + t.input * WEIGHTS.input + t.output * WEIGHTS.output + t.cacheWrite * WEIGHTS.cacheWrite + t.cacheRead * WEIGHTS.cacheRead,
    0
  );
}

function buildPrompt(task: Task): string {
  return [
    `You are working in a checkout of the ${task.repo} repository. Resolve the GitHub issue below by editing the source code in this directory.`,
    '',
    '<issue>',
    task.problem_statement.trim(),
    '</issue>',
    '',
    'Rules:',
    '- Change only non-test source files; do not add, edit or delete tests.',
    '- Keep the change minimal and focused on the issue.',
    '- Do not commit, push or create branches.',
  ].join('\n');
}

// ---------- prepare ----------

async function fetchDataset(): Promise<Task[]> {
  const file = join(CACHE_DIR, 'swebench_verified.json');
  if (existsSync(file)) return JSON.parse(readFileSync(file, 'utf8'));
  const rows: Task[] = [];
  for (let offset = 0; ; offset += 100) {
    const url = `https://datasets-server.huggingface.co/rows?dataset=${encodeURIComponent(DATASET)}&config=default&split=test&offset=${offset}&length=100`;
    const res = await fetch(url);
    if (!res.ok) throw new Error(`HuggingFace answered ${res.status} for ${url}`);
    const body = (await res.json()) as { rows: { row: Task }[]; num_rows_total: number };
    for (const { row } of body.rows) {
      rows.push({ instance_id: row.instance_id, repo: row.repo, base_commit: row.base_commit, problem_statement: row.problem_statement });
    }
    if (rows.length >= body.num_rows_total || body.rows.length === 0) break;
  }
  mkdirSync(CACHE_DIR, { recursive: true });
  writeFileSync(file, JSON.stringify(rows));
  return rows;
}

async function prepare(opts: Record<string, string[]>): Promise<void> {
  const count = Number(opts.count?.[0] ?? 30);
  const seed = Number(opts.seed?.[0] ?? 42);
  const all = await fetchDataset();
  const picked = shuffled(all, seed).slice(0, count);
  writeFileSync(TASKS_FILE, JSON.stringify({ dataset: DATASET, seed, count, tasks: picked }, null, 2) + '\n');
  console.log(`Picked ${picked.length} of ${all.length} SWE-bench Verified tasks (seed ${seed}) → ${TASKS_FILE}`);
  const repos = [...new Set(picked.map((t) => t.repo))];
  for (const repo of repos) repoCache(repo);
  console.log(`Repositories ready: ${repos.join(', ')}`);
}

/** One clone per repository; every run gets its own worktree from it. */
function repoCache(repo: string): string {
  const dir = join(CACHE_DIR, 'repos', repo.replace('/', '__'));
  if (!existsSync(dir)) {
    console.log(`Cloning ${repo}...`);
    mkdirSync(dirname(dir), { recursive: true });
    execFileSync('git', ['clone', '--filter=blob:none', '--no-checkout', `https://github.com/${repo}.git`, dir], { stdio: 'inherit' });
    // Keep files byte-identical to upstream so patches apply in the Linux evaluator.
    git(dir, 'config', 'core.autocrlf', 'false');
  }
  return dir;
}

// ---------- run ----------

async function run(opts: Record<string, string[]>): Promise<void> {
  const name = opts.name?.[0];
  if (!name) throw new Error('--name is required (e.g. --name pilot)');
  if (!existsSync(TASKS_FILE)) throw new Error('No tasks yet: run `prepare` first.');

  const dry = opts.dry?.[0] === 'true';
  const arms = (opts.arms?.[0] ?? Object.keys(ARMS).join(',')).split(',').map((a) => a.trim());
  for (const a of arms) if (!ARMS[a]) throw new Error(`Unknown arm "${a}". Arms: ${Object.keys(ARMS).join(', ')}`);
  const timeoutMin = Number(opts['timeout-min']?.[0] ?? 40);
  const models: Record<string, string | undefined> = { claude: opts['claude-model']?.[0], agy: opts['agy-model']?.[0] };
  const effort = opts.effort?.[0];
  const workRoot = resolve(opts['work-dir']?.[0] ?? join(tmpdir(), 'vulgr-bench'));
  const ids = opts.ids?.[0]?.split(',');

  // Subscriptions, not API keys: with a key set the CLIs bill the API instead.
  for (const key of ['ANTHROPIC_API_KEY', 'ANTHROPIC_AUTH_TOKEN', 'GEMINI_API_KEY', 'GOOGLE_API_KEY']) delete process.env[key];

  const { tasks: allTasks } = JSON.parse(readFileSync(TASKS_FILE, 'utf8')) as { tasks: Task[] };
  let tasks = ids ? allTasks.filter((t) => ids.includes(t.instance_id)) : allTasks;
  if (opts.limit) tasks = tasks.slice(0, Number(opts.limit[0]));

  const outDir = join(RESULTS_DIR, name);
  mkdirSync(outDir, { recursive: true });
  const recordsFile = join(outDir, 'runs.jsonl');
  const finished = new Set(
    readJsonl<RunRecord>(recordsFile)
      .filter((r) => r.status === 'done' || r.status === 'timeout')
      .map((r) => `${r.instance_id}|${r.arm}`)
  );
  writeFileSync(join(outDir, 'config.json'), JSON.stringify({ arms, models, effort, timeoutMin, dry, weights: WEIGHTS }, null, 2) + '\n');

  // Every agent call's usage; runs are sequential, so the cwd tells whose it is.
  const usageLog: { cwd: string; agent: string; usage: AgentUsage }[] = [];
  onAgentUsage((e) => usageLog.push({ cwd: resolve(e.cwd), agent: e.agent, usage: e.usage }));

  for (const task of tasks) {
    // Arm order changes per task, so a filling quota never favours one arm.
    for (const arm of shuffled(arms, hashSeed(task.instance_id))) {
      if (finished.has(`${task.instance_id}|${arm}`)) continue;
      console.log(`\n▶ ${task.instance_id} · ${arm}`);
      const record = await runOne(task, arm, { workRoot, timeoutMin, models, effort, dry, outDir, usageLog });
      appendFileSync(recordsFile, JSON.stringify(record) + '\n');
      console.log(`  ${record.status} · ${(record.ms / 60000).toFixed(1)} min · ${Math.round(record.weighted).toLocaleString()} weighted tokens · ${record.patchLines} patch lines`);
      if (record.status === 'limit') {
        console.log('\nA subscription usage limit was hit. Run the same command again after it resets; finished runs are skipped.');
        writePreds(outDir, recordsFile);
        return;
      }
    }
  }
  writePreds(outDir, recordsFile);
  console.log(
    `\nDone. Score each arm with the official harness on Modal, e.g.:\n  python -m swebench.harness.run_evaluation --modal true --dataset_name ${EVAL_DATASET} --predictions_path ${join(outDir, 'preds', '<arm>.json')} --run_id ${name}-<arm>`
  );
}

async function runOne(
  task: Task,
  arm: string,
  o: {
    workRoot: string;
    timeoutMin: number;
    models: Record<string, string | undefined>;
    effort?: string;
    dry: boolean;
    outDir: string;
    usageLog: { cwd: string; agent: string; usage: AgentUsage }[];
  }
): Promise<RunRecord> {
  const cache = repoCache(task.repo);
  // Outside this repo, so no CLAUDE.md or project memory from Vulgr leaks in.
  const cwd = join(o.workRoot, `${task.instance_id}__${arm}`);
  if (existsSync(cwd)) {
    try {
      git(cache, 'worktree', 'remove', '--force', cwd);
    } catch {
      rmSync(cwd, { recursive: true, force: true });
    }
  }
  git(cache, 'worktree', 'prune');
  git(cache, 'worktree', 'add', '--quiet', '--detach', cwd, task.base_commit);

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), o.timeoutMin * 60000);
  const started = Date.now();
  const usageFrom = o.usageLog.length;
  let status: RunRecord['status'] = 'done';
  let error: string | undefined;
  const contextUsage: TeamContextUsage[] = [];
  try {
    const replies = await ARMS[arm].run({
      task,
      prompt: buildPrompt(task),
      cwd,
      signal: controller.signal,
      models: o.models,
      effort: o.effort,
      dry: o.dry,
      contextUsage,
    });
    if (controller.signal.aborted) status = 'timeout';
    else if (replies.some(isUsageLimitReply)) status = 'limit';
  } catch (err) {
    status = controller.signal.aborted ? 'timeout' : 'error';
    error = err instanceof Error ? err.message : String(err);
  } finally {
    clearTimeout(timer);
  }
  const ms = Date.now() - started;

  const tokens: Record<string, AgentTokens> = {};
  for (const e of o.usageLog.slice(usageFrom)) {
    if (e.cwd !== resolve(cwd) && !e.cwd.startsWith(join(resolve(cwd), '.vulgr-worktrees') + sep)) continue;
    const t = (tokens[e.agent] ??= { calls: 0, input: 0, output: 0, cacheRead: 0, cacheWrite: 0, estimatedCalls: 0 });
    t.calls++;
    const u = e.usage;
    // Claude and AGY report their own counts; a totalTokens means a guess from text length.
    if (u.totalTokens !== undefined) t.estimatedCalls++;
    if (!u.inputTokens && !u.outputTokens && u.totalTokens) {
      t.input += u.totalTokens;
    } else {
      t.input += u.inputTokens;
      t.output += u.outputTokens;
      t.cacheRead += u.cacheReadTokens ?? 0;
      t.cacheWrite += u.cacheWriteTokens ?? 0;
    }
  }

  git(cwd, 'add', '-A');
  const patch = git(cwd, 'diff', '--cached', task.base_commit);
  mkdirSync(join(o.outDir, 'patches'), { recursive: true });
  writeFileSync(join(o.outDir, 'patches', `${task.instance_id}__${arm}.diff`), patch);
  git(cache, 'worktree', 'remove', '--force', cwd);

  return {
    instance_id: task.instance_id,
    arm,
    status,
    ms,
    tokens,
    contextUsage: contextUsage.length ? contextUsage : undefined,
    weighted: weighted(tokens),
    patchLines: patch ? patch.split('\n').length : 0,
    model: Object.fromEntries(ARMS[arm].agents.map((a) => [a, o.models[a] ?? 'default'])),
    error,
    at: new Date().toISOString(),
  };
}

/** One mini-swe-agent style preds.json per arm, ready for the SWE-bench harness. */
function writePreds(outDir: string, recordsFile: string): void {
  const latest = new Map<string, RunRecord>();
  for (const r of readJsonl<RunRecord>(recordsFile)) latest.set(`${r.instance_id}|${r.arm}`, r);
  const byArm: Record<string, Record<string, { instance_id: string; model_name_or_path: string; model_patch: string }>> = {};
  for (const r of latest.values()) {
    if (r.status !== 'done' && r.status !== 'timeout') continue;
    const patchFile = join(outDir, 'patches', `${r.instance_id}__${r.arm}.diff`);
    (byArm[r.arm] ??= {})[r.instance_id] = {
      instance_id: r.instance_id,
      model_name_or_path: `vulgr-bench/${r.arm}`,
      model_patch: existsSync(patchFile) ? readFileSync(patchFile, 'utf8') : '',
    };
  }
  mkdirSync(join(outDir, 'preds'), { recursive: true });
  for (const [arm, preds] of Object.entries(byArm)) writeFileSync(join(outDir, 'preds', `${arm}.json`), JSON.stringify(preds, null, 2));
}

// ---------- report ----------

function report(opts: Record<string, string[]>): void {
  const name = opts.name?.[0];
  if (!name) throw new Error('--name is required');
  const outDir = join(RESULTS_DIR, name);
  const latest = new Map<string, RunRecord>();
  for (const r of readJsonl<RunRecord>(join(outDir, 'runs.jsonl'))) latest.set(`${r.instance_id}|${r.arm}`, r);

  // Harness reports: --eval <arm>=<file>; anything with a resolved_ids list works.
  const resolvedBy: Record<string, Set<string>> = {};
  for (const pair of opts.eval ?? []) {
    const [arm, file] = pair.split('=');
    const body = JSON.parse(readFileSync(file, 'utf8'));
    resolvedBy[arm] = new Set<string>(body.resolved_ids ?? body.resolved ?? []);
  }

  const rows: string[] = [];
  const fmt = (n: number) => Math.round(n).toLocaleString('en-US');
  for (const arm of Object.keys(ARMS)) {
    const runs = [...latest.values()].filter((r) => r.arm === arm && (r.status === 'done' || r.status === 'timeout'));
    if (runs.length === 0) continue;
    const resolved = resolvedBy[arm] ? runs.filter((r) => resolvedBy[arm].has(r.instance_id)).length : undefined;
    const totalWeighted = runs.reduce((s, r) => s + r.weighted, 0);
    const agents: Record<string, number> = {};
    for (const r of runs) for (const [a, t] of Object.entries(r.tokens)) agents[a] = (agents[a] ?? 0) + weighted({ [a]: t });
    rows.push(
      [
        arm,
        runs.length,
        resolved === undefined ? '–' : `${resolved} (${((resolved / runs.length) * 100).toFixed(0)}%)`,
        (runs.reduce((s, r) => s + r.ms, 0) / runs.length / 60000).toFixed(1),
        fmt(totalWeighted / runs.length),
        resolved ? fmt(totalWeighted / resolved) : '–',
        Object.entries(agents).map(([a, w]) => `${a} ${fmt(w)}`).join(' · '),
      ].join(' | ')
    );
  }
  const invalid = [...latest.values()].filter((r) => r.status === 'limit' || r.status === 'error').length;
  const estimated = [...latest.values()].reduce((s, r) => s + Object.values(r.tokens).reduce((n, t) => n + t.estimatedCalls, 0), 0);
  const table = [
    `# vulgr-bench · ${name}`,
    '',
    'Arm | Runs | Resolved | Avg min | Weighted tokens / run | Weighted tokens / resolved | By agent (total)',
    '--- | --- | --- | --- | --- | --- | ---',
    ...rows,
    '',
    `Weights: input ${WEIGHTS.input} · output ${WEIGHTS.output} · cache write ${WEIGHTS.cacheWrite} · cache read ${WEIGHTS.cacheRead}.` +
      (invalid ? ` ${invalid} run(s) hit a usage limit or failed and are left out.` : '') +
      (estimated ? ` ${estimated} agent call(s) reported no usage; their tokens are estimated from text length.` : ''),
    'Compare an arm only with its own agent (claude ↔ vulgr-claude, agy ↔ vulgr-agy): token counts of different CLIs are not comparable.',
  ].join('\n');
  writeFileSync(join(outDir, 'report.md'), table + '\n');
  console.log(table);
}

// ---------- main ----------

const { cmd, opts } = args();
const commands: Record<string, (o: Record<string, string[]>) => unknown> = { prepare, run, report };
if (!commands[cmd]) {
  console.log(readFileSync(fileURLToPath(import.meta.url), 'utf8').split('*/')[0]);
} else {
  Promise.resolve(commands[cmd](opts))
    .then(() => process.exit(0))
    .catch((err) => {
      console.error(err instanceof Error ? err.message : err);
      process.exit(1);
    });
}
