// Pure signal logic for Simple Browser Push — no VS Code APIs here, so this
// file is unit-testable with plain `node --test`.
//
// A signal is a small JSON file an agent (or any script) writes into the
// workspace, e.g. .vscode/preview-push.json:
//
//   { "path": "sweep/digest/2026-12-29.html",   // preferred: extension serves it
//     "title": "2026-12-29",          // optional, shown in a toast
//     "ts": 1798541571 }              // optional, dedupe key with the target
//
//   { "url": "https://example.com/page.html", ... }   // legacy: opened as-is
//
// Either form may carry "endsAt": <epoch ms> to pin a timed page's
// deadline from the agent's clock (used by the demo driver; preserved
// across repushes to the same panel).
//
// Either form may carry "openMode": "new" | "replace" as a per-push
// override of the setting, and "panelKey": "<id>" to address one specific
// panel this extension created earlier (repush-to-front). Anything
// unrecognized is ignored.
//
// parseSignal returns null for anything unusable (half-written file,
// missing/non-http(s) URL) so the caller can simply ignore that write —
// the next write will be parsed afresh.

'use strict';

function parseEndsAt(data) {
  return typeof data.endsAt === 'number' && Number.isFinite(data.endsAt) && data.endsAt > 0
    ? Math.floor(data.endsAt)
    : undefined;
}

function parsePanelKey(data) {
  return typeof data.panelKey === 'string' && /^[A-Za-z0-9_-]{1,64}$/.test(data.panelKey)
    ? data.panelKey
    : undefined;
}

function parseOpenMode(data) {
  return data.openMode === 'new' || data.openMode === 'replace' ? data.openMode : undefined;
}

function parseSignal(text) {
  let data;
  try {
    data = JSON.parse(text);
  } catch (_) {
    return null;
  }
  if (!data || typeof data !== 'object') {
    return null;
  }
  const title = typeof data.title === 'string' && data.title ? data.title : null;
  if (typeof data.path === 'string' && data.path) {
    // Workspace-relative only: no absolute paths, no traversal.
    const segments = data.path.split('/').filter((s) => s !== '' && s !== '.');
    if (segments.length === 0 || segments.some((s) => s === '..') || data.path.startsWith('/') || data.path.includes('\\')) {
      return null;
    }
    const relPath = segments.join('/');
    return {
      path: relPath,
      ts: data.ts ?? null,
      title: title || relPath,
      // Optional per-push override of the openMode setting. Anything
      // unrecognized is dropped — settings remain the authority.
      openMode: parseOpenMode(data),
      panelKey: parsePanelKey(data),
      endsAt: parseEndsAt(data),
      // Dedupe identity: the same write must not re-open the browser tab.
      key: `${data.ts ?? ''}|path:${relPath}${parsePanelKey(data) ? `|key:${parsePanelKey(data)}` : ''}`,
    };
  }
  if (typeof data.url !== 'string') {
    return null;
  }
  let parsed;
  try {
    parsed = new URL(data.url);
  } catch (_) {
    return null;
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return null;
  }
  return {
    url: data.url,
    ts: data.ts ?? null,
    title: title || parsed.pathname,
    openMode: parseOpenMode(data),
    panelKey: parsePanelKey(data),
    endsAt: parseEndsAt(data),
    key: `${data.ts ?? ''}|${data.url}${parsePanelKey(data) ? `|key:${parsePanelKey(data)}` : ''}`,
  };
}

module.exports = { parseSignal };
