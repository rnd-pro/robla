import { createComponentToolDescriptor, registerWebMcpTool } from 'symbiote-ui/webmcp.js';

/**
 * The WebMCP tool name of a production command: `robla_` and the command with underscores (`robla_variant_select`).
 *
 * @param {string} command
 */
export function toolName(command) {
  return `robla_${command.replaceAll('.', '_')}`;
}

/**
 * Registers an agent tool for each command the endpoint offers, except those only a person may run. Each tool's
 * `execute` runs its command through `execute`, the page's transport, so an agent and the person at the editor
 * change the same files the same way.
 *
 * @param {HTMLElement} component the editor element, which describes the tools' context
 * @param {Array<{ name: string, description: string, input: object, write: boolean, person: boolean }>} commands
 *   from the server's `/editor.json`
 * @param {(command: string, input: Record<string, unknown>, write: boolean) => Promise<unknown>} execute
 * @param {any} [target] what holds `modelContext` (WebMCP: `navigator`)
 * @returns {Promise<Array<{ nativeActive: boolean, descriptor: any, unregister: () => void }>>} without a model context
 *   the registrations are inactive
 */
export async function registerEditorTools(component, commands, execute, target = globalThis.navigator) {
  let registrations = [];
  for (let command of commands.filter((entry) => !entry.person)) {
    let descriptor = createComponentToolDescriptor(component, {
      name: toolName(command.name),
      description: command.description,
      inputSchema: command.input,
      annotations: {
        readOnlyHint: !command.write,
      },
      execute: (input) => execute(command.name, input ?? {}, command.write),
    });
    registrations.push(await registerWebMcpTool(descriptor, target));
  }
  return registrations;
}
