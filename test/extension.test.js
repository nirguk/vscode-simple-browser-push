'use strict';

// End-to-end logic proof with a fake `vscode` module, panel edition:
// a signal write opens exactly one of OUR tracked panels (viewType
// simpleBrowserPush.view), `replace` reuses + reveals it, `new` adds
// another, duplicates are ignored, and a disposed panel is forgotten so
// the next replace creates fresh. Nothing here ever touches a panel we
// did not create — the fake has no other panels to touch.
//
// What this does NOT prove: real webview rendering in a live VS Code
// window. That is exercised for real the first time the packaged .vsix
// is installed and a push lands.

const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { createBridge } = require('../src/bridge');

function fakePanel(viewType, title, options) {
  const panel = {
    viewType,
    title,
    options,
    revealedWith: undefined,
    disposed: false,
    _disposeCb: null,
    _msgCb: null,
    webview: {
      html: '',
      onDidReceiveMessage(cb) { panel._msgCb = cb; },
    },
    onDidDispose(cb) { panel._disposeCb = cb; },
    reveal(column, preserveFocus) { panel.revealedWith = [column, preserveFocus]; },
    dispose() {
      if (panel.disposed) return;
      panel.disposed = true;
      if (panel._disposeCb) panel._disposeCb();
    },
  };
  return panel;
}

function fakeVscode(signalText, settings = {}) {
  const panels = [];
  const vscode = {
    panels,
    workspace: {
      workspaceFolders: [{ uri: { fsPath: '/workspace' } }],
      fs: { readFile: async () => Buffer.from(signalText) },
      getConfiguration: () => ({
        get: (key) => settings[key],
      }),
    },
    Uri: {
      joinPath: (base, ...parts) => ({ fsPath: path.join(base.fsPath, ...parts) }),
      parse: (s) => ({ toString: () => s }),
    },
    ViewColumn: { Active: 1, Beside: 2 },
    env: { openExternal: async () => true },
    window: {
      createWebviewPanel: (viewType, title, options) => {
        const panel = fakePanel(viewType, title, options);
        panels.push(panel);
        return panel;
      },
      showInformationMessage: async () => {},
      showErrorMessage: async (msg) => { (vscode.window.errorMessages ||= []).push(msg); },
    },
    commands: { executeCommand: async () => {} },
  };
  return vscode;
}

const SIGNAL = '.vscode/preview-push.json';

test('a signal creates one of our panels, replace reuses and reveals it', async () => {
  let text = '{"url":"http://localhost:8317/day.html","title":"day","ts":1}';
  const vscode = fakeVscode(text);
  vscode.workspace.fs.readFile = async () => Buffer.from(text);
  const bridge = createBridge(vscode, { nextNonce: () => 'n' });

  const first = await bridge.showFromSignalFile(SIGNAL, 'test');
  assert.equal(first.shown, true);
  assert.equal(vscode.panels.length, 1);
  assert.equal(vscode.panels[0].viewType, 'simpleBrowserPush.view');
  assert.match(vscode.panels[0].webview.html, /http:\/\/localhost:8317\/day\.html/);
  assert.deepEqual(vscode.panels[0].revealedWith, [undefined, false], 'brought to front by default');

  text = '{"url":"http://localhost:8317/day2.html","title":"day2","ts":2}';
  await bridge.showFromSignalFile(SIGNAL, 'test2');
  assert.equal(vscode.panels.length, 1, 'replace must not create a second panel');
  assert.match(vscode.panels[0].webview.html, /day2\.html/, 'content replaced in our panel');
});

test('bringToFront=false opens quietly beside the work, never revealed', async () => {
  const vscode = fakeVscode('{"url":"http://x.test/a.html","ts":1}', { bringToFront: false });
  const bridge = createBridge(vscode, { nextNonce: () => 'n' });
  await bridge.showFromSignalFile(SIGNAL, 'test');
  assert.equal(vscode.panels[0].revealedWith, undefined, 'no reveal at all in quiet mode');
  assert.equal(vscode.panels[0].options.preserveFocus, true);
  assert.equal(vscode.panels[0].options.viewColumn, vscode.ViewColumn.Beside, 'created beside the active editor');
});

