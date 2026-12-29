# Simple Browser Push for VS Code

**Zero-touch preview for agent-written output.** Your coding agent or script
writes one tiny JSON file into the workspace; this extension polls for it,
serves the named page itself, and opens it in a panel it owns — formatted
output on screen, no clicks, no port forwarding, no server of yours.

[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)

## Why

Agents that run outside VS Code — over ssh, in tmux, in a devcontainer
driven from a host session, as a background job — have no way to say “show
the user this.” VS Code commands are not addressable from a terminal, and
the `code` CLI only exists inside integrated terminals. Existing preview
extensions (Live Preview, pattern-based Simple Browser helpers) all start
from a user gesture on an already-open file.

This extension is the missing trigger:

```
agent renders output ──► writes .vscode/preview-push.json ──► extension polls it (1.5s)
                                                                │
                                        our tracked panel ▼
                                          formatted page in your editor
```

## Install

From the marketplace (once published):

- Search **“Simple Browser Push”** in the Extensions view, or
- In a devcontainer, list `nirguk.simple-browser-push` under
  `customizations.vscode.extensions` and VS Code installs it for you.

From a `.vsix` (local build, see Development):

```bash
code --install-extension simple-browser-push-0.2.0.vsix
```

## Use it from your agent or script

Write the signal file (atomic write recommended). Schema:

```json
{ "path": "sweep/digest/2026-12-29.html", "title": "Daily digest", "ts": 1798541571 }
```

| Field   | Required | Meaning                                                        |
|---------|----------|----------------------------------------------------------------|
| `path`  | preferred| Workspace-relative file; the extension serves it on an ephemeral loopback port (no port forwarding, ever) |
| `url`   | legacy   | http(s) URL opened as-is (e.g. an already-running dev server) |
| `title` | no       | Shown in the confirmation toast; defaults to the URL path      |
| `ts`    | no       | Dedupe key with `url` — the same write never re-opens the tab  |

Rules the extension enforces: non-http(s) and malformed signals are ignored
(so a half-written file is harmless — the next complete write wins);
repeated identical signals are deduplicated; bursts of writes are debounced.

With `path`, nothing else is needed: the extension hosts the file itself
(loopback only, workspace paths only — see `src/server.js`). With legacy
`url`, the URL must be reachable from the VS Code host (a forwarded
devcontainer port, a local server, a Caddy route — your choice).
Gitignore the signal file in your repo.

Minimal shell example:

```bash
mkdir -p .vscode
printf '{"path":"build/report.html","ts":%s}\n' "$(date +%s)" \
  > .vscode/preview-push.json.tmp && mv .vscode/preview-push.json.tmp .vscode/preview-push.json
```

## Settings

| Setting                          | Default                    | Meaning                       |
|----------------------------------|----------------------------|-------------------------------|
| `simpleBrowserPush.signalPath`   | `.vscode/preview-push.json`| Workspace-relative signal file|
| `simpleBrowserPush.openMode`     | `"replace"`                | `replace`: reuse our most recent panel. `new`: a fresh panel per push |
| `simpleBrowserPush.bringToFront` | `true`                     | Bring the pushed panel to front/focus it; `false` opens quietly beside your work |
| `simpleBrowserPush.activationMode` | `"show-once"`              | `restore` (signal = state, re-shown on activation until replaced/cleared) or `show-once` (signal = event, shown exactly once) |
| `simpleBrowserPush.forbiddenPorts` | `[]`                       | Ports/ranges (e.g. `[5432, "8000-8010"]`) the server must never take, even if free |

Command: **Simple Browser Push: Show Last Pushed Preview** re-opens the most
recent signal (e.g. after the preview tab was closed).

### Seeing and changing settings

Three ways in, in order of discoverability:

1. **Extensions view → Simple Browser Push → gear icon → Extension
   Settings** — VS Code generates this form from the manifest; it is the
   same editor for `signalPath` and `forbiddenPorts` (add/remove rows).
2. **Command Palette → “Simple Browser Push: Open Settings”** — jumps
   straight to that filtered settings page.
3. **Status bar** — once the server is running, an eye-icon item shows the
   live port (e.g. `$(eye) Preview Push :54321`); clicking it opens the
   same settings page.

