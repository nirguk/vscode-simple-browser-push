// Settings, read in one place. Every value is validated: a malformed
// setting falls back to its default instead of breaking previewing.
// The extension host merges user + workspace settings for us — the
// *user's* choice of philosophy wins over any workspace default, by
// VS Code's own precedence.

'use strict';

const path = require('path');

const DEFAULT_SIGNAL_PATH = path.join('.vscode', 'preview-push.json');
const SECTION = 'simpleBrowserPush';

function readSettings(vscode) {
  const section = vscode.workspace.getConfiguration(SECTION);
  const get = (key, fallback) => {
    try {
      const value = section.get(key);
      return value === undefined || value === null ? fallback : value;
    } catch (_) {
      return fallback;
    }
  };

  const openMode = get('openMode', 'replace');
  const activationMode = get('activationMode', 'show-once');

  return {
    signalPath: normalizeSignalPath(get('signalPath', DEFAULT_SIGNAL_PATH)),
    openMode: openMode === 'new' ? 'new' : 'replace',
    bringToFront: get('bringToFront', true) !== false,
    activationMode: activationMode === 'restore' ? 'restore' : 'show-once',
    forbiddenPorts: get('forbiddenPorts', []),
  };
}

// Workspace-relative, forward-slash form: trim whitespace, unify
// separators, strip leading ./ segments. Absolute paths (POSIX or drive
// letter) fall back to the default — a signal path must stay inside the
// workspace. Directories are NOT created by reading settings; writers
// (agents, scripts, the demo button) create parents themselves.
function normalizeSignalPath(value) {
  if (typeof value !== 'string') return DEFAULT_SIGNAL_PATH.replaceAll('\\', '/');
  const normalized = value.trim().replaceAll('\\', '/').replace(/^(\.\/)+/, '');
  if (!normalized || normalized.startsWith('/') || /^[a-zA-Z]:\//.test(normalized)) {
    return DEFAULT_SIGNAL_PATH.replaceAll('\\', '/');
  }
  return normalized;
}

module.exports = { readSettings, normalizeSignalPath, DEFAULT_SIGNAL_PATH, SECTION };
