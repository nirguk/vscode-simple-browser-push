// HTML for our own tracked preview panels — pure string building, tested
// without VS Code. Deliberately NOT the built-in Simple Browser: that is a
// shared singleton we cannot identify as ours, so a push could navigate
// away a tab the user opened themselves. Our panels use our own viewType
// (see extension.js), are tracked by object identity, and never touch
// anyone else's panels.

'use strict';

function escapeHtml(value) {
  return String(value)
    .replaceAll('&', '&amp;')
    .replaceAll('"', '&quot;')
    .replaceAll('<', '&lt;');
}

// JSON embedded in a <script> block: </script> must never appear literally.
function embedJson(value) {
  return JSON.stringify(value).replaceAll('<', '\\u003c');
}

function buildPanelHtml({ url, title, nonce, path: relPath = null, key = null, kind = 'preview' }) {
  // Persist enough state for the panel serializer to rebuild this panel
  // accurately after a window reload (see panels.js adoptRestored): the
  // workspace-relative path is what lets a `path` preview be re-pointed
  // at the new session's server port instead of the dead old one.
  const state = embedJson({ url, title, path: relPath, key, kind });
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; frame-src http: https:; script-src 'nonce-${nonce}'; style-src 'unsafe-inline'">
<style>
  /* Chrome tokens borrowed from the credit_card_watch digest style
     (champion-pub): dark header band, gold underline, teal accents on a
     warm off-white page so framed white content lifts off the chrome. */
  html, body { margin: 0; height: 100%; display: flex; flex-direction: column; background: #F2EFE9; }
  header { display: flex; align-items: center; gap: 8px; padding: 7px 10px; font: 13px "Report Sans", system-ui, sans-serif; background: #132A2E; color: #fff; border-bottom: 6px solid #FFB400; }
  header .title { flex: 1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  button { background: #24454C; color: #fff; border: 1px solid #3D6B73; border-radius: 6px; padding: 3px 9px; cursor: pointer; }
  button:hover { background: #0E7C86; border-color: #0E7C86; }
  iframe { flex: 1; width: 100%; border: 0; background: #fff; }
</style>
</head>
<body>
<header>
  <span class="title">${escapeHtml(title)}</span>
  <button data-act="reload" title="Reload">Reload</button>
  <button data-act="open" title="Open in external browser">External</button>
  <button data-act="close" title="Close this preview (ours only)">Close</button>
</header>
<iframe src="${escapeHtml(url)}" sandbox="allow-scripts allow-same-origin allow-popups"></iframe>
<script nonce="${nonce}">
  const api = acquireVsCodeApi();
  api.setState(${state});
  document.querySelectorAll('button').forEach((b) =>
    b.addEventListener('click', () => api.postMessage({ act: b.dataset.act }))
  );
</script>
</body>
</html>`;
}

module.exports = { buildPanelHtml, escapeHtml, embedJson };