test('openMode=new accumulates panels; disposed panels are forgotten', async () => {
  let text = '{"url":"http://x.test/1.html","ts":1}';
  const vscode = fakeVscode(text, { openMode: 'new' });
  vscode.workspace.fs.readFile = async () => Buffer.from(text);
  const bridge = createBridge(vscode, { nextNonce: () => 'n' });

  await bridge.showFromSignalFile(SIGNAL, 't1');
  text = '{"url":"http://x.test/2.html","ts":2}';
  await bridge.showFromSignalFile(SIGNAL, 't2');
  assert.equal(vscode.panels.length, 2, 'each push its own panel');

  vscode.panels[1].dispose(); // user closes the second one
  assert.equal(bridge.panels.size, 1, 'disposed panel forgotten');
});

test('duplicate signals do not re-show; garbage is ignored', async () => {
  let text = '{"url":"http://x.test/a.html","ts":1}';
  const vscode = fakeVscode(text);
  vscode.workspace.fs.readFile = async () => Buffer.from(text);
  const bridge = createBridge(vscode, { nextNonce: () => 'n' });

  await bridge.showFromSignalFile(SIGNAL, 't1');
  const dup = await bridge.showFromSignalFile(SIGNAL, 't1-again');
  assert.equal(dup.reason, 'duplicate');
  text = '{"url":';
  const bad = await bridge.showFromSignalFile(SIGNAL, 't2');
  assert.equal(bad.shown, false);
  assert.equal(vscode.panels.length, 1);
});

test('a path signal is served by the extension server and opened', async () => {
  const vscode = fakeVscode('{"path":"sweep/digest/day.html","title":"day","ts":5}');
  const bridge = createBridge(vscode, {
    startServer: async () => ({ baseUrl: 'http://127.0.0.1:54321' }),
    nextNonce: () => 'n',
  });
  const shown = await bridge.showFromSignalFile(SIGNAL, 'path-test');
  assert.equal(shown.url, 'http://127.0.0.1:54321/sweep/digest/day.html');
  assert.match(vscode.panels[0].webview.html, /127\.0\.0\.1:54321\/sweep\/digest\/day\.html/);
});

test('restored panels are adopted only via our serializer entry point', async () => {
  const vscode = fakeVscode('{"url":"http://x.test/a.html","ts":1}');
  const bridge = createBridge(vscode, { nextNonce: () => 'n' });
  const restored = fakePanel('simpleBrowserPush.view', 'Preview', {});
  bridge.adoptRestoredPanel(restored, { url: 'http://127.0.0.1:1/old.html', title: 'old' });
  assert.equal(bridge.panels.has(restored), true);
  assert.match(restored.webview.html, /old\.html/);
  // And a restored panel is what replace mode then reuses:
  await bridge.showFromSignalFile(SIGNAL, 'after-restore');
  assert.equal(vscode.panels.length, 0, 'no new panel created');
  assert.match(restored.webview.html, /x\.test\/a\.html/);
});

test('schedule() debounces bursts of writes into one read', async () => {
  const vscode = fakeVscode('{"url":"http://x.test/burst.html","ts":7}');
  let reads = 0;
  vscode.workspace.fs.readFile = async () => { reads++; return Buffer.from('{"url":"http://x.test/burst.html","ts":7}'); };
  const bridge = createBridge(vscode, { nextNonce: () => 'n' });
  bridge.schedule(SIGNAL, 'burst');
  bridge.schedule(SIGNAL, 'burst');
  bridge.schedule(SIGNAL, 'burst');
  await new Promise((r) => setTimeout(r, 300));
  assert.equal(reads, 1);
  assert.equal(vscode.panels.length, 1);
});

