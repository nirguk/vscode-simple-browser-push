// Simple Browser Push — zero-touch preview for agent-written output.
//
// Problem: a coding agent running outside VS Code (ssh/tmux, a remote
// runner, a script) cannot ask VS Code to display anything. VS Code
// commands are not addressable from a terminal, and the `code` CLI is only
// injected into integrated terminals.
//
// Fix, in one idea: the agent writes a tiny signal file into the workspace
// (default .vscode/preview-push.json, schema in src/signal.js); this
// extension polls it (UI extensions miss watcher events for remote
// workspaces — proven live) and shows the target in a panel it owns.
// Preferred signals carry a workspace path, served by the extension itself
// on an ephemeral loopback port (src/server.js) — no container server, no
// port forwarding. Legacy {url} signals are framed the same way.
//
// Panels are OURS, identified structurally: they use our own viewType and
// are tracked by object identity in a Set. We only ever navigate/dispose
// panels in that set — never Simple Browser's shared singleton, never a
// panel a user or another extension opened. `openMode: "replace"` reuses
// our most recent panel and brings it to front; `"new"` makes one per push.
//
// Author: nirguk. Licence: MIT (see LICENSE). Repo:
// https://github.com/nirguk/vscode-simple-browser-push

'use strict';

const crypto = require('crypto');
const path = require('path');
const { parseSignal } = require('./signal');
const { startPreviewServer } = require('./server');
const { buildPanelHtml } = require('./panelHtml');
const { buildTutorialHtml, buildExampleReportHtml, buildTimedReportHtml, TIMED_REPORTS, TUTORIAL_PATH, REPORT_PATH } = require('./demo');

const VIEW_TYPE = 'simpleBrowserPush.view';
const DEFAULT_SIGNAL_PATH = path.join('.vscode', 'preview-push.json');
const DEBOUNCE_MS = 150;
const POLL_MS = 1500;

