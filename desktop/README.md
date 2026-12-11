# Robla Editor desktop app

A Tauri window around `robla avatar-editor`. The app starts the editor server as a supervised child process, opens its page and stops the server when it quits. The app carries what it runs: the published robla files with the packages the editor loads, and a Node.js binary (`Contents/Resources/runtime`), so it needs neither a robla checkout nor a Node.js install. Agents keep connecting to the same MCP endpoint while the window is open, and the page's screenshots come from the window itself, so no tab-capture consent is needed.

The page keeps running and drawing while the window is in the background or covered by other windows, so agents can work with it while a person uses other apps; WebKit's occlusion detection is turned off for this through a private WKWebView method.

Why a supervised Node.js process: the editor, its production commands, the MCP endpoint and the image tools are robla's JavaScript, shared with the CLI and the tests. Running them in a bundled Node.js keeps one implementation; a native Rust port would duplicate it, and an embedded Node.js would tie the window and the editor to one process, so a crash of either would take both down. The supervisor restarts the editor when it dies (5 times in 2 minutes at most), the window follows it to its new address, and the editor stops by itself when the app is gone, even after a forced kill.

Which robla and Node.js run: `ROBLA_DESKTOP_ROOT` or `roblaRoot` in the settings, else the bundled copy, else the checkout of a development build (`cargo tauri dev`); `node` in the settings, else the bundled binary, else the login shell's `PATH`.

## Build

Needs Rust, Git access to github.com/rnd-pro/symbiote-ui for the plugin, the Tauri CLI (`cargo install tauri-cli --version "^2" --locked`) and Xcode command line tools.

```sh
npm ci               # in the robla root: the packages the app carries
cd desktop/src-tauri
cargo tauri build    # target/release/bundle/macos/Robla Editor.app
cargo tauri dev      # or a debug run
```

`cargo tauri build` first runs `desktop/scripts/stage-runtime.mjs`, which stages the published robla files (`npm pack`), the installed runtime packages (symbiote-ui, Symbiote.js) and the Node.js binary that runs the script (or `NODE_BINARY`) into `src-tauri/runtime/` (not in Git). The bundle is about 165 MB, most of it Node.js.

## Run

```sh
open -a "desktop/src-tauri/target/release/bundle/macos/Robla Editor.app" --args /path/to/character
```

Folders come from the app's arguments, then `ROBLA_DESKTOP_FOLDERS` (separated by `:`), then `~/.robla/desktop.json`. Opened without any (from the Finder or the Dock), the app asks for a character folder with the system's folder dialog and keeps it in the settings for the next start:

```json
{
  "folders": [
    "/path/to/character"
  ],
  "roblaRoot": "/path/to/robla",
  "node": "/opt/homebrew/bin/node"
}
```

`roblaRoot` and `node` are optional and override the bundled copies.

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
