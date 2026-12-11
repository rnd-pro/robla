// The one naming rule of robla's agent tools, shared by the editor page (WebMCP) and the editor server (MCP).

/**
 * The tool name of a production command: `robla_` and the command with underscores (`robla_variant_select`).
 *
 * @param {string} command
 */
export function toolName(command) {
  return `robla_${command.replaceAll('.', '_')}`;
}