function createBridge(vscode, deps = {}) {
  const panels = new Set(); // object identity is the ownership proof
  // Dedupe memory survives window reloads when the caller supplies a
  // persistent store (activate passes context.workspaceState). Without it,
  // a stale signal file would be re-shown on every activation — the 0.4.2
  // "resurrected report" bug.
  let lastShownKey = '';
  try {
    lastShownKey = (deps.stateStore && deps.stateStore.get('lastShownSignalKey')) || '';
  } catch (_) { /* in-memory only */ }
  let debounce = null;
  let serverBaseUrl = null; // memoized promise<string> once started
  const deadlines = new Map(); // panelKey|path -> endsAt epoch ms (timed demo reports)
  const nextNonce = deps.nextNonce || (() => crypto.randomBytes(16).toString('hex'));

  function setting(key, fallback) {
    try {
      const value = vscode.workspace.getConfiguration('simpleBrowserPush').get(key);
      return value === undefined || value === null ? fallback : value;
    } catch (_) {
      return fallback;
    }
  }

  async function ensureServerUrl() {
    if (!serverBaseUrl) {
      const start =
        deps.startServer ||
        (() => {
          const folders = vscode.workspace.workspaceFolders;
          const readWorkspaceFile = async (relPath) => {
            if (relPath === REPORT_PATH) {
              return Buffer.from(buildExampleReportHtml());
            }
            const timed = TIMED_REPORTS.find((r) => relPath === `demo/report${r.n}.html`);
            if (timed) {
              return Buffer.from(buildTimedReportHtml(timed));
            }
            if (relPath === TUTORIAL_PATH) {
              return Buffer.from(buildTutorialHtml(deps.nextNonce ? deps.nextNonce() : 'demo'));
            }
            try {
              const uri = vscode.Uri.joinPath(folders[0].uri, ...relPath.split('/'));
              return Buffer.from(await vscode.workspace.fs.readFile(uri));
            } catch (_) {
              return null;
            }
          };
          const forbiddenPorts = vscode.workspace
            .getConfiguration('simpleBrowserPush')
            .get('forbiddenPorts');
          return startPreviewServer(readWorkspaceFile, { forbiddenPorts });
        });
      serverBaseUrl = start().then(({ baseUrl }) => baseUrl);
    }
    return serverBaseUrl;
  }

  function wirePanel(panel, initial, opts = {}) {
    const current = { ...initial }; // {url, title}
    let customHtml = opts.html || null; // tutorial page: direct HTML, no iframe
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
      } else if (msg.act === 'demo-report') {
        await showTarget({ path: REPORT_PATH }, 'Example report', 'demo');
      } else if (msg.act === 'demo-sequence') {
        await runDemoSequence();
      } else if (msg.act === 'demo-new') {
        await showTarget({ path: REPORT_PATH }, 'Example report (new panel)', 'demo', { forceMode: 'new' });
      } else if (msg.act === 'demo-tutorial') {
        await showTutorial('demo');
      } else if (msg.act === 'write-signal') {
        await writeDemoSignal();
      } else if (msg.act === 'clear-signal') {
        await clearSignal(signalPathSetting(vscode));
        await vscode.window.showInformationMessage('Preview signal cleared — nothing waiting to restore.');
      } else if (msg.act === 'open-settings') {
        await vscode.commands.executeCommand('workbench.action.openSettings', '@ext:nirguk.simple-browser-push');
      }
    });
    panel.onDidDispose(() => panels.delete(panel));
    panels.add(panel);
    const entry = {
      panel,
      // 'preview' panels are push targets; 'tutorial' panels never are —
      // a replace-mode push must not navigate the demo away (0.3.1 fix).
      kind: opts.kind || 'preview',
      key: opts.key || null,
      setContent: (next) => { Object.assign(current, next); customHtml = null; render(); },
    };
    panel._sbp = entry;
    render();
    return entry;
  }

  function mostRecentPreviewPanel() {
    let last;
    for (const panel of panels) {
      if (panel._sbp && panel._sbp.kind === 'preview') last = panel;
    }
    return last;
  }

  // Serializer entry point after a window reload. VS Code only calls this
  // for panels of OUR viewType, so adoption can never claim anyone else's.
  function adoptRestoredPanel(panel, state) {
    const url = state && typeof state.url === 'string' ? state.url : 'about:blank';
    const title = state && typeof state.title === 'string' ? state.title : 'Preview';
    return wirePanel(panel, { url, title });
  }

  async function showFromSignalFile(signalPath, reason) {
    const folders = vscode.workspace.workspaceFolders;
    if (!folders || folders.length === 0) {
      return { shown: false, reason: 'no-workspace' };
    }
    const uri = vscode.Uri.joinPath(folders[0].uri, ...signalPath.split(path.sep));
    let text;
    try {
      text = Buffer.from(await vscode.workspace.fs.readFile(uri)).toString('utf8');
    } catch (_) {
      return { shown: false, reason: 'no-signal-file' };
    }
    const signal = parseSignal(text);
    if (!signal) {
      return { shown: false, reason: 'unusable-signal' };
    }
    if (signal.key === lastShownKey) {
      return { shown: false, reason: 'duplicate' };
    }
    lastShownKey = signal.key;
    try {
      if (deps.stateStore) deps.stateStore.set('lastShownSignalKey', signal.key);
    } catch (_) { /* in-memory dedupe still applies */ }
    return showTarget(
      signal.path ? { path: signal.path } : { url: signal.url },
      signal.title,
      reason,
      { forceMode: signal.openMode }
    );
  }

  // The display half, shared by signal pushes and demo actions: resolve the
  // target to a URL, then replace-or-create one of OUR tracked panels and
  // (unless configured otherwise) bring it to the front.
  async function showTarget(target, title, reason, opts = {}) {
    let url = target.path
      ? `${await ensureServerUrl()}/${target.path.split('/').map(encodeURIComponent).join('/')}`
      : target.url;
    // Timed demo reports count to an absolute deadline owned here: the
    // first show fixes endsAt; repushes reuse it, so a reload/reveal shows
    // true remaining time even if the tab sat hidden and unloaded meanwhile.
    const timed = target.path && TIMED_REPORTS.find((r) => target.path === `demo/report${r.n}.html`);
    if (timed) {
      const key = opts.panelKey || target.path;
      if (!deadlines.has(key)) {
        deadlines.set(key, Date.now() + timed.seconds * 1000);
      }
      url += `?endsAt=${deadlines.get(key)}`;
    }
    const bringToFront = setting('bringToFront', true) !== false;
    const openMode = opts.forceMode || setting('openMode', 'replace');

    let entry;
    let existing;
    if (opts.panelKey) {
      // Addressed repush: exactly the panel registered under this key.
      for (const panel of panels) {
        if (panel._sbp && panel._sbp.key === opts.panelKey) existing = panel;
      }
    } else if (openMode !== 'new') {
      existing = mostRecentPreviewPanel();
    }
    if (existing && existing._sbp) {
      entry = existing._sbp;
      entry.setContent({ url, title });
      panelTitle(existing, title);
    } else {
      const panel = vscode.window.createWebviewPanel(VIEW_TYPE, title, {
        viewColumn: vscode.ViewColumn.Active,
        preserveFocus: !bringToFront,
      }, { enableScripts: true, retainContextWhenHidden: true });
      entry = wirePanel(panel, { url, title }, { key: opts.panelKey || null });
    }
    // Bring it to front (or not) — reveal on a tracked panel only.
    const targetPanel = entry.panel;
    targetPanel.reveal(undefined, !bringToFront);

    console.log(`[simple-browser-push] ${reason}: showing ${url} (${openMode})`);
    if (deps.onShow) deps.onShow(url);
    // Fire-and-forget: showInformationMessage only resolves once the user
    // dismisses the toast — awaiting it stalls orchestrated sequences
    // (proven live, 0.4.0: Report 2 waited for Report 1's toast).
    Promise.resolve(vscode.window.showInformationMessage(`Preview pushed: ${title}`)).catch(() => {});
    return { shown: true, url };
  }

  function panelTitle(panel, title) {
    try { panel.title = title; } catch (_) {}
  }

  // Orchestration demo: open Reports 1-2-3 at once (each its own keyed
  // panel, live countdowns 9/6/3 in-page), then repush Report 2 to the
  // front at +3s and Report 1 at +6s — fresh content, addressed by key.
  const later = deps.setTimeoutImpl || setTimeout;
  const cancelLater = deps.clearTimeoutImpl || clearTimeout;
  let demoTimers = [];
  async function runDemoSequence() {
    for (const timer of demoTimers) cancelLater(timer);
    demoTimers = [];
    for (const report of TIMED_REPORTS) deadlines.delete(`demo${report.n}`);
    for (const report of TIMED_REPORTS) {
      await showTarget(
        { path: `demo/report${report.n}.html` },
        `Report ${report.n}`,
        'demo-sequence',
        { forceMode: 'new', panelKey: `demo${report.n}` }
      );
    }
    demoTimers.push(later(() => {
      showTarget({ path: 'demo/report2.html' }, 'Report 2', 'demo-repush', { panelKey: 'demo2' })
        .catch(() => {});
    }, 3000));
    demoTimers.push(later(() => {
      showTarget({ path: 'demo/report1.html' }, 'Report 1', 'demo-repush', { panelKey: 'demo1' })
        .catch(() => {});
    }, 6000));
    return { shown: true, panels: panels.size };
  }

  // Tutorial/command entry: always a fresh panel with the demo page as
  // direct HTML (its buttons post back to the message handler above).
  async function showTutorial(reason) {
    const bringToFront = setting('bringToFront', true) !== false;
    const panel = vscode.window.createWebviewPanel(VIEW_TYPE, 'Demo / Tutorial', {
      viewColumn: vscode.ViewColumn.Active,
      preserveFocus: !bringToFront,
    }, { enableScripts: true, retainContextWhenHidden: true });
    wirePanel(panel, { url: '', title: 'Demo / Tutorial' }, { html: buildTutorialHtml(nextNonce()), kind: 'tutorial' });
    panel.reveal(undefined, !bringToFront);
    console.log(`[simple-browser-push] ${reason}: tutorial panel opened`);
    return { shown: true, url: TUTORIAL_PATH };
  }

  // The tutorial's "write a real signal" button: writes the genuine signal
  // file into the workspace and steps back — the poller does the rest.
  async function writeDemoSignal() {
    const folders = vscode.workspace.workspaceFolders;
    if (!folders || folders.length === 0) return { shown: false, reason: 'no-workspace' };
    const relative = signalPathSetting(vscode);
    const uri = vscode.Uri.joinPath(folders[0].uri, ...relative.split(path.sep));
    const payload = JSON.stringify({
      path: REPORT_PATH,
      title: 'Example report (pushed by tutorial button)',
      openMode: 'new',
      ts: Date.now(),
    }, null, 2);
    await vscode.workspace.fs.writeFile(uri, Buffer.from(payload));
    return { shown: true, url: REPORT_PATH };
  }

  // Activation-time behaviour, by philosophy (setting activationMode):
  //  - "restore": the signal file is STATE ("show this until replaced").
  //    Forget the dedupe memory so the waiting signal shows on every
  //    activation. Clearing state is the agent's/user's job: overwrite the
  //    signal with the next push, or delete the file (clearSignal).
  //  - "show-once": the signal is an EVENT. Persisted dedupe means a signal
  //    already shown in a previous session never resurrects; a never-shown
  //    signal (written while the window was closed) still shows.
  function prepareActivation(signalPath) {
    if (setting('activationMode', 'show-once') === 'restore') {
      lastShownKey = '';
    }
    schedule(signalPath, 'activation');
  }

  // State management: remove the waiting signal file, if present. In
  // restore mode this is the dismissal path — after it, reloads have
  // nothing to restore.
  async function clearSignal(signalPath) {
    const folders = vscode.workspace.workspaceFolders;
    if (!folders || folders.length === 0) return { cleared: false };
    const uri = vscode.Uri.joinPath(folders[0].uri, ...signalPath.split(path.sep));
    try {
      await vscode.workspace.fs.delete(uri, { useTrash: false });
      return { cleared: true };
    } catch (_) {
      return { cleared: false };
    }
  }

  function schedule(signalPath, reason) {
    if (debounce) clearTimeout(debounce);
    debounce = setTimeout(() => {
      showFromSignalFile(signalPath, reason).catch(() => {});
    }, DEBOUNCE_MS);
  }

  function startPolling(signalPath, intervalMs = POLL_MS) {
    const timer = setInterval(() => {
      showFromSignalFile(signalPath, 'poll').catch(() => {});
    }, intervalMs);
    return () => clearInterval(timer);
  }

  return {
    showFromSignalFile,
    showTarget,
    showTutorial,
    runDemoSequence,
    prepareActivation,
    clearSignal,
    writeDemoSignal,
    schedule,
    startPolling,
    adoptRestoredPanel,
    panels,
    reset: () => { lastShownKey = ''; },
  };
}

