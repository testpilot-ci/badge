import test from 'node:test';
import assert from 'node:assert/strict';
import { createHmac, createPublicKey, generateKeyPairSync, verify } from 'node:crypto';
import { judge, pass, report, signed } from './app.js';
import { server } from './server.js';

const key = generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey.export({ type: 'pkcs8', format: 'pem' });
const us = (conclusion = 'success', status = 'completed') => ({ runner_name: 'testpilot-a', status, conclusion });

for (const [what, jobs, want] of [
  ['none of ours', [{ runner_name: 'GitHub Actions 1', status: 'completed', conclusion: 'failure' }, { runner_name: null }], undefined],
  ['running', [us(), us(null, 'in_progress')], 'Running 2 jobs on Testpilot'],
  ['passed', [us()], 'Passed 1 job on Testpilot'],
  ['failed', [us(), us('failure'), us('cancelled')], 'Failed 2 of 3 jobs on Testpilot'],
  ['cancelled', [us(), us('cancelled')], 'Cancelled 2 jobs on Testpilot'],
]) test(what, () => assert.equal(judge(jobs)?.output.title, want));

test('the pass can be checked with the public key', () => {
  const [head, body, sig] = pass('7', key, 1000).split('.');
  assert.deepEqual(JSON.parse(Buffer.from(body, 'base64url')), { iat: 940, exp: 1540, iss: '7' });
  assert.ok(verify('sha256', head + '.' + body, createPublicKey(key), Buffer.from(sig, 'base64url')));
});

// Stands in for GitHub, with the jobs of one run and the rows it has been given.
function github() {
  const gh = { jobs: [], rows: [], did: [] };
  gh.call = async (method, path, token, body) => {
    await new Promise(setImmediate);
    if (path.endsWith('/access_tokens')) return { token: 't', expires_at: new Date(Date.now() + 3600e3).toISOString() };
    assert.equal(token, 't');
    if (path.includes('/jobs?')) return { jobs: gh.jobs.map((job, id) => ({ id, ...job })) };
    if (method === 'GET') return { check_runs: [...gh.rows].reverse() };
    gh.did.push(method);
    if (method === 'POST') gh.rows.push({ id: gh.rows.length, ...body });
    else Object.assign(gh.rows[path.split('/').at(-1)], body);
  };
  gh.hear = job => report(gh.call, { repository: { full_name: 'o/r' }, installation: { id: 1 }, workflow_job: { run_id: 5, head_sha: 'abc', workflow_name: 'test', ...job } }, '7', key);
  return gh;
}

test('a row is added, ends, and a run that starts again gets another', async () => {
  const gh = github();
  gh.jobs = [us(null, 'in_progress')];
  await gh.hear(us());
  await gh.hear(us());
  gh.jobs = [us()];
  await gh.hear(us());
  await gh.hear(us());
  gh.jobs = [us(null, 'in_progress')];
  await gh.hear(us());
  assert.deepEqual(gh.did, ['POST', 'PATCH', 'POST']);
  assert.equal(gh.rows[0].name, 'testpilot / test');
  assert.equal(gh.rows[0].head_sha, 'abc');
  assert.equal(gh.rows[0].conclusion, 'success');
});

test('jobs that report together add one row', async () => {
  const gh = github();
  gh.jobs = [us(null, 'in_progress'), us(null, 'in_progress')];
  await Promise.all([gh.hear(us()), gh.hear(us()), gh.hear(us())]);
  assert.deepEqual(gh.did, ['POST']);
});

test('jobs that GitHub says have ended are not waited for', async () => {
  const gh = github();
  gh.jobs = [us(null, 'in_progress'), us(null, 'in_progress')];
  await Promise.all([gh.hear({ id: 0, ...us() }), gh.hear({ id: 1, ...us('failure') })]);
  assert.equal(gh.rows[0].output.title, 'Failed 1 of 2 jobs on Testpilot');
});

test('a failure does not hold up the next', async () => {
  const gh = github(), call = gh.call;
  gh.jobs = [us()];
  gh.call = async () => { throw new Error('down'); };
  await assert.rejects(gh.hear(us()));
  gh.call = call;
  await gh.hear(us());
  assert.deepEqual(gh.did, ['POST']);
});

test("another runner's job is ignored", async () => {
  const gh = github();
  gh.jobs = [us()];
  await gh.hear({ runner_name: 'GitHub Actions 1' });
  await gh.hear({ runner_name: null });
  assert.deepEqual(gh.did, []);
});

test('only GitHub is listened to', async t => {
  await new Promise(done => server.listen(0, done));
  t.after(() => { server.close(); delete process.env.HOOK_SECRET; });
  const send = (body, signature) => fetch(`http://127.0.0.1:${server.address().port}/hook`, { method: 'POST', body, headers: { 'x-github-event': 'ping', ...(signature && { 'x-hub-signature-256': signature }) } }).then(r => r.status);
  const by = secret => 'sha256=' + createHmac('sha256', secret).update('{}').digest('hex');
  assert.equal(await send('{}', by('s')), 404);
  process.env.HOOK_SECRET = 's';
  assert.equal(await send('{}', by('s')), 204);
  assert.equal(await send('{}', by('x')), 401);
  assert.equal(await send('{ }', by('s')), 401);
  assert.equal(await send('{}'), 401);
  assert.equal(await send('x'.repeat(2 << 20), by('s')).catch(() => 413), 413);
  assert.ok(!signed('{}', 'sha256=', 's'));
});
