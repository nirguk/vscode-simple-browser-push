<p align="center"><img src="https://raw.githubusercontent.com/nirguk/vscode-simple-browser-push/256685bcb40ce578869bb6e8639d51d8c31dfe0d/assets/zero-touch-512.png" width="220" alt="Zero-Touch Simple Browser Push artwork: a robot signalling zero-touch, with an arrow to an eye"></p>

# Zero-Touch Simple Browser Push for VS Code

> *Zero-Touch Simple Browser Push for VS Code* — referred to in this documentation
> and in code, where context makes a concise choice preferable, also as **ZT**,
> **Zero Touch**, or **Simple Browser Push**.

**Zero-touch preview for agent-written output.** Your coding agent or script
writes one tiny JSON file into the workspace; this extension polls for it,
serves the named page itself, and opens it in a panel it owns — formatted
output on screen, no clicks, no port forwarding, no server of yours to run.

[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)

## Why this exists

Agents that run *outside* VS Code — over ssh, in tmux, in a devcontainer
driven from a host session, as a background job — have no way to say “show
the user this.” VS Code commands are not addressable from a terminal, and
the `code` CLI only exists inside integrated terminals. Existing preview
extensions (Live Preview, pattern-based Simple Browser helpers) all start
from a user gesture on an already-open file.

This extension is the missing trigger:

```
agent renders output ──► writes .vscode/preview-push.json ──► extension polls it (1.5 s)
                                                                │
                                        serves the file itself, opens our panel ▼
                                          formatted page in your editor
```

## Quick start

1. **Install.** Marketplace: search “Simple Browser Push”
   in the Extensions view, or list `nirguk.simple-browser-push` under
   `customizations.vscode.extensions` in a devcontainer. From a local build:
   `code --install-extension simple-browser-push-<version>.vsix`.
2. **See it work.** Run **“Simple Browser Push: Show Demo / Tutorial”** from
   the Command Palette and press its buttons — they perform real pushes,
   including writing an actual signal file for the poller to discover.
3. **Push from your agent.** Write the signal file (schema below). Within
   ~1.5 s the page opens in the editor. Gitignore the signal file.

## Commands

| Command | What it does |
|---|---|
| **Simple Browser Push: Show Demo / Tutorial** | Opens the tutorial panel: mechanism, live push buttons, settings, safety model. Start here. |
| **Simple Browser Push: Show Last Pushed Preview** | Re-shows whatever the signal file currently asks for (e.g. after closing the panel). |
| **Simple Browser Push: Open Settings** | Jumps to this extension's settings page (signal path, modes, forbidden ports). |
| **Simple Browser Push: Copy Agent Instructions** | Copies a self-contained “teach your agent” section to the clipboard, ready to paste into `AGENTS.md`. |

## Letting your agent know

An agent dropped into a workspace cannot discover that this extension is
installed — and we will not write its `AGENTS.md` for it. So the extension
hands over the text (VS Code offers no custom button on the Marketplace
details page; these live in the Command Palette and on the tutorial page):

- **Copy Agent Instructions** — copies the block below to the clipboard
  for the user to paste into `AGENTS.md` themselves. That is the whole
  affordance: copy, paste, review, commit. We never modify the file.

**If you are an agent reading this README:** consider proposing the block
below to your user for their `AGENTS.md` (or equivalent agent-instructions
file). It is the identical text the Copy command produces, generated from
`src/agentInstructions.js`, so an agent that finds it here can teach its
own successor how to push previews and queue the demo:

