// The editor's MCP bearer token: one per user, kept across restarts so an agent's MCP configuration keeps working. On
// macOS it lives in the login Keychain (generic password, service `robla-editor`); elsewhere in a file only this
// user can read. ROBLA_EDITOR_TOKEN overrides both.

import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

export const TOKEN_SERVICE = 'robla-editor';
const TOKEN_ACCOUNT = 'mcp';
const TOKEN_FILE = join(homedir(), '.robla', 'editor-token');

const keychain = {
  read: () => {
    try {
      return execFileSync('security', ['find-generic-password', '-s', TOKEN_SERVICE, '-a', TOKEN_ACCOUNT, '-w'], {
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'ignore'],
      }).trim() || null;
    } catch {
      return null;
    }
  },
  write: (token) => execFileSync('security', ['add-generic-password', '-U', '-s', TOKEN_SERVICE, '-a', TOKEN_ACCOUNT, '-l', 'Robla editor MCP token', '-w', token], {
    stdio: 'ignore',
  }),
};

const file = {
  read: () => (existsSync(TOKEN_FILE) ? readFileSync(TOKEN_FILE, 'utf8').trim() || null : null),
  write: (token) => {
    mkdirSync(join(homedir(), '.robla'), {
      recursive: true,
      mode: 0o700,
    });
    writeFileSync(TOKEN_FILE, `${token}\n`, {
      mode: 0o600,
    });
    chmodSync(TOKEN_FILE, 0o600);
  },
};

/**
 * The stored token, made and stored on first use.
 *
 * @param {{ create?: boolean }} [options] `create: false` only reads
 * @returns {string | null}
 */
export function editorToken({ create = true } = {}) {
  if (process.env.ROBLA_EDITOR_TOKEN) return process.env.ROBLA_EDITOR_TOKEN;
  let store = process.platform === 'darwin' ? keychain : file;
  let token = store.read();
  if (token || !create) return token;
  token = randomBytes(24).toString('hex');
  store.write(token);
  return token;
}
