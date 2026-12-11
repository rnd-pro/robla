// The editor's MCP endpoint (Streamable HTTP, JSON responses) for agents outside the browser: Claude Code, Codex,
// OpenCode or any MCP client on this machine. It lives in the editor server, so it shares the folders' writer locks
// with the page instead of being locked out. Loopback only, and every request carries the bearer token the server
// made when it started (other users of the machine can reach loopback too); a request a browser sends from another
// origin is refused. Each MCP session keeps the revision it last read per workspace, so its writes are checked
// against the state it saw, exactly like the page's.

import { randomUUID } from 'node:crypto';

import { createMcpCatalog } from './editor-mcp-tools.js';

export const MCP_PROTOCOL_VERSIONS = [
  '2025-06-18',
  '2025-03-26',
  '2024-11-05',
];

const SESSION_HEADER = 'mcp-session-id';
const SESSION_IDLE_MS = 6 * 60 * 60 * 1000;
const PARSE_ERROR = -32700;
const INVALID_REQUEST = -32600;
const METHOD_NOT_FOUND = -32601;
const INVALID_PARAMS = -32602;

/**
 * @param {import('node:http').ServerResponse} response
 * @param {number} status
 * @param {unknown} [body]
 * @param {Record<string, string>} [headers]
 */
function send(response, status, body, headers = {}) {
  response.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    ...headers,
  });
  response.end(body === undefined ? '' : JSON.stringify(body));
}

/**
 * @param {unknown} id
 * @param {number} code
 * @param {string} message
 */
function rpcError(id, code, message) {
  return {
    jsonrpc: '2.0',
    id: id ?? null,
    error: {
      code,
      message,
    },
  };
}

/**
 * @param {import('node:http').IncomingMessage} request
 * @param {string} token
 */
function refusal(request, token) {
  let host = request.headers.host ?? '';
  if (!/^(127\.0\.0\.1|localhost):\d+$/.test(host)) return [403, 'the editor answers on its loopback address only'];
  let origin = request.headers.origin;
  if (origin && origin !== `http://${host}`) return [403, 'MCP requests from another origin are refused'];
  if (request.headers.authorization !== `Bearer ${token}`) return [401, 'a bearer token is required: `robla avatar-editor-token` prints it, or connect through `robla avatar-editor-mcp`'];
  return null;
}

/**
 * @param {import('./editor-mcp-tools.js').McpWorkspace[]} workspaces
 * @param {Object} options
 * @param {string} options.token
 * @param {ReturnType<typeof import('./editor-relay.js').createPageRelay>} options.relay
 * @param {(workspace: string, revision: string) => void} options.onWrite
 * @param {string} options.version robla's version, reported to clients
 */
