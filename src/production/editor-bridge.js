// `robla avatar-editor-mcp`: a stdio MCP server for agents that forwards to the editor running on this machine. It
// finds the editor through the discovery files (editor-discovery.js) and the stored token (editor-token.js) at every
// request, so the agent's configuration never names a port or a token, and it survives the editor restarting, moving
// to another port or starting after the agent: it opens a new upstream session when the old one is gone, and tells
// the agent the tool list changed when an editor appears or goes.

import { createInterface } from 'node:readline';

import { editorFor, runningEditors } from './editor-discovery.js';
import { MCP_PROTOCOL_VERSIONS } from './editor-mcp.js';
import { editorToken } from './editor-token.js';

const WATCH_MS = 2000;
const NO_EDITOR = 'No robla editor is running. Ask the person to open the Robla Editor app, or run `robla avatar-editor <characterDir>`; the robla tools appear when it starts.';

/**
 * @param {Object} [options]
 * @param {string[]} [options.folders] only an editor serving these folders (default: the newest editor)
 * @param {NodeJS.ReadableStream} [options.input]
 * @param {NodeJS.WritableStream} [options.output]
 */
export function runEditorBridge({ folders = [], input = process.stdin, output = process.stdout } = {}) {
  let initialize = null;
  /** @type {{ mcpUrl: string, session: string, instructions: string } | null} */
  let upstream = null;
  let target = () => (folders.length ? editorFor(folders) : runningEditors()[0] ?? null);
  let write = (message) => output.write(`${JSON.stringify(message)}\n`);

  /**
   * @param {any} message
   * @param {string} session
   * @param {string} mcpUrl
   */
  let post = async (message, session, mcpUrl) => {
    let response = await fetch(mcpUrl, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        accept: 'application/json, text/event-stream',
        authorization: `Bearer ${editorToken({ create: false }) ?? ''}`,
        ...(session ? { 'mcp-session-id': session } : {}),
      },
      body: JSON.stringify(message),
    });
    let text = await response.text();
    return {
      status: response.status,
      session: response.headers.get('mcp-session-id'),
      body: text ? JSON.parse(text) : null,
    };
  };

  /** An upstream session with the editor running now, opened again when the editor changed or forgot it. */
  let connect = async (fresh = false) => {
    let editor = target();
    if (!editor) {
      upstream = null;
      return null;
    }
    if (!fresh && upstream?.mcpUrl === editor.mcpUrl) return upstream;
    let opened = await post(initialize, '', editor.mcpUrl);
    if (opened.status !== 200 || !opened.session) throw new Error(opened.body?.error ?? `the editor refused the session (${opened.status})`);
    upstream = {
      mcpUrl: editor.mcpUrl,
      session: opened.session,
      instructions: opened.body?.result?.instructions ?? '',
    };
    await post({
      jsonrpc: '2.0',
      method: 'notifications/initialized',
    }, upstream.session, upstream.mcpUrl);
    return upstream;
  };

  let localAnswers = {
    'tools/list': () => ({
      tools: [],
    }),
    'resources/list': () => ({
      resources: [],
    }),
    'prompts/list': () => ({
      prompts: [],
    }),
    ping: () => ({}),
  };

  /**
   * @param {any} message
   */
  let forward = async (message) => {
    if (message.method === 'initialize') {
      initialize = message;
      let session = await connect(true).catch(() => null);
      let instructions = session?.instructions || NO_EDITOR;
      return {
        protocolVersion: MCP_PROTOCOL_VERSIONS.includes(message.params?.protocolVersion) ? message.params.protocolVersion : MCP_PROTOCOL_VERSIONS[0],
        capabilities: {
          tools: {
            listChanged: true,
          },
          resources: {},
          prompts: {},
        },
        serverInfo: {
          name: 'robla-editor',
          title: 'Robla production editor (local bridge)',
          version: '1',
        },
        instructions,
      };
    }
    let session = await connect();
    if (!session) {
      if (localAnswers[message.method]) return localAnswers[message.method]();
      throw new Error(NO_EDITOR);
    }
    let answer = await post(message, session.session, session.mcpUrl);
    if (answer.status === 404) {
      session = await connect(true);
      answer = await post(message, session.session, session.mcpUrl);
    }
    if (answer.body?.error) throw Object.assign(new Error(answer.body.error.message), { code: answer.body.error.code });
    if (answer.status !== 200) throw new Error(answer.body?.error ?? `the editor answered ${answer.status}`);
    return answer.body.result;
  };

  let lines = createInterface({
    input,
  });
  lines.on('line', async (line) => {
    if (!line.trim()) return;
    let message;
    try {
      message = JSON.parse(line);
    } catch {
      return;
    }
    if (message.id === undefined) return;
    try {
      write({
        jsonrpc: '2.0',
        id: message.id,
        result: await forward(message),
      });
    } catch (error) {
      write({
        jsonrpc: '2.0',
        id: message.id,
        error: {
          code: error.code ?? -32603,
          message: error.message,
        },
      });
    }
  });

  let seen = target()?.mcpUrl ?? null;
  let watch = setInterval(() => {
    let now = target()?.mcpUrl ?? null;
    if (now === seen) return;
    seen = now;
    upstream = null;
    if (initialize) {
      write({
        jsonrpc: '2.0',
        method: 'notifications/tools/list_changed',
      });
    }
  }, WATCH_MS);
  lines.on('close', () => clearInterval(watch));
}
