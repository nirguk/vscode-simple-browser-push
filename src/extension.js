// Simple Browser Push — zero-touch preview for agent-written output.
//
// Problem: a coding agent running outside VS Code (ssh/tmux, a remote
// runner, a script) cannot ask VS Code to display anything. VS Code
// commands are not addressable from a terminal, and the `code` CLI is only
// injected into integrated terminals.
//
// Fix, in one idea: the agent writes a tiny signal file into the workspace
// (default .vscode/preview-push.json, schema in src/signal.js); this
// extension notices it and opens the URL in VS Code's built-in Simple
// Browser. No clicks, no focus tricks, no server of its own.
//
// "Notices" is polling, deliberately: this is a UI extension, and UI
// extensions do not reliably receive FileSystemWatcher events for remote
// workspaces (proven live 2026-12-29: watcher silent, reads fine). A 1.5s
// poll of a ~100-byte file is cheap, and dedupe makes repeats free.
//
// The VS Code-facing half is deliberately thin and dependency-injected
// (createBridge) so the whole flow is testable with a fake `vscode` module
// — see test/extension.test.js. All parsing/dedupe logic lives in
// src/signal.js. Total runtime code is ~130 lines.
//
// Author: nirguk. Licence: MIT (see LICENSE). Repo:
// https://github.com/nirguk/vscode-simple-browser-push

'use strict';

const path = require('path');
const { parseSignal } = require('./signal');

const SHOW_COMMAND = 'simpleBrowser.show'; // built-in Simple Browser (verified in microsoft/vscode)
const DEFAULT_SIGNAL_PATH = path.join('.vscode', 'preview-push.json');
const DEBOUNCE_MS = 150;

function createBridge(vscode) {
  let lastShownKey = '';
  let debounce = null;

  async function showFromSignalFile(signalPath, reason) {
    const folders = vscode.workspace.workspaceFolders;
    if (!folders || folders.length === 0) {
      return { shown: false, reason: 'no-workspace' };
    }
    const uri = vscode.Uri.joinPath(
      folders[0].uri,
      ...signalPath.split(path.sep)
    );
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
    console.log(`[simple-browser-push] ${reason}: opening ${signal.url}`);
    await vscode.commands.executeCommand(SHOW_COMMAND, signal.url);
    await vscode.window.showInformationMessage(
      `Preview pushed: ${signal.title}`
    );
    return { shown: true, url: signal.url };
  }

  function schedule(signalPath, reason) {
    if (debounce) {
      clearTimeout(debounce);
    }
    debounce = setTimeout(() => {
      showFromSignalFile(signalPath, reason).catch(() => {});
    }, DEBOUNCE_MS);
  }

  function startPolling(signalPath, intervalMs = 1500) {
    const timer = setInterval(() => {
      showFromSignalFile(signalPath, 'poll').catch(() => {});
    }, intervalMs);
    return () => clearInterval(timer);
  }

  return {
    showFromSignalFile,
    schedule,
    startPolling,
    reset: () => { lastShownKey = ''; },
  };
}

function signalPathSetting(vscode) {
  const value = vscode.workspace
    .getConfiguration('simpleBrowserPush')
    .get('signalPath');
  return typeof value === 'string' && value ? value : DEFAULT_SIGNAL_PATH;
}

function activate(context) {
  const vscode = require('vscode');
  const bridge = createBridge(vscode);
  const folders = vscode.workspace.workspaceFolders;
  if (folders && folders.length > 0) {
    const relative = signalPathSetting(vscode);
    const stopPolling = bridge.startPolling(relative);
    context.subscriptions.push({ dispose: stopPolling });
    // Honour a signal an agent wrote before this window opened.
    bridge.schedule(relative, 'activation');
  }
  context.subscriptions.push(
    vscode.commands.registerCommand(
      'simpleBrowserPush.showLast',
      () => {
        bridge.reset();
        return bridge.showFromSignalFile(signalPathSetting(vscode), 'command');
      }
    )
  );
}

function deactivate() {}

module.exports = { activate, deactivate, createBridge, DEFAULT_SIGNAL_PATH };
