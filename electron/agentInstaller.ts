import { AGENT_CATALOG, CLI_AGENT_IDS, type CliAgentId } from '../src/types/agents.js';
import { agentSearchPath, refreshAgentSearchPath } from '../src/utils/agentSearchPath.js';
import { AgyAdapter } from '../src/adapters/agy.js';
import { execFile, spawn, type ChildProcess } from 'node:child_process';
import { accessSync, constants as fsConstants, existsSync, statSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

/**
 * The agent CLIs Vulgr can install for the user: how to find each one, the
 * official install command per platform, and how to sign in afterwards.
 */
interface AgentRecipe {
  /** Executable names, first match wins. */
  bins: string[];
  /** Install command per platform; npm/brew variants need that tool first. */
  install: { darwin: string[]; win32: string[]; linux?: string[] };
  /** Run once after installing to sign in. */
  login: string;
  docs: string;
}

const INSTALL_RECIPES: Record<CliAgentId, AgentRecipe> = {
  claude: {
    bins: ['claude', 'claude.cmd', 'claude.exe'],
    install: {
      darwin: ['curl -fsSL https://claude.ai/install.sh | bash'],
      win32: ['irm https://claude.ai/install.ps1 | iex'],
    },
    login: 'claude',
    docs: 'https://docs.anthropic.com/en/docs/claude-code/setup',
  },
  codex: {
    bins: ['codex', 'codex.cmd', 'codex.exe'],
    install: {
      darwin: ['npm install -g @openai/codex', 'brew install --cask codex'],
      win32: ['npm install -g @openai/codex'],
    },
    login: 'codex',
    docs: 'https://developers.openai.com/codex/cli',
  },
  opencode: {
    bins: ['opencode', 'opencode.cmd', 'opencode.exe'],
    install: {
      darwin: ['curl -fsSL https://opencode.ai/install | bash'],
      win32: ['npm install -g opencode-ai'],
    },
    login: 'opencode auth login',
    docs: 'https://opencode.ai/docs',
  },
  agy: {
    bins: ['agy'],
    install: {
      darwin: ['curl -fsSL https://antigravity.google/cli/install.sh | bash'],
      win32: ['irm https://antigravity.google/cli/install.ps1 | iex'],
    },
    login: 'agy',
    docs: 'https://antigravity.google/docs/cli',
  },
  cursor: {
    bins: ['cursor-agent', 'agent', 'cursor-agent.cmd', 'cursor-agent.exe'],
    install: {
      darwin: ['curl https://cursor.com/install -fsS | bash'],
      win32: ["irm 'https://cursor.com/install?win32=true' | iex"],
    },
    login: 'cursor-agent login',
    docs: 'https://cursor.com/docs/cli/installation',
  },
  gemini: {
    bins: ['gemini', 'gemini-cli', 'gemini.cmd', 'gemini.exe'],
    install: {
      darwin: ['npm install -g @google/gemini-cli', 'npm install -g gemini-cli'],
      win32: ['npm install -g @google/gemini-cli', 'npm install -g gemini-cli'],
    },
    login: 'gemini auth login',
    docs: 'https://github.com/google-gemini/gemini-cli',
  },
};

const RECIPES = CLI_AGENT_IDS.map((id) => ({ id, ...INSTALL_RECIPES[id], ...AGENT_CATALOG[id] }));
type RegisteredRecipe = (typeof RECIPES)[number];

export interface AgentStatus {
  id: string;
  name: string;
  vendor: string;
  installed: boolean;
  path: string | null;
  version: string | null;
  /** The command Install runs on this machine, or null when a prerequisite is missing. */
  command: string | null;
  /** Shown when no command can run here, e.g. "npm" for an npm-only install. */
  missing: string | null;
  login: string;
  docs: string;
}

const isWin = process.platform === 'win32';

function searchEnv(): NodeJS.ProcessEnv {
  const p = agentSearchPath();
  return { ...process.env, PATH: p, ...(isWin ? { Path: p } : {}) };
}

function directLookup(bin: string, dirs: string[]): string | null {
  // Windows: npm's extensionless sh script next to the .cmd shim can't be started.
  const exts = isWin ? (path.extname(bin) ? [''] : ['.exe', '.cmd', '.bat', '.ps1']) : [''];
  for (const dir of dirs) {
    for (const ext of exts) {
      const full = path.join(dir, bin.toLowerCase().endsWith(ext.toLowerCase()) && ext ? bin : bin + ext);
      if (existsSync(full)) {
        try {
          if (statSync(full).isFile()) return full;
        } catch {}
      }
    }
  }
  return null;
}

async function which(bin: string): Promise<string | null> {
  await refreshAgentSearchPath();
  const searchPath = agentSearchPath();
  const dirs = searchPath.split(path.delimiter).filter(Boolean);
  const direct = directLookup(bin, dirs);
  if (direct) return Promise.resolve(direct);

  return new Promise((resolve) => {
    execFile(isWin ? 'where.exe' : 'which', [bin], { env: searchEnv(), timeout: 5000, windowsHide: true }, (err, out) => {
      if (err) return resolve(null);
      const found = String(out).split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
      resolve((isWin ? found.find((l) => path.extname(l)) : found[0]) || null);
    });
  });
}

function version(binPath: string): Promise<string | null> {
  return new Promise((resolve) => {
    const needsShell = isWin && /\.(cmd|bat|ps1)$/i.test(binPath);
    execFile(binPath, ['--version'], { env: searchEnv(), timeout: 8000, windowsHide: true, shell: needsShell }, (err, out) => {
      if (err) return resolve(null);
      const line = String(out).split(/\r?\n/).map((l) => l.trim()).find(Boolean) || '';
      resolve(line.match(/\d+\.\d+(\.\d+)?[\w.-]*/)?.[0] ?? (line.slice(0, 40) || null));
    });
  });
}

/** The shell installers run in: a login shell picks up the user's own PATH (Homebrew, nvm, …). */
function loginShell(): string {
  return process.env.SHELL && existsSync(process.env.SHELL) ? process.env.SHELL : '/bin/bash';
}

function canWriteNearest(dir: string): boolean {
  let current = dir;
  while (!existsSync(current)) {
    const parent = path.dirname(current);
    if (parent === current) return false;
    current = parent;
  }
  try {
    accessSync(current, fsConstants.W_OK);
    return true;
  } catch {
    return false;
  }
}

/**
 * The Node.js installer for macOS leaves its global folder (/usr/local) owned by
 * root, so `npm install -g` dies with EACCES there. When unsure, says yes and
 * lets npm report the problem itself.
 */
function npmGlobalWritable(): Promise<boolean> {
  return new Promise((resolve) => {
    execFile(loginShell(), ['-lc', 'npm config get prefix'], { env: searchEnv(), timeout: 8000 }, (err, out) => {
      const prefix = String(out || '').trim().split('\n').pop()?.trim();
      if (err || !prefix || !path.isAbsolute(prefix)) return resolve(true);
      resolve(canWriteNearest(path.join(prefix, 'lib', 'node_modules')) && canWriteNearest(path.join(prefix, 'bin')));
    });
  });
}

/** First install command that can work here: its tool (npm, brew…) exists and can write where it installs. */
async function pickCommand(recipe: AgentRecipe): Promise<{ command: string | null; missing: string | null }> {
  const list = isWin ? recipe.install.win32 : (recipe.install[process.platform as 'darwin' | 'linux'] ?? recipe.install.darwin);
  for (const cmd of list) {
    const tool = cmd.split(' ')[0];
    if (tool === 'npm' || tool === 'brew') {
      if (!(await which(tool))) continue;
      // ~/.npm-global/bin is on every PATH Vulgr builds, so it finds what lands there.
      if (tool === 'npm' && !isWin && !(await npmGlobalWritable())) {
        return { command: `${cmd} --prefix "$HOME/.npm-global"`, missing: null };
      }
      return { command: cmd, missing: null };
    }
    return { command: cmd, missing: null };
  }
  return { command: null, missing: list[0].split(' ')[0] === 'npm' ? 'Node.js (npm)' : list[0].split(' ')[0] };
}

async function findAgentBinary(recipe: RegisteredRecipe): Promise<string | null> {
  if (recipe.id === 'agy') return new AgyAdapter().resolveBinaryAsync();
  for (const bin of recipe.bins) {
    const found = await which(bin);
    if (found) return found;
  }
  return null;
}

async function statusOf(recipe: RegisteredRecipe): Promise<AgentStatus> {
  const found = await findAgentBinary(recipe);
  const [ver, pick] = await Promise.all([found ? version(found) : Promise.resolve(null), pickCommand(recipe)]);
  return {
    id: recipe.id,
    name: recipe.cliName,
    vendor: recipe.vendor,
    installed: !!found,
    path: found,
    version: ver,
    command: pick.command,
    missing: pick.missing,
    login: recipe.login,
    docs: recipe.docs,
  };
}

export function listAgentStatus(): Promise<AgentStatus[]> {
  return Promise.all(RECIPES.map(statusOf));
}

export async function listAgentAvailability(): Promise<Record<string, boolean>> {
  return Object.fromEntries(await Promise.all(RECIPES.map(async (recipe) =>
    [recipe.id, Boolean(await findAgentBinary(recipe))])));
}

const running = new Map<string, ChildProcess>();

/**
 * Runs the official installer in the background and streams its output.
 * Resolves with the exit code; the caller re-checks the status afterwards.
 */
export async function installAgent(id: string, onOutput: (chunk: string) => void): Promise<{ ok: boolean; code: number | null; error?: string }> {
  const recipe = RECIPES.find((r) => r.id === id);
  if (!recipe) return { ok: false, code: null, error: `Unknown agent: ${id}` };
  if (running.has(id)) return { ok: false, code: null, error: 'Already installing' };
  const { command, missing } = await pickCommand(recipe);
  if (!command) return { ok: false, code: null, error: `Missing prerequisite: ${missing}` };

  onOutput(`$ ${command}\n`);
  const child = isWin
    ? spawn('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', command], {
        env: searchEnv(),
        windowsHide: true,
      })
    : spawn(loginShell(), ['-lc', command], {
        env: { ...searchEnv(), NONINTERACTIVE: '1', CI: '1' },
      });
  running.set(id, child);
  child.stdout?.on('data', (d) => onOutput(String(d)));
  child.stderr?.on('data', (d) => onOutput(String(d)));

  return new Promise((resolve) => {
    child.on('error', (err) => {
      running.delete(id);
      resolve({ ok: false, code: null, error: err.message });
    });
    child.on('close', (code) => {
      running.delete(id);
      resolve({ ok: code === 0, code });
    });
  });
}

export function cancelAgentInstall(id: string): void {
  running.get(id)?.kill();
}
