#!/usr/bin/env node
// `vulgr` starts the desktop app with the Electron that npm installed alongside it.
// `vulgr runner` runs automations and bot tasks without a window (see src/cli/runner.ts).
import { spawn } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { dirname, join } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

if (process.argv[2] === 'runner') {
  const { runRunner } = await import(pathToFileURL(join(root, 'dist', 'src', 'cli', 'runner.js')).href);
  try {
    await runRunner(process.argv.slice(3));
    process.exit(0);
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  }
} else {
  const { default: electron } = await import('electron');
  const main = join(root, 'dist', 'electron', 'main.js');
  const child = spawn(electron, [main, ...process.argv.slice(2)], { stdio: 'inherit' });
  child.on('close', (code) => process.exit(code ?? 0));
  for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => child.kill(signal));
}
