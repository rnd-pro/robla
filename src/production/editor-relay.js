// The editor page as a tool host for agents outside it (symbiote-ui/webmcp/relay-server). The interface tools
// (robla_ui_*) live in the page, where the layout, the canvases and the person's screenshot consent are; the server
// forwards an agent's call to the page that is open and returns its answer. The same event stream tells the page
// when the folder's workspace changed under it (another writer: an agent through MCP, or a person in another page).
// A reloaded page leaves the relay as it goes (it closes its stream on pagehide), a call made while no page is
// attached waits a little for the reloaded one instead of failing, and a call whose page goes before answering runs
// once more in the next one, so an agent's call during a reload is answered as soon as the page is back.

import { createPageRelay } from 'symbiote-ui/webmcp/relay-server';

/** How long a call waits for a page to attach (a reload in progress) before it answers that no page is open. */
export const RELAY_ATTACH_WAIT_MS = 5000;
const ATTACH_POLL_MS = 25;

/**
 * @param {{ attachWaitMs?: number }} [options]
 */
export function createEditorRelay({ attachWaitMs = RELAY_ATTACH_WAIT_MS } = {}) {
  let relay = createPageRelay({
    noPage: 'no editor page is open: open the editor URL in a browser or the Robla Editor app to use the interface tools',
  });
  let call = relay.call.bind(relay);
  let handle = relay.handle.bind(relay);
  /** The pages' event streams in the order they attached; the relay sends a call to the last one. */
  let streams = [];
  /** @type {Set<(stream: unknown) => void>} */
  let departures = new Set();
  let attached = async () => {
    let deadline = Date.now() + attachWaitMs;
    while (!relay.attached && Date.now() < deadline) await new Promise((resolve) => setTimeout(resolve, ATTACH_POLL_MS));
  };
  return Object.assign(relay, {
    /**
     * The page's routes, noting when a page's event stream comes and goes.
     *
     * @param {string} path
     * @param {import('node:http').IncomingMessage} request
     * @param {import('node:http').ServerResponse} response
     */
    handle(path, request, response) {
      if (path === `${relay.base}/events` && request.method === 'GET') {
        streams.push(response);
        request.on('close', () => {
          streams = streams.filter((stream) => stream !== response);
          for (let departed of departures) departed(response);
        });
      }
      return handle(path, request, response);
    },

    /**
     * Runs a tool in the most recently opened page, waiting for one to attach first when none is (a reload). A call
     * whose page goes away before it answers (a reload) runs once more in the page that comes next.
     *
     * @param {string} name
     * @param {Record<string, unknown>} input
     * @param {boolean} [again] a second try
     */
    async call(name, input, again = false) {
      await attached();
      let page = streams.at(-1);
      let answer = call(name, input);
      if (again || !page) return answer;
      let left = Symbol('left');
      let departed = null;
      let leaving = new Promise((resolve) => {
        departed = (stream) => {
          if (stream === page) resolve(left);
        };
        departures.add(departed);
      });
      try {
        let first = await Promise.race([answer, leaving]);
        if (first !== left) return first;
        // The old call is left to time out unheard.
        answer.catch(() => {});
        return this.call(name, input, true);
      } finally {
        departures.delete(departed);
      }
    },

    /**
     * Tell every open page that a folder's workspace has a new revision.
     *
     * @param {string} workspace the workspace id
     * @param {string} revision
     * @param {{ by?: string, command?: string }} [change] who wrote and with which command
     */
    changed(workspace, revision, { by, command } = {}) {
      relay.emit('revision', {
        workspace,
        revision,
        by,
        command,
      });
    },
  });
}
