# Simple Browser Push for VS Code

**Zero-touch preview for agent-written output.** Your coding agent or script
writes one tiny JSON file into the workspace; this extension polls for it
and opens the URL in VS Code's built-in Simple Browser — formatted output on
screen, no clicks, no focus juggling, no server of its own.

[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)

## Why

Agents that run outside VS Code — over ssh, in tmux, in a devcontainer
driven from a host session, as a background job — have no way to say “show
the user this.” VS Code commands are not addressable from a terminal, and
the `code` CLI only exists inside integrated terminals. Existing preview
extensions (Live Preview, pattern-based Simple Browser helpers) all start
from a user gesture on an already-open file.

This extension is the missing trigger, in ~150 lines:

```
agent renders output ──► writes .vscode/preview-push.json ──► extension polls it (1.5s)
                                                                │
                                        simpleBrowser.show(url) ▼
                                          formatted page in your editor
```

## Install

From the marketplace (once published):

- Search **“Simple Browser Push”** in the Extensions view, or
- In a devcontainer, list `nirguk.simple-browser-push` under
  `customizations.vscode.extensions` and VS Code installs it for you.

From a `.vsix` (local build, see Development):

```bash
code --install-extension simple-browser-push-0.1.0.vsix
```

## Use it from your agent or script

Write the signal file (atomic write recommended). Schema:

```json
{ "url": "http://localhost:8317/2026-12-29.html", "title": "Daily digest", "ts": 1798541571 }
```

| Field   | Required | Meaning                                                        |
|---------|----------|----------------------------------------------------------------|
| `url`   | yes      | http(s) URL to open in Simple Browser                          |
| `title` | no       | Shown in the confirmation toast; defaults to the URL path      |
| `ts`    | no       | Dedupe key with `url` — the same write never re-opens the tab  |

Rules the extension enforces: non-http(s) and malformed signals are ignored
(so a half-written file is harmless — the next complete write wins);
repeated identical signals are deduplicated; bursts of writes are debounced.

The URL must be reachable from the VS Code host (a forwarded devcontainer
port, a local server, a Caddy route — your choice). Gitignore the signal
file in your repo.

Minimal shell example:

```bash
mkdir -p .vscode
printf '{"url":"http://localhost:8000/report.html","ts":%s}\n' "$(date +%s)" \
  > .vscode/preview-push.json.tmp && mv .vscode/preview-push.json.tmp .vscode/preview-push.json
```

## Settings

| Setting                          | Default                    | Meaning                       |
|----------------------------------|----------------------------|-------------------------------|
| `simpleBrowserPush.signalPath`   | `.vscode/preview-push.json`| Workspace-relative signal file|

Command: **Simple Browser Push: Show Last Pushed Preview** re-opens the most
recent signal (e.g. after the preview tab was closed).

## Development

No build step, no dependencies — plain JavaScript (`src/extension.js` is a
thin, dependency-injected VS Code adapter; `src/signal.js` is pure logic).
Runs as a UI extension, so Simple Browser (a UI-side built-in) is always
available to it.

```bash
npm test          # node --test: signal parsing + fake-vscode end-to-end logic (incl. polling)
npm run package   # vsce package → .vsix
```

Tests prove the logic: signal → exactly one `simpleBrowser.show` call,
duplicates and garbage ignored, write bursts debounced. The final step —
the built-in Simple Browser rendering the page — is VS Code's own command
(verified in `microsoft/vscode`), exercised for real on first install.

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
