import { PubSub } from '@symbiotejs/symbiote';
import { executeWebMCPTool, ToolDescriptor } from '@symbiotejs/symbiote/webmcp';
import { toolName } from '../tool-names.js';
import { createPerformTools } from './editor-perform.js';
import { createUiTools } from './editor-ui-tools.js';

export { toolName };

/** The named context the editor's agent tools live in; Symbiote registers them with WebMCP when it is available. */
export const EDITOR_TOOLS_CTX = 'ROBLA_TOOLS';

/**
 * Registers the editor's agent tools as Symbiote WebMCP context tools: a tool for each command the endpoint offers,
 * except those only a person may run, the interface tools (editor-ui-tools.js) and the live avatar's performance
 * (editor-perform.js). A command tool runs its command
 * through `execute`, the page's transport, so an agent and the person at the editor change the same files the same
 * way. Symbiote registers them with the browser's model context when there is one; without it they still run
 * through `runEditorTool` (the relay for agents outside the browser).
 *
 * @param {Array<{ name: string, description: string, input: object, write: boolean, person: boolean }>} commands
 *   from the server's `/editor.json`
 * @param {(command: string, input: Record<string, unknown>, write: boolean) => Promise<unknown>} execute
 * @param {import('./editor-ui-tools.js').EditorShell} shell
 * @param {Promise<void>} ready Resolves when the initial folders and their views are available.
 * @returns {{ unregister: () => void }}
 */
export function registerEditorTools(commands, execute, shell, ready) {
  let tools = {};
  for (let command of commands.filter((entry) => !entry.person)) {
    tools[toolName(command.name)] = new ToolDescriptor({
      name: toolName(command.name),
      description: command.description,
      inputSchema: command.input,
      annotations: {
        readOnlyHint: !command.write,
      },
      execute: (input) => execute(command.name, input ?? {}, command.write),
    });
  }
  for (let { readOnly, stages, ...tool } of [...createUiTools(shell), ...createPerformTools()]) {
    tools[tool.name] = new ToolDescriptor({
      ...tool,
      execute: async (input) => {
        await ready;
        return tool.execute(input);
      },
      annotations: {
        readOnlyHint: Boolean(readOnly),
      },
    });
  }
  PubSub.registerCtx(tools, EDITOR_TOOLS_CTX);
  return {
    unregister: () => PubSub.deleteCtx(EDITOR_TOOLS_CTX),
  };
}

/**
 * Runs a registered editor tool as WebMCP would. A failure comes back as an error, not as an MCP error result.
 *
 * @param {string} name
 * @param {Record<string, unknown>} input
 */
export async function runEditorTool(name, input) {
  let result = await executeWebMCPTool(name, input);
  if (result?.isError) throw new Error(result.content?.[0]?.text?.replace(/^Response status - error\nDetails: /, '') ?? `${name} failed`);
  return result;
}