test('startPolling notices a newly written signal without any command', async () => {
  let text = '{"url":"http://x.test/first.html","ts":1}';
  const vscode = fakeVscode(text);
  vscode.workspace.fs.readFile = async () => Buffer.from(text);
  const bridge = createBridge(vscode, { nextNonce: () => 'n' });
  const stop = bridge.startPolling(SIGNAL, 20);
  await new Promise((r) => setTimeout(r, 70));
  text = '{"url":"http://x.test/second.html","ts":2}';
  await new Promise((r) => setTimeout(r, 70));
  stop();
  assert.equal(vscode.panels.length, 1, 'polling + replace = one panel, updated');
  assert.match(vscode.panels[0].webview.html, /second\.html/);
});

test('panel buttons act only on our own panel (reload/external/close)', async () => {
  const opened = [];
  const vscode = fakeVscode('{"url":"http://x.test/a.html","ts":1}');
  vscode.env.openExternal = async (uri) => { opened.push(String(uri)); return true; };
  const bridge = createBridge(vscode, { nextNonce: () => 'n' });
  await bridge.showFromSignalFile(SIGNAL, 'test');
  const panel = vscode.panels[0];
  const htmlBefore = panel.webview.html;
  await panel._msgCb({ act: 'reload' });
  assert.equal(typeof panel.webview.html, 'string');
  assert.ok(panel.webview.html.length > 0);
  await panel._msgCb({ act: 'open' });
  assert.deepEqual(opened, ['http://x.test/a.html']);
  await panel._msgCb({ act: 'close' });
  assert.equal(panel.disposed, true);
  assert.equal(bridge.panels.size, 0);
  assert.ok(htmlBefore.includes('x.test'));
});

test('tutorial buttons: write-signal writes a real signal file; demo-report pushes', async () => {
  const vscode = fakeVscode('{"url":"http://x.test/a.html","ts":1}');
  let written = null;
  vscode.workspace.fs.writeFile = async (uri, bytes) => { written = { uri, text: Buffer.from(bytes).toString() }; };
  const bridge = createBridge(vscode, {
    startServer: async () => ({ baseUrl: 'http://127.0.0.1:54321' }),
    nextNonce: () => 'n',
  });

  await bridge.showTutorial('test');
  assert.equal(vscode.panels.length, 1);
  assert.match(vscode.panels[0].webview.html, /Demo &amp; tutorial|Demo \/ Tutorial|demo-report/);
  assert.match(vscode.panels[0].webview.html, /data-act="write-signal"/);

  await vscode.panels[0]._msgCb({ act: 'write-signal' });
  assert.ok(written, 'signal file written to workspace');
  const parsed = JSON.parse(written.text);
  assert.equal(parsed.path, 'demo/report.html');

  await vscode.panels[0]._msgCb({ act: 'demo-report' });
  assert.equal(vscode.panels.length, 2, 'push opens its own panel; tutorial preserved');
  assert.match(vscode.panels[0].webview.html, /write-signal/, 'tutorial panel untouched');
  assert.match(vscode.panels[1].webview.html, /demo\/report\.html/);
});

test('REGRESSION (0.3.1): a replace-mode push never navigates the tutorial away', async () => {
  let text = '{"path":"demo/report.html","ts":1}';
  const vscode = fakeVscode(text);
  vscode.workspace.fs.readFile = async () => Buffer.from(text);
  const bridge = createBridge(vscode, {
    startServer: async () => ({ baseUrl: 'http://127.0.0.1:54321' }),
    nextNonce: () => 'n',
  });
  await bridge.showTutorial('test');
  const tutorialHtml = vscode.panels[0].webview.html;
  // Default openMode is replace — and the tutorial is the most recent panel.
  await bridge.showFromSignalFile(SIGNAL, 'push');
  assert.equal(vscode.panels.length, 2, 'preview got its own panel');
  assert.equal(vscode.panels[0].webview.html, tutorialHtml, 'tutorial untouched');
  // A second push replaces the PREVIEW panel, still not the tutorial.
  text = '{"path":"demo/report.html","ts":2}';
  await bridge.showFromSignalFile(SIGNAL, 'push2');
  assert.equal(vscode.panels.length, 2);
  assert.equal(vscode.panels[0].webview.html, tutorialHtml);
});

