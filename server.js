// Serves the badge at /OWNER/REPO/WORKFLOW.yml.
import { createServer } from 'node:http';
import { gzipSync } from 'node:zlib';
import { status, draw } from './badge.js';

// Only plain names are let through, because they go into a GitHub address.
const name = '(?!\\.+/)[\\w.-]+';
const route = new RegExp(`^/(${name})/(${name})/([\\w.-]+\\.ya?ml)$`);

// GITHUB_APP is the client ID and secret of an OAuth app, with a colon between.
// It sees only public repositories, and raises how often GitHub may be asked.
async function api(path) {
  const app = process.env.GITHUB_APP;
  const answer = await fetch('https://api.github.com' + path, {
    headers: { 'user-agent': 'testpilot-badge', ...(app && { authorization: 'Basic ' + btoa(app) }) },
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

if (import.meta.main) server.listen(process.env.PORT || 8080);
