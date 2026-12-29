// Panel ownership and lifecycle — the only place panels are created,
// navigated, revealed, or disposed.
//
// Identification rule (the whole point of this module): a panel is ours iff
// it is in `panels`, the set of instances this manager created or adopted
// through our serializer. VS Code only calls the serializer for our own
// viewType, so adoption can never claim anyone else's panel. We never scan
// window.tabGroups, never match by title, and never touch Simple Browser's
// shared singleton — disposing a panel here can only dispose our own.

'use strict';

const { buildPanelHtml } = require('./panelHtml');

const VIEW_TYPE = 'simpleBrowserPush.view';

function createPanelManager(vscode, { nextNonce, onMessage }) {
  const panels = new Set();
  const entries = new Map(); // panel -> entry {panel, kind, key, setContent}

  function wire(panel, initial, { html = null, kind = 'preview', key = null } = {}) {
    const current = { ...initial }; // {url, title}
    let customHtml = html; // tutorial page: direct HTML, no iframe
    const render = () => {
      panel.webview.html = customHtml || buildPanelHtml({ ...current, key, kind, nonce: nextNonce() });
    };
    panel.webview.onDidReceiveMessage(async (msg) => {
      if (!msg || typeof msg.act !== 'string') return;
      if (msg.act === 'reload') {
        render();
      } else if (msg.act === 'open') {
        await vscode.env.openExternal(vscode.Uri.parse(current.url));
      } else if (msg.act === 'close') {
        panel.dispose(); // ours by construction — in `panels`
      } else if (onMessage) {
        await onMessage(msg, entry);
      }
    });
    panel.onDidDispose(() => {
      panels.delete(panel);
      entries.delete(panel);
    });
    const entry = {
      panel,
      kind,
      key,
      setContent(next) {
        Object.assign(current, next);
        customHtml = null;
        render();
      },
    };
    panels.add(panel);
    entries.set(panel, entry);
    panel._sbp = entry; // convenience back-reference; `entries` is the truth
    render();
    return entry;
  }

  // Create a new tracked panel. `html` (direct page, e.g. tutorial) wins
  // over the iframe-wrapped `url` until the first setContent.
  function create({ title, url = '', html = null, kind = 'preview', key = null, path: relPath = null, bringToFront = true }) {
    const panel = vscode.window.createWebviewPanel(VIEW_TYPE, title, {
      viewColumn: bringToFront ? vscode.ViewColumn.Active : vscode.ViewColumn.Beside,
      preserveFocus: !bringToFront,
    }, { enableScripts: true, retainContextWhenHidden: true });
    const entry = wire(panel, { url, title, path: relPath }, { html, kind, key });
    // bringToFront:false means "open quietly beside the work": creating
    // in the Beside column with preserveFocus is enough — revealing
    // would still cover the active editor, so we skip it entirely.
    if (bringToFront) panel.reveal(undefined, false);
    return entry;
  }

  // Serializer entry point after a window reload — VS Code only calls this
  // for panels of our viewType, so adoption can never claim anyone else's
  // panel. `state` here is the *rebuilt* initial content prepared by the
  // bridge (bridge.js adoptRestoredPanel): a `path` preview rebuilt
  // against this session's server port, a tutorial rebuilt as fresh
  // HTML, or — for state saved by older versions — the legacy saved URL
  // adopted as-is.
  function adoptRestored(panel, state) {
    const s = state && typeof state === 'object' ? state : {};
    const url = typeof s.url === 'string' ? s.url : 'about:blank';
    const title = typeof s.title === 'string' ? s.title : 'Preview';
    return wire(panel, { url, title, path: typeof s.path === 'string' ? s.path : null }, {
      html: typeof s.html === 'string' ? s.html : null,
      kind: typeof s.kind === 'string' ? s.kind : 'preview',
      key: typeof s.key === 'string' ? s.key : null,
    });
  }

  function mostRecentPreview() {
    let found;
    for (const panel of panels) {
      const entry = entries.get(panel);
      if (entry && entry.kind === 'preview') found = entry;
    }
    return found;
  }

  function findByKey(key) {
    for (const entry of entries.values()) {
      if (entry.key === key) return entry;
    }
    return undefined;
  }

  function reveal(entry, bringToFront) {
    // Quiet mode (bringToFront:false) must not cover the active editor:
    // a reveal with preserveFocus still switches the visible column.
    if (!bringToFront) return;
    entry.panel.reveal(undefined, false);
  }

  return {
    panels,
    create,
    adoptRestored,
    mostRecentPreview,
    findByKey,
    reveal,
    get size() { return panels.size; },
  };
}

module.exports = { createPanelManager, VIEW_TYPE };
