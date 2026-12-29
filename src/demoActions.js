// Demo actions: everything behind the tutorial panel's buttons and the
// orchestration sequence. Purely a client of the bridge's primitives
// (showTarget, panels, clearSignal) plus the demo content (demo.js) —
// no signal intake or serving logic lives here.

'use strict';

const path = require('path');
const { buildTutorialHtml, TIMED_REPORTS, TUTORIAL_PATH, REPORT_PATH } = require('./demo');
const { readSettings } = require('./config');
const { buildAgentInstructionsBlock } = require('./agentInstructions');
const { signalSegments } = require('./intake');

const OPEN_SETTINGS_QUERY = '@ext:nirguk.simple-browser-push';

function createDemoActions(vscode, { panels, showTarget, clearSignal, resetTimedDeadlines, nextNonce, setTimeoutImpl, clearTimeoutImpl }) {
  const later = setTimeoutImpl || setTimeout;
  const cancelLater = clearTimeoutImpl || clearTimeout;
  let sequenceTimers = [];

  async function handle(act) {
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
    } else if (act === 'copy-agent-instructions') {
      await copyAgentInstructions();
    } else if (act === 'open-settings') {
      await vscode.commands.executeCommand('workbench.action.openSettings', OPEN_SETTINGS_QUERY);
    }
  }

  // Orchestration demo: open Reports 1-2-3 at once (each its own keyed
  // panel, live countdowns 15/12/6 in-page), then repush Report 2 to the
  // front at +3s and Report 1 at +6s — fresh content, addressed by key.
  async function runDemoSequence() {
    for (const timer of sequenceTimers) cancelLater(timer);
    sequenceTimers = [];
    resetTimedDeadlines();
    for (const report of TIMED_REPORTS) {
      await showTarget(
        { path: `demo/report${report.n}.html` },
        `Report ${report.n}`,
        'demo-sequence',
        { forceMode: 'new', panelKey: `demo${report.n}` }
      );
    }
    sequenceTimers.push(later(() => {
      showTarget({ path: 'demo/report2.html' }, 'Report 2', 'demo-repush', { panelKey: 'demo2' }).catch(() => {});
    }, 3000));
    sequenceTimers.push(later(() => {
      showTarget({ path: 'demo/report1.html' }, 'Report 1', 'demo-repush', { panelKey: 'demo1' }).catch(() => {});
    }, 6000));
    return { shown: true, panels: panels.size };
  }

  // Tutorial/command entry: always a fresh panel with the demo page as
  // direct HTML (its buttons post back to the message handler above).
  async function showTutorial(reason) {
    panels.create({
      title: 'Demo / Tutorial',
      html: buildTutorialHtml(nextNonce()),
      kind: 'tutorial',
      bringToFront: readSettings(vscode).bringToFront,
    });
    console.log(`[simple-browser-push] ${reason}: tutorial panel opened`);
    return { shown: true, url: TUTORIAL_PATH };
  }

  // The tutorial's "write a real signal" button: writes the genuine signal
  // file into the workspace and steps back — the poller does the rest.
  async function writeDemoSignal() {
    const folders = vscode.workspace.workspaceFolders;
    if (!folders || folders.length === 0) return { shown: false, reason: 'no-workspace' };
    const segments = signalSegments(readSettings(vscode).signalPath);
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

  // --- agent instructions (copy-only: we never write users' AGENTS.md) ---

  async function copyAgentInstructions() {
    await vscode.env.clipboard.writeText(buildAgentInstructionsBlock());
    await vscode.window.showInformationMessage(
      'Simple Browser Push: agent instructions copied — paste them into your AGENTS.md.'
    );
    return { copied: true };
  }

  return { handle, runDemoSequence, showTutorial, writeDemoSignal, copyAgentInstructions };
}

module.exports = { createDemoActions, OPEN_SETTINGS_QUERY };