test('orchestration: 1·2·3 open together; +3s repushes Report 2 to front, +6s Report 1', async () => {
  const timers = [];
  const vscode = fakeVscode('{"url":"http://x.test/unused.html","ts":0}');
  const bridge = createBridge(vscode, {
    startServer: async () => ({ baseUrl: 'http://127.0.0.1:54321' }),
    nextNonce: () => 'n',
    setTimeoutImpl: (cb, ms) => { const handle = { cb, ms }; timers.push(handle); return handle; },
    clearTimeoutImpl: () => {},
  });

  await bridge.runDemoSequence();
  assert.equal(vscode.panels.length, 3, 'three reports simultaneously');
  assert.deepEqual(vscode.panels.map((p) => p.title), ['Report 1', 'Report 2', 'Report 3']);
  assert.match(vscode.panels[0].webview.html, /demo\/report1\.html/);
  assert.match(vscode.panels[2].webview.html, /demo\/report3\.html/);

  const flush = async () => { for (let i = 0; i < 5; i++) await new Promise((r) => setImmediate(r)); };
  assert.equal(timers[0].ms, 3000);
  vscode.panels.forEach((p) => { p.revealedWith = undefined; });
  timers[0].cb();
  await flush();
  assert.equal(vscode.panels.length, 3, 'repush reuses the keyed panel');
  assert.deepEqual(vscode.panels[1].revealedWith, [undefined, false], 'Report 2 brought to front at +3s');
  assert.equal(vscode.panels[0].revealedWith, undefined, 'Report 1 not yet');

  assert.equal(timers[1].ms, 6000);
  vscode.panels.forEach((p) => { p.revealedWith = undefined; });
  timers[1].cb();
  await flush();
  assert.deepEqual(vscode.panels[0].revealedWith, [undefined, false], 'Report 1 brought to front at +6s');
});

test('REGRESSION (0.4.1): a never-dismissed toast must not stall a sequence', async () => {
  const vscode = fakeVscode('{"url":"http://x.test/unused.html","ts":0}');
  vscode.window.showInformationMessage = () => new Promise(() => {}); // never dismissed
  const bridge = createBridge(vscode, {
    startServer: async () => ({ baseUrl: 'http://127.0.0.1:54321' }),
    nextNonce: () => 'n',
    setTimeoutImpl: () => 0,
    clearTimeoutImpl: () => {},
  });
  const result = await Promise.race([
    bridge.runDemoSequence(),
    new Promise((_, reject) => setTimeout(() => reject(new Error('sequence stalled on toast')), 2000)),
  ]);
  assert.equal(result.shown, true);
  assert.equal(vscode.panels.length, 3, 'all three reports opened despite pending toast');
});

test('timed reports get a fixed deadline; repush preserves it (no restart)', async () => {
  const vscode = fakeVscode('{"url":"http://x.test/unused.html","ts":0}');
  const bridge = createBridge(vscode, {
    startServer: async () => ({ baseUrl: 'http://127.0.0.1:54321' }),
    nextNonce: () => 'n',
  });
  await bridge.showTarget({ path: 'demo/report2.html' }, 'Report 2', 'demo', { forceMode: 'new', panelKey: 'demo2' });
  const first = vscode.panels[0].webview.html.match(/endsAt=(\d+)/)[1];
  const expected = Date.now() + 12000;
  assert.ok(Math.abs(Number(first) - expected) < 2000, 'deadline ≈ now + 12s');
  await bridge.showTarget({ path: 'demo/report2.html' }, 'Report 2', 'demo-repush', { panelKey: 'demo2' });
  const second = vscode.panels[0].webview.html.match(/endsAt=(\d+)/)[1];
  assert.equal(second, first, 'repush must not restart the countdown');
  assert.equal(vscode.panels.length, 1, 'same keyed panel reused');
});

