// Overrides of a finished avatar, checked in Node: pinned to the avatar.json bytes, within the engine's bounds, and
// the merged avatar run through the format and acceptance checks, with the findings the overrides add.

import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

import { checkAvatar } from '../avatar/check.js';
import { applyOverrides } from '../avatar/overrides.js';
import { sha256Hex } from '../hash.js';

/** The overrides file a character folder or a shipped avatar keeps next to its avatar.json. */
export const OVERRIDES_FILE = 'overrides.json';

const findingKey = (finding) => `${finding.check}:${finding.subject}`;

/** The editor checks the same packed avatar on every refresh, and its motion checks simulate a turn frame by frame. */
const CHECKED_KEEP = 8;
/** @type {Map<string, Array<{ check: string, subject: string | null, message: string }>>} */
const checked = new Map();

/**
 * The findings of `checkAvatar` without an atlas, kept for the last avatars checked by their JSON text: the check is
 * pure, so an unchanged avatar is not checked again.
 *
 * @param {any} avatar
 * @returns {Array<{ check: string, subject: string | null, message: string }>}
 */
export function avatarFindings(avatar) {
  let key = sha256Hex(JSON.stringify(avatar));
  let findings = checked.get(key) ?? checkAvatar(avatar).findings;
  checked.delete(key);
  checked.set(key, findings);
  if (checked.size > CHECKED_KEEP) checked.delete(checked.keys().next().value);
  return findings.map((finding) => ({ ...finding }));
}

/**
 * @param {Object} options
 * @param {string} options.avatarFile avatar.json
 * @param {any} [options.overrides] overrides to check; without them, overrides.json next to the avatar (if any)
 * @returns {{
 *   sha256: string,
 *   overrides: any,
 *   valid: boolean,
 *   errors: string[],
 *   findings: Array<{ check: string, subject: string | null, message: string }>,
 *   added: Array<{ check: string, subject: string | null, message: string }>,
 *   avatar: any,
 * }} `findings` of the merged avatar, `added` those the packed avatar does not have; `avatar` is the merged avatar,
 *   null when the overrides are refused
 */
export function checkOverrides({ avatarFile, overrides }) {
  let bytes = readFileSync(avatarFile);
  let sha256 = sha256Hex(bytes);
  let avatar = JSON.parse(bytes.toString('utf8'));
  let sibling = join(dirname(avatarFile), OVERRIDES_FILE);
  let given = overrides ?? (existsSync(sibling) ? JSON.parse(readFileSync(sibling, 'utf8')) : null);
  let applied = applyOverrides(avatar, given, { sha256 });
  if (!applied.valid) {
    return {
      sha256,
      overrides: given,
      valid: false,
      errors: applied.errors,
      findings: [],
      added: [],
      avatar: null,
    };
  }
  let findings = avatarFindings(applied.avatar);
  let before = new Set(given ? avatarFindings(avatar).map(findingKey) : findings.map(findingKey));
  return {
    sha256,
    overrides: given,
    valid: true,
    errors: [],
    findings,
    added: findings.filter((finding) => !before.has(findingKey(finding))),
    avatar: applied.avatar,
  };
}
