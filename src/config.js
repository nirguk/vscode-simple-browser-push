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

  const signalPath = get('signalPath', DEFAULT_SIGNAL_PATH);
  const openMode = get('openMode', 'replace');
  const activationMode = get('activationMode', 'show-once');

  return {
    signalPath: typeof signalPath === 'string' && signalPath ? signalPath : DEFAULT_SIGNAL_PATH,
    openMode: openMode === 'new' ? 'new' : 'replace',
    bringToFront: get('bringToFront', true) !== false,
    activationMode: activationMode === 'restore' ? 'restore' : 'show-once',
    forbiddenPorts: get('forbiddenPorts', []),
  };
}

module.exports = { readSettings, DEFAULT_SIGNAL_PATH, SECTION };
