import { execFile } from 'node:child_process';
import { readdirSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';

const exec = promisify(execFile);
let registryPaths: string[] = [];
let expires = 0;
let pending: Promise<void> | undefined;

export async function refreshAgentSearchPath(): Promise<void> {
  if (process.platform !== 'win32' || Date.now() < expires) return;
  pending ??= Promise.all([
    'HKCU\\Environment',
    'HKLM\\System\\CurrentControlSet\\Control\\Session Manager\\Environment',
  ].map(async (key) => {
    try {
      const { stdout } = await exec('reg.exe', ['query', key, '/v', 'Path'], { timeout: 2000, windowsHide: true });
      const value = stdout.match(/REG_(?:EXPAND_)?SZ\s+([^\r\n]*)/i)?.[1] ?? '';
      return value.replace(/%([^%]+)%/g, (whole, name: string) => process.env[name] ?? whole)
        .split(';').map((entry) => entry.trim()).filter(Boolean);
    } catch {
      return [];
    }
  })).then((paths) => {
    registryPaths = paths.flat();
    expires = Date.now() + 60_000;
  }).finally(() => { pending = undefined; });
  await pending;
}

/** PATH with the per-user folders these installers write to, which an app started from Finder/Start doesn't see. */
export function agentSearchPath(): string {
  const home = os.homedir();
  const local = process.env.LOCALAPPDATA || path.join(home, 'AppData', 'Local');
  const roaming = process.env.APPDATA || path.join(home, 'AppData', 'Roaming');
  const extra = process.platform === 'win32'
    ? [
        path.join(home, '.local', 'bin'),
        path.join(roaming, 'npm'),
        path.join(local, 'agy', 'bin'),
        path.join(local, 'cursor-agent'),
        path.join(home, '.opencode', 'bin'),
        path.join(home, '.cargo', 'bin'),
        path.join(local, 'Microsoft', 'WinGet', 'Links'),
        path.join(local, 'Programs', 'Claude'),
        path.join(local, 'Programs', 'claude-code'),
        path.join(local, 'AnthropicClaude'),
        path.join(home, '.claude', 'bin'),
        path.join(home, '.claude', 'local'),
        path.join(home, '.pi', 'agent', 'bin'),
        path.join(home, '.gemini', 'antigravity-cli', 'bin'),
        path.join(local, 'Programs', 'antigravity', 'bin'),
        path.join(local, 'Programs', 'antigravity'),
        ...registryPaths,
      ]
    : [
        path.join(home, '.local', 'bin'),
        path.join(home, '.opencode', 'bin'),
        path.join(home, '.npm-global', 'bin'),
        '/opt/homebrew/bin',
        '/usr/local/bin',
        ...nvmBins(home),
      ];
  const key = Object.keys(process.env).find((k) => k.toLowerCase() === 'path') || 'PATH';
  const rawSysPath = process.env[key] || '';
  const merged = Array.from(new Set([...extra, ...rawSysPath.split(path.delimiter)].filter(Boolean)));
  return merged.join(path.delimiter);
}

/** Node installed through nvm lives outside every default PATH. */
function nvmBins(home: string): string[] {
  const root = path.join(home, '.nvm', 'versions', 'node');
  try {
    return readdirSync(root)
      .sort((a, b) => b.localeCompare(a, undefined, { numeric: true }))
      .map((v) => path.join(root, v, 'bin'));
  } catch {
    return [];
  }
}
