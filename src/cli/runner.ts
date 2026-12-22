import { execFile } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { isAbsolute, join, resolve } from 'node:path';
import { promisify } from 'node:util';
import { AutomationScheduler } from '../../electron/automationScheduler.js';
import { SubchatRunner } from '../../electron/subchatRunner.js';
import { cleanAutomations, type Automation } from '../engine/automations.js';
import { BotInbox } from '../engine/botInbox.js';
import { ConfigManager, DEFAULT_SYNC_URL } from '../engine/configManager.js';
import { GitHubRepositoryClient, localGitHubRepository } from '../engine/githubRepository.js';
import { SUBCHAT_AGENTS, type SubchatModelSettings } from '../types/subchat.js';
import { deviceLogin, runnerClientId, RunnerSyncAuth } from './runnerAuth.js';

/**
 * `vulgr runner`: the app's automations and bot tasks without the window, for a server or any
 * SSH host, so agents keep working while your laptop sleeps.
 *
 *   ~/.vulgr/runner.json (or --config <file>):
 *   {
 *     "syncUrl": "https://sync.vulgr.tech",            // optional
 *     "agent": { "agent": "claude", "model": "sonnet" }, // optional; else the first agent installed
 *     "projects": { "bh_…": "/srv/repos/app" },           // bot hook id -> project folder here
 *     "automations": [ … ]                                 // same shape the app saves
 *   }
 *   VULGR_GITHUB_TOKEN  GitHub token for GitHub triggers (else `gh auth token`)
 *   `vulgr runner login` signs the runner in to the sync server (~/.vulgr/runner-auth.json); without it the
 *   runner sends the GitHub token above, which a server checking for Vulgr's own app refuses.
 *
 * Nobody is there to approve a tool an agent asks for, so every such request is declined.
 */

interface RunnerConfig {
  syncUrl?: string;
  agent?: SubchatModelSettings;
  projects?: Record<string, string>;
  automations?: Automation[];
}

const exec = promisify(execFile);

export function readRunnerConfig(file: string): Required<Pick<RunnerConfig, 'projects' | 'automations'>> & RunnerConfig {
  const raw = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) as RunnerConfig : {};
  const projects: Record<string, string> = {};
  for (const [hook, folder] of Object.entries(raw.projects ?? {})) {
    if (!/^bh_[a-f0-9]{32}$/.test(hook) || typeof folder !== 'string' || !isAbsolute(folder)) {
      throw new Error(`runner config: "${hook}" must be a bot hook id mapped to an absolute folder`);
    }
    projects[hook] = resolve(folder);
  }
  const automations = cleanAutomations(raw.automations);
  if ((raw.automations?.length ?? 0) !== automations.length) {
    throw new Error('runner config: an automation is invalid (id "auto-<uuid>", a name, an absolute cwd, a trigger, and a prompt for scheduled ones)');
  }
  if (automations.some((a) => !isAbsolute(a.cwd))) throw new Error('runner config: automation cwd must be absolute');
  if (raw.agent && !Object.hasOwn(SUBCHAT_AGENTS, raw.agent.agent)) throw new Error('runner config: unknown agent ' + raw.agent.agent);
  return { ...raw, projects, automations };
}

async function githubToken(): Promise<string | null> {
  const fromEnv = process.env.VULGR_GITHUB_TOKEN?.trim();
  if (fromEnv) return fromEnv;
  const result = await exec('gh', ['auth', 'token', '--hostname', 'github.com'], { encoding: 'utf8', timeout: 5_000 }).catch(() => null);
  return result?.stdout.trim() || null;
}

const log = (...parts: unknown[]) => console.log(new Date().toISOString(), ...parts);

