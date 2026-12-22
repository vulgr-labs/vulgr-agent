import { createHash, randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, statSync, utimesSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { MEDIA_KINDS, type MediaKind, type ProfileStore } from './profile.js';
import type { UserThemeStore } from './userThemes.js';
import type { ActivityStore, DayCounts } from './activity.js';
import type {
  ChatAttachment, ChatSignalsInput, ChatSignalsSnapshot, ParallelAgent, ParallelAgentModels, ParallelAssignment, ParallelBatchSubmit, ParallelMergeAssignment, ParallelMergeResult, ParallelReport, ParallelRepository, ParallelRun, ParallelSnapshot, ParallelSubmit,
} from '../types/parallelSession.js';

/*
 * Keeps ~/.vulgr's profile, pictures, themes and activity in step with the sync server
 * (the Vulgr Team package's sync server). For each item the newer side wins: local times are the files'
 * modification times, and whatever comes down from the server is stamped with the server's
 * time so it doesn't look newer than it is. Deletions are remembered here as tombstones until
 * the server has them. Activity goes up per device and the other devices' counts come down.
 */

/*
 * The shared session model, one definition for the sync server, this client and team chat.
 * The server owns it: it assigns sessionId and hostUserId, derives the branch, and stamps
 * team, branch and author on every message and file change. Legacy agent runs belong to
 * the host. Parallel runs are assigned through the session's runner API.
 * teamId groups sessions and grants nothing: access comes from the participant list.
 */
export const SESSION_ROLES = ['host', 'editor', 'viewer'] as const;
export type SessionRole = (typeof SESSION_ROLES)[number];
export const SESSION_MODES = ['shared-tree', 'session-branch'] as const;
export type SessionMode = (typeof SESSION_MODES)[number];

export interface SessionParticipant {
  /** GitHub account id. */
  userId: number;
  login: string;
  role: SessionRole;
  /** Present only for an invitation awaiting acceptance. */
  inviteExpiresAt?: number;
}

export interface SharedSession {
  sessionId: string;
  teamId: string;
  hostUserId: number;
  mode: SessionMode;
  /** The session's own branch in session-branch mode; null in shared-tree mode. */
  branch: string | null;
  projectName?: string;
  participants: SessionParticipant[];
  createdAt: number;
  updatedAt: number;
  /** Set on a session its host opened without Vulgr Team: when it stops taking work (null: never), and how many people fit. */
  limits?: FreeSessionLimits & { endsAt: number | null };
}

/** What a session opened without Vulgr Team may use (Free, or Pro). The server decides; the app only shows it. */
export interface FreeSessionLimits {
  /** People in the session, host included. */
  seats: number;
  /** Minutes from when it was opened; null for no time limit (Pro). */
  minutes: number | null;
}

/** Errors the server answers when a free session's limits are reached. */
export const FREE_SESSION_ERRORS = ['session-time-limit', 'seat-limit'] as const;

/** Whether a free session has run out of time. Reading it (chat, history) still works. */
export const sessionTimeUp = (session: Pick<SharedSession, 'limits'>, now = Date.now()) =>
  !!session.limits && session.limits.endsAt !== null && now >= session.limits.endsAt;

/** What the server says about the caller's team. Only the server decides the gates. */
export interface TeamStatus {
  teamId: string;
  planName: string;
  status: 'active' | 'expired' | 'none';
  expiresAt: number | null;
  limits: { seats: number | null; hostAgentMinutes: number | null };
  usage: { seats: number; hostAgentMinutes: number };
  gates: Partial<Record<'run-agent' | 'open-branch' | 'add-seat', { allowed: boolean; reason?: string }>>;
  /** Present when the caller has no Vulgr Team plan and sessions run on the Free or Pro limits. */
  free?: FreeSessionLimits;
}

/** The identity carried by everything that belongs to a session. */
export interface SessionRef {
  sessionId: string;
  teamId: string;
  branch: string | null;
}

export type SessionEventInput =
  | { kind: 'message'; clientId: string; role: 'user' | 'agent'; agent?: string; text: string; images?: ChatAttachment[] }
  | { kind: 'file-change'; clientId: string; path: string; change: 'added' | 'modified' | 'deleted' };

/** A stored message or file change. `seq` orders a session's events; read on with `?after=<seq>`. */
export type SessionEvent = SessionEventInput &
  SessionRef & { seq: number; authorUserId: number; createdAt: number };

export const sessionBranchName = (sessionId: string) => `vulgr/session/${sessionId}`;

export const sessionRef = (s: SharedSession): SessionRef => ({ sessionId: s.sessionId, teamId: s.teamId, branch: s.branch });

export function roleOf(session: SharedSession, userId: number): SessionRole | null {
  if (userId === session.hostUserId) return 'host';
  const role = session.participants.find((p) => p.userId === userId && p.inviteExpiresAt === undefined)?.role;
  return role === 'editor' || role === 'viewer' ? role : null;
}

export const canRunAgent = (session: SharedSession, userId: number) => userId === session.hostUserId;

/** Sending messages and reporting file changes; viewers only read. */
export function canWrite(session: SharedSession, userId: number) {
  const role = roleOf(session, userId);
  return role === 'host' || role === 'editor';
}

/** A SessionRef from stored or received data, or null when it isn't one. */
export function parseSessionRef(raw: unknown): SessionRef | null {
  const r = raw as Partial<SessionRef> | null;
  if (!r || typeof r !== 'object' || typeof r.sessionId !== 'string' || !r.sessionId) return null;
  if (typeof r.teamId !== 'string' || !r.teamId) return null;
  if (r.branch !== null && typeof r.branch !== 'string') return null;
  return { sessionId: r.sessionId, teamId: r.teamId, branch: r.branch };
}

/** A `vulgr.sessions` tab's link to a shared session. The field is optional: older tabs have none and stay local. */
export const tabSessionRef = (tab: { shared?: unknown }) => parseSessionRef(tab.shared);

export const linkTabToSession = <T extends object>(tab: T, ref: SessionRef): T & { shared: SessionRef } => ({ ...tab, shared: ref });

export interface SyncDeps {
  /** ~/.vulgr */
  dir: string;
  /** The server's base URL, or '' when sync is off. */
  baseUrl: () => string;
  /** The GitHub token to sign requests with, or null when signed out. */
  token: () => Promise<string | null>;
  /** Whether the app shows someone signed in; with no token that means the saved token couldn't be read. */
  signedIn?: () => boolean;
  profiles: ProfileStore;
  themes: UserThemeStore;
  activity: ActivityStore;
  /** Told what changed locally after pulling, so the window can reload it. */
  onPulled?: (changed: { profile: boolean; media: MediaKind[]; themes: boolean }) => void;
  fetchImpl?: typeof fetch;
}

export interface SyncStatus {
  state: 'off' | 'signed-out' | 'idle' | 'syncing' | 'error';
  /** Signed out only for sync: the profile is there but its token isn't, so signing in again fixes it. */
  reauth?: boolean;
  lastSyncAt?: number;
  error?: string;
}

interface SyncState {
  deviceId: string;
  /** Deleted here but not yet on the server: name → when. */
  deletedThemes: Record<string, number>;
  deletedMedia: Partial<Record<MediaKind, number>>;
  lastSyncAt?: number;
}

const mtime = (file: string) => {
  try {
    return Math.round(statSync(file).mtimeMs);
  } catch {
    return 0;
  }
};
const stamp = (file: string, at: number) => utimesSync(file, at / 1000, at / 1000);
const sha256 = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex');

export class SyncHttpError extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
    this.name = 'SyncHttpError';
  }

  get retryable(): boolean {
    return this.status === 408 || this.status === 429 || this.status >= 500;
  }
}

