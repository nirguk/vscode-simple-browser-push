'use strict';

// End-to-end logic proof with a fake `vscode` module: a signal file write
// must result in exactly one simpleBrowser.show call with the signal URL,
// duplicates must be ignored, and garbage must be ignored.
//
// What this does NOT prove: the real Simple Browser rendering inside a
// live VS Code window. That last step is `vscode.commands.executeCommand`
// on a built-in command (verified in microsoft/vscode's simple-browser
// extension source); it is exercised for real the first time the packaged
// .vsix is installed.

const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { createBridge } = require('../src/extension');

function fakeVscode(signalText) {
  const calls = [];
  return {
    calls,
    workspace: {
      workspaceFolders: [{ uri: { fsPath: '/workspace' } }],
      fs: {
        readFile: async () => Buffer.from(signalText),
      },
    },
    Uri: {
      joinPath: (base, ...parts) => ({ fsPath: path.join(base.fsPath, ...parts) }),
    },
    commands: {
      executeCommand: async (cmd, url) => { calls.push([cmd, url]); },
    },
    window: {
      showInformationMessage: async () => {},
    },
  };
}

test('a signal write opens Simple Browser exactly once', async () => {
  const vscode = fakeVscode('{"url":"http://localhost:8317/2026-12-29.html","title":"day","ts":1}');
  const bridge = createBridge(vscode);

  const first = await bridge.showFromSignalFile('.vscode/preview-push.json', 'test');
  assert.deepEqual(first, { shown: true, url: 'http://localhost:8317/2026-12-29.html' });
  assert.deepEqual(vscode.calls, [['simpleBrowser.show', 'http://localhost:8317/2026-12-29.html']]);

  const dup = await bridge.showFromSignalFile('.vscode/preview-push.json', 'test-again');
  assert.equal(dup.shown, false);
  assert.equal(dup.reason, 'duplicate');
  assert.equal(vscode.calls.length, 1, 'duplicate signal must not reopen');
});

test('a new ts re-opens, garbage is ignored', async () => {
  let text = '{"url":"http://localhost:1/a.html","ts":1}';
  const vscode = fakeVscode(text);
  vscode.workspace.fs.readFile = async () => Buffer.from(text);
  const bridge = createBridge(vscode);

  await bridge.showFromSignalFile('.vscode/preview-push.json', 't1');
  text = '{"url":"http://localhost:1/a.html","ts":2}';
  const again = await bridge.showFromSignalFile('.vscode/preview-push.json', 't2');
  assert.equal(again.shown, true);

  text = '{"url":';
  const bad = await bridge.showFromSignalFile('.vscode/preview-push.json', 't3');
  assert.equal(bad.shown, false);
  assert.equal(vscode.calls.length, 2, 'only the two valid, distinct signals opened');
});

test('schedule() debounces bursts of writes into one read', async () => {
  const vscode = fakeVscode('{"url":"http://localhost:9/x.html","ts":7}');
  let reads = 0;
  vscode.workspace.fs.readFile = async () => { reads++; return Buffer.from('{"url":"http://localhost:9/x.html","ts":7}'); };
  const bridge = createBridge(vscode);
  bridge.schedule('.vscode/preview-push.json', 'burst');
  bridge.schedule('.vscode/preview-push.json', 'burst');
  bridge.schedule('.vscode/preview-push.json', 'burst');
  await new Promise((r) => setTimeout(r, 300));
  assert.equal(reads, 1);
  assert.equal(vscode.calls.length, 1);
});

test('startPolling notices a newly written signal without any command', async () => {
  let text = '{"url":"http://localhost:1/first.html","ts":1}';
  const vscode = fakeVscode(text);
  vscode.workspace.fs.readFile = async () => Buffer.from(text);
  const bridge = createBridge(vscode);
  const stop = bridge.startPolling('.vscode/preview-push.json', 20);
  await new Promise((r) => setTimeout(r, 70)); // first signal picked up by poll
  text = '{"url":"http://localhost:1/second.html","ts":2}';
  await new Promise((r) => setTimeout(r, 70)); // agent writes again — no command run
  stop();
  assert.deepEqual(
    vscode.calls.map((c) => c[1]),
    ['http://localhost:1/first.html', 'http://localhost:1/second.html']
  );
});

test('a path signal is served by the extension server and opened', async () => {
  const vscode = fakeVscode('{"path":"sweep/digest/day.html","title":"day","ts":5}');
  const bridge = createBridge(vscode, {
    startServer: async () => ({ baseUrl: 'http://127.0.0.1:54321' }),
  });
  const shown = await bridge.showFromSignalFile('.vscode/preview-push.json', 'path-test');
  assert.equal(shown.shown, true);
  assert.equal(shown.url, 'http://127.0.0.1:54321/sweep/digest/day.html');
  assert.deepEqual(vscode.calls, [['simpleBrowser.show', 'http://127.0.0.1:54321/sweep/digest/day.html']]);
});

test('onShow hook reports the served URL (status-bar affordance)', async () => {
  const seen = [];
  const vscode = fakeVscode('{"path":"a/b.html","ts":3}');
  const bridge = createBridge(vscode, {
    startServer: async () => ({ baseUrl: 'http://127.0.0.1:54321' }),
    onShow: (url) => seen.push(url),
  });
  await bridge.showFromSignalFile('.vscode/preview-push.json', 'test');
  assert.deepEqual(seen, ['http://127.0.0.1:54321/a/b.html']);
});
