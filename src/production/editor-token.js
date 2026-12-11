// The editor's MCP bearer token: one per user, kept across restarts so an agent's MCP configuration keeps working. On
// macOS it lives in the login Keychain (generic password, service `robla-editor`); elsewhere in a file only this
// user can read (symbiote-ui/desktop/node `localSecret`). ROBLA_EDITOR_TOKEN overrides both.

import { homedir } from 'node:os';
import { join } from 'node:path';
import { localSecret } from 'symbiote-ui/desktop/node';

export const TOKEN_SERVICE = 'robla-editor';

/**
 * The stored token, made and stored on first use.
 *
 * @param {{ create?: boolean }} [options] `create: false` only reads
 * @returns {string | null}
 */
export function editorToken({ create = true } = {}) {
  return localSecret({
    service: TOKEN_SERVICE,
    account: 'mcp',
    label: 'Robla editor MCP token',
    file: join(homedir(), '.robla', 'editor-token'),
    override: process.env.ROBLA_EDITOR_TOKEN,
    create,
  });
}
