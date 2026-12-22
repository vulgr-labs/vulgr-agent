import { execFile, type ChildProcess } from 'node:child_process';
import { promisify } from 'node:util';
import { setTimeout as delay } from 'node:timers/promises';

const exec = promisify(execFile);
const managed = new Set<ChildProcess>();
const stopping = new WeakMap<ChildProcess, Promise<void>>();
let shuttingDown = false;

export function trackCliProcess(child: ChildProcess): void {
  managed.add(child);
  if (shuttingDown) void terminateChildProcessSafely(child);
}

export async function stopManagedCliProcesses(): Promise<void> {
  shuttingDown = true;
  await Promise.all([...managed].map((child) => terminateChildProcessSafely(child)));
}


// Spawn supervised children with detached: true on Unix so their PID is also
// the process group ID. Windows uses taskkill while the root is still alive.
export const isolateProcessGroup = process.platform !== 'win32';

function signalGroup(pid: number, signal: NodeJS.Signals | 0): boolean {
  try {
    process.kill(-pid, signal);
    return true;
  } catch {
    return false;
  }
}

export async function killProcessTree(pid: number, signal: 'SIGTERM' | 'SIGKILL' = 'SIGKILL'): Promise<void> {
  if (!Number.isSafeInteger(pid) || pid <= 0) return;
  if (isolateProcessGroup && signalGroup(pid, signal)) return;
  if (!isolateProcessGroup) {
    try {
      await exec('taskkill.exe', ['/pid', String(pid), '/T', ...(signal === 'SIGKILL' ? ['/F'] : [])], {
        windowsHide: true,
        timeout: 2_000,
      });
      return;
    } catch {}
  }
  try {
    process.kill(pid, signal);
  } catch {}
}

function running(child: ChildProcess): boolean {
  return child.exitCode === null && child.signalCode === null;
}

function waitForExit(child: ChildProcess, timeout: number): Promise<void> {
  if (!running(child)) return Promise.resolve();
  return new Promise((resolve) => {
    const finish = () => {
      clearTimeout(timer);
      child.removeListener('exit', finish);
      resolve();
    };
    const timer = setTimeout(finish, timeout);
    child.once('exit', finish);
  });
}

async function terminate(child: ChildProcess, gracePeriodMs: number): Promise<void> {
  const pid = child.pid;
  if (!pid) return;
  if (isolateProcessGroup && signalGroup(pid, 'SIGTERM')) {
    if (signalGroup(pid, 0)) await delay(gracePeriodMs);
    signalGroup(pid, 'SIGKILL');
  } else if (running(child)) {
    await killProcessTree(pid);
  }
  await waitForExit(child, 750);
}

export function terminateChildProcessSafely(child: ChildProcess, gracePeriodMs = 300): Promise<void> {
  let pending = stopping.get(child);
  if (!pending) {
    pending = terminate(child, gracePeriodMs).finally(() => managed.delete(child));
    stopping.set(child, pending);
  }
  return pending;
}
