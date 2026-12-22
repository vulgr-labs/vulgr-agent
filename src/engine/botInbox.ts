/**
 * The app's side of bots: asks the sync server for tasks people sent from GitHub, Linear or
 * Slack, runs each in the project its hook is linked to on this computer, and reports back.
 */

export type BotProvider = 'github' | 'linear' | 'slack';

export interface BotHook {
  id: string;
  provider: BotProvider;
  name: string;
  ready: boolean;
  url: string;
  createdAt: number;
}

export interface BotTask {
  id: string;
  hookId: string;
  provider: BotProvider;
  title: string;
  text: string;
  url: string | null;
  repository: string | null;
  author: string | null;
  createdAt: number;
}

export interface BotInboxDeps {
  baseUrl: () => string;
  token: () => Promise<string | null>;
  /** The project folder a hook is linked to here, or null when this computer doesn't take its tasks. */
  projectFor: (hookId: string) => string | null;
  run: (task: BotTask, cwd: string) => Promise<{ status: 'done' | 'error' | 'stopped'; text: string }>;
  fetchImpl?: typeof fetch;
}

const POLL_MS = 30_000;

export class BotApiError extends Error {
  constructor(readonly status: number, message: string, readonly code?: string) {
    super(code || message);
  }
}

export class BotInbox {
  private timer?: NodeJS.Timeout;
  private polling = false;
  private readonly fetchImpl: typeof fetch;

  constructor(private readonly deps: BotInboxDeps) {
    this.fetchImpl = deps.fetchImpl ?? fetch;
  }

  async call<T>(method: string, path: string, body?: unknown): Promise<T> {
    const base = this.deps.baseUrl().replace(/\/+$/, '');
    if (!base) throw new BotApiError(0, 'sync-off');
    const token = await this.deps.token();
    if (!token) throw new BotApiError(401, 'signed-out');
    const res = await this.fetchImpl(base + '/v1/bots' + path, {
      method,
      headers: { Authorization: 'Bearer ' + token, ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(15_000),
    }).catch(() => { throw new BotApiError(0, 'bots-network'); });
    const answer = await res.json().catch(() => ({})) as T & { error?: string; code?: string };
    if (!res.ok) throw new BotApiError(res.status, answer.error || 'HTTP ' + res.status, answer.code || (res.status === 404 ? 'bots-unavailable' : undefined));
    return answer;
  }

  hooks() {
    return this.call<{ hooks: BotHook[]; allowed: boolean }>('GET', '/hooks');
  }

  createHook(provider: BotProvider, name: string) {
    return this.call<{ hook: BotHook; secret: string | null }>('POST', '/hooks', { provider, name });
  }

  setSecret(id: string, secret: string) {
    return this.call<{ hook: BotHook }>('PUT', '/hooks/' + encodeURIComponent(id) + '/secret', { secret });
  }

  deleteHook(id: string) {
    return this.call<{ ok: true }>('DELETE', '/hooks/' + encodeURIComponent(id));
  }

  start(): void {
    this.timer ??= setInterval(() => void this.poll(), POLL_MS);
    setTimeout(() => void this.poll(), 10_000);
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = undefined;
  }

  /** One look at the queue. Tasks for hooks not linked here stay queued for the computer that has them. */
  async poll(): Promise<number> {
    if (this.polling || !this.deps.baseUrl()) return 0;
    this.polling = true;
    let started = 0;
    try {
      const { tasks } = await this.call<{ tasks: BotTask[] }>('GET', '/tasks');
      for (const task of tasks) {
        const cwd = this.deps.projectFor(task.hookId);
        if (!cwd) continue;
        try {
          await this.call('POST', '/tasks/' + encodeURIComponent(task.id) + '/claim');
        } catch {
          continue; // Another computer took it.
        }
        started++;
        void this.deps.run(task, cwd)
          .catch((error: unknown) => ({ status: 'error' as const, text: error instanceof Error ? error.message : String(error) }))
          .then((result) => this.call('POST', '/tasks/' + encodeURIComponent(task.id) + '/result', {
            status: result.status === 'done' ? 'done' : 'error',
            text: result.text || (result.status === 'stopped' ? 'Stopped in the app.' : ''),
          }))
          .catch(() => {});
      }
    } catch {
      // Signed out, sync off, or the server has no bots: try again on the next poll.
    } finally {
      this.polling = false;
    }
    return started;
  }
}
