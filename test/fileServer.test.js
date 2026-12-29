'use strict';

// The real workspace reader (fileServer.js), exercised end-to-end through
// the preview server it feeds: a symlink inside the workspace must not
// smuggle outside files to loopback, and a remote (non-file:) workspace
// must be read through the VS Code API even when a same-named local path
// exists on this machine.

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { createServerResolver } = require('../src/fileServer');

function fakeVscode({ scheme, root, remoteFiles = {} }) {
  const uri = { scheme, fsPath: root };
  return {
    workspace: {
      workspaceFolders: [{ uri }],
      fs: {
        readFile: async (u) => {
          const rel = path.relative(root, u.fsPath).split(path.sep).join('/');
          if (Object.prototype.hasOwnProperty.call(remoteFiles, rel)) return Buffer.from(remoteFiles[rel]);
          throw new Error(`no such remote file: ${rel}`);
        },
      },
      getConfiguration: () => ({ get: () => undefined }),
    },
    Uri: {
      joinPath: (base, ...parts) => ({ scheme: base.scheme, fsPath: path.join(base.fsPath, ...parts) }),
    },
  };
}

test('symlink inside the workspace cannot smuggle outside files', async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sbp-ws-'));
  const ws = path.join(tmp, 'ws');
  const outside = path.join(tmp, 'outside');
  fs.mkdirSync(ws);
  fs.mkdirSync(outside);
  fs.writeFileSync(path.join(ws, 'ok.html'), '<b>inside</b>');
  fs.writeFileSync(path.join(outside, 'secret.txt'), 'outside-secret');
  fs.symlinkSync(path.join(outside, 'secret.txt'), path.join(ws, 'link.txt'));

  const resolver = createServerResolver(fakeVscode({ scheme: 'file', root: ws }), { nextNonce: () => 'n' });
  try {
    const base = await resolver.ensureServerUrl();
    assert.equal((await fetch(`${base}/ok.html`)).status, 200);
    const escaped = await fetch(`${base}/link.txt`);
    assert.equal(escaped.status, 404, 'symlink escaping the workspace must not be served');
    assert.equal(await resolver.readWorkspaceFile('link.txt'), null);
  } finally {
    await resolver.closeServer();
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('remote (ssh:) workspace is read via the API, not the local disk', async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sbp-remote-'));
  // A same-named local file exists on this machine; it must NOT be served.
  fs.writeFileSync(path.join(tmp, 'page.html'), '<b>local wrong-machine copy</b>');

  const vscode = fakeVscode({
    scheme: 'ssh',
    root: tmp,
    remoteFiles: { 'page.html': '<b>remote copy</b>' },
  });
  const resolver = createServerResolver(vscode, { nextNonce: () => 'n' });
  try {
    const base = await resolver.ensureServerUrl();
    const res = await fetch(`${base}/page.html`);
    assert.equal(res.status, 200);
    assert.equal(await res.text(), '<b>remote copy</b>');
  } finally {
    await resolver.closeServer();
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});