test('REGRESSION (0.4.3): persisted dedupe survives a simulated reload', async () => {
  const store = new Map();
  const stateStore = { get: (k) => store.get(k), set: (k, v) => store.set(k, v) };
  const signal = '{"path":"demo/report.html","title":"Example report (pushed by tutorial button)","ts":42}';

  const before = fakeVscode(signal);
  const bridge1 = createBridge(before, {
    startServer: async () => ({ baseUrl: 'http://127.0.0.1:54321' }),
    nextNonce: () => 'n',
    stateStore,
  });
  await bridge1.showFromSignalFile(SIGNAL, 'first-session');
  assert.equal(before.panels.length, 1);

  // Simulate window reload: brand-new bridge (fresh memory), same store,
  // same stale signal file still on disk.
  const after = fakeVscode(signal);
  const bridge2 = createBridge(after, {
    startServer: async () => ({ baseUrl: 'http://127.0.0.1:54321' }),
    nextNonce: () => 'n',
    stateStore,
  });
  const again = await bridge2.showFromSignalFile(SIGNAL, 'activation-after-reload');
  assert.equal(again.reason, 'duplicate', 'stale signal must not resurrect');
  assert.equal(after.panels.length, 0, 'no panel recreated after reload');
});

test('activationMode=restore re-shows on activation; show-once does not', async () => {
  const signal = '{"path":"demo/report.html","title":"Example report (pushed by tutorial button)","ts":42}';
  const store = new Map([['lastShownSignalKey', '42|path:demo/report.html']]);
  const stateStore = { get: (k) => store.get(k), set: (k, v) => store.set(k, v) };
  const flush = async () => { for (let i = 0; i < 5; i++) await new Promise((r) => setTimeout(r, 60)); };

  // show-once: persisted key suppresses the stale signal after reload.
  const once = fakeVscode(signal, { activationMode: 'show-once' });
  const b1 = createBridge(once, { startServer: async () => ({ baseUrl: 'http://127.0.0.1:1' }), nextNonce: () => 'n', stateStore });
  b1.prepareActivation(SIGNAL);
  await flush();
  assert.equal(once.panels.length, 0, 'show-once: no resurrection');

  // restore: activation forgets the key and the waiting signal shows.
  const restore = fakeVscode(signal, { activationMode: 'restore' });
  const b2 = createBridge(restore, { startServer: async () => ({ baseUrl: 'http://127.0.0.1:1' }), nextNonce: () => 'n', stateStore });
  b2.prepareActivation(SIGNAL);
  await flush();
  assert.equal(restore.panels.length, 1, 'restore: waiting signal shows on activation');
});

test('clearSignal deletes the waiting signal file', async () => {
  const vscode = fakeVscode('{"path":"demo/report.html","ts":1}');
  let deleted = null;
  vscode.workspace.fs.delete = async (uri) => { deleted = uri; };
  const bridge = createBridge(vscode, {});
  const result = await bridge.clearSignal(SIGNAL);
  assert.equal(result.cleared, true);
  assert.ok(deleted.fsPath.endsWith('preview-push.json'));
});

test('a failed server start does not poison later pushes (retry with fresh settings)', async () => {
  let attempts = 0;
  const vscode = fakeVscode('{"path":"digest.html","ts":1}');
  const bridge = createBridge(vscode, {
    startServer: async () => {
      attempts++;
      if (attempts === 1) throw new Error('all ports forbidden');
      return { baseUrl: 'http://127.0.0.1:54321' };
    },
    nextNonce: () => 'n',
  });
  await assert.rejects(bridge.showFromSignalFile(SIGNAL, 'first'));
  const second = await bridge.showFromSignalFile(SIGNAL, 'retry');
  assert.equal(second.shown, true, 'retry after fixing forbiddenPorts succeeds without reload');
  assert.equal(attempts, 2);
});

