// Built-in demo / tutorial pages. Pure string builders, no VS Code APIs.
//
// The tutorial is shown in one of our tracked panels as direct HTML (not
// framed): its buttons post messages to the extension host, which performs
// real pushes — including writing a genuine signal file and letting the
// poller discover it. A new user learns the mechanism by watching it work.
//
// The example report is a bundled virtual file served by the preview
// server at demo/report.html, so `path` signals have something to show
// even in an empty workspace.

'use strict';

const { escapeHtml } = require('./panelHtml');

const TUTORIAL_PATH = 'demo/tutorial.html';
const REPORT_PATH = 'demo/report.html';


function buildTutorialHtml(nonce) {
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'nonce-${nonce}'; style-src 'unsafe-inline'">
<style>
  /* Champion-pub tokens (via the credit_card_watch digest): warm
     off-white bare page, white cards with a teal left rule lifting off
     it, dark header band with gold underline. "Report Sans" is used
     when present (bundled by report pages that embed it); system-ui is
     the fallback here, where webview CSP allows no font loading. */
  body { margin: 0; font-family: "Report Sans", system-ui, -apple-system, "Segoe UI", Helvetica, Arial, sans-serif; background: #F2EFE9; color: #2B3A3C; padding: 0 30px 48px; line-height: 1.65; }
  .band { background: #132A2E; border-bottom: 6px solid #FFB400; margin: 0 -30px 26px; padding: 34px 30px 24px; }
  .band h1 { font-size: 32px; color: #fff; margin: 0; }
  .band-sub { color: rgba(255,255,255,.65); font-size: 16px; margin: 6px 0 0; max-width: 760px; }
  h2 { font-size: 18px; margin: 34px 0 10px; color: #132A2E; text-transform: uppercase; letter-spacing: .07em; border-bottom: 2px solid #0E7C86; padding-bottom: 6px; max-width: 760px; }
  p, li { font-size: 16px; line-height: 1.55; color: #2B3A3C; max-width: 760px; }
  a { color: #0E7C86; }
  code { background: #E7F0F0; color: #0E7C86; padding: 2px 7px; border-radius: 6px; font-size: 14px; }
  pre { background: #132A2E; border-left: 6px solid #0E7C86; border-radius: 12px; padding: 16px; overflow-x: auto; color: #E6F2F3; font-size: 14px; max-width: 760px; }
  .row { display: flex; flex-wrap: wrap; gap: 10px; margin: 14px 0; }
  button { background: #0E7C86; color: #fff; border: 1px solid #0E7C86; border-radius: 8px; padding: 10px 16px; font-size: 15px; font-weight: 600; cursor: pointer; }
  button:hover { background: #0A5E66; border-color: #0A5E66; }
  button.ghost { background: #fff; color: #132A2E; border-color: #0E7C86; }
  button.ghost:hover { background: #E7F0F0; }
  .card { background: #fff; border-left: 6px solid #0E7C86; border-radius: 12px; box-shadow: 0 2px 10px rgba(19,42,46,.08); color: #2B3A3C; padding: 16px 20px; margin: 12px 0; max-width: 760px; }
  .card b { color: #132A2E; }
  .small { font-size: 14px; color: #5F7276; }
</style>
</head>
<body>
<div class="band"><h1>Simple Browser Push — demo &amp; tutorial</h1><p class="band-sub">Zero-touch previews in VS Code, styled with the champion-pub report tokens.</p></div>
<svg width="100%" height="64" viewBox="0 0 720 64" role="img" aria-label="Signal to panel diagram">
  <rect x="2" y="10" width="170" height="44" rx="10" fill="#fff" stroke="#0E7C86" stroke-width="2"/><text x="87" y="38" text-anchor="middle" font-size="15" fill="#132A2E" font-family="system-ui">agent writes JSON</text>
  <path d="M180 32 L250 32" stroke="#0E7C86" stroke-width="3"/><path d="M242 24 L258 32 L242 40" stroke="#0E7C86" stroke-width="3" fill="none"/>
  <rect x="262" y="10" width="170" height="44" rx="10" fill="#0E7C86"/><text x="347" y="38" text-anchor="middle" font-size="13" fill="#fff" font-family="system-ui">extension polls + serves</text>
  <path d="M440 32 L510 32" stroke="#0E7C86" stroke-width="3"/><path d="M502 24 L518 32 L502 40" stroke="#0E7C86" stroke-width="3" fill="none"/>
  <rect x="522" y="10" width="196" height="44" rx="10" fill="#132A2E"/><text x="620" y="38" text-anchor="middle" font-size="13" fill="#FFB400" font-family="system-ui">page opens — zero touch</text>
</svg>

<p>An agent that runs <em>outside</em> VS Code (over ssh, in a container, as a script) cannot
ask VS Code to show anything: commands are not terminal-addressable and the <code>code</code> CLI
only exists in integrated terminals. This extension closes that gap with one tiny file.</p>

<h2>Try it right now</h2>
<div class="row">
  <button data-act="write-signal">1 · Write a real signal file (watch the poller)</button>
  <button data-act="demo-report" class="ghost">2 · Push the example report directly</button>
  <button data-act="demo-new" class="ghost">3 · Same, but force a new panel</button>
  <button data-act="demo-sequence" class="ghost">4 · Orchestration: reports 1·2·3, repush-to-front on a timer</button>
  <button data-act="open-settings" class="ghost">Open settings</button>
  <button data-act="clear-signal" class="ghost">Clear waiting signal (dismiss state)</button>
</div>
<p class="small"><b>Button 4 note:</b> that sequence is a <i>simulation</i> — the extension's own
timers do the repushing. The true version is driven from a terminal by an agent writing signals
on a schedule: <code>demo/orchestrate.sh</code> in the repo (see README, “Driver demo”).</p>
<p class="small"><b>Button 4 timeline:</b> three differently themed reports open at once, each with a live
draining bar in the page (Report 3 shortest, then 2, then 1). The extension is the
conductor: after 3 s it repushes <b>Report 2</b> to the front (fresh content, revealed), and after
another 3 s it repushes <b>Report 1</b>. Panels are addressed by key, so the right one comes forward —
and the tutorial panel you are reading is never touched.</p>
<p class="small">Button 1 writes <code>.vscode/preview-push.json</code> into this workspace and then does nothing:
within ~1.5 s the poller finds it and the example report opens in its own new panel —
this tutorial stays exactly where it is (pushes never replace it). Buttons 2–3 call the same display path directly. Watch the status bar —
the eye-icon item shows the ephemeral port chosen for serving.</p>

<h2>The whole mechanism</h2>
<p>The agent writes one JSON signal. Preferred form names a workspace file; the extension
serves it on its own loopback port, so there is <b>no container server and no port forwarding</b>:</p>
<pre>{ "path": "build/report.html", "title": "Build report", "ts": 1798541571 }</pre>
<p>Legacy form opens a URL as-is (useful for an already-running dev server):</p>
<pre>{ "url": "http://localhost:3000/preview", "ts": 1798541571 }</pre>
<p>Duplicate signals (same <code>ts</code> + target) are ignored; malformed or half-written
files are ignored and the next good write wins.</p>

<h2>Use cases</h2>
<div class="card"><b>Daily digest / sweep result</b> — an overnight agent renders HTML, drops a path
signal, and the morning digest is simply <em>there</em> when you open VS Code.</div>
<div class="card"><b>Test &amp; build reports</b> — CI-style HTML reports, coverage, linters: render, signal, inspect.</div>
<div class="card"><b>Generated charts &amp; snapshots</b> — data scripts emit SVG/HTML pages; the agent pushes each one as it is made.</div>
<div class="card"><b>Docs &amp; prototypes</b> — demos like this tutorial panel: presentational pages delivered by tooling, no server wrangling.</div>

<h2>Teach your agent (one click)</h2>
<p>Your coding agent cannot discover this extension by itself, and we cannot write its
<code>AGENTS.md</code> for it. So the extension hands over the text:</p>
<div class="row">
  <button data-act="copy-agent-instructions">Copy agent instructions</button>
</div>
<p class="small">Copy puts a self-contained section (signal schema, demo queue, state hygiene) on your
clipboard to paste into your <code>AGENTS.md</code> yourself — we never write that file for you.
The identical block also lives in the README, so an agent that reads the docs can offer it up itself.</p>

<h2>State vs. events — pick your philosophy</h2>
<p>The signal file can mean two things, and <code>simpleBrowserPush.activationMode</code> chooses which:</p>
<ul>
  <li><b><code>restore</code> (state):</b> the file declares “show this until replaced.” Every window
  activation re-shows the waiting signal — close VS Code, come back, your preview is there.
  State hygiene is then the agent's job: each push overwrites the single slot, and deleting the
  file (the <b>Clear waiting signal</b> button above, or <code>rm .vscode/preview-push.json</code>)
  is the dismissal. Nothing stale survives once the agent clears it.</li>
  <li><b><code>show-once</code> (event):</b> each distinct signal shows exactly once, ever — dedupe memory
  persists across reloads, so a shown signal never resurrects. A signal written while the window
  was closed still shows on next activation (never-shown is not stale).</li>
</ul>
<p class="small">Per-push, a signal may also carry <code>"openMode": "new" | "replace"</code> to override
the panel mode for that push only. The mode setting itself is the user's call — agents write state,
users choose philosophy.</p>

<h2>Settings worth knowing</h2>
<ul>
  <li><code>simpleBrowserPush.openMode</code> — <code>replace</code> (reuse our most recent panel, bring it to front) or <code>new</code> (a panel per push).</li>
  <li><code>simpleBrowserPush.bringToFront</code> — whether a push steals focus or opens quietly beside your code.</li>
  <li><code>simpleBrowserPush.forbiddenPorts</code> — ports/ranges the built-in server must never take, e.g. <code>[5432, "8000-8010"]</code>.</li>
  <li><code>simpleBrowserPush.signalPath</code> — relocate the signal file per project.</li>
  <li><code>simpleBrowserPush.activationMode</code> — <code>restore</code> (state) or <code>show-once</code> (event); see above.</li>
</ul>

<h2>Safety, in one paragraph</h2>
<p>Panels carry our own view type and are tracked by identity: the extension only ever navigates
or closes panels <b>it</b> created — never the built-in Simple Browser tab you opened yourself, never
another extension's panels. The file server binds loopback only, serves only workspace-relative
paths, and sends <code>no-store</code> so re-rendered pages never serve stale. The signal file itself
is the trust boundary: anything that can write your workspace can ask for a preview — gitignore it.</p>

<p class="small">Author: nirguk · MIT licence · click <b>External</b> on any panel to view it in your real browser.</p>

<script nonce="${nonce}">
  const api = acquireVsCodeApi();
  // Persisted so the panel serializer can rebuild the tutorial as fresh
  // HTML after a reload instead of stranding it as a blank preview.
  api.setState({ kind: 'tutorial', title: 'Demo / Tutorial' });
  document.querySelectorAll('button[data-act]').forEach((b) =>
    b.addEventListener('click', () => api.postMessage({ act: b.dataset.act }))
  );
</script>
</body>
</html>`;
}

function buildExampleReportHtml() {
  const bars = [42, 63, 55, 78, 91, 84, 100];
  const rects = bars.map((h, i) =>
    `<rect x="${30 + i * 52}" y="${150 - h}" width="34" height="${h}" rx="5" fill="${i === bars.length - 1 ? '#FFB400' : '#0E7C86'}"><title>${h}%</title></rect>`
  ).join('');
  return `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><title>Example report</title>
<style>
  body { margin: 0; font-family: "Report Sans", system-ui, -apple-system, "Segoe UI", Helvetica, Arial, sans-serif; background: #F2EFE9; color: #2B3A3C; padding: 40px; line-height: 1.65; }
  h1 { font-size: 32px; color: #fff; background: #132A2E; border-bottom: 6px solid #FFB400; margin: -40px -40px 18px; padding: 34px 40px 24px; } .sub { color: #5F7276; margin-bottom: 28px; max-width: 760px; }
  code { background: #E7F0F0; color: #0E7C86; padding: 2px 7px; border-radius: 6px; font-size: 14px; }
  table { border-collapse: collapse; margin: 20px 0; background: #fff; border-left: 6px solid #0E7C86; border-radius: 12px; box-shadow: 0 2px 10px rgba(19,42,46,.08); overflow: hidden; } th, td { border: 1px solid #E2E7E8; padding: 9px 16px; text-align: left; }
  th { background: #132A2E; color: #fff; } .ok { color: #0E7C86; font-weight: 700; }
  .note { background: #fff; border-left: 6px solid #0E7C86; border-radius: 12px; box-shadow: 0 2px 10px rgba(19,42,46,.08); padding: 14px 18px; max-width: 680px; color: #5F7276; }
</style></head><body>
<h1>Example report</h1>
<div class="sub">Pushed by a signal: <code>demo/report.html</code> — this file ships inside the extension, so the demo works in any workspace.</div>
<svg width="430" height="170" viewBox="0 0 430 170" role="img" aria-label="Bar chart of weekly coverage">
  <line x1="20" y1="150" x2="410" y2="150" stroke="#5F7276" stroke-width="2"/>
  ${rects}
</svg>
<table><tr><th>Check</th><th>Result</th></tr>
<tr><td>Signal written by agent</td><td class="ok">✓</td></tr>
<tr><td>Extension polled + served it</td><td class="ok">✓</td></tr>
<tr><td>Opened zero-touch</td><td class="ok">✓</td></tr></table>
<p class="note">This is the shape of a real push: your tooling renders HTML anywhere in the workspace,
writes <code>{"path": "build/report.html"}</code>, and the page is simply there. Use the tutorial panel's
buttons to push this report again — in replace mode, or forced into a new panel.</p>
</body></html>`;
}

// Timed demo reports for the orchestration sequence. Each page counts down
// in live JavaScript; the extension (not the page) decides when to repush.
const TIMED_REPORTS = [
  { n: 1, seconds: 15, title: 'Report 1 — Harbor', accent: '#5b8cff', bg: '#0f1c38', note: 'Coming back to the front soon — the bar tells the story.' },
  { n: 2, seconds: 12, title: 'Report 2 — Garden', accent: '#4ade80', bg: '#0f2a1e', note: 'Coming forward again soon. Watch the bar.' },
  { n: 3, seconds: 6, title: 'Report 3 — Ember', accent: '#f5a742', bg: '#2e1a08', note: 'Shortest fuse of the three — when this bar empties, Report 2 returns.' },
];

function buildTimedReportHtml({ n, seconds, title, accent, bg, note }) {
  return `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><title>${escapeHtml(title)}</title>
<style>
  body { margin: 0; font-family: system-ui, sans-serif; background: ${bg}; color: #eef2f8; display: flex; flex-direction: column; align-items: center; padding: 52px 24px; }
  h1 { font-size: 36px; margin: 14px 0 4px; }
  .barwrap { width: 380px; max-width: 80vw; height: 12px; background: #00000055; border-radius: 999px; overflow: hidden; margin: 10px 0 18px; }
  #bar { height: 100%; width: 100%; background: ${accent}; transition: width 1s linear; }
  p { color: #c3d2e8; font-size: 18px; text-align: center; max-width: 560px; line-height: 1.5; }
  .done { color: ${accent}; font-weight: 700; }
</style></head><body>
<svg width="300" height="54" viewBox="0 0 300 54" role="img" aria-label="Report banner"><rect width="300" height="54" rx="12" fill="${accent}" opacity="0.25"/><text x="150" y="35" text-anchor="middle" font-family="system-ui" font-size="19" font-weight="700" fill="${accent}">REPORT ${n} of 3</text></svg>
<h1>${escapeHtml(title)}</h1>
<div class="barwrap"><div id="bar"></div></div>
<p>${escapeHtml(note)}</p>
<p id="status">draining…</p>
<script>
  // Deadline-based, not tick-based: hidden webview tabs may not load (or may
  // throttle timers) until first viewed, so elapsed counting drifts.
  // ?endsAt=<epoch ms> is set by the extension when the panel is created;
  // every render recomputes what is truly left, whenever that happens.
  const total = ${seconds};
  const endsAt = Number(new URLSearchParams(location.search).get('endsAt')) || (Date.now() + total * 1000);
  const bar = document.getElementById('bar');
  const status = document.getElementById('status');
  function render() {
    const left = Math.max(0, Math.ceil((endsAt - Date.now()) / 1000));
    bar.style.width = Math.min(100, left / total * 100) + '%';
    if (left <= 0) {
      status.innerHTML = '<span class="done">Bar empty — the next cue is coming.</span>';
    }
  }
  render();
  setInterval(render, 250);
  document.addEventListener('visibilitychange', render);
</script>
</body></html>`;
}

module.exports = { buildTutorialHtml, buildExampleReportHtml, buildTimedReportHtml, TIMED_REPORTS, TUTORIAL_PATH, REPORT_PATH, REPORT_ONE_PATH: 'demo/report1.html', REPORT_TWO_PATH: 'demo/report2.html', REPORT_THREE_PATH: 'demo/report3.html', escapeHtml };
