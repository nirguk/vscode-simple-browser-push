// Bridge: composition root. Wires the focused modules together and owns
// exactly one policy of its own — how a resolved target is displayed
// (timed-report deadlines, replace/new/keyed panel selection, bring-to-
// front, status notification). Intake (intake.js), serving
// (fileServer.js), panels (panels.js), settings (config.js), content
// (demo.js, panelHtml.js), and VS Code wiring (extension.js) each live in
// their own module. Dependency-injected throughout (deps: stateStore,
// startServer, timers, nextNonce, onShow) so the whole flow is testable
// with a fake `vscode`.

'use strict';

const crypto = require('crypto');
const { TIMED_REPORTS } = require('./demo');
const { createSignalIntake } = require('./intake');
const { createServerResolver } = require('./fileServer');
const { createPanelManager } = require('./panels');
const { createDemoActions } = require('./demoActions');
const { readSettings } = require('./config');

function createBridge(vscode, deps = {}) {
  const nextNonce = deps.nextNonce || (() => crypto.randomBytes(16).toString('hex'));
  const deadlines = new Map(); // panelKey|path -> endsAt epoch ms (timed demo reports)

  const servers = createServerResolver(vscode, { startServer: deps.startServer, nextNonce });

  let demoActions;
  const panels = createPanelManager(vscode, {
    nextNonce,
    onMessage: (msg) => demoActions.handle(msg.act),
  });

  // --- showing -----------------------------------------------------------

  async function showTarget(target, title, reason, opts = {}) {
    const settings = readSettings(vscode);
    let url = target.path
      ? `${await servers.ensureServerUrl()}/${target.path.split('/').map(encodeURIComponent).join('/')}`
      : target.url;

    // Timed demo reports count to an absolute deadline owned here: the
    // first show fixes endsAt; repushes reuse it, so a reload/reveal shows
    // true remaining time even if the tab sat hidden and unloaded meanwhile.
    const timed = target.path && TIMED_REPORTS.find((r) => target.path === `demo/report${r.n}.html`);
    if (timed) {
      const key = opts.panelKey || target.path;
      if (opts.endsAt) {
        deadlines.set(key, opts.endsAt); // agent-owned schedule wins
      } else if (!deadlines.has(key)) {
        deadlines.set(key, Date.now() + timed.seconds * 1000);
      }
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

  // --- composition --------------------------------------------------------

  const intake = createSignalIntake(vscode, {
    stateStore: deps.stateStore,
    activationRetryDelaysMs: deps.activationRetryDelaysMs,
    onSignal: (signal, reason) =>
      showTarget(
        signal.path ? { path: signal.path } : { url: signal.url },
        signal.title,
        reason,
        { forceMode: signal.openMode, panelKey: signal.panelKey, endsAt: signal.endsAt }
      ),
  });

  demoActions = createDemoActions(vscode, {
    panels,
    showTarget,
    clearSignal: intake.clearSignal,
    resetTimedDeadlines: () => {
      for (const report of TIMED_REPORTS) deadlines.delete(`demo${report.n}`);
    },
    nextNonce,
    setTimeoutImpl: deps.setTimeoutImpl,
    clearTimeoutImpl: deps.clearTimeoutImpl,
  });

  return {
    showFromSignalFile: intake.showFromSignalFile,
    showTarget,
    showTutorial: demoActions.showTutorial,
    runDemoSequence: demoActions.runDemoSequence,
    prepareActivation: intake.prepareActivation,
    clearSignal: intake.clearSignal,
    writeDemoSignal: demoActions.writeDemoSignal,
    copyAgentInstructions: demoActions.copyAgentInstructions,
    schedule: intake.schedule,
    startPolling: intake.startPolling,
    adoptRestoredPanel: (panel, state) => panels.adoptRestored(panel, state),
    panels: panels.panels,
    reset: intake.reset,
  };
}

module.exports = { createBridge };