On the Marketplace *web* page the listing is read-only by design — settings
affordances exist in the VS Code client, which is where they matter.

### State vs. events (`activationMode`)

The signal file has one slot, and its lifecycle is agent-managed: each push
overwrites it, and deleting it is the dismissal (tutorial button “Clear
waiting signal”, or `rm .vscode/preview-push.json`). What varies is what
activation means, and that is the user's setting, not the agent's:

- **`restore`** — the signal is *state*: “show this until replaced.” It is
  re-shown on every window activation/ reload, so your preview context
  survives restarts. Hygiene: the agent replaces the slot per push and
  clears it when the preview is done; nothing stale survives a clear.
- **`show-once`** *(default)* — the signal is an *event*: each distinct
  signal shows exactly once (dedupe persists across reloads). A signal
  written while the window was closed still shows on next activation —
  never-shown is not stale. Use this when a closed preview should stay
  closed.

Per-push, a signal may also carry `"openMode": "new" | "replace"` to
override panel mode for that push only.

### Forbidden ports

Forbidden ports are a *user* declaration, so they live in settings — not in
the signal file an agent writes. The OS picks an ephemeral port; if it lands
in your forbidden list the extension closes that listener and picks another
(up to 10 tries), because "free" is not the same as "acceptable to take".

Example — keep your database and a reserved range clear, in the workspace's
`.vscode/settings.json` (committed and reviewable), or in your user settings
to override it on this machine (VS Code settings precedence applies):

```json
{
  "simpleBrowserPush.forbiddenPorts": [5432, "8000-8010"]
}
```

Fine print, all of it deliberate:

- Entries are ports (`5432`) or inclusive ranges (`"8000-8010"`). Malformed
  entries are ignored — a typo can never break previewing.
- The policy is read when the preview server starts (first `path` signal of
  the session), not re-read per push. Change it and reload the window.
- If ten consecutive picks all land in forbidden territory (in practice:
  they forbid everything), the push fails with an error naming the cause,
  rather than quietly taking a port you reserved.
- This governs only ports the extension *chooses*. It cannot stop other
  programs from taking ports, and the OS already prevents it taking any
  port in active use.

## Demo / tutorial

New here? Run **“Simple Browser Push: Show Demo / Tutorial”** from the
Command Palette. It opens a presentational tutorial panel whose buttons
perform real pushes — including writing an actual signal file and letting
the poller discover it — alongside the signal schema, settings, use cases,
and the safety model. No workspace preparation needed: the example report
ships inside the extension.

## Development

No build step, no dependencies — plain JavaScript (`src/extension.js` is a
thin, dependency-injected VS Code adapter; `src/signal.js` and
`src/server.js` are pure/host-agnostic logic).
Runs as a UI extension. Panels are our own (view type
`simpleBrowserPush.view`, tracked by object identity): we navigate or close
only panels we created — never the built-in Simple Browser tab you opened
yourself, never another extension's panels. (0.1–0.2 delegated to Simple
Browser's shared singleton; 0.3.0 owns its panels precisely so identification
is structural, not guessed.)

```bash
npm test          # node --test: signal parsing + fake-vscode end-to-end logic (incl. polling)
npm run package   # vsce package → .vsix
```

Tests prove the logic: signal → exactly one tracked panel shown (replace
reuses + reveals it; new adds another), duplicates and garbage ignored,
write bursts debounced, disposed panels forgotten, tutorial buttons wired.
The webview rendering itself is exercised for real on first install.

### Publishing (maintainers)

1. Ensure the `nirguk` publisher exists on the
   [Visual Studio Marketplace](https://marketplace.visualstudio.com/manage)
   (individual publishers are free).
2. Create an Azure DevOps PAT with the Marketplace **publish** scope.
3. `npm i -g @vscode/vsce && vsce login nirguk && vsce publish`

## Author & licence

Created and maintained by **[nirguk](https://github.com/nirguk)**.
Released under the **MIT licence** (see [LICENSE](LICENSE)) — use it,
copy it, modify it, ship it in commercial products; keep the copyright
notice. Contributions welcome via issues and pull requests.
