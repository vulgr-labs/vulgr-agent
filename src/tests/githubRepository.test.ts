import { test } from 'node:test';
import assert from 'node:assert/strict';
import { GitHubRepositoryClient, githubRepositoryName } from '../engine/githubRepository.js';

const repo = { name: 'owner/project', root: '/project', branch: 'main', remote: 'origin' };
const api = 'https://api.github.com/repos/owner/project';
const updated_at = '2026-11-18T10:00:00Z';
const sha = '4'.repeat(40);
const run = {
  id: 80, run_number: 14, run_attempt: 2, name: 'CI', head_branch: 'main', head_sha: sha,
  status: 'completed', conclusion: 'failure', updated_at,
};
const jobs = { jobs: [{
  id: 310, name: 'Windows tests', status: 'completed', conclusion: 'failure',
  steps: [{ name: 'Unit tests', conclusion: 'failure' }],
}] };

test('GitHub repository names are read from GitHub SSH and HTTPS remotes', () => {
  assert.equal(githubRepositoryName('git@github.com:owner/project.git'), repo.name);
  assert.equal(githubRepositoryName('ssh://git@github.com:22/owner/project'), repo.name);
  assert.equal(githubRepositoryName('https://github.com/owner/project.git/'), repo.name);
  assert.equal(githubRepositoryName('https://other.host/github.com/owner/project'), null);
  assert.equal(githubRepositoryName('https://github.com.attacker.test/owner/project'), null);
});

test('repository status falls back to gh, and excludes pull requests from Issues', async () => {
  const fetcher: typeof fetch = async (input, init) => {
    const auth = new Headers(init?.headers).get('authorization');
    if (auth === 'Bearer vulgr') return new Response(null, { status: 403 });
    assert.equal(auth, 'Bearer gh');
    return String(input).includes('/actions/runs?')
      ? Response.json({ workflow_runs: [run] })
      : Response.json([
        { number: 6, title: 'Bug', updated_at },
        { number: 7, title: 'Fix', updated_at, pull_request: {} },
      ]);
  };
  const client = new GitHubRepositoryClient(async () => 'vulgr', fetcher, async () => 'gh');
  const status = await client.status(repo);
  assert.equal(status.workflows.items[0]?.attempt, 2);
  assert.deepEqual(status.issues.items.map(({ number }) => number), [6]);
});

test('a renamed repository follows only redirects within the GitHub API', async () => {
  const fetcher: typeof fetch = async (input, init) => {
    const url = String(input);
    if (url.includes('/repositories/12/actions/')) {
      assert.equal(new Headers(init?.headers).get('authorization'), 'Bearer vulgr');
      return Response.json({ workflow_runs: [run] });
    }
    if (url === api + '/actions/runs?per_page=25') {
      return new Response(null, { status: 301, headers: { Location: 'https://api.github.com/repositories/12/actions/runs?per_page=25' } });
    }
    if (url.startsWith(api + '/issues?')) {
      return new Response(null, { status: 301, headers: { Location: 'https://elsewhere.test/issues' } });
    }
    assert.fail('Unexpected endpoint ' + url);
  };
  const client = new GitHubRepositoryClient(async () => 'vulgr', fetcher);
  const status = await client.status(repo);
  assert.equal(status.workflows.items[0]?.id, 80);
  assert.equal(status.issues.error, 'github-request-failed');
});

test('delegation uses the issue body from the selected repository', async () => {
  const fetcher: typeof fetch = async (input) => {
    assert.equal(String(input), api + '/issues/6');
    return Response.json({ number: 6, title: 'Broken build', body: 'Build fails on Windows.' });
  };
  const client = new GitHubRepositoryClient(async () => null, fetcher);
  const signal = new AbortController().signal;
  const source = { kind: 'issue', repository: repo.name, number: 6 } as const;
  const task = await client.task(repo, source, signal);
  assert.match(task.context, /Issue #6/);
  assert.match(task.context, /Build fails on Windows/);
  await assert.rejects(client.task(repo, { ...source, repository: 'other/project' }, signal), /repository-changed/);
});

test('CI task uses the selected attempt and downloads redacted logs without passing the GitHub token', async () => {
  const logLocation = 'https://test.results-receiver.actions.githubusercontent.com/logs/file?signature=temporary';
  const secret = 'ghp_' + 'a'.repeat(32);
  const fetcher: typeof fetch = async (input, init) => {
    const url = String(input);
    const auth = new Headers(init?.headers).get('authorization');
    if (url === logLocation) {
      assert.equal(auth, null);
      return new Response('Error: tests failed\nGITHUB_TOKEN=' + secret);
    }
    assert.equal(auth, 'Bearer vulgr');
    if (url === api + '/actions/runs/80/attempts/2') return Response.json(run);
    if (url === api + '/actions/runs/80/attempts/2/jobs?per_page=100') return Response.json(jobs);
    if (url === api + '/actions/jobs/310/logs') {
      assert.equal(init?.redirect, 'manual');
      return new Response(null, { status: 302, headers: { Location: logLocation } });
    }
    assert.fail('Unexpected endpoint ' + url);
  };
  const client = new GitHubRepositoryClient(async () => 'vulgr', fetcher);
  const task = { kind: 'workflow', repository: repo.name, runId: 80, attempt: 2, jobId: 310 } as const;
  const result = await client.task(repo, task, new AbortController().signal);
  assert.equal(result.revision, sha);
  assert.match(result.context, /Unit tests/);
  assert.match(result.context, /Error: tests failed/);
  assert.match(result.context, /\[redacted\]/);
  assert.doesNotMatch(result.context, new RegExp(secret));
  await assert.rejects(client.task(repo, { ...task, jobId: 99 }, new AbortController().signal), /workflow-not-failed/);
});
