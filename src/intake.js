// Signal intake: owns the signal file's lifecycle — reading, parsing,
// dedupe (in-memory + persisted), polling/scheduling, activation
// philosophy, and clearing. Showing is the caller's job (`onSignal`);
// intake decides *whether* a write is new, never how it looks.

'use strict';

const { parseSignal } = require('./signal');
const { readSettings } = require('./config');

const DEBOUNCE_MS = 150;
const POLL_MS = 1500;
const STATE_KEY = 'lastShownSignalKey';

const signalSegments = (signalPath) =>
  String(signalPath).replaceAll('\\', '/').split('/').filter((s) => s && s !== '.');

const logPushFailure = (err) =>
  console.error(`[simple-browser-push] push failed: ${err && err.message ? err.message : err}`);

function createSignalIntake(vscode, { stateStore, onSignal }) {
  // Dedupe memory survives window reloads when the caller supplies a
  // persistent store (activate passes context.workspaceState). Without it,
  // a stale signal file would be re-shown on every activation.
  let lastShownKey = '';
  try {
    lastShownKey = (stateStore && stateStore.get(STATE_KEY)) || '';
  } catch (_) { /* in-memory only */ }
  let debounce = null;

  const firstFolderUri = () => {
    const folders = vscode.workspace.workspaceFolders;
    return folders && folders.length > 0 ? folders[0].uri : null;
  };

  // Read and dedupe-check the signal file. Returns {signal} for a new
  // signal (key reserved in memory), or {reason} for nothing-to-do.
  async function readNewSignal(signalPath) {
    const folderUri = firstFolderUri();
    if (!folderUri) return { reason: 'no-workspace' };
    const uri = vscode.Uri.joinPath(folderUri, ...signalSegments(signalPath));
    let text;
    try {
      text = Buffer.from(await vscode.workspace.fs.readFile(uri)).toString('utf8');
    } catch (_) {
      return { reason: 'no-signal-file' };
    }
    const signal = parseSignal(text);
    if (!signal) return { reason: 'unusable-signal' };
    if (signal.key === lastShownKey) return { reason: 'duplicate' };
    lastShownKey = signal.key; // reserve: concurrent polls dedupe
    return { signal };
  }

  // Persist after a successful show; roll back on failure so the same
  // signal can be retried (e.g. after fixing forbiddenPorts).
  function commitSignal(key) {
    try {
      if (stateStore) stateStore.set(STATE_KEY, key);
    } catch (_) { /* in-memory dedupe still applies */ }
  }

  function rollbackSignal(key) {
    if (lastShownKey === key) lastShownKey = '';
  }

  async function showFromSignalFile(signalPath, reason) {
    const read = await readNewSignal(signalPath);
    if (!read.signal) return { shown: false, reason: read.reason };
    let result;
    try {
      result = await onSignal(read.signal, reason);
    } catch (err) {
      rollbackSignal(read.signal.key);
      throw err;
    }
    commitSignal(read.signal.key);
    return result;
  }

  function schedule(signalPath, reason) {
    if (debounce) clearTimeout(debounce);
    debounce = setTimeout(() => {
      showFromSignalFile(signalPath, reason).catch(logPushFailure);
    }, DEBOUNCE_MS);
  }

  function startPolling(signalPath, intervalMs = POLL_MS) {
    const timer = setInterval(() => {
      showFromSignalFile(signalPath, 'poll').catch(logPushFailure);
    }, intervalMs);
    return () => clearInterval(timer);
  }

  // Activation-time behaviour, by philosophy (setting activationMode):
  //  - "restore": the signal file is STATE ("show this until replaced").
  //    Forget the dedupe memory so the waiting signal shows on every
  //    activation. Clearing state is the agent's/user's job: overwrite the
  //    signal with the next push, or delete the file (clearSignal).
  //  - "show-once": the signal is an EVENT. Persisted dedupe means a signal
  //    already shown in a previous session never resurrects; a never-shown
  //    signal (written while the window was closed) still shows.
  function prepareActivation(signalPath) {
    if (readSettings(vscode).activationMode === 'restore') {
      lastShownKey = '';
    }
    schedule(signalPath, 'activation');
  }

  // State management: remove the waiting signal file, if present. In
  // restore mode this is the dismissal path — after it, reloads have
  // nothing to restore.
  async function clearSignal(signalPath) {
    const folderUri = firstFolderUri();
    if (!folderUri) return { cleared: false };
    const uri = vscode.Uri.joinPath(folderUri, ...signalSegments(signalPath));
    try {
      await vscode.workspace.fs.delete(uri, { useTrash: false });
      return { cleared: true };
    } catch (_) {
      return { cleared: false };
    }
  }

  return {
    showFromSignalFile,
    schedule,
    startPolling,
    prepareActivation,
    clearSignal,
    reset: () => { lastShownKey = ''; },
  };
}

module.exports = { createSignalIntake, signalSegments, DEBOUNCE_MS, POLL_MS };