export class CloudSync {
  private status: SyncStatus = { state: 'off' };
  private running: Promise<SyncStatus> | null = null;
  private readonly fetch: typeof fetch;

  constructor(private readonly deps: SyncDeps) {
    this.fetch = deps.fetchImpl ?? fetch;
  }

  private get stateFile() {
    return join(this.deps.dir, 'sync.json');
  }

  private readState(): SyncState {
    try {
      const raw = JSON.parse(readFileSync(this.stateFile, 'utf-8'));
      if (raw && typeof raw.deviceId === 'string') {
        return { deletedThemes: {}, deletedMedia: {}, ...raw };
      }
    } catch {}
    const fresh: SyncState = { deviceId: randomUUID(), deletedThemes: {}, deletedMedia: {} };
    this.writeState(fresh);
    return fresh;
  }

  private writeState(state: SyncState) {
    mkdirSync(this.deps.dir, { recursive: true });
    writeFileSync(this.stateFile, JSON.stringify(state, null, 2), 'utf-8');
  }

  getStatus(): SyncStatus {
    const lastSyncAt = existsSync(this.stateFile) ? this.readState().lastSyncAt : undefined;
    return { ...this.status, lastSyncAt: this.status.lastSyncAt ?? lastSyncAt };
  }

  /** Remember a deletion made here, so the next sync deletes it on the server too. */
  noteThemeDeleted(slug: string) {
    const s = this.readState();
    s.deletedThemes[slug] = Date.now();
    this.writeState(s);
  }

