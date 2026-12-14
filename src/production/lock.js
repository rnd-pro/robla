// One writer per character folder. A process that writes the workspace for a while (the editor server) holds
// `avatar.workspace.lock` (a scene folder's writer holds `scene.lock`, named through `file`); every other process
// refuses to write while that holder is alive. A lock left by a process
// that is gone is taken over. Files are replaced atomically, and a writer that names the revision it read is refused
// when the file changed on disk since.

import { closeSync, existsSync, openSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import { hostname } from 'node:os';
import { join } from 'node:path';

import { sha256Hex } from '../hash.js';

export const LOCK_FILE = 'avatar.workspace.lock';

/**
 * @typedef {object} WriterLock
 * @property {number} pid
 * @property {string} host
 * @property {string} owner what holds it, for the message of a refused write
 * @property {string} since
 */

/**
 * @param {number} pid
 */
function alive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return error.code === 'EPERM';
  }
}

/**
 * The live holder of a folder's lock, or null when none (a lock of a process gone from this host does not count).
 *
 * @param {string} folder
 * @param {string} [name] the lock file's name
 * @returns {WriterLock | null}
 */
export function readLock(folder, name = LOCK_FILE) {
  let file = join(folder, name);
  if (!existsSync(file)) return null;
  let lock;
  try {
    lock = JSON.parse(readFileSync(file, 'utf8'));
  } catch {
    return null;
  }
  if (lock.host === hostname() && !alive(lock.pid)) return null;
  return lock;
}

/**
 * Throws when another live process holds the folder's lock.
 *
 * @param {string} folder
 * @param {string} [name] the lock file's name
 */
export function assertWriter(folder, name = LOCK_FILE) {
  let lock = readLock(folder, name);
  if (lock && !(lock.pid === process.pid && lock.host === hostname())) {
    throw new Error(`the workspace is held by ${lock.owner} (pid ${lock.pid} on ${lock.host} since ${lock.since}); stop it or write there`);
  }
}

/**
 * Takes the folder's lock for this process. A live holder refuses it, this process included, so two editors in one
 * process do not both write.
 *
 * @param {string} folder
 * @param {string} owner
 * @param {string} [name] the lock file's name
 * @returns {{ release: () => void }}
 * @throws when a live process holds it
 */
export function acquireWriter(folder, owner, name = LOCK_FILE) {
  let file = join(folder, name);
  let held = readLock(folder, name);
  if (held) throw new Error(`the workspace is held by ${held.owner} (pid ${held.pid} on ${held.host} since ${held.since})`);
  if (existsSync(file)) unlinkSync(file);
  let handle = openSync(file, 'wx');
  writeFileSync(handle, `${JSON.stringify({
    pid: process.pid,
    host: hostname(),
    owner,
    since: new Date().toISOString(),
  })}\n`);
  closeSync(handle);
  let released = false;
  return {
    release: () => {
      if (released) return;
      released = true;
      let lock = readLock(folder, name);
      if (lock?.pid === process.pid && lock.host === hostname()) unlinkSync(file);
    },
  };
}

/**
 * The revision of a file: the SHA-256 of its bytes, or null when it does not exist.
 *
 * @param {string} file
 */
export function fileRevision(file) {
  return existsSync(file) ? sha256Hex(readFileSync(file)) : null;
}

/**
 * Replaces a file at once: a reader never sees half of it.
 *
 * @param {string} file
 * @param {string | Uint8Array} text
 */
export function writeAtomic(file, text) {
  let temporary = `${file}.${process.pid}.tmp`;
  writeFileSync(temporary, text);
  renameSync(temporary, file);
}
