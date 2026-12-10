// Serves the badge at /OWNER/REPO/WORKFLOW.yml, and hears from GitHub at /hook.
import { createServer } from 'node:http';
import { gzipSync } from 'node:zlib';
import { status, draw } from './badge.js';
import { report, signed } from './app.js';

// Only plain names are let through, because they go into a GitHub address.
const name = '(?!\\.+/)[\\w.-]+';
const route = new RegExp(`^/(${name})/(${name})/([\\w.-]+\\.ya?ml)$`);

// GITHUB_APP is the client ID and secret of an OAuth app, with a colon between.
// It sees only public repositories, and raises how often GitHub may be asked.
const api = path => call('GET', path);

async function call(method, path, token, body) {
  const app = process.env.GITHUB_APP;
  const authorization = token ? 'Bearer ' + token : app && 'Basic ' + btoa(app);
  const answer = await fetch('https://api.github.com' + path, {
    method,
    headers: { 'user-agent': 'testpilot-badge', ...(authorization && { authorization }) },
    body: body && JSON.stringify(body),
    signal: AbortSignal.timeout(5000),
  });
  if (!answer.ok) throw new Error(`GitHub answered ${answer.status} for ${path}. ${await answer.text()}`);
  return answer.json();
}

// Answers are kept for a moment, so a popular badge asks GitHub only once.
const keep = 30_000, most = 10_000, known = new Map();

function look(path, owner, repo, workflow) {
  const old = known.get(path);
  if (old && Date.now() - old.at < keep) return old.status;
  if (known.size >= most) known.clear();
  const found = status(api, owner, repo, workflow).catch(err => {
    console.error(err.message);
    return 'disabled';
  });
  known.set(path, { at: Date.now(), status: found });
  return found;
}

export const server = createServer(async (request, response) => {
  const path = request.url.split('?')[0];
  if (path === '/hook') return hook(request, response);
  const [, ...workflow] = path.match(route) ?? [];
  if (!workflow.length) return response.writeHead(302, { location: 'https://testpilot.ci/#badge' }).end();

  // GitHub keeps a copy of every image in a README unless told not to.
  const headers = { 'content-type': 'image/svg+xml; charset=utf-8', 'cache-control': 'no-cache, no-store, max-age=0', vary: 'accept-encoding' };
  let badge = draw(await look(path.toLowerCase(), ...workflow));
  if (/\bgzip\b/.test(request.headers['accept-encoding'])) {
    headers['content-encoding'] = 'gzip';
    badge = gzipSync(badge);
  }
  response.writeHead(200, headers).end(badge);
});

// hook hears of every job as it starts and ends.
async function hook(request, response) {
  const { APP_ID, APP_KEY, HOOK_SECRET } = process.env;
  const done = code => response.writeHead(code).end();
  if (request.method !== 'POST' || !HOOK_SECRET) return done(404);
  try {
    const parts = [];
    let size = 0;
    for await (const part of request) {
      if ((size += part.length) > 1 << 20) return done(413);
      parts.push(part);
    }
    const body = Buffer.concat(parts);
    if (!signed(body, request.headers['x-hub-signature-256'], HOOK_SECRET)) return done(401);
    if (request.headers['x-github-event'] === 'workflow_job') await report(call, JSON.parse(body), APP_ID, APP_KEY);
    done(204);
  } catch (err) {
    console.error(err.message);
    done(500);
  }
}

if (import.meta.main) server.listen(process.env.PORT || 8080);
