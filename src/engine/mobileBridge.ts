import { createHash } from 'node:crypto';
import { basename } from 'node:path';

/**
 * The app's side of the phone companion: reports what a phone may see (runs, approvals waiting,
 * project names) to the sync server and carries out what paired phones sent back.
 */

export interface MobileDevice {
  id: string;
  name: string;
  createdAt: number;
  lastSeenAt: number | null;
}

export interface MobileFeed {
  device: string;
  approvals: Array<{ requestId: string; agent: string; tool: string; description: string; at: number }>;
  runs: Array<{ name: string; subject: string; status: string; text: string; startedAt: number }>;
  projects: Array<{ key: string; name: string }>;
}

export interface MobileBridgeDeps {
  baseUrl: () => string;
  token: () => Promise<string | null>;
  feed: () => Omit<MobileFeed, 'projects'> & { projects: string[] };
  approve: (requestId: string, allow: boolean) => void;
  task: (cwd: string, text: string) => void;
  /** More phones are paired with the account than a moment ago, and not from this app: tell the user. */
  phoneAdded?: (devices: number) => void;
  fetchImpl?: typeof fetch;
}

/** An opaque handle for a project folder: the phone sees its name, never its path. */
export const projectKey = (cwd: string) => createHash('sha256').update(cwd).digest('hex').slice(0, 16);

const TICK_MS = 5_000;
const HEARTBEAT_MS = 30_000;
const BACKOFF_MS = 5 * 60_000;

export class MobileBridge {
  private timer?: NodeJS.Timeout;
  private lastJson = '';
  private lastPush = -Infinity;
  private devices = 0;
  /** Phones the server last reported, null before the first report; a rise not made here is news. */
  private reported: number | null = null;
  private pausedUntil = 0;
  private busy = false;
  private readonly fetchImpl: typeof fetch;

  constructor(private readonly deps: MobileBridgeDeps, private readonly now = () => Date.now()) {
    this.fetchImpl = deps.fetchImpl ?? fetch;
  }

  async call<T>(method: string, path: string, body?: unknown): Promise<T> {
    const base = this.deps.baseUrl().replace(/\/+$/, '');
    if (!base) throw new Error('sync-off');
    const token = await this.deps.token();
    if (!token) throw new Error('signed-out');
    const res = await this.fetchImpl(base + '/v1/mobile' + path, {
      method,
      headers: { Authorization: 'Bearer ' + token, ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(10_000),
    }).catch(() => { throw new Error('bots-network'); });
    const answer = await res.json().catch(() => ({})) as T & { error?: string; code?: string };
    if (!res.ok) throw Object.assign(new Error(answer.code || answer.error || 'HTTP ' + res.status), { status: res.status });
    return answer;
  }

  async listDevices() {
    return this.call<{ devices: MobileDevice[]; allowed: boolean }>('GET', '/devices');
  }

  /** A new phone: returns the link to open on it. The token in it is shown only now. */
  async pair(name: string): Promise<{ device: MobileDevice; link: string }> {
    const { device, token } = await this.call<{ device: MobileDevice; token: string }>('POST', '/devices', { name });
    this.devices++;
    if (this.reported !== null) this.reported++;
    this.lastJson = '';
    return { device, link: this.deps.baseUrl().replace(/\/+$/, '') + '/m#t=' + token };
  }

  async unpair(id: string) {
    await this.call('DELETE', '/devices/' + encodeURIComponent(id));
  }

  start(): void {
    this.timer ??= setInterval(() => void this.tick(), TICK_MS);
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = undefined;
  }

  feed(): MobileFeed {
    const raw = this.deps.feed();
    return { ...raw, projects: [...new Set(raw.projects)].map((cwd) => ({ key: projectKey(cwd), name: basename(cwd) || cwd })) };
  }

  async tick(): Promise<void> {
    if (this.busy || this.now() < this.pausedUntil || !this.deps.baseUrl()) return;
    this.busy = true;
    try {
      const raw = this.deps.feed();
      const json = JSON.stringify(this.feed());
      // With no phone paired, look in now and then (a phone may be paired from another computer).
      const due = this.devices ? json !== this.lastJson || this.now() - this.lastPush >= HEARTBEAT_MS : this.now() - this.lastPush >= BACKOFF_MS;
      if (due) {
        const { devices } = await this.call<{ devices: number }>('PUT', '/feed', { feed: JSON.parse(json) });
        this.devices = devices;
        if (this.reported !== null && devices > this.reported) this.deps.phoneAdded?.(devices);
        this.reported = devices;
        this.lastJson = json;
        this.lastPush = this.now();
      }
      if (!this.devices) return;
      const { items } = await this.call<{ items: Array<Record<string, unknown>> }>('POST', '/inbox');
      for (const item of items) {
        if (item.kind === 'approval' && typeof item.requestId === 'string') this.deps.approve(item.requestId, item.allow === true);
        if (item.kind === 'task' && typeof item.text === 'string') {
          const cwd = raw.projects.find((folder) => projectKey(folder) === item.project);
          if (cwd) this.deps.task(cwd, item.text);
        }
      }
    } catch (error) {
      const status = (error as { status?: number }).status;
      // No phone companion on this server, or not on this plan: look again later instead of every 5 seconds.
      if (status === 404 || status === 402 || status === 401) this.pausedUntil = this.now() + BACKOFF_MS;
    } finally {
      this.busy = false;
    }
  }
}
