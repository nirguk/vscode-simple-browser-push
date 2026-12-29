# AGENTS.md — Simple Browser Push

For any agent (human, hosted, or local model) working in this repo or
pushing previews from outside VS Code. Read `README.md` for the full
picture; this file is the operational short version.

## What this is

A VS Code extension that lets an external agent show formatted output in
the editor with zero touch: **the agent writes one JSON signal file; the
extension polls it, serves the named page itself, and opens it in a panel
it owns.** No VS Code APIs are available to the agent; the signal file
in the workspace is the entire channel.

## Pushing a preview (the normal path)

Write `.vscode/preview-push.json` in the *target workspace* (atomic write:
tmp file + rename), then stop:

```json
{"path":"build/report.html","title":"Build report","ts":1798541571}
```

- `path` (preferred): workspace-relative file the extension serves itself
  on an ephemeral loopback port. Nothing else to run, no forwarding.
- `url` (legacy): http(s) URL framed as-is; must be host-reachable.
- `ts`: fresh value per push (dedupe identity is `ts` + target).
- `panelKey`: optional — address one specific panel created earlier
  (repush-to-front). `openMode`: optional per-push `new`/`replace`.
- Poll cadence is 1.5 s: space rapid writes ≥1.6 s apart or intermediate
  ones may be coalesced away.

## Running the demo (queued from a terminal)

Prerequisite: this extension version installed in the target VS Code
window (0.6.x for `panelKey` signals). Then, from this repo:

```bash
bash demo/orchestrate.sh /path/to/target/workspace
```

That raises Reports 1·2·3 in keyed panels (bars draining to agent-pinned
deadlines), then repushes Report 2 and Report 1 to the front on the
script's clock — entirely by signal writes, no button presses. For the
tutorial-first experience, the in-window **“Simple Browser Push: Show
Demo / Tutorial”** command is the simulation; this script is the true
agent-driven version.

## State hygiene (activationMode)

Default philosophy is `restore`: the signal file is **state** — re-shown
on every window activation until replaced or cleared. Owning that state
is the agent's job:

- each push **overwrites** the single signal slot;
- when a preview is done, **clear it**: delete `.vscode/preview-push.json`
  (or the tutorial's “Clear waiting signal” button);
- never leave a demo/test signal waiting in a real workspace.

## Code map

| File | Responsibility |
|---|---|
| `src/signal.js` | Signal schema (pure parse/validate) |
| `src/config.js` | Settings, validated |
| `src/intake.js` | Signal lifecycle: read/dedupe/poll/activate/clear |
| `src/fileServer.js` | Server resolution + workspace reader |
| `src/server.js` | Loopback server + forbidden-port policy |
| `src/panels.js` | Panel ownership (tracked by identity; ours only) |
| `src/panelHtml.js` | Panel chrome HTML (pure) |
| `src/demo.js` | Tutorial + example/timed report content (pure) |
| `src/demoActions.js` | Tutorial actions + orchestration sequence |
| `src/bridge.js` | Composition: signal → target → panel policy |
| `src/extension.js` | VS Code wiring only |

Tests: `npm test` (node --test, fake-vscode; no VS Code needed).
Package: `npx @vscode/vsce package`. See README.md for settings,
security notes, and troubleshooting.
