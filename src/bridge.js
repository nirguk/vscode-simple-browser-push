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
const { TIMED_REPORTS, buildTutorialHtml } = require('./demo');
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

  // Timed demo reports count to an absolute deadline owned here: the
  // first show fixes endsAt; repushes reuse it, so a reload/reveal shows
  // true remaining time even if the tab sat hidden and unloaded meanwhile.
  // An agent-supplied endsAt always wins and re-anchors the deadline.
  function timedEndsAt(targetPath, key, explicitEndsAt) {
    const timed = TIMED_REPORTS.find((r) => targetPath === `demo/report${r.n}.html`);
    if (explicitEndsAt) {
      deadlines.set(key, explicitEndsAt);
    } else if (timed) {
      const existing = deadlines.get(key);
      // Reuse the deadline only while its panel is still open and the
      // countdown has not expired; a fresh run of the agent demo gets
      // full-length bars instead of instantly-expired ones.
      const panelOpen = panels.findByKey(key) || (key === targetPath ? panels.mostRecentPreview() : undefined);
      if (!panelOpen || !existing || existing <= Date.now()) {
        deadlines.set(key, Date.now() + timed.seconds * 1000);
      }
    }
    return deadlines.get(key);
  }

  const isTimedPath = (targetPath) => TIMED_REPORTS.some((r) => targetPath === `demo/report${r.n}.html`);

  async function showTarget(target, title, reason, opts = {}) {
    const settings = readSettings(vscode);
    let url = target.path
      ? `${await servers.ensureServerUrl()}/${target.path.split('/').map(encodeURIComponent).join('/')}`
      : target.url;

    if (target.path && isTimedPath(target.path)) {
      const key = opts.panelKey || target.path;
      url += `?endsAt=${timedEndsAt(target.path, key, opts.endsAt)}`;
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
        path: target.path || null,
        kind: 'preview',
        key: opts.panelKey || null,
        bringToFront: settings.bringToFront,
      });
    }
    panels.reveal(entry, settings.bringToFront);

    console.log(`[simple-browser-push] ${reason}: showing ${url} (${openMode})`);
    if (deps.onShow) deps.onShow(url, target);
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
    // Revive a panel after a window reload. Saved webview state carries
    // the workspace-relative `path` (panelHtml.js), never a usable URL:
    // the old session's ephemeral port is dead. Rebuild the URL against
    // this session's server (recomputing a timed report's deadline),
    // rebuild a tutorial panel's HTML outright, and fall back to the
    // legacy saved URL for state written by older versions.
    adoptRestoredPanel: async (panel, state) => {
      const s = state && typeof state === 'object' ? state : {};
      if (s.kind === 'tutorial') {
        return panels.adoptRestored(panel, {
          title: 'Demo / Tutorial',
          kind: 'tutorial',
          html: buildTutorialHtml(nextNonce()),
        });
      }
      if (typeof s.path === 'string' && s.path) {
        const base = await servers.ensureServerUrl();
        let url = `${base}/${s.path.split('/').map(encodeURIComponent).join('/')}`;
        if (isTimedPath(s.path)) {
          url += `?endsAt=${timedEndsAt(s.path, s.key || s.path, null)}`;
        }
        return panels.adoptRestored(panel, {
          url,
          title: typeof s.title === 'string' ? s.title : 'Preview',
          path: s.path,
          kind: 'preview',
          key: typeof s.key === 'string' ? s.key : null,
        });
      }
      return panels.adoptRestored(panel, s);
    },
    panels: panels.panels,
    reset: intake.reset,
  };
}

module.exports = { createBridge };
