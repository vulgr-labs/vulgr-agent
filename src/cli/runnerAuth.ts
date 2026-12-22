import { chmodSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { needsRefresh, refreshTokenSet, tokenSetFrom, VULGR_GITHUB_CLIENT_ID, type GitHubTokenSet } from '../engine/githubTokens.js';

/**
 * The runner's own sign-in to the sync server. A server that knows Vulgr's GitHub App secret only
 * accepts tokens that app issued, so a `gh` token (issued to the GitHub CLI) is not enough there:
 * `vulgr runner login` signs in with the same device flow as the desktop app and keeps the token
 * pair in ~/.vulgr/runner-auth.json, refreshing it when due.
 */

const DEVICE_CODE_URL = 'https://github.com/login/device/code';
const ACCESS_TOKEN_URL = 'https://github.com/login/oauth/access_token';
const DEVICE_GRANT = 'urn:ietf:params:oauth:grant-type:device_code';

export const runnerClientId = () => process.env.GITHUB_CLIENT_ID?.trim() || VULGR_GITHUB_CLIENT_ID;

const post = (url: string, body: Record<string, string>, fetchImpl: typeof fetch) => fetchImpl(url, {
  method: 'POST',
  signal: AbortSignal.timeout(8_000),
  headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
  body: JSON.stringify(body),
});

/** Signs in with GitHub's device flow: shows a code to enter at github.com and waits for it. */
export async function deviceLogin(
  clientId: string,
  show: (code: string, url: string) => void,
  fetchImpl: typeof fetch = fetch,
  sleep = (ms: number) => new Promise<void>((done) => setTimeout(done, ms)),
): Promise<GitHubTokenSet> {
  const res = await post(DEVICE_CODE_URL, { client_id: clientId, scope: 'read:user' }, fetchImpl);
  const start = (await res.json().catch(() => ({}))) as Record<string, any>;
  if (!res.ok || typeof start.device_code !== 'string') throw new Error('GitHub sign-in failed: ' + (start.error_description || start.error || res.status));
  show(String(start.user_code), String(start.verification_uri));
  let interval = (Number(start.interval) || 5) * 1000;
  const deadline = Date.now() + (Number(start.expires_in) || 900) * 1000;
  while (Date.now() < deadline) {
    await sleep(interval);
    const data = (await post(ACCESS_TOKEN_URL, { client_id: clientId, device_code: start.device_code, grant_type: DEVICE_GRANT }, fetchImpl)
      .then((r) => r.json()).catch(() => ({}))) as Record<string, any>;
    const set = tokenSetFrom(data);
    if (set) return set;
    if (data.error === 'slow_down') interval += 5000;
    else if (data.error && data.error !== 'authorization_pending') throw new Error('GitHub sign-in failed: ' + (data.error_description || data.error));
  }
  throw new Error('GitHub sign-in expired; run `vulgr runner login` again.');
}

/** The stored token pair; `token()` refreshes it when it is about to run out. */
export class RunnerSyncAuth {
  private set: GitHubTokenSet | null = null;
  private refreshing: Promise<void> | null = null;

  constructor(private readonly file: string, private readonly clientId: string, private readonly fetchImpl: typeof fetch = fetch) {
    if (existsSync(file)) this.set = tokenSetFrom(JSON.parse(readFileSync(file, 'utf8')));
  }

  get signedIn(): boolean {
    return this.set !== null;
  }

  save(set: GitHubTokenSet): void {
    this.set = set;
    const now = Date.now();
    const seconds = (at?: number) => (at ? Math.max(1, Math.round((at - now) / 1000)) : undefined);
    writeFileSync(this.file, JSON.stringify({
      access_token: set.accessToken, refresh_token: set.refreshToken,
      expires_in: seconds(set.expiresAt), refresh_token_expires_in: seconds(set.refreshExpiresAt),
    }), { mode: 0o600 });
    chmodSync(this.file, 0o600);
  }

  async token(): Promise<string | null> {
    if (this.set && needsRefresh(this.set)) {
      const refreshToken = this.set.refreshToken!;
      this.refreshing ??= refreshTokenSet(this.clientId, refreshToken, this.fetchImpl)
        .then((next) => { if (next) this.save(next); })
        .catch(() => {})
        .finally(() => { this.refreshing = null; });
      await this.refreshing;
    }
    return this.set?.accessToken ?? null;
  }
}
