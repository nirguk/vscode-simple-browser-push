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
      panel.webview.html = customHtml || buildPanelHtml({ ...current, nonce: nextNonce() });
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
  function create({ title, url = '', html = null, kind = 'preview', key = null, bringToFront = true }) {
    const panel = vscode.window.createWebviewPanel(VIEW_TYPE, title, {
      viewColumn: vscode.ViewColumn.Active,
      preserveFocus: !bringToFront,
    }, { enableScripts: true, retainContextWhenHidden: true });
    const entry = wire(panel, { url, title }, { html, kind, key });
    panel.reveal(undefined, !bringToFront);
    return entry;
  }

  // Serializer entry point after a window reload — VS Code only calls this
  // for panels of our viewType, so adoption is safe by construction.
  function adoptRestored(panel, state) {
    const url = state && typeof state.url === 'string' ? state.url : 'about:blank';
    const title = state && typeof state.title === 'string' ? state.title : 'Preview';
    return wire(panel, { url, title });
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
    entry.panel.reveal(undefined, !bringToFront);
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
