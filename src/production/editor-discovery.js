// How an agent or a second launch on this machine finds a running editor: one file per editor server in
// ~/.robla/editors/, readable by this user only, with the editor and MCP URLs, the process and the folders it serves.
// The token is not in it (see editor-token.js). The server removes its file when it stops; a file whose process is
// gone is stale and ignored.

import { chmodSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';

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
  mkdirSync(dir, {
    recursive: true,
    mode: 0o700,
  });
  let port = new URL(entry.url).port;
  let file = join(dir, `${process.pid}-${port}.json`);
  writeFileSync(file, JSON.stringify({
    pid: process.pid,
    started: new Date().toISOString(),
    ...entry,
  }, null, 2), {
    mode: 0o600,
  });
  chmodSync(file, 0o600);
  return () => rmSync(file, {
    force: true,
  });
}

/**
 * @param {number} pid
 */
function running(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return error.code === 'EPERM';
  }
}

/**
 * The editors running now, newest first.
 *
 * @param {string} [dir]
 * @returns {EditorEntry[]}
 */
export function runningEditors(dir = DISCOVERY_DIR) {
  let names;
  try {
    names = readdirSync(dir).filter((name) => name.endsWith('.json'));
  } catch {
    return [];
  }
  let entries = [];
  for (let name of names) {
    try {
      let entry = JSON.parse(readFileSync(join(dir, name), 'utf8'));
      if (running(entry.pid)) entries.push(entry);
    } catch {
      // A file being written or removed right now.
    }
  }
  return entries.sort((first, second) => second.started.localeCompare(first.started));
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
