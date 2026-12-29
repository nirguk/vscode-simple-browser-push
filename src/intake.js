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

function createSignalIntake(vscode, { stateStore, onSignal, activationRetryDelaysMs }) {
  // Dedupe memory survives window reloads when the caller supplies a
  // persistent store (activate passes context.workspaceState). Without it,
  // a stale signal file would be re-shown on every activation.
  let lastShownKey = '';
  try {
    lastShownKey = (stateStore && stateStore.get(STATE_KEY)) || '';
  } catch (_) { /* in-memory only */ }
  let debounce = null;
  // One loud notification per failing signal key: a polled push otherwise
  // retries every POLL_MS and would spam (or, logging only, fail silently
  // where the README promises "loudly").
  const notifiedFailureKeys = new Set();
  function notifyPushFailure(key, err) {
    console.error(`[simple-browser-push] push failed: ${err && err.message ? err.message : err}`);
    if (notifiedFailureKeys.has(key)) return;
    notifiedFailureKeys.add(key);
    if (vscode.window && typeof vscode.window.showErrorMessage === 'function') {
      Promise.resolve(vscode.window.showErrorMessage(
        `Simple Browser Push: failed to show preview — ${err && err.message ? err.message : err}`
      )).catch(() => {});
    }
  }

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
    // Dedupe key: explicit ts + target normally. Without ts, fold in the
    // signal file's size+mtime so editing it in place counts as a new push
    // after reloads too (persisted key includes them), while an untouched
    // ts-less signal still dedupes forever.
    let effectiveKey = signal.key;
    if (signal.ts === null && typeof vscode.workspace.fs.stat === 'function') {
      try {
        const stat = await vscode.workspace.fs.stat(uri);
        effectiveKey = `${signal.key}|${stat.size}:${stat.mtime}`;
      } catch (_) { /* target-only key remains */ }
    }
    if (effectiveKey === lastShownKey) return { reason: 'duplicate' };
    lastShownKey = effectiveKey; // reserve: concurrent polls dedupe
    return { signal, key: effectiveKey };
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
    if (!read.signal) {
      if (reason.startsWith('activation')) {
        console.info(`[simple-browser-push] ${reason}: no show (${read.reason})`);
      }
      return { shown: false, reason: read.reason };
    }
    let result;
    try {
      result = await onSignal(read.signal, reason);
    } catch (err) {
      rollbackSignal(read.key);
      notifyPushFailure(read.key, err);
      throw err;
    }
    commitSignal(read.key);
    if (reason.startsWith('activation')) {
      console.info(`[simple-browser-push] ${reason}: shown (${read.signal.key})`);
    }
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
  const activationDelays = activationRetryDelaysMs || [0, 1000, 3000, 7000];

  function prepareActivation(signalPath) {
    const mode = readSettings(vscode).activationMode;
    if (mode === 'restore') {
      lastShownKey = '';
    }
    console.info(
      `[simple-browser-push] activation: folders=${(vscode.workspace.workspaceFolders || []).length} mode=${mode} signalPath=${signalPath}`
    );
    // The debounced schedule alone races remote-filesystem readiness after
    // a reload (proven live: silent no-show). Retry reads at increasing
    // delays; dedupe makes repeats harmless.
    schedule(signalPath, 'activation');
    for (const delay of activationDelays) {
      if (delay === 0) continue;
      setTimeout(() => {
        showFromSignalFile(signalPath, 'activation-retry').catch(logPushFailure);
      }, delay);
    }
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
