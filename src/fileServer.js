// Server resolution for `path` signals: start the loopback preview server
// once, memoize its base URL, and read workspace files for it — including
// the demo's virtual documents, which exist only as generated strings.
// A failed start clears the memo so the next push retries with the
// then-current settings (e.g. after fixing forbiddenPorts).

'use strict';

const fs = require('fs');
const path = require('path');
const { startPreviewServer, isInsideDir, invalidForbiddenEntries } = require('./server');
const { buildTutorialHtml, buildExampleReportHtml, buildTimedReportHtml, TIMED_REPORTS, TUTORIAL_PATH, REPORT_PATH } = require('./demo');
const { readSettings } = require('./config');

function createServerResolver(vscode, { startServer, nextNonce }) {
  let serverBaseUrl = null; // memoized promise<string> once started
  let startedServer = null; // the listening server, for closeServer()

  async function readWorkspaceFile(relPath) {
    if (relPath === REPORT_PATH) return Buffer.from(buildExampleReportHtml());
    const timed = TIMED_REPORTS.find((r) => relPath === `demo/report${r.n}.html`);
    if (timed) return Buffer.from(buildTimedReportHtml(timed));
    if (relPath === TUTORIAL_PATH) return Buffer.from(buildTutorialHtml(nextNonce()));

    const folders = vscode.workspace.workspaceFolders;
    if (!folders || folders.length === 0) return null;
    try {
      const root = folders[0].uri.fsPath;
      // Scheme gate: only a genuine file: workspace may take the local
      // branch. A remote (SSH/container) folder whose path happens to
      // also exist on this machine must be read through the VS Code API,
      // never from the local disk — otherwise the wrong machine's file
      // (or a 404 for a file that exists only remotely) is served.
      if (folders[0].uri.scheme === 'file' && root && fs.existsSync(root)) {
        // Local workspace: canonical containment with realpath, so a
        // symlink inside the workspace cannot smuggle outside files
        // to the loopback server.
        const realRoot = fs.realpathSync(root);
        let realCandidate;
        try {
          realCandidate = fs.realpathSync(path.resolve(realRoot, relPath));
        } catch (_) {
          return null;
        }
        if (!isInsideDir(realRoot, realCandidate)) return null;
        return fs.readFileSync(realCandidate);
      }
      // Remote workspace: fsPath is not a local path and the VS Code API
      // exposes no canonicalization — string checks (server.js) plus the
      // extension allowlist are the controls. Documented residual risk
      // in README.md (Security notes).
      const uri = vscode.Uri.joinPath(folders[0].uri, ...relPath.split('/'));
      return Buffer.from(await vscode.workspace.fs.readFile(uri));
    } catch (_) {
      return null;
    }
  }

  function warnAboutInvalidPorts(forbiddenPorts) {
    const invalid = invalidForbiddenEntries(forbiddenPorts);
    if (invalid.length && typeof vscode.window.showWarningMessage === 'function') {
      Promise.resolve(vscode.window.showWarningMessage(
        `Simple Browser Push: ignoring ${invalid.length} malformed forbiddenPorts entr${invalid.length === 1 ? 'y' : 'ies'}: ${invalid.map(String).join(', ')}`
      )).catch(() => {});
    }
  }

  function ensureServerUrl() {
    if (!serverBaseUrl) {
      const settingsAtStart = readSettings(vscode);
      warnAboutInvalidPorts(settingsAtStart.forbiddenPorts);
      const start =
        startServer ||
        (() => startPreviewServer(readWorkspaceFile, { forbiddenPorts: settingsAtStart.forbiddenPorts }));
      const started = start()
        .then(({ server, baseUrl }) => { startedServer = server || null; return baseUrl; })
        .catch((err) => {
          if (serverBaseUrl === started) serverBaseUrl = null;
          throw err;
        });
      serverBaseUrl = started;
    }
    return serverBaseUrl;
  }

  return {
    ensureServerUrl,
    // Exposed for tests (and lifecycle completeness): the workspace
    // reader itself, and closing the memoized server if one started.
    readWorkspaceFile,
    closeServer() {
      if (startedServer) {
        const s = startedServer;
        startedServer = null;
        serverBaseUrl = null;
        return new Promise((resolve) => s.close(() => resolve()));
      }
      return Promise.resolve();
    },
  };
}

module.exports = { createServerResolver };
