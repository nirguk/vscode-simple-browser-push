// Loopback file server for path signals — no VS Code APIs here.
//
// Why the extension serves files itself (0.2.0+): a container-side server
// forces a manual port forward in VS Code, and window reloads drop it.
// A UI extension, by contrast, already runs on the user's desktop: if it
// serves the workspace file (read via vscode.workspace.fs) on an ephemeral
// loopback port, Simple Browser can always reach it — zero human steps.
//
// Trust boundary, stated plainly: binds 127.0.0.1 only, GET/HEAD only,
// Host must be our own loopback origin, and only paths that stay inside
// the workspace (no ".." segments, no absolute paths). Anyone who can write the signal file could already write
// workspace files, so serving them to loopback adds no new exposure.

'use strict';

const http = require('http');
const path = require('path');

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.htm': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.md': 'text/markdown; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
};

// Returns a normalized workspace-relative posix path, or null if the
// request tries to escape the workspace.
function safeRelativePath(urlPath) {
  let decoded;
  try {
    decoded = decodeURIComponent(urlPath);
  } catch (_) {
    return null;
  }
  const segments = decoded.split('/').filter((s) => s !== '' && s !== '.');
  if (segments.some((s) => s === '..') || decoded.includes('\\')) {
    return null;
  }
  return segments.join('/');
}

// Only preview-appropriate extensions are served at all. Anything else
// (binaries, extensionless files, dotfiles) is refused — a path signal
// naming it gets a 403, never its bytes.
function isServablePath(relPath) {
  const dot = relPath.lastIndexOf('.');
  if (dot < 0) return false;
  return Object.prototype.hasOwnProperty.call(MIME, relPath.slice(dot).toLowerCase());
}

// String-level containment, used where a real filesystem path is available
// (local workspaces). Remote workspaces cannot be canonicalized through
// the VS Code API — see the security note in README.md.
function isInsideDir(root, candidate) {
  const resolvedRoot = path.resolve(root);
  const resolvedCandidate = path.resolve(candidate);
  return resolvedCandidate === resolvedRoot || resolvedCandidate.startsWith(resolvedRoot + path.sep);
}

function contentTypeFor(relPath) {
  const dot = relPath.lastIndexOf('.');
  const ext = dot >= 0 ? relPath.slice(dot).toLowerCase() : '';
  return MIME[ext] || 'application/octet-stream';
}

// readWorkspaceFile(relPath) -> Promise<Buffer|null>
function createPreviewServer(readWorkspaceFile) {
  let server;
  server = http.createServer(async (req, res) => {
    // Host check (DNS-rebinding defence): a hostile website that somehow
    // learns the ephemeral port must not be able to read workspace files
    // through it. Only our own loopback origin, on the listening port,
    // may be served. (A unit caller that never listens gets no port and
    // therefore serves nothing.)
    const address = server.address();
    const expectedHost = address ? `127.0.0.1:${address.port}` : null;
    if (!expectedHost || req.headers.host !== expectedHost) {
      res.writeHead(403).end('forbidden host');
      return;
    }
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.writeHead(405).end();
      return;
    }
    let relPath;
    try {
      relPath = safeRelativePath(new URL(req.url, 'http://127.0.0.1').pathname);
    } catch (_) {
      res.writeHead(400).end('bad request');
      return;
    }
    // Defence in depth: the URL parser normalises dot-segments away
    // ("/../x" and "/%2e%2e/x" both become "/x"), so also run the guard
    // over the raw request path — a traversal attempt is refused 403
    // outright instead of being silently rewritten into the workspace.
    if (relPath && typeof req.url === 'string' && req.url.startsWith('/')) {
      const rawPath = req.url.split('?')[0].split('#')[0];
      if (safeRelativePath(rawPath) === null) relPath = null;
    }
    if (!relPath || !isServablePath(relPath)) {
      res.writeHead(403).end('forbidden');
      return;
    }
    let body;
    try {
      body = await readWorkspaceFile(relPath);
    } catch (_) {
      body = null;
    }
    if (!body) {
      res.writeHead(404).end('not found in workspace');
      return;
    }
    res.writeHead(200, {
      'Content-Type': contentTypeFor(relPath),
      'Content-Length': body.length,
      'Cache-Control': 'no-store', // re-rendered digests must never serve stale
      'X-Content-Type-Options': 'nosniff',
    });
    res.end(req.method === 'HEAD' ? undefined : body);
  });
  return server;
}

// User-declared forbidden ports: "free" is not the same as "acceptable".
// The OS never reuses an in-use port, but a user (or their project
// settings) may still keep specific ports clear for their own services.
// Entries are numbers or "lo-hi" range strings, e.g. [5432, "8000-8010"].
function parseForbiddenEntry(entry) {
  if (typeof entry === 'number' && Number.isInteger(entry) && entry >= 1 && entry <= 65535) {
    return [entry, entry];
  }
  if (typeof entry === 'string') {
    const m = entry.trim().match(/^(\d{1,5})(?:-(\d{1,5}))?$/);
    if (m) {
      const lo = Number(m[1]);
      const hi = m[2] ? Number(m[2]) : lo;
      if (lo >= 1 && hi <= 65535 && lo <= hi) return [lo, hi];
    }
  }
  return null;
}

function parseForbiddenPorts(entries) {
  // Malformed entries are ignored: a typo must never break previewing.
  // (bridge.js surfaces them once via a warning — see invalidForbiddenEntries.)
  const ranges = [];
  for (const entry of Array.isArray(entries) ? entries : []) {
    const parsed = parseForbiddenEntry(entry);
    if (parsed) ranges.push(parsed);
  }
  return ranges;
}

function invalidForbiddenEntries(entries) {
  return (Array.isArray(entries) ? entries : []).filter((entry) => parseForbiddenEntry(entry) === null);
}

function isForbidden(port, ranges) {
  return ranges.some(([lo, hi]) => port >= lo && port <= hi);
}

function listenOnce(server) {
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => resolve(server.address().port));
  });
}

// Starts listening on an ephemeral loopback port the OS picks; if that port
// is user-forbidden, closes and retries with a fresh one (bounded).
// Resolves {server, baseUrl}.
async function startPreviewServer(readWorkspaceFile, options = {}) {
  const forbidden = parseForbiddenPorts(options.forbiddenPorts);
  const maxAttempts = options.maxAttempts ?? 10;
  // Test seam: options._listenOnce replaces the real listen-once step so
  // the forbidden-port retry can be driven deterministically.
  const listen = options._listenOnce || listenOnce;
  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    const server = createPreviewServer(readWorkspaceFile);
    const port = await listen(server);
    if (!isForbidden(port, forbidden)) {
      return { server, baseUrl: `http://127.0.0.1:${port}` };
    }
    await new Promise((resolve) => server.close(resolve));
  }
  throw new Error(`simple-browser-push: no usable port after ${maxAttempts} tries (all user-forbidden)`);
}

module.exports = { createPreviewServer, startPreviewServer, safeRelativePath, contentTypeFor, isServablePath, isInsideDir, parseForbiddenPorts, isForbidden, invalidForbiddenEntries };
