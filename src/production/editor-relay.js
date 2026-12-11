// The editor page as a tool host for agents outside it (symbiote-ui/webmcp/relay-server). The interface tools
// (robla_ui_*) live in the page, where the layout, the canvases and the person's screenshot consent are; the server
// forwards an agent's call to the page that is open and returns its answer. The same event stream tells the page
// when the folder's workspace changed under it (another writer: an agent through MCP, or a person in another page).

import { createPageRelay } from 'symbiote-ui/webmcp/relay-server';

export function createEditorRelay() {
  let relay = createPageRelay({
    noPage: 'no editor page is open: open the editor URL in a browser or the Robla Editor app to use the interface tools',
  });
  return Object.assign(relay, {
    /**
     * Tell every open page that a folder's workspace has a new revision.
     *
     * @param {string} workspace the workspace id
     * @param {string} revision
     */
    changed(workspace, revision) {
      relay.emit('revision', {
        workspace,
        revision,
      });
    },
  });
}
