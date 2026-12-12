// The editor's MCP endpoint for agents outside the browser: Claude Code, Codex, OpenCode or any MCP client on this
// machine. The transport, sessions and guard are symbiote-ui/mcp/http; this module offers robla's catalog through it.
// It lives in the editor server, so it shares the folders' writer locks with the page instead of being locked out.
// Loopback only, every request carries the editor's bearer token (other users of the machine can reach loopback
// too), and a request a browser sends from another origin is refused. Each MCP session keeps the revision it last
// read per workspace, so its writes are checked against the state it saw, exactly like the page's.
// A client that opens the session's event stream (a GET on the same endpoint, as Streamable HTTP defines it) hears
// when a workspace changes under it: `notifications/resources/updated` for the guide resources it subscribed to and
// a `notifications/message` log entry naming the workspace, its new revision and who changed it.

import { createMcpHttpHandler, loopbackRefusal, MCP_PROTOCOL_VERSIONS, MCP_SESSION_HEADER, RPC_ERRORS, rpcFailure } from 'symbiote-ui/mcp/http';

import { createMcpCatalog } from './editor-mcp-tools.js';

export { MCP_PROTOCOL_VERSIONS };

const TOKEN_HINT = 'a bearer token is required: `robla avatar-editor-token` prints it, or connect through `robla avatar-editor-mcp`';
/** Idle event streams get a comment this often, so clients and proxies do not time them out. */
const KEEP_ALIVE_MS = 20000;
/** The MCP log levels, least severe first. */
const LOG_LEVELS = [
  'debug',
  'info',
  'notice',
  'warning',
  'error',
  'critical',
  'alert',
  'emergency',
];
const CHANGE_LEVEL = 'info';

/**
 * @typedef {Object} WorkspaceChange
 * @property {'agent' | 'person'} by
 * @property {string} command the write command
 * @property {string} [session] the MCP session that wrote, which needs no notice of its own write
 */

/**
 * @param {import('./editor-mcp-tools.js').McpWorkspace[]} workspaces
 * @param {Object} options
 * @param {string} options.token
 * @param {ReturnType<typeof import('./editor-relay.js').createEditorRelay>} options.relay
 * @param {(workspace: string, revision: string, change: WorkspaceChange) => void} options.onWrite
 * @param {string} options.version robla's version, reported to clients
 * @param {ReturnType<typeof import('./knowledge.js').createKnowledgeReader>} [options.knowledge]
 */
