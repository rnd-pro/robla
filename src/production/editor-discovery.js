// How an agent on this machine finds a running editor: one file per editor server in ~/.robla/editors/, readable by
// this user only, with the editor and MCP URLs, the bearer token and the folders it serves. The server removes its
// file when it stops; a file whose pid is not running is stale.

import { chmodSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

export const DISCOVERY_DIR = join(homedir(), '.robla', 'editors');

/**
 * @param {{ url: string, mcpUrl: string, token: string, folders: string[] }} entry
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

