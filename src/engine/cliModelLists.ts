import { spawn } from 'node:child_process';
import os from 'node:os';
import type { DiscoveredModel } from '../types/agentModels.js';
import { cliInvocation } from '../utils/cliInvocation.js';

/**
 * Claude Code and Codex have no "list models" command, but both answer the question their own apps ask
 * over stdio. Nothing is sent to a model, so asking costs no usage.
 */

type Message = Record<string, any>;

/** Starts a CLI, writes `first`, and settles with the first value `onMessage` returns. */
async function askOverStdio<T>(
  bin: string, args: string[], env: NodeJS.ProcessEnv, first: Message,
  onMessage: (message: Message, send: (message: Message) => void) => T | undefined, timeoutMs: number,
): Promise<T> {
  const launch = await cliInvocation(bin, args, env);
  return new Promise<T>((resolve, reject) => {
    const child = spawn(launch.file, launch.args, {
      // A neutral folder: no project's settings or trust questions take part.
      cwd: os.tmpdir(), env: launch.env, stdio: ['pipe', 'pipe', 'ignore'], windowsHide: true,
      windowsVerbatimArguments: launch.windowsVerbatimArguments,
    });
    const finish = (settle: () => void) => {
      clearTimeout(timer);
      child.kill();
      settle();
    };
    const timer = setTimeout(() => finish(() => reject(new Error('model list timed out'))), timeoutMs);
    const send = (message: Message) => child.stdin.write(JSON.stringify(message) + '\n');
    let buffer = '';
    child.on('error', (error) => finish(() => reject(error)));
    child.on('close', () => finish(() => reject(new Error('CLI closed before listing its models'))));
    child.stdin.on('error', () => {});
    child.stdout.setEncoding('utf8').on('data', (chunk: string) => {
      buffer += chunk;
      const lines = buffer.split('\n');
      buffer = lines.pop() ?? '';
      for (const line of lines) {
        let message: Message;
        try {
          message = JSON.parse(line);
        } catch {
          continue;
        }
        const answer = onMessage(message, send);
        if (answer !== undefined) return finish(() => resolve(answer));
      }
    });
    send(first);
  });
}

/** Claude Code's `initialize` answer as catalog entries; its own "default" entry is left to the app's. */
export function claudeModels(list: unknown): DiscoveredModel[] {
  if (!Array.isArray(list)) return [];
  return list
    .filter((m) => typeof m?.value === 'string' && m.value !== 'default')
    .map((m) => ({
      id: m.value,
      label: String(m.displayName || m.value),
      efforts: m.supportsEffort && Array.isArray(m.supportedEffortLevels) ? m.supportedEffortLevels.map(String) : [],
      source: 'cli' as const,
    }));
}

/** Codex's `model/list` answer as catalog entries, without the ones it hides itself. */
export function codexModels(list: unknown): DiscoveredModel[] {
  if (!Array.isArray(list)) return [];
  return list
    .filter((m) => typeof m?.model === 'string' && !m.hidden)
    .map((m) => ({
      id: m.model,
      // "GPT-6.2-Sol" and "GPT-6.1 Terra" come side by side; show them alike.
      label: String(m.displayName || m.model).replace(/(\d)-(?=[A-Za-z])/g, '$1 '),
      efforts: Array.isArray(m.supportedReasoningEfforts) ? m.supportedReasoningEfforts.map((e: Message) => String(e?.reasoningEffort)) : [],
      source: 'cli' as const,
    }));
}

export function listClaudeModels(bin: string, env: NodeJS.ProcessEnv, timeoutMs: number): Promise<DiscoveredModel[]> {
  return askOverStdio(
    bin,
    // Only the list is wanted: the user's hooks and MCP servers stay off.
    ['--print', '--input-format', 'stream-json', '--output-format', 'stream-json', '--verbose',
      '--strict-mcp-config', '--settings', JSON.stringify({ disableAllHooks: true })],
    env,
    { type: 'control_request', request_id: 'models', request: { subtype: 'initialize' } },
    (message) => (message.type === 'control_response' ? claudeModels(message.response?.response?.models) : undefined),
    timeoutMs,
  );
}

export function listCodexModels(bin: string, env: NodeJS.ProcessEnv, timeoutMs: number): Promise<DiscoveredModel[]> {
  const found: DiscoveredModel[] = [];
  return askOverStdio(
    bin, ['app-server'], env,
    { id: 0, method: 'initialize', params: { clientInfo: { name: 'vulgr', title: 'Vulgr', version: '1' } } },
    (message, send) => {
      if (message.error) return found;
      if (message.id === 0) send({ method: 'initialized' });
      else if (typeof message.id === 'number') found.push(...codexModels(message.result?.data));
      else return undefined;
      const cursor = message.id === 0 ? null : message.result?.nextCursor;
      if (message.id !== 0 && !cursor) return found;
      send({ id: message.id + 1, method: 'model/list', params: cursor ? { cursor } : {} });
      return undefined;
    },
    timeoutMs,
  );
}
