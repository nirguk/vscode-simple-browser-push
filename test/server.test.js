'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { startPreviewServer, safeRelativePath } = require('../src/server');

const FILES = {
  'sweep/digest/2026-12-29.html': Buffer.from('<h1>digest</h1>'),
  'img/logo.svg': Buffer.from('<svg/>'),
};

async function withServer(fn) {
  const { server, baseUrl } = await startPreviewServer(async (rel) => FILES[rel] ?? null);
  try {
    return await fn(baseUrl);
  } finally {
    server.close();
  }
}

test('serves workspace files with content type and no-store', async () => {
  await withServer(async (base) => {
    const res = await fetch(`${base}/sweep/digest/2026-12-29.html`);
    assert.equal(res.status, 200);
    assert.match(res.headers.get('content-type'), /text\/html/);
    assert.equal(res.headers.get('cache-control'), 'no-store');
    assert.equal(await res.text(), '<h1>digest</h1>');
  });
});

test('404 for missing files, 403 for traversal', async () => {
  await withServer(async (base) => {
    assert.equal((await fetch(`${base}/nope.html`)).status, 404);
    // fetch normalizes ../ client-side; send it raw via the path guard instead
    assert.equal(safeRelativePath('/../secret'), null);
    assert.equal(safeRelativePath('/a/%2e%2e/b'), null);
    assert.equal(safeRelativePath('/a/b.html'), 'a/b.html');
  });
});

const { parseForbiddenPorts, isForbidden } = require('../src/server');

test('parseForbiddenPorts accepts numbers and ranges, ignores garbage', () => {
  assert.deepEqual(parseForbiddenPorts([5432, '8000-8010', '9000', 'junk', -1, 70000, 'x-y']), [
    [5432, 5432],
    [8000, 8010],
    [9000, 9000],
  ]);
  assert.deepEqual(parseForbiddenPorts(undefined), []);
});

test('isForbidden honours ranges', () => {
  const ranges = parseForbiddenPorts([5432, '8000-8010']);
  assert.equal(isForbidden(5432, ranges), true);
  assert.equal(isForbidden(8005, ranges), true);
  assert.equal(isForbidden(8011, ranges), false);
});

test('startPreviewServer refuses when every port is forbidden', async () => {
  await assert.rejects(
    startPreviewServer(async () => null, { forbiddenPorts: ['1-65535'], maxAttempts: 3 }),
    /no usable port/
  );
});
