'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readSettings, normalizeSignalPath } = require('../src/config');

function fakeVscodeWith(map) {
  return { workspace: { getConfiguration: () => ({ get: (k) => map[k] }) } };
}

test('normalizeSignalPath unifies separators and strips ./', () => {
  assert.equal(normalizeSignalPath('.vscode/preview-push.json'), '.vscode/preview-push.json');
  assert.equal(normalizeSignalPath('./.vscode/preview-push.json'), '.vscode/preview-push.json');
  assert.equal(normalizeSignalPath('.vscode\\preview-push.json'), '.vscode/preview-push.json');
  assert.equal(normalizeSignalPath('  build/signal.json  '), 'build/signal.json');
});

test('normalizeSignalPath rejects absolute paths to the default', () => {
  const def = normalizeSignalPath('');
  assert.equal(normalizeSignalPath('/etc/passwd'), def);
  assert.equal(normalizeSignalPath('C:\\evil\\x.json'), def);
  assert.equal(normalizeSignalPath(42), def);
});

test('readSettings validates enums and defaults forbiddenPorts', () => {
  const s = readSettings(fakeVscodeWith({ openMode: 'sideways', activationMode: 'whatever', bringToFront: false }));
  assert.equal(s.openMode, 'replace');
  assert.equal(s.activationMode, 'show-once');
  assert.equal(s.bringToFront, false);
  assert.deepEqual(s.forbiddenPorts, []);
});