test('malformed forbiddenPorts entries warn once at server start', async () => {
  const warnings = [];
  const vscode = fakeVscode('{"path":"digest.html","ts":1}', { forbiddenPorts: ['abc', '9000-8000', 5432] });
  vscode.window.showWarningMessage = async (msg) => { warnings.push(msg); };
  const bridge = createBridge(vscode, {
    startServer: async () => ({ baseUrl: 'http://127.0.0.1:54321' }),
    nextNonce: () => 'n',
  });
  await bridge.showFromSignalFile(SIGNAL, 'test');
  assert.equal(warnings.length, 1);
  assert.match(warnings[0], /abc/);
  assert.match(warnings[0], /9000-8000/);
});

test('ts-less signals dedupe on size+mtime: in-place edits re-show, repeats do not', async () => {
  let stat = { size: 40, mtime: 1000 };
  const vscode = fakeVscode('{"path":"digest.html"}');
  vscode.workspace.fs.stat = async () => stat;
  const bridge = createBridge(vscode, {
    startServer: async () => ({ baseUrl: 'http://127.0.0.1:54321' }),
    nextNonce: () => 'n',
  });

  const first = await bridge.showFromSignalFile(SIGNAL, 'first');
  assert.equal(first.shown, true);
  const repeat = await bridge.showFromSignalFile(SIGNAL, 'repeat');
  assert.equal(repeat.reason, 'duplicate', 'unchanged ts-less signal dedupes');

  stat = { size: 52, mtime: 2000 }; // agent edits the signal in place, no ts
  const edited = await bridge.showFromSignalFile(SIGNAL, 'edited');
  assert.equal(edited.shown, true, 'edited ts-less signal is a new push');
});

test('activation retries until the signal file is readable (remote-ready race)', async () => {
  let reads = 0;
  const vscode = fakeVscode('{"path":"digest.html","ts":9}');
  vscode.workspace.fs.readFile = async () => {
    reads++;
    if (reads < 3) throw new Error('remote not ready');
    return Buffer.from('{"path":"digest.html","ts":9}');
  };
  const bridge = createBridge(vscode, {
    startServer: async () => ({ baseUrl: 'http://127.0.0.1:54321' }),
    nextNonce: () => 'n',
    activationRetryDelaysMs: [5, 10],
  });
  bridge.prepareActivation(SIGNAL);
  await new Promise((r) => setTimeout(r, 400)); // debounce 150ms + retries
  assert.ok(reads >= 3, `expected retries, got ${reads} reads`);
  assert.equal(vscode.panels.length, 1, 'late activation read still shows');
});

test('a signal with panelKey repushes exactly that panel to the front', async () => {
  let text = '{"path":"demo/report1.html","panelKey":"demo1","ts":1}';
  const vscode = fakeVscode(text);
  vscode.workspace.fs.readFile = async () => Buffer.from(text);
  const bridge = createBridge(vscode, {
    startServer: async () => ({ baseUrl: 'http://127.0.0.1:54321' }),
    nextNonce: () => 'n',
  });
  await bridge.showFromSignalFile(SIGNAL, 'open1');
  text = '{"path":"demo/report2.html","panelKey":"demo2","ts":2}';
  await bridge.showFromSignalFile(SIGNAL, 'open2');
  assert.equal(vscode.panels.length, 2);
  vscode.panels.forEach((p) => { p.revealedWith = undefined; });

  text = '{"path":"demo/report1.html","panelKey":"demo1","ts":3}';
  await bridge.showFromSignalFile(SIGNAL, 'repush1');
  assert.equal(vscode.panels.length, 2, 'repush reuses the keyed panel, no duplicate');
  assert.deepEqual(vscode.panels[0].revealedWith, [undefined, false], 'Report 1 brought to front');
  assert.equal(vscode.panels[1].revealedWith, undefined, 'Report 2 untouched');
});

