// The copy-pasteable agent contract for this extension.
//
// Customers' agents cannot discover an installed extension by themselves,
// and we must not write their AGENTS.md for them — so the extension offers
// the text instead: a command (and a tutorial button) copies it to the
// clipboard for the user to paste. The identical block is embedded in the
// README, so an agent that reads the docs can suggest it itself. The block
// is deliberately self-contained: a fresh agent reading only this section
// can push previews and queue the demo without hunting through docs.

'use strict';

const START_MARKER = '<!-- simple-browser-push:agents:start -->';
const END_MARKER = '<!-- simple-browser-push:agents:end -->';

function buildAgentInstructionsBlock() {
  return `${START_MARKER}
## Simple Browser Push (installed VS Code extension)

The **Simple Browser Push** extension is installed in this VS Code
profile. It lets you show formatted pages in the editor with zero touch:
you write one small JSON signal file; the extension polls it (1.5 s),
serves the page itself, and opens it in a panel it owns. You cannot call
VS Code APIs directly — the signal file is the whole channel.

**Push a page:** write \`.vscode/preview-push.json\` in the workspace
(atomic write: tmp file, then rename):

    {"path":"build/report.html","title":"Build report","ts":1798541571}

- \`path\`: workspace-relative file the extension serves itself (no server
  or port forwarding needed). \`url\` (legacy): http(s) URL framed as-is.
- \`ts\`: fresh value per push (dedupe identity is ts + target). Space
  rapid writes at least 1.6 s apart so the poller cannot coalesce them.
- \`openMode\`: optional \`"new"\` (own panel) or \`"replace"\` (reuse ours).
  \`panelKey\`: optional id addressing one specific panel you opened
  earlier — repush-to-front is a new signal naming that key.

**Queue the demo** (Reports 1-2-3, agent-scheduled, by signal writes
only — the extension also has an in-window simulation, but this is the
real thing): write signals for \`demo/report1.html\` (key \`demo1\`,
openMode new), sleep 1.7 s, \`demo/report2.html\` (key \`demo2\`), sleep
1.7 s, \`demo/report3.html\` (key \`demo3\`); sleep 3 s; repush Report 2
(same path, panelKey \`demo2\`, replace); sleep 3 s; repush Report 1
(panelKey \`demo1\`). Those demo pages ship inside the extension and
work in any workspace.

**State hygiene:** the default activation mode is \`restore\` — the
signal file is state and re-shows on window activation until replaced.
Each push overwrites the single slot; clearing state is your job — when a
preview is done, delete
\`.vscode/preview-push.json\` so it does not resurrect. Never leave demo
signals waiting in a real workspace.

More detail: run “Simple Browser Push: Show Demo / Tutorial” in VS Code,
or read https://github.com/nirguk/vscode-simple-browser-push
${END_MARKER}`;
}

module.exports = { buildAgentInstructionsBlock, START_MARKER, END_MARKER };
