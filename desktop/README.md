# Robla Editor desktop app

A Tauri window around `robla avatar-editor`. The app starts the editor server from a robla checkout with the system Node.js, opens its page and stops the server when it quits. Agents keep connecting to the same MCP endpoint while the window is open, and the page's screenshots come from the window itself, so no tab-capture consent is needed.

The page keeps running and drawing while the window is in the background or covered by other windows, so agents can work with it while a person uses other apps; WebKit's occlusion detection is turned off for this through a private WKWebView method.

The editor is not bundled: the app runs `bin/robla.js` from the checkout it was built in, or from the one named in the settings.

## Build

Needs Rust, Git access to github.com/rnd-pro/symbiote-ui for the plugin, the Tauri CLI (`cargo install tauri-cli --version "^2" --locked`) and Xcode command line tools.

```sh
cd desktop/src-tauri
cargo tauri build    # target/release/bundle/macos/Robla Editor.app
cargo tauri dev      # or a debug run
```

## Run

```sh
open -a "desktop/src-tauri/target/release/bundle/macos/Robla Editor.app" --args /path/to/character
```

Folders come from the app's arguments, then `ROBLA_DESKTOP_FOLDERS` (separated by `:`), then `~/.robla/desktop.json`:

```json
{
  "folders": [
    "/path/to/character"
  ],
  "roblaRoot": "/path/to/robla",
  "node": "/opt/homebrew/bin/node"
}
```

`roblaRoot` and `node` are optional; Node.js is looked up in the login shell's `PATH`.

## Connecting agents

The editor prefers port 47817 and takes a free port when that one is busy. Each running editor writes `~/.robla/editors/<pid>-<port>.json` (no secrets), and only one editor serves a folder: a second launch opens the running one. Agents connect through the stdio bridge, which finds the editor and reconnects after a restart:

```sh
claude mcp add robla -- node /path/to/robla/bin/robla.js avatar-editor-mcp
```

The bearer token for the HTTP endpoint (`/mcp`) is kept in the macOS Keychain (elsewhere in `~/.robla/editor-token`); `robla avatar-editor-token` prints it.

## Layout

- The generic shell is the `symbiote-desktop` plugin from symbiote-ui (tag `symbiote-desktop-v0.1.0`): service supervision with health checks and restarts, the login shell's `PATH`, settings, page snapshots and drawing in a covered window. See symbiote-ui `docs/desktop.md`.
- `src/app.rs` holds everything specific to robla: settings, the editor command and the window.
- The editor's MCP endpoint, page relay, discovery files and token store use the matching symbiote-ui entrypoints (`mcp/http`, `webmcp/relay-server` and `relay-client`, `desktop/node`), and the page takes window snapshots through `symbiote-ui/desktop`.
