// The editor's MCP endpoint for agents outside the browser: Claude Code, Codex, OpenCode or any MCP client on this
// machine. The transport, sessions and guard are symbiote-ui/mcp/http; this module offers robla's catalog through it.
// It lives in the editor server, so it shares the folders' writer locks with the page instead of being locked out.
// Loopback only, every request carries the editor's bearer token (other users of the machine can reach loopback
// too), and a request a browser sends from another origin is refused. Each MCP session keeps the revision it last
// read per workspace, so its writes are checked against the state it saw, exactly like the page's.

import { createMcpHttpHandler, loopbackRefusal, MCP_PROTOCOL_VERSIONS, RPC_ERRORS, rpcFailure } from 'symbiote-ui/mcp/http';

import { createMcpCatalog } from './editor-mcp-tools.js';

export { MCP_PROTOCOL_VERSIONS };

/**
 * @param {import('./editor-mcp-tools.js').McpWorkspace[]} workspaces
 * @param {Object} options
 * @param {string} options.token
 * @param {ReturnType<typeof import('./editor-relay.js').createEditorRelay>} options.relay
 * @param {(workspace: string, revision: string) => void} options.onWrite
 * @param {string} options.version robla's version, reported to clients
 */
export function createMcpHandler(workspaces, { token, relay, onWrite, version }) {
  let catalog = createMcpCatalog(workspaces, relay);
  catalog.onWrite = onWrite;
  return createMcpHttpHandler({
    serverInfo: {
      name: 'robla-editor',
      title: 'Robla production editor',
      version,
    },
    instructions: catalog.instructions,
    authorize: (request) => loopbackRefusal(request, {
      token,
      tokenHint: 'a bearer token is required: `robla avatar-editor-token` prints it, or connect through `robla avatar-editor-mcp`',
    }),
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
        resourceTemplates: [],
      }),
      'resources/read': ({ uri } = {}) => {
        let text = catalog.readResource(uri);
        if (text === null) throw rpcFailure(RPC_ERRORS.invalidParams, `unknown resource ${uri}`);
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
        if (!prompt) throw rpcFailure(RPC_ERRORS.invalidParams, `unknown prompt ${name}`);
        return prompt;
      },
    },
  });
}
