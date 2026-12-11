// How an agent or a second launch on this machine finds a running editor: one file per editor server in
// ~/.robla/editors/ (symbiote-ui/desktop/node), readable by this user only, with the editor and MCP URLs, the process
// and the folders it serves. The token is not in it (see editor-token.js). The server removes its file when it stops;
// a file whose process is gone is ignored.

import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { announceService, readServices } from 'symbiote-ui/desktop/node';

export const DISCOVERY_DIR = join(homedir(), '.robla', 'editors');

/** The port an editor prefers, so an agent's HTTP configuration stays the same across restarts. */
export const EDITOR_PORT = 47817;

/**
 * @typedef {Object} EditorEntry
 * @property {number} pid
 * @property {string} started
 * @property {string} url
 * @property {string} mcpUrl
 * @property {string[]} folders
 */

/**
 * @param {{ url: string, mcpUrl: string, folders: string[] }} entry
 * @param {string} [dir]
 * @returns {() => void} removes the file
 */
export function announceEditor(entry, dir = DISCOVERY_DIR) {
  return announceService({
    dir,
    entry,
  });
}

/**
 * The editors running now, newest first.
 *
 * @param {string} [dir]
 * @returns {EditorEntry[]}
 */
export function runningEditors(dir = DISCOVERY_DIR) {
  return /** @type {EditorEntry[]} */ (readServices(dir));
}

/**
 * The running editor that already serves every one of these folders, if any.
 *
 * @param {string[]} folders
 * @param {string} [dir]
 */
export function editorFor(folders, dir = DISCOVERY_DIR) {
  let wanted = folders.map((folder) => resolve(folder));
  return runningEditors(dir).find((entry) => wanted.every((folder) => entry.folders.includes(folder))) ?? null;
}