export async function runRunner(args: string[]): Promise<void> {
  const flag = args.indexOf('--config');
  const dir = join(homedir(), '.vulgr');
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const syncAuth = new RunnerSyncAuth(join(dir, 'runner-auth.json'), runnerClientId());
  if (args[0] === 'login') {
    syncAuth.save(await deviceLogin(runnerClientId(), (code, url) => console.log(`Open ${url} and enter ${code}`)));
    console.log('Signed in. `vulgr runner` now uses this sign-in for the sync server.');
    return;
  }
  const file = flag >= 0 && args[flag + 1] ? resolve(args[flag + 1]) : join(dir, 'runner.json');
  const config = readRunnerConfig(file);
  let token = await githubToken();
  if (!token) throw new Error('Set VULGR_GITHUB_TOKEN or sign in with `gh auth login`.');
  if (!syncAuth.signedIn && Object.keys(config.projects).length) {
    log('bot tasks: not signed in with `vulgr runner login`; sending the GitHub token, which a server that checks for Vulgr\'s app refuses');
  }

  const settings = new ConfigManager(dir, 'runner-settings.json');
  settings.updateConfig({ subchatDefault: config.agent ?? null });
  const github = () => new GitHubRepositoryClient(async () => token);
  const approvals = {
    request: async (_chat: string, req: { tool?: string }) => { log('declined a tool request (no one to approve):', req.tool ?? '?'); return false; },
    cancelChat: () => {},
  };
  let scheduler: AutomationScheduler | undefined;
  const subchats = new SubchatRunner(settings, approvals as never, github, (event) => {
    if (event.type === 'workspace') scheduler?.workspace(event.id, event.path);
  });
  scheduler = new AutomationScheduler({
    automations: () => config.automations,
    run: (request) => subchats.run(request),
    stop: (id) => subchats.stop(id),
    repositoryStatus: async (cwd) => github().status(await localGitHubRepository(cwd)),
    notify: (run) => log(`${run.name} · ${run.subject}: ${run.status}`, run.worktree ? 'in ' + run.worktree : '', '\n' + (run.text || run.error || '')),
    changed: () => {},
    lang: () => 'en',
  }, join(dir, 'runner-state.json'));

  const syncUrl = (config.syncUrl || process.env.VULGR_SYNC_URL || DEFAULT_SYNC_URL).replace(/\/+$/, '');
  const inbox = new BotInbox({
    baseUrl: () => (Object.keys(config.projects).length ? syncUrl : ''),
    token: async () => (syncAuth.signedIn ? syncAuth.token() : token),
    projectFor: (hookId) => config.projects[hookId] ?? null,
    run: async (task, cwd) => {
      log(`bot task from ${task.provider}: ${task.title}`);
      const result = await scheduler!.runExternal({
        key: 'bot:' + task.hookId, name: 'Bot · ' + task.provider, subject: task.title, cwd,
        source: { kind: 'task', title: task.title, context: [
          'Request from ' + task.provider + (task.author ? ' by ' + task.author : '') + (task.repository ? ' on ' + task.repository : ''),
          task.url || '', task.text,
        ].filter(Boolean).join('\n') },
        text: 'Do what the request in the task data asks, in this worktree. Run the relevant local checks.',
      });
      return result.status === 'done' ? { status: 'done', text: result.text }
        : result.status === 'error' ? { status: 'error', text: result.error } : { status: 'stopped', text: '' };
    },
  });

  // A token from `gh` can be refreshed by gh; pick up the new one now and then.
  const refresh = setInterval(() => void githubToken().then((next) => { if (next) token = next; }), 30 * 60_000);
  scheduler.start();
  inbox.start();
  log(`vulgr runner: ${config.automations.length} automation(s), ${Object.keys(config.projects).length} bot hook(s), sync ${syncUrl}`);
  log('config:', file);

  await new Promise<void>((done) => {
    const stop = () => {
      clearInterval(refresh);
      inbox.stop();
      scheduler!.stopAll();
      subchats.stopAll();
      done();
    };
    process.once('SIGINT', stop);
    process.once('SIGTERM', stop);
  });
}
