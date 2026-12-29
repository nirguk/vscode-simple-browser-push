# Changelog

## 0.5.1

- Internal refactor, no behaviour change: the accreted bridge monolith is
  now single-responsibility modules (`config`, `panels`, `panelHtml`,
  `bridge`, slim `extension` wiring; duplicated helpers removed).
- README rewritten comprehensively: quick start, commands, full signal
  schema, all five settings, state-vs-event and forbidden-port policies,
  panel ownership model, troubleshooting, and a module map for contributors.


## 0.5.0

- `simpleBrowserPush.activationMode`: `restore` (signal file is state —
  waiting signal re-shown on activation until replaced/cleared) or
  `show-once` (default; each distinct signal shows exactly once, dedupe
  persisted). State lifecycle is the agent's: overwrite per push, delete
  to dismiss (`clearSignal`, tutorial button, or removing the file).
- Signals may carry a per-push `"openMode"` override.


## 0.4.3

- Fix: stale signals no longer resurrect on window reload. The dedupe key
  is persisted in workspace storage (`context.workspaceState`), so a signal
  already shown in a previous session is recognized as shown. A genuinely
  new write (new `ts`) still shows normally. Regression test simulates a
  reload with a shared store.


## 0.4.2

- Demo timers are deadline-based: hidden webview tabs load/throttle only
  when first viewed, so per-page elapsed counting drifted from the
  conductor's clock. The extension fixes an absolute `endsAt` per timed
  report at creation and repushes preserve it — a report revealed late
  shows true remaining time, never a restarted countdown.


## 0.4.1

- Fix: the "Preview pushed" toast is no longer awaited. Its promise only
  resolves on dismissal, which stalled the orchestration sequence after
  Report 1 (proven live). Regression test: a never-dismissed toast cannot
  block a sequence.


## 0.4.0

- Orchestration demo (tutorial button 4): Reports 1-2-3 open simultaneously
  in differently themed, keyed panels with live in-page countdowns
  (9 s / 6 s / 3 s). The extension conductor repushes Report 2 to the front
  at +3 s and Report 1 at +6 s. Signals/pushes may address a panel by key.


## 0.3.1

- Fix: the tutorial panel is never a push target. Replace mode now reuses
  only preview panels, so a push from the demo no longer navigates the
  tutorial away. Signals may carry a per-push `"openMode"` override;
  the tutorial's write-signal button uses `"new"`.


## 0.3.0

- Panels are ours now: tracked by object identity under our own view type.
  We never navigate or close Simple Browser's shared singleton or any panel
  we did not create.
- `simpleBrowserPush.openMode`: `replace` (reuse most recent panel, bring
  to front) or `new` (a panel per push). `simpleBrowserPush.bringToFront`
  controls focus.
- Built-in demo/tutorial: **Show Demo / Tutorial** command opens a tutorial
  panel whose buttons perform live pushes (including writing a real signal
  file); the example report ships as a virtual `demo/report.html`.


## 0.2.0

- Path signals are served by the extension itself on an ephemeral loopback
  port (`src/server.js`): no container server, no port forwarding, no fixed
  port to claim or lose on window reload. Legacy `{url}` signals still work.
- Server: loopback-only, GET only, workspace-traversal rejected, no-store.
- `simpleBrowserPush.forbiddenPorts` setting: user-declared ports/ranges the
  server must never take; forbidden picks are closed and retried.
- Affordances: **Open Settings** command jumps to this extension's settings
  (signal file, forbidden ports); a status-bar item shows the live preview
  port once serving and opens those settings on click.
- Proven live 2026-12-29 in a devcontainer window: a path signal written by
  an external agent opened, self-served, with no user action.

## 0.1.1

- Poll the signal file every 1.5 s instead of watching it. UI extensions do
  not reliably receive FileSystemWatcher events for remote workspaces
  (proven live against a devcontainer window, 2026-12-29); reads are cheap
  and deduped. Adds a polling test to the suite (now 8 tests).

# Changelog

## 0.1.0 — initial release

- Watch a workspace signal file (default `.vscode/preview-push.json`) and
  open its `url` in VS Code's built-in Simple Browser (`simpleBrowser.show`).
- Deduplication by `ts|url`; debounced reads absorb bursty writers;
  unusable signals (half-written, non-http(s)) are ignored.
- `simpleBrowserPush.signalPath` setting; command to re-show the last push;
  a signal written before the window opened is honoured at activation.
