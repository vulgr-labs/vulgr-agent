import test from 'node:test';
import assert from 'node:assert/strict';
import { mergePull, sendBackPull } from '../engine/pullActions.js';

const repo = { root: '/work/rider-app', name: 'owner/rider-app', remote: 'origin' };
const sha = 'a'.repeat(40);

/** Notes the commands; `fails` says what gh or git answers with. */
function runner(fails: (args: string[]) => object | undefined = () => undefined) {
  const ran: string[] = [];
  return {
    ran,
    run: async (command: string, args: string[], cwd: string) => {
      assert.equal(cwd, repo.root);
      ran.push([command, ...args].join(' '));
      const error = fails(args);
      if (error) throw Object.assign(new Error('failed'), error);
    },
  };
}

test('a merge is tied to the commit that was shown, then the base branch is fetched', async () => {
  const { ran, run } = runner();
  await mergePull(repo, 31, sha, 'main', run);
  assert.deepEqual(ran, [
    `gh pr merge 31 --repo owner/rider-app --squash --match-head-commit ${sha}`,
    'git fetch --no-tags --no-recurse-submodules --no-write-fetch-head -- origin refs/heads/main',
  ]);
  await assert.rejects(mergePull(repo, 31, 'main', 'main', run), /invalid-pull/);
  await assert.rejects(mergePull(repo, -1, sha, 'main', run), /invalid-pull/);
  assert.equal(ran.length, 2);
});

test('a merge counts even when the fetch after it fails, and a refused one says why', async () => {
  await mergePull(repo, 31, sha, 'main', runner((args) => (args[0] === 'fetch' ? { stderr: 'offline' } : undefined)).run);
  const refused = runner(() => ({ stderr: 'X Pull request #31 is not mergeable\nthe base branch policy prohibits the merge\n' }));
  await assert.rejects(mergePull(repo, 31, sha, 'main', refused.run), /policy prohibits the merge/);
  assert.equal(refused.ran.length, 1);
  await assert.rejects(mergePull(repo, 31, sha, null, runner(() => ({ code: 'ENOENT' })).run), /pull-needs-gh/);
  await assert.rejects(mergePull(repo, 31, sha, null, runner(() => ({ stderr: 'To get started with GitHub CLI, please run:  gh auth login' })).run), /pull-needs-gh/);
});

test('sending back asks for changes, or comments on one’s own pull request', async () => {
  const theirs = runner();
  assert.equal(await sendBackPull(repo, 32, '  Make the button large ', theirs.run), 'review');
  assert.deepEqual(theirs.ran, ['gh pr review 32 --repo owner/rider-app --request-changes --body Make the button large']);

  const own = runner((args) => (args[1] === 'review' ? { stderr: 'failed to create review: GraphQL: Review Can not request changes on your own pull request (addPullRequestReview)' } : undefined));
  assert.equal(await sendBackPull(repo, 32, '--draft', own.run), 'comment');
  assert.equal(own.ran[1], 'gh pr comment 32 --repo owner/rider-app --body --draft');

  const { ran, run } = runner(() => ({ stderr: 'HTTP 403: Resource not accessible' }));
  await assert.rejects(sendBackPull(repo, 32, 'Again', run), /HTTP 403/);
  assert.equal(ran.length, 1);
  await assert.rejects(sendBackPull(repo, 32, '   ', run), /invalid-pull-note/);
  assert.equal(ran.length, 1);
});
