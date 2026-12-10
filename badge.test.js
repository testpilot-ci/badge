import test from 'node:test';
import assert from 'node:assert/strict';
import { status, draw } from './badge.js';
import { server } from './server.js';

// Stands in for GitHub. Each run is its jobs, newest run first.
const github = runs => async path => {
  if (path === '/repos/o/r') return { default_branch: 'a/b', full_name: 'o/r' };
  if (path.includes('/workflows/')) {
    assert.match(path, /branch=a%2Fb$/);
    return { workflow_runs: runs.map((run, id) => ({ id, status: 'completed', conclusion: 'success', head_repository: { full_name: 'o/r' }, ...run })) };
  }
  return { jobs: runs[path.match(/runs\/(\d+)/)[1]].jobs };
};
const us = (conclusion = 'success', status = 'completed') => ({ runner_name: 'testpilot-srv-linux-0-abc', status, conclusion });
const them = (conclusion = 'success') => ({ runner_name: 'GitHub Actions 7', status: 'completed', conclusion });
const waiting = { runner_name: null, status: 'queued', conclusion: null };

for (const [what, want, ...runs] of [
  ['all passed', 'passing', { jobs: [us(), us()] }],
  ['one failed', 'failing', { jobs: [us(), us('failure')] }],
  ['one timed out', 'failing', { jobs: [us('timed_out')] }],
  ['one is running', 'running', { jobs: [us(), us(null, 'in_progress')], status: 'in_progress' }],
  ['a skipped job does not count', 'passing', { jobs: [us(), us('skipped')] }],
  ["another runner's failure does not count", 'passing', { jobs: [us(), them('failure')] }],
  ['nothing ran on Testpilot', 'disabled', { jobs: [them()] }],
  ['no longer on Testpilot', 'disabled', { jobs: [them()] }, { jobs: [us()] }],
  ['never ran', 'disabled'],
  ['still waiting, so the run before counts', 'failing', { jobs: [waiting], status: 'queued' }, { jobs: [us('failure')] }],
  ['cancelled, so the run before counts', 'passing', { jobs: [us('cancelled')], conclusion: 'cancelled' }, { jobs: [us()] }],
  ["a fork's run does not count", 'passing', { jobs: [us('failure')], head_repository: { full_name: 'x/r' } }, { jobs: [us()] }],
  ['a name that only looks like ours', 'disabled', { jobs: [{ ...us(), runner_name: 'my-testpilot-1' }] }],
]) {
  test(what, async () => assert.equal(await status(github(runs), 'o', 'r', 'test.yml'), want));
}

test('a disabled badge is gray', () => assert.match(draw('disabled'), /<g fill="#8b949e">[^]*fill="#6e7681"/));
test('a passing badge is green', () => assert.match(draw('passing'), /<g fill="#fff">[^]*fill="#3fb950"/));

test('the server', async t => {
  const real = globalThis.fetch;
  await new Promise(done => server.listen(0, done));
  t.after(() => { globalThis.fetch = real; server.close(); });
  let calls = 0;
  globalThis.fetch = async () => { calls++; return new Response('', { status: 404 }); };
  const ask = path => real(`http://127.0.0.1:${server.address().port}${path}`, { redirect: 'manual' });

  for (let i = 0; i < 2; i++) {
    const got = await ask('/o/r.js/test.yml?x=1');
    assert.match(got.headers.get('content-type'), /svg/);
    assert.match(await got.text(), /Testpilot disabled/);
  }
  assert.equal(calls, 1);

  for (const path of ['/', '/o', '/o/r', '/o/r/test.txt', '/a/b/c/test.yml', '/o/%2e%2e/test.yml', '/o/.../test.yml', '/o/r%2fx/test.yml']) {
    assert.equal((await ask(path)).status, 302, path);
  }
  assert.equal(calls, 1);
});