test('a signal endsAt pins the timed deadline from the agent clock', async () => {
  const fixed = 1798547900000;
  const vscode = fakeVscode(`{"path":"demo/report1.html","panelKey":"demo1","endsAt":${fixed},"ts":1}`);
  const bridge = createBridge(vscode, {
    startServer: async () => ({ baseUrl: 'http://127.0.0.1:54321' }),
    nextNonce: () => 'n',
  });
  await bridge.showFromSignalFile(SIGNAL, 'agent-timed');
  assert.ok(vscode.panels[0].webview.html.includes(`endsAt=${fixed}`), 'agent deadline used verbatim');
});

test('a restored path panel is rebuilt against the new session port, keeping key', async () => {
  const vscode = fakeVscode('{"url":"http://x.test/a.html","ts":1}');
  const bridge = createBridge(vscode, {
    startServer: async () => ({ baseUrl: 'http://127.0.0.1:54321' }),
    nextNonce: () => 'n',
  });
  const restored = fakePanel('simpleBrowserPush.view', 'day', {});
  await bridge.adoptRestoredPanel(restored, {
    url: 'http://127.0.0.1:1/sweep/digest/day.html',
    title: 'day',
    path: 'sweep/digest/day.html',
    kind: 'preview',
    key: 'demo1',
  });
  assert.equal(bridge.panels.has(restored), true);
  assert.match(restored.webview.html, /127\.0\.0\.1:54321\/sweep\/digest\/day\.html/, 're-pointed at the live port, not the dead saved one');
  assert.equal(restored._sbp.key, 'demo1', 'panel key survives restore');
  assert.equal(restored._sbp.kind, 'preview');
});

test('a restored tutorial panel is rebuilt as tutorial HTML, not a blank preview', async () => {
  const vscode = fakeVscode('{"url":"http://x.test/a.html","ts":1}');
  const bridge = createBridge(vscode, { nextNonce: () => 'n' });
  const restored = fakePanel('simpleBrowserPush.view', 'Demo / Tutorial', {});
  await bridge.adoptRestoredPanel(restored, { kind: 'tutorial', title: 'Demo / Tutorial' });
  assert.equal(restored._sbp.kind, 'tutorial');
  assert.match(restored.webview.html, /preview-push\.json/, 'tutorial content rebuilt');
  assert.doesNotMatch(restored.webview.html, /about:blank/);
});

test('a failing push notifies loudly once per signal, not every poll', async () => {
  const vscode = fakeVscode('{"path":"day.html","title":"day","ts":9}');
  vscode.workspace.fs.readFile = async () => Buffer.from('{"path":"day.html","title":"day","ts":9}');
  const bridge = createBridge(vscode, {
    startServer: async () => { throw new Error('no usable port'); },
    nextNonce: () => 'n',
  });
  await assert.rejects(bridge.showFromSignalFile(SIGNAL, 'poll'), /no usable port/);
  await assert.rejects(bridge.showFromSignalFile(SIGNAL, 'poll'), /no usable port/);
  assert.equal((vscode.window.errorMessages || []).length, 1, 'one notification per failing signal key');
});

test('polling shows a signal exactly once even in openMode=new', async () => {
  const vscode = fakeVscode('{"url":"http://x.test/poll.html","ts":3}', { openMode: 'new' });
  vscode.workspace.fs.readFile = async () => Buffer.from('{"url":"http://x.test/poll.html","ts":3}');
  const bridge = createBridge(vscode, { nextNonce: () => 'n' });
  const stop = bridge.startPolling(SIGNAL, 20);
  await new Promise((r) => setTimeout(r, 110)); // several poll ticks, same signal
  stop();
  assert.equal(vscode.panels.length, 1, 'repeated polls of one signal open one panel only');
});