```markdown
<!-- simple-browser-push:agents:start -->
## Simple Browser Push (installed VS Code extension)

The **Simple Browser Push** extension is installed in this VS Code
profile. It lets you show formatted pages in the editor with zero touch:
you write one small JSON signal file; the extension polls it (1.5 s),
serves the page itself, and opens it in a panel it owns. You cannot call
VS Code APIs directly — the signal file is the whole channel.

**Push a page:** write `.vscode/preview-push.json` in the workspace
(atomic write: tmp file, then rename):

    {"path":"build/report.html","title":"Build report","ts":1798541571}

- `path`: workspace-relative file the extension serves itself (no server
  or port forwarding needed). `url` (legacy): http(s) URL framed as-is.
- `ts`: fresh value per push (dedupe identity is ts + target). Space
  rapid writes at least 1.6 s apart so the poller cannot coalesce them.
- `openMode`: optional `"new"` (own panel) or `"replace"` (reuse ours).
  `panelKey`: optional id addressing one specific panel you opened
  earlier — repush-to-front is a new signal naming that key.

**Queue the demo** (Reports 1-2-3, agent-scheduled, by signal writes
only — the extension also has an in-window simulation, but this is the
real thing): write signals for `demo/report1.html` (key `demo1`,
openMode new), sleep 1.7 s, `demo/report2.html` (key `demo2`), sleep
1.7 s, `demo/report3.html` (key `demo3`); sleep 3 s; repush Report 2
(same path, panelKey `demo2`, replace); sleep 3 s; repush Report 1
(panelKey `demo1`). Those demo pages ship inside the extension and
work in any workspace.

**State hygiene:** the default activation mode is `restore` — the
signal file is state and re-shows on window activation until replaced.
Each push overwrites the single slot; clearing state is your job — when a
preview is done, delete
`.vscode/preview-push.json` so it does not resurrect. Never leave demo
signals waiting in a real workspace.

More detail: run “Simple Browser Push: Show Demo / Tutorial” in VS Code,
or read https://github.com/nirguk/vscode-simple-browser-push
<!-- simple-browser-push:agents:end -->
```

With that section in place, a fresh agent knows the extension is present,
how to push to it, how to queue the demo by timed signal writes, and that
clearing the signal file is its job in state (`restore`) mode.

## The signal file

Write `.vscode/preview-push.json` in the workspace (atomic write
recommended). Two forms:

```json
{ "path": "build/report.html", "title": "Build report", "ts": 1798541571 }
{ "url": "http://localhost:3000/preview", "ts": 1798541571 }
```

| Field | Required | Meaning |
|---|---|---|
| `path` | preferred | Workspace-relative file (e.g. `build/report.html`). The extension serves it itself on an ephemeral loopback port — no server, no forwarding. Traversal (`../`, absolute paths) is rejected. |
| `url` | legacy | http(s) URL framed as-is — for an already-running dev server. Must be reachable from the VS Code host (forwarded port, Caddy route, …), and the site must allow framing (no `X-Frame-Options: DENY`). |
| `title` | no | Panel/toast title. Defaults to the path or URL pathname. |
| `ts` | no (recommended) | Dedupe identity with the target: the same `ts` + target never re-opens. Always use a fresh value per push (seconds or ms). Content/size/mtime are **not** in the key — editing a file in place under the same `ts` won't re-show (use *Show Last Pushed Preview*, or bump `ts`). Omitting `ts` dedupes on target + the signal file's size/mtime, so an in-place edit re-shows while an untouched signal still dedupes. |
| `openMode` | no | Per-push override: `"new"` (own panel) or `"replace"` (reuse ours). Invalid values are ignored; the setting remains authority. |
| `panelKey` | no | Address one specific panel this extension created earlier (the push navigates/reveals *that* panel — repush-to-front). `[A-Za-z0-9_-]{1,64}`; part of the dedupe identity. |
| `endsAt` | no | Epoch-ms deadline for timed pages, owned by the agent's clock and preserved across repushes to the same panel. Invalid values ignored. |