export function createMcpHandler(workspaces, { token, relay, onWrite, version }) {
  let catalog = createMcpCatalog(workspaces, relay);
  catalog.onWrite = onWrite;
  /** @type {Map<string, import('./editor-mcp-tools.js').McpSession & { seen: number }>} */
  let sessions = new Map();

  let prune = () => {
    let now = Date.now();
    for (let [id, session] of sessions) if (now - session.seen > SESSION_IDLE_MS) sessions.delete(id);
  };

  /** @type {Record<string, (params: any, session: any) => Promise<any> | any>} */
  let methods = {
    ping: () => ({}),
    'tools/list': () => ({
      tools: catalog.tools.map(({ name, description, inputSchema, annotations }) => ({
        name,
        description,
        inputSchema,
        annotations,
      })),
    }),
    'tools/call': async ({ name, arguments: input } = {}, session) => {
      let tool = catalog.tools.find((entry) => entry.name === name);
      if (!tool) throw Object.assign(new Error(`unknown tool ${name}`), { code: INVALID_PARAMS });
      try {
        return await tool.call(input ?? {}, session);
      } catch (error) {
        return {
          content: [
            {
              type: 'text',
              text: error.message,
            },
          ],
          isError: true,
        };
      }
    },
    'resources/list': () => ({
      resources: catalog.resources(),
    }),
    'resources/templates/list': () => ({
      resourceTemplates: [],
    }),
    'resources/read': ({ uri } = {}) => {
      let text = catalog.readResource(uri);
      if (text === null) throw Object.assign(new Error(`unknown resource ${uri}`), { code: INVALID_PARAMS });
      return {
        contents: [
          {
            uri,
            mimeType: catalog.resources().find((entry) => entry.uri === uri)?.mimeType,
            text,
          },
        ],
      };
    },
    'prompts/list': () => ({
      prompts: catalog.prompts,
    }),
    'prompts/get': ({ name, arguments: args } = {}) => {
      let prompt = catalog.getPrompt(name, args);
      if (!prompt) throw Object.assign(new Error(`unknown prompt ${name}`), { code: INVALID_PARAMS });
      return prompt;
    },
  };

  /**
   * @param {any} message
   * @param {any} session
   */
  let answer = async (message, session) => {
    if (message?.jsonrpc !== '2.0' || typeof message.method !== 'string') return rpcError(message?.id, INVALID_REQUEST, 'not a JSON-RPC 2.0 request');
    if (message.id === undefined) return null;
    let method = methods[message.method];
    if (!method) return rpcError(message.id, METHOD_NOT_FOUND, `${message.method} is not supported`);
    try {
      return {
        jsonrpc: '2.0',
        id: message.id,
        result: await method(message.params, session),
      };
    } catch (error) {
      return rpcError(message.id, error.code ?? INVALID_PARAMS, error.message);
    }
  };

  /**
   * @param {any} message
   */
  let initialize = (message) => {
    prune();
    let id = randomUUID();
    sessions.set(id, {
      revisions: new Map(),
      seen: Date.now(),
    });
    let asked = message.params?.protocolVersion;
    return {
      id,
      body: {
        jsonrpc: '2.0',
        id: message.id,
        result: {
          protocolVersion: MCP_PROTOCOL_VERSIONS.includes(asked) ? asked : MCP_PROTOCOL_VERSIONS[0],
          capabilities: {
            tools: {},
            resources: {},
            prompts: {},
          },
          serverInfo: {
            name: 'robla-editor',
            title: 'Robla production editor',
            version,
          },
          instructions: catalog.instructions,
        },
      },
    };
  };

  /**
   * @param {import('node:http').IncomingMessage} request
   * @param {import('node:http').ServerResponse} response
   */
  return async function handleMcp(request, response) {
    let refused = refusal(request, token);
    if (refused) {
      send(response, refused[0], {
        error: refused[1],
      });
      return;
    }
    let sessionId = String(request.headers[SESSION_HEADER] ?? '');
    if (request.method === 'DELETE') {
      send(response, sessions.delete(sessionId) ? 200 : 404);
      return;
    }
    if (request.method !== 'POST') {
      send(response, 405, undefined, {
        allow: 'POST, DELETE',
      });
      return;
    }
    let body = '';
    for await (let chunk of request) body += chunk;
    let message;
    try {
      message = JSON.parse(body);
    } catch (error) {
      send(response, 400, rpcError(null, PARSE_ERROR, error.message));
      return;
    }
    if (message?.method === 'initialize') {
      let { id, body: result } = initialize(message);
      send(response, 200, result, {
        [SESSION_HEADER]: id,
      });
      return;
    }
    let session = sessions.get(sessionId);
    if (!session) {
      send(response, sessionId ? 404 : 400, rpcError(null, INVALID_REQUEST, sessionId ? 'unknown MCP session: initialize again' : `the ${SESSION_HEADER} header is required`));
      return;
    }
    session.seen = Date.now();
    let batch = Array.isArray(message);
    let answers = (await Promise.all((batch ? message : [message]).map((entry) => answer(entry, session)))).filter(Boolean);
    if (!answers.length) {
      send(response, 202);
      return;
    }
    send(response, 200, batch ? answers : answers[0]);
  };
}