function signalPathSetting(vscode) {
  const value = vscode.workspace.getConfiguration('simpleBrowserPush').get('signalPath');
  return typeof value === 'string' && value ? value : DEFAULT_SIGNAL_PATH;
}

function activate(context) {
  const vscode = require('vscode');

  const statusBarItem = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left, 100);
  statusBarItem.command = 'simpleBrowserPush.openSettings';
  statusBarItem.tooltip = 'Simple Browser Push: click to change settings (forbidden ports, signal file, open mode)';
  context.subscriptions.push(statusBarItem);

  const bridge = createBridge(vscode, {
    stateStore: {
      get: (key) => context.workspaceState.get(key),
      set: (key, value) => { Promise.resolve(context.workspaceState.update(key, value)).catch(() => {}); },
    },
    onShow: (url) => {
      const port = new URL(url).port;
      statusBarItem.text = port ? `$(eye) Preview Push :${port}` : '$(eye) Preview Push';
      statusBarItem.show();
    },
  });

  // Restore is scoped to our viewType by VS Code itself: only panels we
  // created (in any earlier session of this window) are ever handed here.
  context.subscriptions.push(
    vscode.window.registerWebviewPanelSerializer(VIEW_TYPE, {
      deserializeWebviewPanel: (panel, state) => bridge.adoptRestoredPanel(panel, state),
    })
  );

  const folders = vscode.workspace.workspaceFolders;
  if (folders && folders.length > 0) {
    const relative = signalPathSetting(vscode);
    context.subscriptions.push({ dispose: bridge.startPolling(relative) });
    bridge.prepareActivation(relative);
  }

  context.subscriptions.push(
    vscode.commands.registerCommand('simpleBrowserPush.showDemo', () =>
      bridge.showTutorial('command')
    )
  );
  context.subscriptions.push(
    vscode.commands.registerCommand('simpleBrowserPush.openSettings', () =>
      vscode.commands.executeCommand('workbench.action.openSettings', '@ext:nirguk.simple-browser-push')
    )
  );
  context.subscriptions.push(
    vscode.commands.registerCommand('simpleBrowserPush.showLast', () => {
      bridge.reset();
      return bridge.showFromSignalFile(signalPathSetting(vscode), 'command');
    })
  );
}

function deactivate() {}

module.exports = { activate, deactivate, createBridge, DEFAULT_SIGNAL_PATH, VIEW_TYPE };