export function createMcpHandler(workspaces, { token, relay, onWrite, version, knowledge }) {
  let catalog = createMcpCatalog(workspaces, relay, {
    knowledge,
  });
  catalog.onWrite = onWrite;
  /** @type {Map<string, Set<import('node:http').ServerResponse>>} open event streams by MCP session id */
  let streams = new Map();
  /** @type {Map<string, Set<string>>} subscribed resource URIs by MCP session id */
  let subscriptions = new Map();
  /** @type {Map<string, string>} the log level a session asked for */
  let levels = new Map();
  let authorize = (request) => loopbackRefusal(request, {
    token,
    tokenHint: TOKEN_HINT,
  });

  let handleRpc = createMcpHttpHandler({
    serverInfo: {
      name: 'robla-editor',
      title: 'Robla production editor',
      version,
    },
    instructions: catalog.instructions,
    capabilities: {
      tools: {},
      resources: {
        subscribe: true,
      },
      prompts: {},
      logging: {},
    },
    authorize,
    createSession: () => ({
      revisions: new Map(),
    }),
    methods: {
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
        if (!tool) throw rpcFailure(RPC_ERRORS.invalidParams, `unknown tool ${name}`);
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
        resourceTemplates: catalog.resourceTemplates,
      }),
      'resources/read': ({ uri } = {}, session) => {
        let resource = catalog.readResource(uri, session);
        if (!resource) throw rpcFailure(RPC_ERRORS.invalidParams, `unknown resource ${uri}`);
        return {
          contents: [
            {
              uri,
              ...resource,
            },
          ],
        };
      },
      'resources/subscribe': ({ uri } = {}, session) => {
        if (!catalog.knowsResource(uri)) throw rpcFailure(RPC_ERRORS.invalidParams, `unknown resource ${uri}`);
        if (!subscriptions.has(session.id)) subscriptions.set(session.id, new Set());
        subscriptions.get(session.id).add(uri);
        return {};
      },
      'resources/unsubscribe': ({ uri } = {}, session) => {
        subscriptions.get(session.id)?.delete(uri);
        return {};
      },
      'logging/setLevel': ({ level } = {}, session) => {
        if (!LOG_LEVELS.includes(level)) throw rpcFailure(RPC_ERRORS.invalidParams, `level must be one of ${LOG_LEVELS.join(', ')}`);
        levels.set(session.id, level);
        return {};
      },
      'prompts/list': () => ({
        prompts: catalog.prompts,
      }),
      'prompts/get': ({ name, arguments: args } = {}) => {
        let prompt = catalog.getPrompt(name, args);
        if (!prompt) throw rpcFailure(RPC_ERRORS.invalidParams, `unknown prompt ${name}`);
        return prompt;
      },
    },
  });

  /**
   * The session's event stream: server notifications as server-sent events until the client goes.
   *
   * @param {import('node:http').IncomingMessage} request
   * @param {import('node:http').ServerResponse} response
   */
  let openStream = (request, response) => {
    let session = String(request.headers[MCP_SESSION_HEADER] ?? '');
    let refused = authorize(request) ?? (!session ? [400, `the ${MCP_SESSION_HEADER} header is required`] : null)
      ?? (!String(request.headers.accept ?? '').includes('text/event-stream') ? [406, 'the event stream needs accept: text/event-stream'] : null);
    if (refused) {
      response.writeHead(refused[0], {
        'content-type': 'application/json; charset=utf-8',
      });
      response.end(JSON.stringify({
        error: refused[1],
      }));
      return;
    }
    response.writeHead(200, {
      'content-type': 'text/event-stream',
      'cache-control': 'no-store',
      connection: 'keep-alive',
    });
    response.write(': robla-editor events\n\n');
    if (!streams.has(session)) streams.set(session, new Set());
    streams.get(session).add(response);
    response.on('close', () => streams.get(session)?.delete(response));
  };

  /**
   * @param {string} session
   */
  let forget = (session) => {
    for (let stream of streams.get(session) ?? []) stream.end();
    streams.delete(session);
    subscriptions.delete(session);
    levels.delete(session);
  };

  /**
   * @param {string} session
   * @param {string} method
   * @param {Record<string, unknown>} params
   */
  let notify = (session, method, params) => {
    let event = `data: ${JSON.stringify({
      jsonrpc: '2.0',
      method,
      params,
    })}\n\n`;
    for (let stream of streams.get(session) ?? []) stream.write(event);
  };

  let keepAlive = setInterval(() => {
    for (let set of streams.values()) for (let stream of set) stream.write(': keep-alive\n\n');
  }, KEEP_ALIVE_MS);
  keepAlive.unref();

  /**
   * @param {import('node:http').IncomingMessage} request
   * @param {import('node:http').ServerResponse} response
   */
  let handleMcp = async (request, response) => {
    if (request.method === 'GET') {
      openStream(request, response);
      return;
    }
    if (request.method === 'DELETE' && !authorize(request)) forget(String(request.headers[MCP_SESSION_HEADER] ?? ''));
    await handleRpc(request, response);
  };

  return Object.assign(handleMcp, {
    /**
     * Tell the connected sessions that a workspace has a new revision.
     *
     * @param {string} workspace the workspace id
     * @param {string} revision
     * @param {WorkspaceChange} change
     */
    changed(workspace, revision, { by, command, session: writer }) {
      catalog.recordChange(workspace, revision, {
        by,
        command,
        session: writer,
      });
      let guide = catalog.guideUri(workspace);
      for (let session of streams.keys()) {
        if (session === writer) continue;
        for (let uri of subscriptions.get(session) ?? []) {
          if (uri !== guide && !uri.startsWith(`${guide}/`)) continue;
          notify(session, 'notifications/resources/updated', {
            uri,
          });
        }
        if (LOG_LEVELS.indexOf(CHANGE_LEVEL) < LOG_LEVELS.indexOf(levels.get(session) ?? 'debug')) continue;
        notify(session, 'notifications/message', {
          level: CHANGE_LEVEL,
          logger: 'robla-editor',
          data: {
            event: 'workspace.changed',
            workspace,
            revision,
            by,
            command,
            read: `${guide} or robla_guide`,
          },
        });
      }
    },
    /** End the open event streams, so the server can close. */
    close() {
      clearInterval(keepAlive);
      for (let session of [...streams.keys()]) forget(session);
    },
  });
}
