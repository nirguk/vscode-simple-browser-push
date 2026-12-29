# Changelog

## 0.1.0 — initial release

- Watch a workspace signal file (default `.vscode/preview-push.json`) and
  open its `url` in VS Code's built-in Simple Browser (`simpleBrowser.show`).
- Deduplication by `ts|url`; debounced reads absorb bursty writers;
  unusable signals (half-written, non-http(s)) are ignored.
- `simpleBrowserPush.signalPath` setting; command to re-show the last push;
  a signal written before the window opened is honoured at activation.
