'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createPanelManager, VIEW_TYPE } = require('../src/panels');

function fakeVscode() {
  return {
    ViewColumn: { Active: 1 },
    Uri: { parse: (s) => ({ toString: () => s }) },
    env: { openExternal: async () => true },
    window: {
      createWebviewPanel: (viewType, title, options) => {
        const panel = {
          viewType, title, options,
          _disposeCb: null,
          webview: { html: '', onDidReceiveMessage() {} },
          onDidDispose(cb) { panel._disposeCb = cb; },
          reveal() {},
          dispose() { if (panel._disposeCb) panel._disposeCb(); },
        };
        return panel;
      },
    },
  };
}

test('manager creates only its own viewType and forgets disposed panels', () => {
  const vscode = fakeVscode();
  const panels = createPanelManager(vscode, { nextNonce: () => 'n', onMessage: async () => {} });
  const a = panels.create({ title: 'A', url: 'http://127.0.0.1:1/a.html' });
  const b = panels.create({ title: 'B', url: 'http://127.0.0.1:1/b.html', kind: 'tutorial' });
  assert.equal(a.panel.viewType, VIEW_TYPE);
  assert.equal(panels.size, 2);
  assert.equal(panels.mostRecentPreview().panel, a.panel, 'tutorial kinds are not push targets');
  a.panel.dispose();
  assert.equal(panels.mostRecentPreview(), undefined);
});

test('keyed lookup finds exactly the addressed panel', () => {
  const vscode = fakeVscode();
  const panels = createPanelManager(vscode, { nextNonce: () => 'n', onMessage: async () => {} });
  panels.create({ title: 'One', url: 'http://x/1', key: 'demo1' });
  const two = panels.create({ title: 'Two', url: 'http://x/2', key: 'demo2' });
  assert.equal(panels.findByKey('demo2').panel, two.panel);
  assert.equal(panels.findByKey('nope'), undefined);
});
