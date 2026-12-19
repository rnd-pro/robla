import { connectRelay } from 'symbiote-ui/webmcp/relay-client';
import { readHandoffs } from './editor-handoff.js';
import { readHistory } from './editor-history.js';
import { editor } from './editor-session.js';
import { registerEditorTools, runEditorTool } from './editor-tools.js';
import { PRODUCTION_TEXT } from './production-text.js';
import { sceneEditor } from './scene-session.js';

/** The Web Lock of the editor tab that holds the relay, and the channel it passes the relay's news on. */
const RELAY_LOCK = 'robla-editor-relay';
const RELAY_CHANNEL = 'robla-editor-news';

/**
 * The page's link to agents: its WebMCP tools (one per command of either kind of tab, a shared command such as the
 * history once) and the relay that runs them for agents outside the browser and tells the page of writes made
 * elsewhere. A write elsewhere opens the folder again unless the page holds unsaved edits there (a scene's copy, a
 * character's inspector tuning): those are kept, and saving them later shows the conflict. The relay is left on
 * pagehide, so the server knows at once that a reloading page is gone.
 *
 * One editor tab of a browser holds the relay (a Web Lock elects it) and passes its news to the others: each relay
 * is a connection held open, and a browser opens only six to one server, so with more editor tabs every tab's
 * requests would wait for a free one and its buttons would seem to do nothing. Agents act on the tab that holds it.
 *
 * @param {Object} options
 * @param {Array<{ name: string }>} options.characterCommands
 * @param {Array<{ name: string }>} options.sceneCommands
 * @param {() => any} options.front the session of the tab in front
 * @param {Promise<void>} options.ready settles once the tabs have opened; a tool call waits for it
 * @param {import('./editor-ui-tools.js').EditorShell} options.shell
 * @param {(session: any) => boolean} options.hasDraft whether a session holds unsaved edits
 * @returns {{ close: () => void }}
 */
export function linkAgents({ characterCommands, sceneCommands, front, shell, hasDraft, ready }) {
  let names = new Set(characterCommands.map((command) => command.name));
  let tools = registerEditorTools([
    ...characterCommands,
    ...sceneCommands.filter((command) => !names.has(command.name)),
  ], async (name, input, write) => {
    await ready;
    // A scene command acts on the scene tab last in front, a shared one on the tab in front, every other one on the
    // character tab last in front.
    let shared = names.has(name) && sceneCommands.some((command) => command.name === name);
    let scene = name.startsWith('scene.') || (shared && front()?.kind === 'scene');
    let session = scene ? sceneEditor.active : editor.active;
    if (!session) throw new Error(`no tab for ${name}`);
    if (!write) return session.client.call(name, input, { actor: 'agent' });
    return scene ? session.command(name, input) : session.write(name, input, 'agent');
  }, shell, ready);
  let revision = ({ workspace, revision, by, command }) => {
    let session = editor.sessions.get(workspace) ?? sceneEditor.sessions.get(workspace);
    readHistory();
    readHandoffs();
    if (!session || session.client.writing) return;
    if (command === 'overrides.save') {
      session.set({
        notice: PRODUCTION_TEXT.overridesSaved(by),
      });
      return;
    }
    if (session.client.revision === revision) return;
    if (hasDraft(session)) {
      session.set({
        notice: PRODUCTION_TEXT.changedUnderDraft(by),
      });
      return;
    }
    // Opened again, not only reloaded: a write outside the page may come with a newly packed avatar. The news of
    // the page's own write can arrive before its answer, and opening then would drop edits made meanwhile.
    session.open();
  };
  let news = globalThis.BroadcastChannel ? new BroadcastChannel(RELAY_CHANNEL) : null;
  news?.addEventListener('message', (event) => revision(event.data));
  let relay = null;
  let release = () => {};
  let connect = () => {
    relay = connectRelay({
      run: runEditorTool,
      on: {
        revision: (data) => {
          news?.postMessage(data);
          revision(data);
        },
      },
    });
  };
  if (globalThis.navigator?.locks) {
    // Held until the page goes; then the next editor tab of this browser takes the relay.
    navigator.locks.request(RELAY_LOCK, () => new Promise((resolve) => {
      release = resolve;
      connect();
    }));
  } else {
    connect();
  }
  let leave = () => {
    relay?.close();
    release();
  };
  globalThis.addEventListener?.('pagehide', leave);
  return {
    close: () => {
      globalThis.removeEventListener?.('pagehide', leave);
      tools.unregister();
      news?.close();
      leave();
    },
  };
}
