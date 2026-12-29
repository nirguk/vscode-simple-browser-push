// Bridge: signal file → target → panel. Orchestration only; the parsing
// (signal.js), serving (server.js), panel lifecycle (panels.js), settings
// (config.js), and page content (panelHtml.js, demo.js) each live in their
// own module. The VS Code wiring (activate) lives in extension.js.
//
// Dependency-injected throughout (deps: stateStore, startServer, timers,
// nextNonce, onShow) so the whole flow is testable with a fake `vscode`.

'use strict';

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { parseSignal } = require('./signal');
const { startPreviewServer, isInsideDir, invalidForbiddenEntries } = require('./server');
const { buildTutorialHtml, buildExampleReportHtml, buildTimedReportHtml, TIMED_REPORTS, TUTORIAL_PATH, REPORT_PATH } = require('./demo');
const { createPanelManager } = require('./panels');
const { readSettings } = require('./config');

const DEBOUNCE_MS = 150;
const POLL_MS = 1500;

function createBridge(vscode, deps = {}) {
  // Dedupe memory survives window reloads when the caller supplies a
  // persistent store (activate passes context.workspaceState). Without it,
  // a stale signal file would be re-shown on every activation.
  let lastShownKey = '';
  try {
    lastShownKey = (deps.stateStore && deps.stateStore.get('lastShownSignalKey')) || '';
  } catch (_) { /* in-memory only */ }
  let debounce = null;
  let serverBaseUrl = null; // memoized promise<string> once started
  const deadlines = new Map(); // panelKey|path -> endsAt epoch ms (timed demo reports)
  const nextNonce = deps.nextNonce || (() => crypto.randomBytes(16).toString('hex'));
  const later = deps.setTimeoutImpl || setTimeout;
  const cancelLater = deps.clearTimeoutImpl || clearTimeout;
  let demoTimers = [];

  const panels = createPanelManager(vscode, {
    nextNonce,
    onMessage: (msg) => handlePanelAction(msg.act),
  });

  // --- serving -----------------------------------------------------------

  const signalSegments = (signalPath) =>
    String(signalPath).replaceAll('\\', '/').split('/').filter((s) => s && s !== '.');
  const logPushFailure = (err) =>
    console.error(`[simple-browser-push] push failed: ${err && err.message ? err.message : err}`);

  async function ensureServerUrl() {
    if (!serverBaseUrl) {
      const settingsAtStart = readSettings(vscode);
      const invalid = invalidForbiddenEntries(settingsAtStart.forbiddenPorts);
      if (invalid.length && typeof vscode.window.showWarningMessage === 'function') {
        Promise.resolve(vscode.window.showWarningMessage(
          `Simple Browser Push: ignoring ${invalid.length} malformed forbiddenPorts entr${invalid.length === 1 ? 'y' : 'ies'}: ${invalid.map(String).join(', ')}`
        )).catch(() => {});
      }
      const start =
        deps.startServer ||
        (() => {
          const folders = vscode.workspace.workspaceFolders;
          const readWorkspaceFile = async (relPath) => {
            if (relPath === REPORT_PATH) return Buffer.from(buildExampleReportHtml());
            const timed = TIMED_REPORTS.find((r) => relPath === `demo/report${r.n}.html`);
            if (timed) return Buffer.from(buildTimedReportHtml(timed));
            if (relPath === TUTORIAL_PATH) return Buffer.from(buildTutorialHtml(nextNonce()));
            try {
              const root = folders[0].uri.fsPath;
              if (root && fs.existsSync(root)) {
                // Local workspace: canonical containment with realpath, so a
                // symlink inside the workspace cannot smuggle outside files
                // to the loopback server.
                const realRoot = fs.realpathSync(root);
                let realCandidate;
                try {
                  realCandidate = fs.realpathSync(path.resolve(realRoot, relPath));
                } catch (_) {
                  return null;
                }
                if (!isInsideDir(realRoot, realCandidate)) return null;
                return fs.readFileSync(realCandidate);
              }
              // Remote workspace: fsPath is not a local path and the VS Code
              // API exposes no canonicalization — string checks (server.js)
              // plus the extension allowlist are the controls. Documented
              // residual risk in README.md (Security notes).
              const uri = vscode.Uri.joinPath(folders[0].uri, ...relPath.split('/'));
              return Buffer.from(await vscode.workspace.fs.readFile(uri));
            } catch (_) {
              return null;
            }
          };
          return startPreviewServer(readWorkspaceFile, {
            forbiddenPorts: settingsAtStart.forbiddenPorts,
          });
        });
      const started = start()
        .then(({ baseUrl }) => baseUrl)
        .catch((err) => {
          if (serverBaseUrl === started) serverBaseUrl = null;
          throw err;
        });
      serverBaseUrl = started;
    }
    return serverBaseUrl;
  }

  // --- showing -----------------------------------------------------------

  // The display half, shared by signal pushes and demo actions: resolve the
  // target to a URL, then replace-or-create one of OUR tracked panels and
  // (unless configured otherwise) bring it to the front.
  async function showTarget(target, title, reason, opts = {}) {
    const settings = readSettings(vscode);
    let url = target.path
      ? `${await ensureServerUrl()}/${target.path.split('/').map(encodeURIComponent).join('/')}`
      : target.url;

    // Timed demo reports count to an absolute deadline owned here: the
    // first show fixes endsAt; repushes reuse it, so a reload/reveal shows
    // true remaining time even if the tab sat hidden and unloaded meanwhile.
    const timed = target.path && TIMED_REPORTS.find((r) => target.path === `demo/report${r.n}.html`);
    if (timed) {
      const key = opts.panelKey || target.path;
      if (!deadlines.has(key)) deadlines.set(key, Date.now() + timed.seconds * 1000);
      url += `?endsAt=${deadlines.get(key)}`;
    }

    const openMode = opts.forceMode || settings.openMode;
    let entry;
    if (opts.panelKey) {
      entry = panels.findByKey(opts.panelKey); // addressed repush: that panel only
    } else if (openMode !== 'new') {
      entry = panels.mostRecentPreview();
    }
    if (entry) {
      entry.setContent({ url, title });
      try { entry.panel.title = title; } catch (_) {}
    } else {
      entry = panels.create({
        title,
        url,
        kind: 'preview',
        key: opts.panelKey || null,
        bringToFront: settings.bringToFront,
      });
    }
    panels.reveal(entry, settings.bringToFront);

    console.log(`[simple-browser-push] ${reason}: showing ${url} (${openMode})`);
    if (deps.onShow) deps.onShow(url);
    // Fire-and-forget: showInformationMessage only resolves once the user
    // dismisses the toast — awaiting it stalls orchestrated sequences.
    Promise.resolve(vscode.window.showInformationMessage(`Preview pushed: ${title}`)).catch(() => {});
    return { shown: true, url };
  }

  // --- signal intake -----------------------------------------------------

  async function showFromSignalFile(signalPath, reason) {
    const folders = vscode.workspace.workspaceFolders;
    if (!folders || folders.length === 0) {
      return { shown: false, reason: 'no-workspace' };
    }
    const uri = vscode.Uri.joinPath(folders[0].uri, ...signalSegments(signalPath));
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
    // Reserve the key in memory (concurrent polls dedupe), but only persist
    // it after a successful show — a failed show must not consume the signal.
    lastShownKey = signal.key;
    let result;
    try {
      result = await showTarget(
        signal.path ? { path: signal.path } : { url: signal.url },
        signal.title,
        reason,
        { forceMode: signal.openMode }
      );
    } catch (err) {
      if (lastShownKey === signal.key) lastShownKey = '';
      throw err;
    }
    try {
      if (deps.stateStore) deps.stateStore.set('lastShownSignalKey', signal.key);
    } catch (_) { /* in-memory dedupe still applies */ }
    return result;
  }

  function schedule(signalPath, reason) {
    if (debounce) clearTimeout(debounce);
    debounce = setTimeout(() => {
      showFromSignalFile(signalPath, reason).catch(logPushFailure);
    }, DEBOUNCE_MS);
  }

  function startPolling(signalPath, intervalMs = POLL_MS) {
    const timer = setInterval(() => {
      showFromSignalFile(signalPath, 'poll').catch(logPushFailure);
    }, intervalMs);
    return () => clearInterval(timer);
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
    if (readSettings(vscode).activationMode === 'restore') {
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
    const uri = vscode.Uri.joinPath(folders[0].uri, ...signalSegments(signalPath));
    try {
      await vscode.workspace.fs.delete(uri, { useTrash: false });
      return { cleared: true };
    } catch (_) {
      return { cleared: false };
    }
  }

  // --- demo actions (from tutorial panel buttons) ------------------------

  async function handlePanelAction(act) {
    if (act === 'demo-report') {
      await showTarget({ path: REPORT_PATH }, 'Example report', 'demo');
    } else if (act === 'demo-new') {
      await showTarget({ path: REPORT_PATH }, 'Example report (new panel)', 'demo', { forceMode: 'new' });
    } else if (act === 'demo-sequence') {
      await runDemoSequence();
    } else if (act === 'demo-tutorial') {
      await showTutorial('demo');
    } else if (act === 'write-signal') {
      await writeDemoSignal();
    } else if (act === 'clear-signal') {
      await clearSignal(readSettings(vscode).signalPath);
      await vscode.window.showInformationMessage('Preview signal cleared — nothing waiting to restore.');
    } else if (act === 'open-settings') {
      await vscode.commands.executeCommand('workbench.action.openSettings', '@ext:nirguk.simple-browser-push');
    }
  }

  // Orchestration demo: open Reports 1-2-3 at once (each its own keyed
  // panel, live countdowns 9/6/3 in-page), then repush Report 2 to the
  // front at +3s and Report 1 at +6s — fresh content, addressed by key.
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
      showTarget({ path: 'demo/report2.html' }, 'Report 2', 'demo-repush', { panelKey: 'demo2' }).catch(() => {});
    }, 3000));
    demoTimers.push(later(() => {
      showTarget({ path: 'demo/report1.html' }, 'Report 1', 'demo-repush', { panelKey: 'demo1' }).catch(() => {});
    }, 6000));
    return { shown: true, panels: panels.size };
  }

  // Tutorial/command entry: always a fresh panel with the demo page as
  // direct HTML (its buttons post back to the message handler above).
  async function showTutorial(reason) {
    const entry = panels.create({
      title: 'Demo / Tutorial',
      html: buildTutorialHtml(nextNonce()),
      kind: 'tutorial',
      bringToFront: readSettings(vscode).bringToFront,
    });
    void entry;
    console.log(`[simple-browser-push] ${reason}: tutorial panel opened`);
    return { shown: true, url: TUTORIAL_PATH };
  }

  // The tutorial's "write a real signal" button: writes the genuine signal
  // file into the workspace and steps back — the poller does the rest.
  async function writeDemoSignal() {
    const folders = vscode.workspace.workspaceFolders;
    if (!folders || folders.length === 0) return { shown: false, reason: 'no-workspace' };
    const relative = readSettings(vscode).signalPath;
    const segments = signalSegments(relative);
    if (segments.length > 1 && typeof vscode.workspace.fs.createDirectory === 'function') {
      try {
        await vscode.workspace.fs.createDirectory(
          vscode.Uri.joinPath(folders[0].uri, ...segments.slice(0, -1))
        );
      } catch (_) { /* already exists */ }
    }
    const uri = vscode.Uri.joinPath(folders[0].uri, ...segments);
    const payload = JSON.stringify({
      path: REPORT_PATH,
      title: 'Example report (pushed by tutorial button)',
      openMode: 'new',
      ts: Date.now(),
    }, null, 2);
    await vscode.workspace.fs.writeFile(uri, Buffer.from(payload));
    return { shown: true, url: REPORT_PATH };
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
    adoptRestoredPanel: (panel, state) => panels.adoptRestored(panel, state),
    panels: panels.panels,
    reset: () => { lastShownKey = ''; },
  };
}

module.exports = { createBridge };
