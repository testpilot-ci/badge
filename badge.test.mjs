import test from 'node:test';
import assert from 'node:assert/strict';
import badge from './netlify/functions/badge.mjs';

const ask = path => badge(new Request('https://badge.testpilot.ci' + path));

// Stands in for GitHub, and keeps the address it was asked for.
let asked;
const github = (body, code = 200) => {
  asked = undefined;
  globalThis.fetch = async url => {
    asked = url;
    return new Response(body, { status: code });
  };
};

for (const [what, color, ...answer] of [
  ['a passing workflow is green', '#3fb950', '<svg><title>test - passing</title></svg>'],
  ['a failing workflow is red', '#f85149', '<svg><title>test - failing</title></svg>'],
  ['a name with a dash is read past', '#f85149', '<svg><title>passing - test - failing</title></svg>'],
  ['a workflow yet to run is yellow', '#d29922', '<svg><title>test - no status</title></svg>'],
  ['a missing workflow is yellow', '#d29922', 'Not Found', 404],
]) {
  test(what, async () => {
    github(...answer);
    const got = await ask('/owner/repo.js/test.yml');
    assert.equal(asked, 'https://github.com/owner/repo.js/actions/workflows/test.yml/badge.svg');
    assert.match(got.headers.get('content-type'), /svg/);
    assert.match(await got.text(), new RegExp(`fill="${color}"`));
  });
}

test('GitHub being down is yellow', async () => {
  globalThis.fetch = async () => { throw new Error('down'); };
  assert.match(await (await ask('/owner/repo/test.yml')).text(), /#d29922/);
});

for (const path of ['/', '/owner', '/owner/repo', '/owner/repo/test.txt', '/a/b/c/test.yml', '/owner/%2e%2e/test.yml', '/owner/.../test.yml', '/owner/re%2fpo/test.yml', '/owner/re@po/test.yml']) {
  test(`${path} goes to the website`, async () => {
    github('');
    const got = await ask(path);
    assert.equal(got.status, 302);
    assert.equal(asked, undefined);
  });
}
