// The page's end of the relay (editor-relay.js): runs the interface tools an agent calls over MCP with the same
// registrations the page gives WebMCP, and hears of workspace writes made outside this page.

/**
 * @param {Object} options
 * @param {Array<{ descriptor: { name: string, execute: (input: any) => unknown } }>} options.tools the page's tool
 *   registrations
 * @param {(change: { workspace: string, revision: string }) => void} options.onRevision
 * @returns {{ close: () => void }}
 */
export function connectRelay({ tools, onRevision }) {
  let events = new EventSource('/relay/events');

  /**
   * @param {Record<string, unknown>} answer
   */
  let reply = (answer) => fetch('/relay/result', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
    },
    body: JSON.stringify(answer),
  });

  events.addEventListener('call', async (event) => {
    let { id, name, input } = JSON.parse(event.data);
    let tool = tools.find((entry) => entry.descriptor.name === name);
    try {
      if (!tool) throw new Error(`the editor page has no tool ${name}`);
      await reply({
        id,
        result: await tool.descriptor.execute(input),
      });
    } catch (error) {
      await reply({
        id,
        error: error.message,
      });
    }
  });
  events.addEventListener('revision', (event) => onRevision(JSON.parse(event.data)));
  return {
    close: () => events.close(),
  };
}
