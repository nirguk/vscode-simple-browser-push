'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { buildAgentInstructionsBlock, START_MARKER } = require('../src/agentInstructions');
const { createDemoActions } = require('../src/demoActions');

test('block is self-contained: schema, demo queue, state hygiene', () => {
  const block = buildAgentInstructionsBlock();
  assert.match(block, /clear/i, 'state-clearing duty is in the block');
  for (const needle of [START_MARKER, 'preview-push.json', 'panelKey', 'demo/report1.html', 'demo2', 'Show Demo / Tutorial']) {
    assert.ok(block.includes(needle), `missing: ${needle}`);
  }
});

function fakeHost() {
  const state = { clipboard: null, written: null, messages: [], opened: null };
  let stored = null;
  return {
    state,
    vscode: {
      workspace: {
        workspaceFolders: [{ uri: { fsPath: '/ws' } }],
        fs: {
          readFile: async () => {
            if (stored === null) throw new Error('no file');
            return Buffer.from(stored);
          },
          writeFile: async (uri, bytes) => { stored = Buffer.from(bytes).toString(); state.written = stored; },
          createDirectory: async () => {},
        },
        openTextDocument: async () => ({}),
      },
      Uri: { joinPath: (base, ...parts) => ({ fsPath: [base.fsPath, ...parts].join('/') }) },
      env: { clipboard: { writeText: async (txt) => { state.clipboard = txt; } }, openExternal: async () => true },
      window: {
        showInformationMessage: async (m) => { state.messages.push(m); },
        showTextDocument: async (doc) => { state.opened = doc; },
      },
      commands: { executeCommand: async () => {} },
    },
  };
}

test('copy action puts the block on the clipboard (and never writes AGENTS.md)', async () => {
  const { vscode, state } = fakeHost();
  const actions = createDemoActions(vscode, {
    panels: { size: 0 },
    showTarget: async () => ({ shown: true }),
    clearSignal: async () => ({ cleared: true }),
    resetTimedDeadlines: () => {},
    nextNonce: () => 'n',
  });

  await actions.handle('copy-agent-instructions');
  assert.ok(state.clipboard.includes(START_MARKER));

  assert.equal(state.written, null, 'copy must not write any file');
});

const fs = require('fs');
const path = require('path');

test('README carries the generated agent block verbatim', () => {
  const readme = fs.readFileSync(path.join(__dirname, '..', 'README.md'), 'utf8');
  assert.ok(
    readme.includes(buildAgentInstructionsBlock().trim()),
    'README agent section must stay identical to the Copy output'
  );
});
