import { test } from 'node:test';
import assert from 'node:assert/strict';
import { GitHubRepositoryClient } from '../engine/githubRepository.js';
import { LinearClient, validLinearIdentifier, validLinearKey } from '../engine/linearClient.js';

const repo = { name: 'owner/project', root: '/project', branch: 'main', remote: 'origin' };
const sha = 'a'.repeat(40);
const signal = new AbortController().signal;

function github(routes: Record<string, unknown>) {
  const fetcher: typeof fetch = async (input) => {
    const path = String(input).replace('https://api.github.com/repos/owner/project', '');
    return path in routes ? Response.json(routes[path]) : new Response(null, { status: 404 });
  };
  return new GitHubRepositoryClient(async () => 'token', fetcher, async () => null);
}

const pull = {
  number: 5, title: 'Add search', body: 'Adds search.', state: 'open', draft: false, updated_at: '2026-12-18T10:00:00Z',
  head: { ref: 'search', sha }, base: { ref: 'main' },
};

test('a pull request task carries review comments, reviews and failing checks at the head commit', async () => {
  const client = github({
    '/pulls/5': pull,
    '/pulls/5/comments?per_page=100': [{ body: 'Handle empty queries', user: { login: 'rev' }, path: 'src/search.ts', line: 12 }],
    '/pulls/5/reviews?per_page=100': [
      { body: '', user: { login: 'rev' }, state: 'CHANGES_REQUESTED' },
      { body: '', user: { login: 'bot' }, state: 'COMMENTED' },
    ],
    '/issues/5/comments?per_page=50': [{ body: 'token ghp_' + 'x'.repeat(30), user: { login: 'someone' } }],
    ['/commits/' + sha + '/check-runs?per_page=100']: { check_runs: [
      { name: 'unit tests', conclusion: 'failure' }, { name: 'lint', conclusion: 'success' },
    ] },
  });
  const task = await client.task(repo, { kind: 'pull', repository: 'owner/project', number: 5 }, signal);
  assert.equal(task.revision, sha);
  assert.match(task.context, /Pull request #5 · Add search/);
  assert.match(task.context, /Comment by @rev on src\/search\.ts:12:\nHandle empty queries/);
  assert.match(task.context, /Review by @rev \(changes requested\)/);
  assert.doesNotMatch(task.context, /@bot/, 'empty plain comments are left out');
  assert.match(task.context, /Failing checks: unit tests$/m);
  assert.doesNotMatch(task.context, /ghp_x/, 'tokens in comments are redacted');
});

test('a pull request task still works when reviews or checks cannot be read, and refuses closed ones', async () => {
  const task = await github({ '/pulls/5': pull }).task(repo, { kind: 'pull', repository: 'owner/project', number: 5 }, signal);
  assert.match(task.context, /Adds search\./);
  await assert.rejects(
    github({ '/pulls/5': { ...pull, state: 'closed' } }).task(repo, { kind: 'pull', repository: 'owner/project', number: 5 }, signal),
    /pull-not-open/,
  );
  await assert.rejects(
    github({}).task(repo, { kind: 'pull', repository: 'other/project', number: 5 }, signal),
    /repository-changed/,
  );
});

test('repository status lists open pull requests', async () => {
  const client = github({
    '/actions/runs?per_page=25': { workflow_runs: [] },
    '/issues?state=open&sort=updated&per_page=50': [],
    '/pulls?state=open&sort=updated&direction=desc&per_page=25': [{
      ...pull, draft: true, created_at: '2026-12-17T08:00:00Z', user: { login: 'maya', avatar_url: 'https://elsewhere.test/maya.png' },
    }],
  });
  const status = await client.status(repo);
  assert.deepEqual(status.pulls.items, [{
    number: 5, title: 'Add search', branch: 'search', draft: true, updatedAt: pull.updated_at,
    url: 'https://github.com/owner/project/pull/5',
    // Only GitHub's own pictures are passed on.
    author: 'maya', avatar: undefined, base: 'main', createdAt: '2026-12-17T08:00:00Z', sha: pull.head.sha,
  }]);
});

function linear(reply: (body: { query: string; variables: Record<string, unknown> }) => Response) {
  const seen: Array<string | null> = [];
  const fetcher: typeof fetch = async (_input, init) => {
    seen.push(new Headers(init?.headers).get('authorization'));
    return reply(JSON.parse(String(init?.body)));
  };
  return { client: new LinearClient('lin_api_key', fetcher), seen };
}

test('Linear keys and identifiers are checked before use', () => {
  assert.ok(validLinearKey('lin_api_' + 'a1'.repeat(15)));
  assert.ok(!validLinearKey('lin_oauth_' + 'a'.repeat(30)));
  assert.ok(!validLinearKey('lin_api_short'));
  assert.ok(validLinearIdentifier('ENG-123'));
  assert.ok(!validLinearIdentifier('eng-123'));
  assert.ok(!validLinearIdentifier('ENG-12; drop'));
});

test('Linear lists assigned issues with the raw key as authorization', async () => {
  const { client, seen } = linear(() => Response.json({ data: { viewer: { assignedIssues: { nodes: [{
    identifier: 'ENG-7', title: 'Fix login', url: 'https://linear.app/acme/issue/ENG-7', updatedAt: '2026-12-18T09:00:00Z',
    createdAt: '2026-12-17T09:00:00Z', description: '**Safari** only.', priority: 2, project: { name: 'Sign-in' },
    state: { name: 'In Progress', type: 'started', color: '#F2C94C', position: 2 }, team: { key: 'ENG' },
    labels: { nodes: [{ name: 'bug', color: '#eb5757' }, { name: 'odd', color: 'url(x)' }] },
  }] } } } }));
  assert.deepEqual(await client.assignedIssues(), [{
    identifier: 'ENG-7', title: 'Fix login', state: 'In Progress', stateType: 'started', stateColor: '#f2c94c', statePosition: 2, team: 'ENG',
    priority: 2, project: 'Sign-in', labels: [{ name: 'bug', color: '#eb5757' }, { name: 'odd', color: undefined }],
    body: '**Safari** only.', summary: 'Safari only.',
    createdAt: '2026-12-17T09:00:00Z', updatedAt: '2026-12-18T09:00:00Z', url: 'https://linear.app/acme/issue/ENG-7',
  }]);
  assert.deepEqual(seen, ['lin_api_key']);
});

test('a Linear task carries the description and comments, and maps Linear errors', async () => {
  const { client } = linear(({ variables }) => {
    assert.equal(variables.id, 'ENG-7');
    return Response.json({ data: { issue: {
      identifier: 'ENG-7', title: 'Fix login', url: 'https://linear.app/acme/issue/ENG-7', updatedAt: '2026-12-18T09:00:00Z',
      description: 'Login fails on Safari.', state: { name: 'Todo' }, labels: { nodes: [{ name: 'bug' }] },
      comments: { nodes: [{ body: 'Repro: private window', user: { name: 'Dana' } }] },
    } } });
  });
  const task = await client.task('ENG-7', signal);
  assert.match(task.context, /Linear issue ENG-7 · Fix login/);
  assert.match(task.context, /State: Todo · Labels: bug/);
  assert.match(task.context, /Comment by Dana:\nRepro: private window/);

  await assert.rejects(client.task('bad id', signal), /invalid-linear-issue/);
  const denied = linear(() => Response.json({ errors: [{ extensions: { code: 'AUTHENTICATION_ERROR' } }] }, { status: 400 }));
  await assert.rejects(denied.client.viewer(), /linear-auth/);
  const missing = linear(() => Response.json({ data: { issue: null } }));
  await assert.rejects(missing.client.task('ENG-8', signal), /invalid-linear-issue/);
});
