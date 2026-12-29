// Settings, read in one place. Every value is validated: a malformed
// setting falls back to its default instead of breaking previewing.
// The extension host merges user + workspace settings for us — by
// VS Code's own precedence the *workspace's* settings win over the
// user's, so a committed .vscode/settings.json governs everyone who
// opens this workspace (see README "Settings precedence").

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
  const activationMode = get('activationMode', 'restore');

  return {
    signalPath: normalizeSignalPath(get('signalPath', DEFAULT_SIGNAL_PATH)),
    openMode: openMode === 'new' ? 'new' : 'replace',
    bringToFront: get('bringToFront', true) !== false,
    activationMode: activationMode === 'show-once' ? 'show-once' : 'restore',
    forbiddenPorts: Array.isArray(get('forbiddenPorts', [])) ? get('forbiddenPorts', []) : [],
  };
}

// Workspace-relative, forward-slash form: trim whitespace, unify
// separators, strip leading ./ segments. Absolute paths (POSIX or drive
// letter) and any ".." segment fall back to the default — a signal
// path must stay inside the workspace, including for the tutorial's
// write/clear buttons, which create and delete this file. Directories
// are NOT created by reading settings; writers (agents, scripts, the
// demo button) create parents themselves.
function normalizeSignalPath(value) {
  if (typeof value !== 'string') return DEFAULT_SIGNAL_PATH.replaceAll('\\', '/');
  const normalized = value.trim().replaceAll('\\', '/').replace(/^(\.\/)+/, '');
  if (!normalized || normalized.startsWith('/') || /^[a-zA-Z]:\//.test(normalized) || normalized.split('/').includes('..')) {
    return DEFAULT_SIGNAL_PATH.replaceAll('\\', '/');
  }
  return normalized;
}

module.exports = { readSettings, normalizeSignalPath, DEFAULT_SIGNAL_PATH, SECTION };
