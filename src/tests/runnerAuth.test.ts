import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { deviceLogin, RunnerSyncAuth } from '../cli/runnerAuth.js';

test('the runner signs in with the device flow and keeps a refreshed token', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'vulgr-runner-auth-'));
  try {
    const asked: string[] = [];
    let polls = 0;
    const fetchImpl = (async (url: string, init: RequestInit) => {
      const body = JSON.parse(String(init.body));
      asked.push(url + ' ' + (body.grant_type ?? body.scope));
      if (url.endsWith('/device/code')) return Response.json({ device_code: 'dc', user_code: 'ABCD-1234', verification_uri: 'https://github.com/login/device', interval: 1, expires_in: 60 });
      if (body.grant_type === 'refresh_token') return Response.json({ access_token: 'ghu_second', refresh_token: 'ghr_second', expires_in: 28800 });
      return Response.json(++polls < 2 ? { error: 'authorization_pending' } : { access_token: 'ghu_first', refresh_token: 'ghr_first', expires_in: 60 });
    }) as typeof fetch;

    let shown = '';
    const set = await deviceLogin('Iv-test', (code, url) => { shown = `${url} ${code}`; }, fetchImpl, async () => {});
    assert.equal(shown, 'https://github.com/login/device ABCD-1234');
    assert.equal(set.accessToken, 'ghu_first');

    const file = join(dir, 'runner-auth.json');
    new RunnerSyncAuth(file, 'Iv-test', fetchImpl).save(set);
    if (process.platform !== 'win32') assert.equal(statSync(file).mode & 0o777, 0o600);
    // Read back from disk: the token expires within the refresh margin, so it is renewed and saved.
    const auth = new RunnerSyncAuth(file, 'Iv-test', fetchImpl);
    assert.equal(auth.signedIn, true);
    assert.equal(await auth.token(), 'ghu_second');
    assert.equal(await new RunnerSyncAuth(file, 'Iv-test', fetchImpl).token(), 'ghu_second');
    assert.ok(asked.some((line) => line.endsWith('refresh_token')));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('a refused sign-in stops with GitHub\'s reason', async () => {
  const fetchImpl = (async (url: string) => (url.endsWith('/device/code')
    ? Response.json({ device_code: 'dc', user_code: 'X', verification_uri: 'https://github.com/login/device', interval: 1, expires_in: 60 })
    : Response.json({ error: 'access_denied' }))) as unknown as typeof fetch;
  await assert.rejects(deviceLogin('Iv-test', () => {}, fetchImpl, async () => {}), /access_denied/);
});
