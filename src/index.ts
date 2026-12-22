#!/usr/bin/env node

import { stopManagedCliProcesses } from './utils/processTree.js';
import { Command } from 'commander';
import pc from 'picocolors';
import { OrchestrationEngine } from './engine/orchestrator.js';
import { AgentMesh } from './engine/agentMesh.js';
import { Orchestra } from './engine/orchestra.js';
import { runDoctorCheck } from './cli/doctor.js';
import { ContextBus } from './bus/contextBus.js';
import { logger } from './utils/logger.js';
import { resolve } from 'node:path';
import { auditProject, removeDeadPackagesFromManifest } from './engine/optimizer/engine.js';

const program = new Command();

program
  .name('orchestrate')
  .description('Multi-CLI Orchestrator & Autonomous Agent Mesh')
  .version('1.0.0');

// Subcommand: mesh (Autonomous A2A Communication)
program
  .command('mesh')
  .description('Run autonomous inter-CLI agent mesh (CLIs talk to each other without manual intervention)')
  .argument('<goal>', 'High-level engineering goal')
  .option('-b, --builder <cli>', 'Builder CLI (claude, agy, codex, opencode, cursor, gemini, mock)', 'claude')
  .option('-v, --verifier <cli>', 'Verifier CLI (same choices)', 'agy')
  .option('-a, --auditor <cli>', 'Auditor CLI (same choices)', 'claude')
  .option('--verify-cmd <cmd>', 'Command that must pass (e.g. "npm test"). Omit it and the verifier writes tests from the goal first')
  .option('--max-rounds <number>', 'Maximum autonomous repair rounds', '3')
  .action(async (goal: string, options) => {
    try {
      const mesh = new AgentMesh({
        builder: options.builder,
        verifier: options.verifier,
        auditor: options.auditor,
        verifyCmd: options.verifyCmd,
        maxRounds: parseInt(options.maxRounds, 10) || 3,
        cwd: process.cwd(),
        // Progress lines, so a long agent turn doesn't look like a hang.
        onStatus: (status) => {
          if (status.stage === 'done') logger.success(status.text);
          else if (status.stage !== 'failed') logger.info(status.text);
        },
      });
      const result = await mesh.runMesh(goal);
      if (result.auditNotes) {
        logger.divider();
        console.log(result.auditNotes);
      }
      if (!result.success || result.audit === 'rejected') {
        process.exit(1);
      }
    } catch (err: any) {
      logger.error('Autonomous mesh failed:', err.message || err);
      process.exit(1);
    }
  });

// Subcommand: orchestra (planner splits the goal, workers run the parts in parallel)
program
  .command('orchestra')
  .description('Split a big goal into tasks that several agents do at the same time, then combine and review them')
  .argument('<goal>', 'High-level engineering goal')
  .option('-p, --planner <cli>', 'Agent that plans the tasks and resolves conflicts', 'claude')
  .option('-w, --workers <clis>', 'Comma-separated agents that do the tasks', 'claude')
  .option('-r, --reviewer <cli>', 'Agent that reviews the combined change', 'claude')
  .option('--verify-cmd <cmd>', "Command that must pass (default: the project's test command)")
  .option('--parallel <n>', 'Agents working at the same time', '3')
  .option('--max-rounds <n>', 'Attempts per task while its tests fail', '2')
  .action(async (goal: string, options) => {
    const orchestra = new Orchestra({
      planner: options.planner,
      workers: String(options.workers).split(',').map((w: string) => w.trim()).filter(Boolean),
      reviewer: options.reviewer,
      verifyCmd: options.verifyCmd,
      maxParallel: parseInt(options.parallel, 10) || 3,
      maxRounds: parseInt(options.maxRounds, 10) || 2,
      cwd: process.cwd(),
      onEvent: (e) => {
        if (e.type === 'status' && e.phase !== 'done' && e.phase !== 'failed') logger.info(e.text);
        else if (e.type === 'plan') e.tasks.forEach((t) => logger.info(`  [${t.id}] ${t.title} → ${t.agent}${t.dependsOn.length ? ` (${t.dependsOn.join(', ')})` : ''}`));
        else if (e.type === 'task' && ['done', 'failed', 'skipped'].includes(e.state)) {
          const line = `[${e.id}] ${e.state}${e.note ? `: ${e.note}` : ''}`;
          if (e.state === 'done') logger.success(line);
          else logger.warn(line);
        } else if (e.type === 'log') logger.info(e.text);
      },
    });
    // Ctrl+C stops the agents and removes their copies instead of exiting at once.
    process.removeAllListeners('SIGINT');
    process.once('SIGINT', () => orchestra.stop());
    const result = await orchestra.run(goal);
    if (result.reviewNotes) {
      logger.divider();
      console.log(result.reviewNotes);
    }
    if (result.success) logger.success(`Done${result.applied ? '; changes applied to the working tree' : ''}.`);
    else logger.error(result.error || 'Stopped.');
    process.exit(result.success ? 0 : 1);
  });

