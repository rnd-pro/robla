// The page's end of the relay (editor-relay.js): runs the interface tools an agent calls over MCP through the same
// Symbiote WebMCP registrations the page offers in the browser, and hears of workspace writes made outside this page.

/**
 * @param {Object} options
 * @param {(name: string, input: Record<string, unknown>) => Promise<unknown>} options.run runs a registered tool
 * @param {(change: { workspace: string, revision: string }) => void} options.onRevision
 * @returns {{ close: () => void }}
 */
export function connectRelay({ run, onRevision }) {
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
    try {
      await reply({
        id,
        result: await run(name, input),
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
