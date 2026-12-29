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

const { isServablePath, isInsideDir } = require('../src/server');

test('only preview extensions are served; anything else is 403', async () => {
  const files = { 'ok.html': Buffer.from('<b>x</b>'), 'secret.bin': Buffer.from('no'), LICENSE: Buffer.from('no') };
  const { server, baseUrl } = await startPreviewServer(async (rel) => files[rel] ?? null);
  try {
    assert.equal((await fetch(`${baseUrl}/ok.html`)).status, 200);
    assert.equal((await fetch(`${baseUrl}/secret.bin`)).status, 403);
    assert.equal((await fetch(`${baseUrl}/LICENSE`)).status, 403);
  } finally {
    server.close();
  }
  assert.equal(isServablePath('a/b.svg'), true);
  assert.equal(isServablePath('a/b.exe'), false);
  assert.equal(isServablePath('noext'), false);
});

test('responses carry nosniff', async () => {
  await withServer(async (base) => {
    const res = await fetch(`${base}/sweep/digest/2026-12-29.html`);
    assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
  });
});

test('isInsideDir resolves .. and rejects escapes', () => {
  const path = require('path');
  assert.equal(isInsideDir('/ws', '/ws/a/b.html'), true);
  assert.equal(isInsideDir('/ws', '/ws'), true);
  assert.equal(isInsideDir('/ws', path.resolve('/ws', '../etc/passwd')), false);
  assert.equal(isInsideDir('/ws', '/ws2/evil.html'), false, 'prefix sibling is not inside');
});

test('HEAD mirrors GET checks (allowlist enforced, empty body)', async () => {
  const files = { 'ok.html': Buffer.from('<b>x</b>'), 'secret.bin': Buffer.from('no') };
  const { server, baseUrl } = await startPreviewServer(async (rel) => files[rel] ?? null);
  try {
    const ok = await fetch(`${baseUrl}/ok.html`, { method: 'HEAD' });
    assert.equal(ok.status, 200);
    assert.equal(await ok.text(), '');
    const denied = await fetch(`${baseUrl}/secret.bin`, { method: 'HEAD' });
    assert.equal(denied.status, 403, 'HEAD must not bypass the allowlist');
  } finally {
    server.close();
  }
});

const http = require('http');

function rawRequest(baseUrl, rawPath, headers = {}) {
  const { hostname, port } = new URL(baseUrl);
  return new Promise((resolve, reject) => {
    const req = http.request({ hostname, port, path: rawPath, headers }, (res) => {
      res.resume();
      res.on('end', () => resolve(res.statusCode));
    });
    req.on('error', reject);
    req.end();
  });
}

test('a foreign Host header is refused (DNS-rebinding defence)', async () => {
  await withServer(async (base) => {
    assert.equal(await rawRequest(base, '/sweep/digest/2026-12-29.html', { Host: 'attacker.example' }), 403);
    assert.equal(await rawRequest(base, '/sweep/digest/2026-12-29.html'), 200, 'our own loopback Host is served');
  });
});

test('a raw traversal path over HTTP is refused, and // is a 400 not a hang', async () => {
  await withServer(async (base) => {
    assert.equal(await rawRequest(base, '/%2e%2e/secret.txt'), 403);
    assert.equal(await rawRequest(base, '/../secret.txt'), 403);
    assert.equal(await rawRequest(base, '//'), 400);
  });
});

test('a forbidden first pick is closed and retried to an allowed port', async () => {
  let picks = 0;
  const { listenOnce } = (() => {
    // Real listen-once, re-implemented here to drive the retry seam.
    const realListenOnce = (server) => new Promise((resolve, reject) => {
      server.once('error', reject);
      server.listen(0, '127.0.0.1', () => resolve(server.address().port));
    });
    return { listenOnce: realListenOnce };
  })();
  const { server, baseUrl } = await startPreviewServer(async () => Buffer.from('x'), {
    forbiddenPorts: [59999],
    _listenOnce: async (srv) => {
      picks++;
      if (picks === 1) return 59999; // pretend the OS picked a forbidden port (nothing was bound)
      return listenOnce(srv);
    },
  });
  try {
    assert.equal(picks, 2, 'first pick was forbidden, second was taken');
    assert.notEqual(new URL(baseUrl).port, '59999');
    assert.equal((await fetch(`${baseUrl}/anything.txt`)).status, 200);
  } finally {
    server.close();
  }
});
