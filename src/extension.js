// Simple Browser Push — VS Code entry point (wiring only).
//
// The mechanism in one paragraph: an agent outside VS Code cannot invoke
// VS Code commands, so it writes a signal file; this extension polls that
// file (UI extensions miss watcher events for remote workspaces — proven
// live), serves the named workspace page itself on an ephemeral loopback
// port, and opens it in a panel it owns. All logic lives in focused
// modules, each testable without VS Code:
//
//   signal.js   — signal schema (pure parsing/validation)
//   config.js   — settings, validated reads
//   server.js   — loopback file server + forbidden-port policy (pure-ish)
//   panels.js   — panel ownership/lifecycle (tracked by identity)
//   panelHtml.js— panel chrome HTML (pure)
//   demo.js     — tutorial + example report content (pure)
//   intake.js   — signal lifecycle: read/dedupe/poll/activate/clear
//   fileServer.js— server resolution + workspace reader
//   demoActions.js— tutorial buttons + orchestration sequence
//   bridge.js   — composition: signal → target → panel policy
//   extension.js— this file: activate(), commands, status bar, serializer
//
// Panels are OURS, identified structurally: our own viewType, tracked by
// object identity. We never navigate or close Simple Browser's shared
// singleton, or any panel a user or another extension opened.
//
// Author: nirguk. Licence: MIT (see LICENSE).
// Repo: https://github.com/nirguk/vscode-simple-browser-push

'use strict';

const { createBridge } = require('./bridge');
const { readSettings } = require('./config');
const { VIEW_TYPE } = require('./panels');

function activate(context) {
  const vscode = require('vscode');

  // Status-bar affordance: shows the live preview port once serving;
  // clicking it jumps to this extension's settings.
  const statusBarItem = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left, 100);
  statusBarItem.command = 'simpleBrowserPush.openSettings';
  statusBarItem.tooltip = 'Simple Browser Push: click to change settings (forbidden ports, signal file, open mode)';
  context.subscriptions.push(statusBarItem);

  const bridge = createBridge(vscode, {
    stateStore: {
      get: (key) => context.workspaceState.get(key),
      set: (key, value) => {
        Promise.resolve(context.workspaceState.update(key, value)).catch(() => {});
      },
    },
    onShow: (url, target) => {
      // The status bar advertises the preview server's port, so only a
      // `path` push (served by us) updates it — a legacy `url` push
      // shows the icon without claiming that URL's port as ours.
      if (target && target.path) {
        const port = new URL(url).port;
        statusBarItem.text = port ? `$(eye) Preview Push :${port}` : '$(eye) Preview Push';
      } else {
        statusBarItem.text = '$(eye) Preview Push';
      }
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

  // Start once a folder exists — normally immediate; covers folder-less
  // cold starts and folders added later. (In Restricted Mode the whole
  // extension stays disabled until the workspace is trusted — by design.)
  let pollingStarted = false;
  const ensurePollingStarted = () => {
    if (pollingStarted || !vscode.workspace.workspaceFolders || vscode.workspace.workspaceFolders.length === 0) {
      return;
    }
    pollingStarted = true;
    const relative = readSettings(vscode).signalPath;
    context.subscriptions.push({ dispose: bridge.startPolling(relative) });
    bridge.prepareActivation(relative);
  };
  ensurePollingStarted();
  context.subscriptions.push(vscode.workspace.onDidChangeWorkspaceFolders(ensurePollingStarted));

  context.subscriptions.push(
    vscode.commands.registerCommand('simpleBrowserPush.showDemo', () =>
      bridge.showTutorial('command')
    )
  );
  context.subscriptions.push(
    vscode.commands.registerCommand('simpleBrowserPush.copyAgentInstructions', () =>
      bridge.copyAgentInstructions()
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
      return bridge.showFromSignalFile(readSettings(vscode).signalPath, 'command');
    })
  );
}

function deactivate() {}

module.exports = { activate, deactivate };
