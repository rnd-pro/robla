// The editor page as a tool host for agents outside it. The interface tools (robla_ui_*) live in the page, where the
// layout, the canvases and the person's screenshot consent are; the server only forwards an agent's call to the page
// that is open and returns its answer. The page listens on one event stream, which also tells it when the folder's
// workspace changed under it (another writer: an agent through MCP, or a person in another page).

const CALL_TIMEOUT_MS = 20000;

/**
 * @param {import('node:http').ServerResponse} response
 * @param {number} status
 * @param {unknown} body
 */
function sendJson(response, status, body) {
  response.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
  });
  response.end(JSON.stringify(body));
}

/**
 * @param {import('node:http').IncomingMessage} request
 */
async function readJson(request) {
  let body = '';
  for await (let chunk of request) body += chunk;
  return body ? JSON.parse(body) : {};
}

export function createPageRelay() {
  /** @type {Set<import('node:http').ServerResponse>} */
  let pages = new Set();
  /** @type {Map<string, { resolve: (value: unknown) => void, reject: (error: Error) => void, timer: NodeJS.Timeout }>} */
  let pending = new Map();
  let nextId = 1;

  /**
   * @param {string} event
   * @param {unknown} data
   * @param {Iterable<import('node:http').ServerResponse>} [to]
   */
  let emit = (event, data, to = pages) => {
    for (let page of to) page.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
  };

  return {
    /** Whether an editor page is open to run interface tools. */
    get attached() {
      return pages.size > 0;
    },

    /**
     * Tell every open page that a folder's workspace has a new revision.
     *
     * @param {string} workspace the workspace id
     * @param {string} revision
     */
    changed(workspace, revision) {
      emit('revision', {
        workspace,
        revision,
      });
    },

    /**
     * Run an interface tool in the most recently opened page.
     *
     * @param {string} name
     * @param {Record<string, unknown>} input
     */
    call(name, input) {
      let page = [...pages].at(-1);
      if (!page) return Promise.reject(new Error('no editor page is open: open the editor URL in a browser to use the interface tools'));
      let id = String(nextId++);
      return new Promise((resolve, reject) => {
        let timer = setTimeout(() => {
          pending.delete(id);
          reject(new Error(`${name}: the editor page did not answer in ${CALL_TIMEOUT_MS / 1000} s`));
        }, CALL_TIMEOUT_MS);
        pending.set(id, {
          resolve,
          reject,
          timer,
        });
        emit('call', {
          id,
          name,
          input,
        }, [
          page,
        ]);
      });
    },

    /**
     * The page's routes: `GET /relay/events` (its event stream) and `POST /relay/result` (a tool's answer).
     *
     * @param {string} path
     * @param {import('node:http').IncomingMessage} request
     * @param {import('node:http').ServerResponse} response
     */
    async handle(path, request, response) {
      if (path === '/relay/events' && request.method === 'GET') {
        response.writeHead(200, {
          'content-type': 'text/event-stream',
          'cache-control': 'no-store',
          connection: 'keep-alive',
        });
        response.write(': robla editor relay\n\n');
        pages.add(response);
        request.on('close', () => pages.delete(response));
        return;
      }
      if (path === '/relay/result' && request.method === 'POST') {
        let { id, result, error } = await readJson(request);
        let call = pending.get(String(id));
        if (call) {
          pending.delete(String(id));
          clearTimeout(call.timer);
          if (error) call.reject(new Error(error));
          else call.resolve(result);
        }
        sendJson(response, call ? 200 : 404, {});
        return;
      }
      sendJson(response, 404, {
        error: 'not found',
      });
    },

    close() {
      for (let page of pages) page.end();
      pages.clear();
      for (let call of pending.values()) {
        clearTimeout(call.timer);
        call.reject(new Error('the editor server stopped'));
      }
      pending.clear();
    },
  };
}