// Subcommand: run
program
  .command('run')
  .description('Orchestrate official AI CLIs to write, self-correct, and cross-review code')
  .argument('<prompt>', 'User prompt / engineering task description')
  .option('-p, --primary <adapter>', 'Primary code-generation CLI (claude, gemini, mock)', 'claude')
  .option('-r, --reviewer <adapter>', 'Secondary adversarial reviewer CLI (gemini, claude, mock)', 'gemini')
  .option('-v, --verify', 'Run automatic compiler/test check with self-correction loop', false)
  .option('--verify-cmd <command>', 'Custom verification command (e.g. "npm test" or "npm run type-check")')
  .option('-d, --dual', 'Run adversarial review on git diff with secondary model before signoff', false)
  .option('--max-retries <number>', 'Maximum self-correction retry attempts (budget)', '2')
  .option('--timeout <ms>', 'Per-turn timeout in milliseconds (0 disables it)', '0')
  .action(async (prompt: string, options) => {
    try {
      const timeoutMs = Number(options.timeout);
      if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 0 || timeoutMs > 2_147_483_647) {
        throw new Error('--timeout must be an integer from 0 to 2147483647');
      }
      const engine = new OrchestrationEngine(process.cwd());
      const manifest = await engine.run(prompt, {
        primary: options.primary,
        reviewer: options.reviewer,
        verify: Boolean(options.verify),
        verifyCmd: options.verifyCmd,
        dual: Boolean(options.dual),
        maxRetries: parseInt(options.maxRetries, 10) || 2,
        timeoutMs,
        cwd: process.cwd(),
      });
      if (manifest.status === 'FAILED') process.exit(1);
    } catch (err: any) {
      logger.error('Orchestration aborted:', err.message || err);
      process.exit(1);
    }
  });

// Subcommand: doctor
program
  .command('doctor')
  .description('Run system health checks (Node, Git, Claude CLI, Gemini CLI)')
  .action(async () => {
    try {
      const ok = await runDoctorCheck(process.cwd());
      process.exit(ok ? 0 : 1);
    } catch (err: any) {
      logger.error('Diagnostics failed:', err);
      process.exit(1);
    }
  });

// Subcommand: clean
program
  .command('clean')
  .description('Remove all historical run artifacts and logs from .ai-bridge/runs/')
  .action(() => {
    const bus = new ContextBus(process.cwd());
    const count = bus.cleanRuns();
    logger.success(`Cleaned ${count} previous orchestration run artifact(s).`);
  });

// Subcommand: optimize (Audit & clean project dependencies)
program
  .command('optimize')
  .description('Audit project dependencies for Dead, Ghost, and Drop-in C/Rust replacements')
  .argument('[dir]', 'Project directory (defaults to current directory)', '.')
  .option('--remove-dead', 'Automatically remove dead/unused dependencies from manifest', false)
  .option('--json', 'Output report in JSON format', false)
  .action((dir: string, options) => {
    try {
      const targetDir = resolve(dir || process.cwd());
      const report = auditProject(targetDir);

      if (options.removeDead && report.deadDependencies.length > 0) {
        const byManifest = new Map<string, string[]>();
        for (const d of report.deadDependencies) {
          const list = byManifest.get(d.manifestFile) || [];
          list.push(d.package);
          byManifest.set(d.manifestFile, list);
        }
        for (const [manifest, pkgs] of byManifest.entries()) {
          removeDeadPackagesFromManifest(manifest, pkgs);
        }
      }

      if (options.json) {
        console.log(JSON.stringify(report, null, 2));
        return;
      }

      logger.info(`Audited: ${report.projectPath} (${report.ecosystem})`);
      logger.info(`Scanned ${report.scannedFilesCount} files.`);
      console.log(`\nDead Dependencies (${report.deadDependencies.length}):`);
      for (const d of report.deadDependencies) {
        console.log(`  - ${pc.red(d.package)} (${d.manifestFile})`);
      }
      console.log(`\nGhost Dependencies (${report.ghostDependencies.length}):`);
      for (const g of report.ghostDependencies) {
        console.log(`  - ${pc.yellow(g.package)} (${g.occurrences}x in ${g.files.length} files)`);
      }
      console.log(`\nOptimization Recommendations (${report.recommendations.length}):`);
      for (const r of report.recommendations) {
        console.log(`  - ${pc.bold(r.heavyPackage)} -> ${pc.green(r.recommendedAlternative)} [${r.riskTier}]`);
        console.log(`    ${r.reason}`);
      }
      if (options.removeDead) {
        logger.success(`Removed ${report.deadDependencies.length} unused packages from manifest.`);
      }
    } catch (err: any) {
      logger.error('Optimization audit failed:', err?.message || err);
      process.exit(1);
    }
  });

// Detached CLI process groups need explicit shutdown before the parent exits.
let shuttingDown = false;
function shutdown(signal: 'SIGINT' | 'SIGTERM', code: number): void {
  if (shuttingDown) return;
  shuttingDown = true;
  logger.warn(`Received ${signal}. Stopping child processes…`);
  void stopManagedCliProcesses().finally(() => process.exit(code));
}
process.on('SIGINT', () => shutdown('SIGINT', 130));
process.on('SIGTERM', () => shutdown('SIGTERM', 143));

program.parse(process.argv);