  noteMediaDeleted(kind: MediaKind) {
    const s = this.readState();
    s.deletedMedia[kind] = Date.now();
    this.writeState(s);
  }

  /** A call to the session API; these go straight to the server, so they throw when sync is off or it refuses. */
  private async sessionCall<T>(path: string, method: string, body?: unknown): Promise<T> {
    const base = this.deps.baseUrl().replace(/\/+$/, '');
    if (!base) throw new Error('sync is off');
    const token = await this.deps.token();
    if (!token) throw new Error('signed out');
    const res = await this.fetch(`${base}/v1/sessions${path}`, {
      method,
      headers: {
        Authorization: `Bearer ${token}`,
        ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) {
      const answer = await res.json().catch(() => ({})) as { error?: string };
      throw new SyncHttpError(res.status, answer.error || `HTTP ${res.status}`);
    }
    return await res.json() as T;
  }

  createSession(teamId: string, mode: SessionMode, projectName?: string): Promise<SharedSession> {
    return this.sessionCall('', 'POST', { teamId, mode, projectName });
  }

  getSession(sessionId: string): Promise<SharedSession> {
    return this.sessionCall(`/${encodeURIComponent(sessionId)}`, 'GET');
  }

  joinSession(sessionId: string, connectionId: string): Promise<SharedSession> {
    return this.sessionCall(`/${encodeURIComponent(sessionId)}/presence`, 'PUT', { connectionId });
  }

  renewSession(sessionId: string, connectionId: string): Promise<SharedSession> {
    return this.sessionCall(`/${encodeURIComponent(sessionId)}/presence`, 'PATCH', { connectionId });
  }

  leaveSession(sessionId: string, connectionId: string): Promise<{ ok: true }> {
    return this.sessionCall(`/${encodeURIComponent(sessionId)}/presence`, 'DELETE', { connectionId });
  }

  async claimClaudeRequest(sessionId: string): Promise<{ prompt: string; images?: ChatAttachment[] } | null> {
    return (await this.sessionCall<{ request: { prompt: string; images?: ChatAttachment[] } | null }>(`/${encodeURIComponent(sessionId)}/claude-requests`, 'POST')).request;
  }

  /** The sessions the signed-in person is in. */
  async listSessions(): Promise<SharedSession[]> {
    return (await this.sessionCall<{ sessions: SharedSession[] }>('', 'GET')).sessions;
  }

  /** Host only. The server finds the account behind the login. */
  inviteParticipant(sessionId: string, login: string, role: 'editor' | 'viewer'): Promise<SharedSession> {
    return this.sessionCall(`/${encodeURIComponent(sessionId)}/invites`, 'POST', { login, role });
  }

  /** Host only. */
  removeParticipant(sessionId: string, userId: number): Promise<SharedSession> {
    return this.sessionCall(`/${encodeURIComponent(sessionId)}/participants/${userId}`, 'DELETE');
  }

  async teamStatus(): Promise<TeamStatus> {
    const base = this.deps.baseUrl().replace(/\/+$/, '');
    if (!base) throw new Error('sync is off');
    const token = await this.deps.token();
    if (!token) throw new Error('signed out');
    for (let attempt = 0; ; attempt++) {
      try {
        const res = await this.fetch(`${base}/v1/team`, {
          headers: { Authorization: `Bearer ${token}` },
          signal: AbortSignal.timeout(5_000),
        });
        const answer = (await res.json().catch(() => ({}))) as TeamStatus & { error?: string };
        if (!res.ok) throw new SyncHttpError(res.status, answer.error || `HTTP ${res.status}`);
        if (!answer.teamId || !answer.gates) throw new SyncHttpError(502, 'Invalid team plan response');
        return answer;
      } catch (error) {
        if (error instanceof SyncHttpError && (!error.retryable || error.status === 429)) throw error;
        if (attempt === 1) {
          if (error instanceof SyncHttpError) throw error;
          const cause = (error as Error & { cause?: NodeJS.ErrnoException })?.cause?.code
            ?? (error instanceof Error ? /net::ERR_[A-Z_]+/.exec(error.message)?.[0] : undefined);
          throw new Error(`Sync server connection failed${cause ? ` (${cause})` : ''}`);
        }
        await delay(500);
      }
    }
  }

  /** Host only. */
  setParticipant(sessionId: string, userId: number, login: string, role: 'editor' | 'viewer'): Promise<SharedSession> {
    return this.sessionCall(`/${encodeURIComponent(sessionId)}/participants/${userId}`, 'PUT', { login, role });
  }

  /** Asks the server before an agent starts; rejects for anyone but the host. */
  async authorizeAgentRun(sessionId: string): Promise<SessionRef> {
    return (await this.sessionCall<{ ref: SessionRef }>(`/${encodeURIComponent(sessionId)}/agent-runs`, 'POST', {})).ref;
  }

  /** Safe to retry: the same clientId is stored once. */
  postSessionEvent(sessionId: string, event: SessionEventInput): Promise<SessionEvent> {
    return this.sessionCall(`/${encodeURIComponent(sessionId)}/events`, 'POST', event);
  }

  async sessionEvents(sessionId: string, after = 0): Promise<SessionEvent[]> {
    return (await this.sessionCall<{ events: SessionEvent[] }>(`/${encodeURIComponent(sessionId)}/events?after=${after}`, 'GET')).events;
  }

  parallelSnapshot(id: string, after = 0, before?: number): Promise<ParallelSnapshot> {
    return this.sessionCall(`/${encodeURIComponent(id)}/parallel?after=${after}${before ? `&before=${before}` : ''}`, 'GET');
  }

  updateChatSignals(id: string, input: ChatSignalsInput): Promise<ChatSignalsSnapshot> {
    return this.sessionCall(`/${encodeURIComponent(id)}/chat-signals`, 'POST', input);
  }

  configureParallel(id: string, repo: Pick<ParallelRepository, 'key' | 'sha'>): Promise<ParallelRepository> {
    return this.parallelCall(id, 'repository', repo);
  }

  pollParallel(id: string, device: string, repoKey: string, agents: ParallelAgent[], claim: boolean, mergeActive?: string, knownRuns?: string[], models?: ParallelAgentModels): Promise<{
    assignment?: ParallelAssignment; merge?: ParallelMergeAssignment; active: string[];
  }> {
    return this.parallelCall(id, 'runner', { device, repoKey, agents, claim, merge: claim, mergeActive, knownRuns, models });
  }

  submitParallel(id: string, request: ParallelSubmit | ParallelBatchSubmit): Promise<ParallelRun | ParallelRun[]> {
    return this.parallelCall(id, 'submit', request);
  }

  reportParallel(session: string, id: string, device: string, report: ParallelReport, attempt = 0): Promise<void> {
    return this.parallelCall(session, 'report', { id, device, attempt, ...report });
  }

  resumeParallel(session: string, id: string): Promise<void> {
    return this.parallelCall(session, 'resume', { id });
  }

  cancelParallel(session: string, id: string): Promise<void> {
    return this.parallelCall(session, 'cancel', { id });
  }

  disconnectParallel(session: string, device: string): Promise<void> {
    return this.parallelCall(session, 'disconnect', { device });
  }

  reportParallelMerge(session: string, id: string, device: string, result: ParallelMergeResult): Promise<void> {
    return this.parallelCall(session, 'merge-report', { id, device, result });
  }

  retryParallelMerge(session: string, id: string): Promise<void> {
    return this.parallelCall(session, 'merge-retry', { id });
  }

  openParallelReview(session: string, id: string, device: string): Promise<ParallelMergeAssignment> {
    return this.parallelCall(session, 'review-open', { id, device });
  }

  closeParallelReview(session: string, device: string): Promise<void> {
    return this.parallelCall(session, 'review-close', { device });
  }

  private parallelCall<T>(id: string, action: string, body: unknown): Promise<T> {
    return this.sessionCall(`/${encodeURIComponent(id)}/parallel/${action}`, 'POST', body);
  }

  /** Runs one sync (calls while one is running share it). */
  sync(): Promise<SyncStatus> {
    this.running ??= this.syncOnce().finally(() => {
      this.running = null;
    });
    return this.running;
  }

  private async syncOnce(): Promise<SyncStatus> {
    const base = this.deps.baseUrl().replace(/\/+$/, '');
    if (!base) return (this.status = { state: 'off' });
    const token = await this.deps.token();
    if (!token) return (this.status = { state: 'signed-out', reauth: this.deps.signedIn?.() || undefined });
    this.status = { ...this.status, state: 'syncing' };

    const call = async (path: string, init: RequestInit = {}) => {
      const res = await this.fetch(`${base}${path}`, {
        ...init,
        signal: init.signal ?? AbortSignal.timeout(30_000),
        headers: { Authorization: `Bearer ${token}`, ...(init.headers as Record<string, string>) },
      });
      if (!res.ok) {
        let message = `HTTP ${res.status}`;
        try {
          message = ((await res.json()) as { error?: string }).error || message;
        } catch {}
        throw new Error(message);
      }
      return res;
    };
    const putJson = (path: string, body: unknown) =>
      call(path, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

    try {
      const remote = (await (await call('/v1/state')).json()) as {
        profile: { data: unknown; updatedAt: number } | null;
        themes: Array<{ slug: string; data: unknown | null; updatedAt: number }>;
        activity: Array<{ device: string; days: Record<string, DayCounts> }>;
        media: Partial<Record<MediaKind, { hash: string | null; type: string | null; updatedAt: number }>>;
      };
      const state = this.readState();
      const changed = { profile: false, media: [] as MediaKind[], themes: false };
      const { profiles, themes, activity } = this.deps;

      // Profile
      const localProfileAt = mtime(profiles.file);
      if (remote.profile && remote.profile.updatedAt > localProfileAt) {
        profiles.save(remote.profile.data);
        stamp(profiles.file, remote.profile.updatedAt);
        changed.profile = true;
      } else if (localProfileAt > (remote.profile?.updatedAt ?? 0)) {
        await putJson('/v1/profile', { data: profiles.get(), updatedAt: localProfileAt });
      }

      // Pictures
      for (const kind of MEDIA_KINDS) {
        const info = profiles.mediaInfo(kind);
        const bytes = info ? readFileSync(info.file) : null;
        const local = info
          ? { hash: sha256(bytes!), at: mtime(info.file) }
          : { hash: null, at: state.deletedMedia[kind] ?? 0 };
        const theirs = remote.media[kind];
        if ((theirs?.hash ?? null) === local.hash) {
          delete state.deletedMedia[kind];
          continue;
        }
        if (theirs && theirs.updatedAt > local.at) {
          if (theirs.hash && theirs.type) {
            const down = Buffer.from(await (await call(`/v1/media/${kind}`)).arrayBuffer());
            const file = profiles.writeMedia(kind, down, theirs.type);
            if (file) stamp(file, theirs.updatedAt);
          } else {
            profiles.clearMedia(kind);
          }
          changed.media.push(kind);
        } else if (local.at > 0) {
          if (info && bytes) {
            await call(`/v1/media/${kind}`, {
              method: 'PUT',
              headers: { 'Content-Type': info.type, 'X-Updated-At': String(local.at) },
              body: new Uint8Array(bytes),
            });
          } else {
            await call(`/v1/media/${kind}`, { method: 'DELETE', headers: { 'X-Updated-At': String(local.at) } });
          }
        }
        delete state.deletedMedia[kind];
      }

      // Themes
      const localThemes = new Map(themes.list().map((t) => [t.id.slice(5), t]));
      const remoteThemes = new Map(remote.themes.map((t) => [t.slug, t]));
      for (const slug of new Set([...localThemes.keys(), ...remoteThemes.keys(), ...Object.keys(state.deletedThemes)])) {
        const mine = localThemes.get(slug);
        const file = join(themes.dir, `${slug}.json`);
        const localAt = mine ? mtime(file) : state.deletedThemes[slug] ?? 0;
        const theirs = remoteThemes.get(slug);
        if (theirs && theirs.updatedAt > localAt) {
          if (theirs.data) {
            themes.save({ ...(theirs.data as object), id: `user:${slug}` });
            stamp(file, theirs.updatedAt);
          } else if (mine) {
            themes.remove(`user:${slug}`);
          }
          changed.themes = true;
        } else if (localAt > (theirs?.updatedAt ?? 0)) {
          await putJson(`/v1/themes/${slug}`, { data: mine ?? null, updatedAt: localAt });
        }
        delete state.deletedThemes[slug];
      }

      // Activity: this device's days up, everyone else's down.
      await putJson(`/v1/activity/${state.deviceId}`, { days: activity.localDays() });
      activity.setRemote(
        Object.fromEntries(remote.activity.filter((a) => a.device !== state.deviceId).map((a) => [a.device, a.days]))
      );

      state.lastSyncAt = Date.now();
      this.writeState(state);
      if (changed.profile || changed.media.length || changed.themes) this.deps.onPulled?.(changed);
      return (this.status = { state: 'idle', lastSyncAt: state.lastSyncAt });
    } catch (err) {
      return (this.status = { ...this.status, state: 'error', error: err instanceof Error ? err.message : String(err) });
    }
  }
}