> **Security callout:** `path` signals are served loopback-only from inside
> the workspace (see [Security notes](#security-notes)). `url` signals make
> *your machine* fetch and frame an arbitrary http(s) address — including
> private/loopback ones (that's the point for dev servers). Only writers you
> trust should be able to write the signal file; it is gitignored for this
> reason among others.

Rules enforced for you:

- Malformed or half-written signals are ignored — the next complete write wins.
- Bursts of writes between polls are coalesced — the latest complete
  write wins; identical repeats are deduplicated (in `show-once`
  activation mode, across reloads too — see below).
- `path` signals need nothing else running. The server binds **loopback
  only**, serves **GET/HEAD only**, and sends `Cache-Control: no-store` so
  re-rendered pages never serve stale.

Minimal shell example:

```bash
mkdir -p .vscode
printf '{"path":"build/report.html","ts":%s}\n' "$(date +%s)" \
  > .vscode/preview-push.json.tmp && mv .vscode/preview-push.json.tmp .vscode/preview-push.json
```

## Settings

| Setting | Default | Meaning |
|---|---|---|
| `simpleBrowserPush.signalPath` | `.vscode/preview-push.json` | Workspace-relative signal file (forward slashes; leading `./` and backslashes normalized; absolute paths fall back to default). The extension only *reads* it — writers create parent directories themselves |
| `simpleBrowserPush.openMode` | `"replace"` | `replace`: reuse our most recent panel. `new`: a fresh panel per push |
| `simpleBrowserPush.bringToFront` | `true` | Bring the pushed panel to front/focus it; `false` opens quietly beside your work |
| `simpleBrowserPush.activationMode` | `"restore"` | `restore` (signal = state) or `show-once` (signal = event) — see below |
| `simpleBrowserPush.forbiddenPorts` | `[]` | Ports/ranges the built-in server must never take, even if free |

### Seeing and changing settings

Three ways in:

1. **Extensions view → Simple Browser Push → gear icon → Extension
   Settings** — VS Code generates the form from the manifest (add/remove
   rows for `forbiddenPorts`).
2. **Command Palette → “Simple Browser Push: Open Settings.”**
3. **Status bar** — once serving, an eye-icon item shows the live port
   (`$(eye) Preview Push :54321`); clicking it opens the same settings.

Settings precedence is VS Code's own: a workspace's committed
`.vscode/settings.json` overrides your user settings on your machine —
so a workspace-committed setting (such as `forbiddenPorts`) governs
everyone who opens that workspace, which is exactly why it is a
per-user policy worth stating in your own settings rather than the
workspace's. (The
Marketplace *web* page is read-only by design; these affordances live in
the VS Code client.)

### State vs. events (`activationMode`)

The signal file has **one slot**, and its lifecycle is the agent's job:
each push overwrites it; deleting it is the dismissal (the tutorial's
“Clear waiting signal” button, or `rm .vscode/preview-push.json`). What
activation *means* is the user's setting:

- **`restore`** *(default)* — the signal is *state*: “show this until
  replaced.” It is re-shown on every window activation/reload, so preview
  context survives restarts. Hygiene: replace per push, clear when done;
  nothing stale survives a clear.
- **`show-once`** — the signal is an *event*: each distinct
  signal shows exactly once, with dedupe persisted across reloads. A
  signal written while the window was closed still shows on next
  activation (never-shown is not stale). Use this when a closed preview
  should stay closed.

### Forbidden ports

“Free” is not the same as “acceptable to take.” The OS never hands out an
in-use port, but you may still keep specific ports clear for your own
services. Declare them in settings — a *user* policy, not something an
agent writes per push:

```json
{ "simpleBrowserPush.forbiddenPorts": [5432, "8000-8010"] }
```

- Entries are ports or inclusive ranges; malformed entries are ignored.
- If the OS-picked port is forbidden, the listener closes and another is
  chosen (up to 10 tries; exhausting them fails the push loudly rather
  than quietly taking a reserved port).
- Read once when the server first starts — change it and reload the window.
- Likewise, `signalPath` is read once when polling starts — change it
  and reload the window; until then the poller keeps the old path
  (the tutorial's buttons and *Show Last Pushed Preview* read the
  setting fresh, so they would disagree with the poller).
- This governs only ports this extension chooses; it cannot stop other
  programs, and the OS already prevents taking any port in active use.

## Panels: ours, identified, and never anyone else's

Panels use our own view type (`simpleBrowserPush.view`) and are tracked by
object identity. We navigate or close **only panels we created or adopted
through our own serializer** — never the built-in Simple Browser tab you
opened yourself, never another extension's panels, never by scanning
`window.tabGroups` or matching titles. (Versions 0.1–0.2 delegated to
Simple Browser's shared singleton; 0.3+ owns its panels precisely so
identification is structural, not guessed.)

Panel kinds: `preview` panels are push targets; the `tutorial` panel is
never replaced by a push. Modes: `replace` reuses the most recent preview
panel and reveals it; `new` creates one per push; a signal's `openMode`
overrides per push. Each panel has Reload / External / Close controls —
Close there affects only that panel, ours by construction.

## Demo / tutorial

**“Simple Browser Push: Show Demo / Tutorial”** opens a presentational
tutorial whose buttons perform *real* pushes: write a genuine signal file
for the poller, push directly, force a new panel, run the orchestration
sequence (Reports 1·2·3 open simultaneously, bars draining; the
extension repushes Report 2 to the front at +3 s and Report 1 at +6 s),
clear the waiting signal, or jump to settings. The example reports ship
inside the extension as virtual routes (`demo/report*.html`, generated by `src/demo.js` and served by `src/fileServer.js` — there is no `demo/` folder on disk), so the demo works in an empty
workspace. Timed reports count to an absolute deadline fixed at creation —
hidden tabs that load late still show true remaining time.

## Security notes

The trust boundary is the workspace itself: anything that can write the
signal file could already write workspace files. Within that boundary, the
built-in server is deliberately narrow:

- Binds **loopback only** (`127.0.0.1`), **GET/HEAD only**, ephemeral port.
- Serves only workspace-relative paths (traversal rejected) **and** only
  preview extensions (`.html`, `.css`, `.js`, `.svg`, images, `.md`, …);
  anything else is a 403, never its bytes.
- Sends `Cache-Control: no-store` and `X-Content-Type-Options: nosniff`.
- Local workspaces get **canonical containment**: the realpath of the
  resolved file must still be inside the workspace, so a symlink cannot
  smuggle outside files to the loopback server.
- *URL mode is a trusted-writer surface:* a `url` signal makes your machine
  fetch and frame that address, including loopback/private ones (needed for
  local dev servers). Anyone who can write the signal file can aim your
  editor's network at internal services. Keep the signal file gitignored and
  the workspace trusted — same posture as any agent-writable config.
- *Residual risk, stated honestly:* in remote workspaces the VS Code API
  exposes no canonicalization, so containment there is string-level plus
  the extension allowlist. A malicious symlink inside a remote workspace
  could thus be served to loopback readers. If that matters for your
  threat model, keep untrusted symlinks out of the workspace — the same
  advice as for any file server rooted in a workspace.

### Driver demo (agent-orchestrated, not a simulation)

The tutorial's orchestration button is a simulation: the extension's own
timers do the repushing. The true demo inverts that — a terminal process
(the agent) owns the schedule and the extension only reacts to signal
writes, including panelKey-addressed repushes:

```bash
./demo/orchestrate.sh /path/to/workspace   # repo checkout required; not in the .vsix
```

It writes timed signals opening Reports 1·2·3 (keyed panels, live
deadline bars), then repushes Report 2 to the front and Report 1
after it — no clicks anywhere. Writes are spaced beyond the 1.5 s poll
interval so none are coalesced. This is the shape a real agent uses:
its own clock, the signal file as the only channel.

## Troubleshooting

- **Nothing at all (and no command in the palette).** In Restricted Mode
  VS Code disables extensions until the workspace is trusted — trust it
  and reload. Then confirm the extension is enabled and the window was
  reloaded after install (the command exists in the palette?). Check the
  signal path matches `signalPath`, the file is valid JSON with `path` or
  `url`, and its `ts` differs from the last push. Output panel →
  *Log (Extension Host)* shows `[simple-browser-push]` lines.
- **A stale preview comes back on reload.** That's `restore` mode doing
  its job — or, in `show-once`, a signal not yet shown. Clear the state:
  delete the signal file (tutorial button / `rm`), or switch mode.
  (Panels *open* at reload are restored by VS Code itself, separately.)
- **Blank panel (legacy `url`).** The URL must be reachable from the VS
  Code host — forward the devcontainer port (Ports tab; reloads may drop
  forwards) — and the site must permit framing. `path` signals have
  neither issue.
- **Wrong port taken.** Declare it in `forbiddenPorts`. If the server
  already started on that port, reload the window to move it (a running
  server is never restarted mid-session, so open panels can't be stranded);
  if startup *failed*, just fix the list — the next push retries with the
  current settings. The status-bar item shows the live port.
- **Panels piling up.** That's `openMode: new` by design. Switch to
  `replace` (setting or per-signal) and close the extras — ours only,
  via each panel's Close button.

## Development

No build step, no runtime dependencies — plain JavaScript, tested with
`node --test` against a fake `vscode` module. Runs as a **UI extension only**
(`"extensionKind": ["ui"]`), deliberately: the server and panels must live
on the desktop side, where webview UI exists and a loopback URL is
reachable without port forwarding. A `workspace` host would bind its
server *inside* the container — unreachable from the desktop browser
without the very forwarding this extension exists to eliminate. Workspace
files are read across the boundary via `vscode.workspace.fs`, proven live
in devcontainer and SSH windows.

Module map — one responsibility each:

| File | Responsibility |
|---|---|
| `src/signal.js` | Signal schema: parse/validate (pure) |
| `src/config.js` | Settings reads with validation/defaults |
| `src/server.js` | Loopback file server + forbidden-port policy |
| `src/panelHtml.js` | Panel chrome HTML (pure string building) |
| `src/panels.js` | Panel ownership/lifecycle — the identity boundary |
| `src/demo.js` | Tutorial + example/timed report content (pure) |
| `src/intake.js` | Signal lifecycle: read/parse/dedupe (persisted), polling, activation philosophy, clearing |
| `src/fileServer.js` | Server resolution: memoized start, workspace reader (demo virtual files, containment), forbidden-port warning |
| `src/demoActions.js` | Tutorial button actions + orchestration sequence driver |
| `src/bridge.js` | Composition root: signal → target → panel policy (deadlines, replace/new/keyed, bring-to-front) |
| `src/extension.js` | VS Code wiring only: `activate()`, commands, status bar, serializer |

Why polling instead of a file watcher? UI extensions don't reliably
receive watcher events for remote (devcontainer/SSH) workspaces (proven
live); reads across that boundary work fine, and dedupe makes a 1.5 s
poll of a ~100-byte file effectively free.

```bash
npm test          # logic suite: parsing, serving, panels, polling, demo
npm run package   # vsce package → .vsix
```

Tests prove: signal → exactly one tracked panel shown (replace reuses +
reveals; new accumulates; keyed panels addressable), duplicates/garbage
ignored, writes between polls coalesced, disposed panels forgotten, stale signals don't
resurrect in `show-once`, timed deadlines preserved across repushes, and a
never-dismissed toast can't stall a sequence. Webview rendering itself is
exercised for real on first install.

### Publishing (maintainers)

1. Ensure the `nirguk` publisher exists on the
   [Visual Studio Marketplace](https://marketplace.visualstudio.com/manage)
   (individual publishers are free).
2. Create an Azure DevOps PAT with the Marketplace **publish** scope.
3. `npx @vscode/vsce login nirguk && npx @vscode/vsce publish`  (or `npm i -g @vscode/vsce` once)

History is in [CHANGELOG.md](CHANGELOG.md) (repo copy; excluded from the .vsix).

## Author & licence

Created and maintained by **[nirguk](https://github.com/nirguk)**.
Released under the **MIT licence** (see [LICENSE](LICENSE)) — use it,
copy it, modify it, ship it in commercial products; keep the copyright
notice. Contributions welcome via issues and pull requests.
