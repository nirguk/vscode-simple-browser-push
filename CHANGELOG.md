# Changelog

## Unreleased

- Demo, tutorial and panel chrome restyled with the champion-pub report
  tokens (via the credit_card_watch digest): warm off-white `#F2EFE9`
  page, white cards with a 6px teal `#0E7C86` left rule, dark `#132A2E`
  header band with a 6px gold `#FFB400` underline, ink `#2B3A3C` /
  muted `#5F7276` text, and the "Report Sans" font stack with system
  fallbacks. The three timed demo reports keep their distinct themes.


## 1.0.0

- First public release (supersedes the unpublished 0.7.4 cut).
- Pre-publication review fixes (no feature changes):
  - Security: the preview server rejects foreign `Host` headers
    (DNS-rebinding defence), refuses traversal attempts at the HTTP
    layer, and returns 400 rather than hanging on a malformed URL;
    `signalPath` values containing `..` fall back to the default;
    remote workspaces are read through the VS Code API by scheme,
    never from a same-named local path.
  - Correctness: panels restored after a window reload are rebuilt
    against the live server port (tutorial panels rebuilt as HTML)
    instead of pointing at the previous session's dead port;
    `bringToFront: false` now opens quietly in the Beside column
    without revealing over the active editor; a failed push shows
    one error notification per signal; malformed (non-array)
    `forbiddenPorts` falls back to the default; timed demo reports
    restart their countdowns on a fresh run.
  - Docs: settings precedence stated correctly (workspace settings
    override user settings in VS Code); bursts-between-polls and
    GET/HEAD wording corrected; `signalPath` reload requirement
    documented.
  - Packaging: `assets/` no longer ships in the `.vsix` (the README
    hero image loads from a commit-pinned URL; the manifest icon is
    the root `icon.png`).
  - Tests: 63 passing, including new Host/traversal/retry, symlink
    containment, remote-scheme, and restored-panel coverage.

## 0.7.3

- Branding: the ZT extension icon is now authored as SVG
  (`assets/icon.svg`, repo master) and rendered to the required
  128×128 PNG, replacing the uncommitted PIL-generated raster.


## 0.7.2

- Branding: hand-authored SVG reproduction of the robot/eye artwork
  (`assets/zero-touch.svg`, ~2 KB source) replaces the downscaled raster
  as the master; the shipped 512 px PNG is rendered from it.


## 0.7.1

- Branding: robot/eye artwork brought down to a practical 512 px web size
  for the README/listing; extension icon
  redrawn as bold ZT letters in the artwork's colours on a navy tile,
  legible at UI sizes. Manifest icon remains the required 128×128 PNG.


## 0.7.0

- Agent discoverability: **Copy Agent Instructions** command (palette +
  tutorial button) copies a self-contained section for the user to paste
  into their `AGENTS.md` — the extension never writes that file itself.
  The identical block is embedded in the README with a suggestion that
  agents reading the docs offer it up themselves. Signal schema, demo
  queue via timed writes, and state-clearing duties included.


## 0.6.2

- Demo polish (live feedback): timed reports no longer show big numeric
  countdowns or "in N seconds" promises — a single bar drains toward the
  deadline and the copy just says "soon". The choreography reads at a
  glance instead of inviting second-guessing about jitter.


## 0.6.1

- Agent-owned deadlines: signals may carry `endsAt` (epoch ms), which
  pins a timed page's countdown from the agent's clock across repushes —
  poll latency can no longer drift the choreography. Demo loads retuned
  to 15/12/6 s; the driver script computes deadlines from its start time
  (live feedback: Report 1 previously had ~1 s left when repushed).


## 0.6.0

- Signals may carry `"panelKey"`: address one specific panel this
  extension created earlier (agent-driven repush-to-front), folded into
  the dedupe identity. Invalid keys are ignored.
- True agent demo: `demo/orchestrate.sh` (repo-only, excluded from the
  .vsix) drives the Reports 1-2-3 sequence purely by timed signal
  writes — the in-extension button sequence remains as a simulation.


## 0.5.7

- Fix/diagnose: restore-on-activation could silently no-show after a window
  reload in remote windows — the debounced activation read races remote
  filesystem readiness and failed without logging or retrying. Activation
  now retries at 1 s/3 s/7 s and logs every activation outcome (folders,
  mode, signal path, shown/no-show reason) to the Extension Host log.


## 0.5.6

- Default activation philosophy flipped to state-based: `activationMode`
  now defaults to `restore` (waiting signal re-shown on activation until
  replaced or cleared by the agent). `show-once` remains opt-in. Live-test
  proven in a devcontainer window: show-once leg stayed gone across reload;
  restore leg brought the waiting page back.


## 0.5.5

- Dedupe: ts-less signals now key on target + signal-file size/mtime, so
  editing a signal in place (no `ts` bump) is a new push after reloads too,
  while untouched ts-less signals still dedupe forever. Explicit `ts`
  behaviour unchanged.
- Docs alignment: `signalPath` cell matches the manifest wording; demo
  reports clarified as virtual routes generated by `src/demo.js`;
  CHANGELOG noted as repo-only (excluded from the .vsix).


## 0.5.4

- Refactor (no behaviour change): `bridge.js` split into focused modules —
  `intake.js` (signal lifecycle/dedupe/polling), `fileServer.js` (server
  resolution + workspace reader), `demoActions.js` (tutorial actions +
  sequence driver), leaving `bridge.js` as composition + display policy
  and `extension.js` as wiring only. Direct panel-manager tests added
  (43 passing).
- README module map updated to match.


## 0.5.3

- Packaging: explicit clutter ignores; dropped the `src/**` allow-list
  that would silently omit future modules. Demo reports clarified as
  virtual routes generated by `src/demo.js` (no `demo/` folder exists).
- Hardening: servable-extension allowlist (403 otherwise), `nosniff`,
  realpath containment for local workspaces (remote residual risk
  documented).
- Fixes: failed server starts no longer poison later pushes; a failed
  show no longer consumes its dedupe key; push failures now log to the
  Extension Host output; folder-less cold starts begin polling when a
  folder appears; demo signal writer creates parent directories.
- Config: `signalPath` normalization (separators, `./`, absolute→default)
  documented and enforced; malformed `forbiddenPorts` entries warn once.
- Docs: security callout by the schema, `extensionKind` rationale,
  dedupe-key semantics (`ts` only — no content/mtime), aligned
  forbidden-ports contract across manifest and README.


## 0.5.2

- Packaging: explicit `*.vsix`/coverage/log ignores; dropped the `src/**`
  allow-list that would silently omit future modules from the .vsix.
  Demo reports clarified as virtual routes generated by `src/demo.js`.
- Security: served-file extension allowlist (403 otherwise), `nosniff`,
  and canonical (realpath) containment for local workspaces; remote
  symlink residual risk documented in README.
- Fixes: a failed server start no longer poisons later pushes (memo
  cleared; next push retries with current settings), and a failed show
  no longer consumes its signal's dedupe key.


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
