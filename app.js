// The Testpilot GitHub App. It adds a row of its own to the checks of a commit,
// for each workflow that ran jobs on Testpilot.
import { createHmac, sign, timingSafeEqual } from 'node:crypto';
import { ours } from './badge.js';

// GitHub signs what it sends with a secret that only the two of us know.
export function signed(body, signature, secret) {
  const want = Buffer.from('sha256=' + createHmac('sha256', secret).update(body).digest('hex'));
  const got = Buffer.from(signature ?? '');
  return got.length === want.length && timingSafeEqual(got, want);
}

// pass is how the App proves who it is. It is good for nine minutes.
export function pass(id, key, now = Math.floor(Date.now() / 1000)) {
  const text = [{ alg: 'RS256', typ: 'JWT' }, { iat: now - 60, exp: now + 540, iss: id }]
    .map(part => Buffer.from(JSON.stringify(part)).toString('base64url')).join('.');
  return text + '.' + sign('sha256', text, key).toString('base64url');
}

// tokens keeps the key to each installation until shortly before it expires.
const tokens = new Map();

async function token(call, installation, id, key) {
  const old = tokens.get(installation);
  if (old && old.until > Date.now()) return old.token;
  const { token, expires_at } = await call('POST', `/app/installations/${installation}/access_tokens`, pass(id, key));
  tokens.set(installation, { token, until: Date.parse(expires_at) - 300_000 });
  return token;
}

// judge turns the jobs that ran on Testpilot into a check, or nothing if none did.
export function judge(all) {
  const jobs = all.filter(ours), n = jobs.length;
  if (!n) return;
  const count = `${n} ${n === 1 ? 'job' : 'jobs'} on Testpilot`;
  const summary = '[Testpilot](https://testpilot.ci) turns your own machines into CI runners.';
  if (jobs.some(j => j.status !== 'completed')) return { status: 'in_progress', output: { title: `Running ${count}`, summary } };

  const ended = jobs.map(j => j.conclusion);
  const conclusion = ended.every(c => c === 'success') ? 'success' : ended.every(c => ['success', 'cancelled'].includes(c)) ? 'cancelled' : 'failure';
  const title = { success: `Passed ${count}`, cancelled: `Cancelled ${count}`, failure: `Failed ${ended.filter(c => c !== 'success').length} of ${count}` }[conclusion];
  return { status: 'completed', conclusion, output: { title, summary } };
}

// The jobs of a workflow report in close together. Each workflow run is worked
// on by one at a time, so that its row is not added twice. GitHub's list of
// jobs can be a little behind, so the jobs it said have ended are kept.
const busy = new Map();

export async function report(call, event, id, key) {
  if (!ours(event.workflow_job)) return;
  const line = `${event.repository.full_name}/${event.workflow_job.run_id}`;
  const run = busy.get(line) ?? { turn: Promise.resolve(), ended: [] };
  busy.set(line, run);
  if (event.workflow_job.status === 'completed') run.ended.push(event.workflow_job);
  const turn = run.turn = run.turn.catch(() => {}).then(() => update(call, event, run.ended, id, key));
  try {
    await turn;
  } finally {
    if (run.turn === turn) busy.delete(line);
  }
}

async function update(call, { repository, installation, workflow_job: job }, ended, id, key) {
  const repo = `/repos/${repository.full_name}`;
  const auth = await token(call, installation.id, id, key);

  const jobs = [];
  for (let page = 1, full = true; full && page <= 10; page++) {
    const got = await call('GET', `${repo}/actions/runs/${job.run_id}/jobs?per_page=100&page=${page}`, auth);
    jobs.push(...got.jobs);
    full = got.jobs.length === 100;
  }
  const check = judge(jobs.map(j => ended.find(e => e.id === j.id) ?? j));
  if (!check) return;

  const name = `testpilot / ${job.workflow_name}`;
  const { check_runs } = await call('GET', `${repo}/commits/${job.head_sha}/check-runs?check_name=${encodeURIComponent(name)}&app_id=${id}`, auth);
  const old = check_runs.find(c => c.external_id === String(job.run_id));
  if (old?.status === check.status && (old.conclusion ?? null) === (check.conclusion ?? null)) return;

  // A row that has ended stays as it is. A workflow that runs again gets a
  // new one, which GitHub shows in its place.
  if (old && old.status !== 'completed') return call('PATCH', `${repo}/check-runs/${old.id}`, auth, check);
  return call('POST', `${repo}/check-runs`, auth, {
    ...check, name, head_sha: job.head_sha, external_id: String(job.run_id), details_url: `https://github.com/${repository.full_name}/actions/runs/${job.run_id}`,
  });
}
