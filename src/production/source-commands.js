// Character commands that bring files in and read the tuned overrides, so a person in the editor page and an agent
// over MCP do both without a shell or an editor restart. An import copies: the source (an upload, or a local file or
// folder) is only read, and a file already in the character folder is never replaced by different bytes.

import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { basename, dirname, extname, isAbsolute, join, normalize, relative, sep } from 'node:path';

import { sha256Hex } from '../hash.js';
import { assertWriter } from './lock.js';
import { CHARACTER_VOICE_DIR } from './phrases.js';

const NAME = /^[a-z0-9][a-z0-9._-]*$/i;
const VOICE_TYPES = new Set([
  '.json',
  '.opus',
  '.ogg',
  '.mp3',
  '.wav',
  '.m4a',
]);

/**
 * The files of an import as relative names with their bytes: uploads, or a local file or a folder's files.
 *
 * @param {{ files?: Array<{ name: string, data: string }>, path?: string }} input
 * @returns {Array<{ name: string, bytes: Buffer }>}
 */
function sourceFiles({ files, path }) {
  if (files && path) throw new Error('source.import: give files or a path, not both');
  if (files) {
    return files.map((file) => {
      if (typeof file?.name !== 'string' || typeof file.data !== 'string') throw new Error('source.import: each file needs a name and base64 data');
      return {
        name: file.name,
        bytes: Buffer.from(file.data, 'base64'),
      };
    });
  }
  if (!path) throw new Error('source.import: give files or a path');
  if (!isAbsolute(path) || !existsSync(path)) throw new Error(`source.import: ${path} is not an absolute path to a file or folder on this machine`);
  if (statSync(path).isFile()) {
    return [{
      name: basename(path),
      bytes: readFileSync(path),
    }];
  }
  return readdirSync(path, { recursive: true, withFileTypes: true }).filter((entry) => entry.isFile() && !entry.name.startsWith('.')).map((entry) => {
    let full = join(entry.parentPath ?? entry.path, entry.name);
    return {
      name: relative(path, full).split(sep).join('/'),
      bytes: readFileSync(full),
    };
  });
}

/**
 * A name inside the folder: relative, no `..`, plain characters per part.
 *
 * @param {string} name
 */
function safeName(name) {
  let parts = normalize(name).split(/[\\/]/).filter(Boolean);
  if (!parts.length || parts.some((part) => part === '..' || !NAME.test(part))) throw new Error(`source.import: ${name} is not a plain file name`);
  return parts.join('/');
}

/**
 * Where an imported file goes in the character folder.
 *
 * @param {string} role
 * @param {string} name
 * @param {{ slot?: string, variant?: string, count: number }} options
 */
/**
 * Whether a file is of the kind a role imports: a voice type for voice, a PNG for the images.
 *
 * @param {string} role
 * @param {string} name
 */
const importable = (role, name) => (role === 'voice' ? VOICE_TYPES.has(extname(name).toLowerCase()) : extname(name).toLowerCase() === '.png');

function targetOf(role, name, { slot, variant, count }) {
  let file = safeName(name);
  if (role === 'voice') {
    if (!VOICE_TYPES.has(extname(file).toLowerCase())) throw new Error(`source.import: ${name} is not a voice file (${[...VOICE_TYPES].join(', ')})`);
    return `${CHARACTER_VOICE_DIR}/${file}`;
  }
  if (extname(file).toLowerCase() !== '.png') throw new Error(`source.import: ${name} is not a PNG image`);
  let stem = basename(file, extname(file));
  if (role === 'master') {
    if (count > 1) throw new Error('source.import: a master is one image');
    return 'master.png';
  }
  if (role === 'candidate') return `candidates/${stem}.png`;
  let slotId = slot && count === 1 ? safeName(slot) : stem;
  return variant ? `layers/${slotId}/${safeName(variant)}.png` : `layers/${slotId}.png`;
}

/**
 * @param {{ liveOverrides: string }} options where the folder keeps its overrides
 */
export function sourceCommands({ liveOverrides }) {
  return {
    'overrides.get': {
      stages: [
        'S4',
      ],
      description: 'The saved out/overrides.json (null when there is none) and its revision; robla_overrides_save takes that revision as its base, so a save never drops tuning saved meanwhile.',
      run: ({ folder }) => {
        let file = join(folder, liveOverrides);
        if (!existsSync(file)) {
          return {
            overrides: null,
            revision: 'none',
          };
        }
        let bytes = readFileSync(file);
        return {
          overrides: JSON.parse(bytes.toString('utf8')),
          revision: sha256Hex(bytes),
        };
      },
    },
    'source.import': {
      stages: [
        'S1',
        'S2',
        'S3',
        'S5',
      ],
      description: 'Copy source files into the character folder while the editor runs: the master (master.png), candidates, layers (layers/<slot>.png, or layers/<slot>/<variant>.png for another variant) or recorded voice (voice/). From uploads or an absolute local path; the source is only read. A file already there is kept when identical and refused when different (import it as another variant); a folder\'s files of another kind are skipped and listed. Run workspace.inventory afterwards to give the new images passports.',
      run: ({ folder, role, files, path, slot, variant }) => {
        let listed = sourceFiles({ files, path });
        // A folder brings what the role imports and names the rest (scripts, notes) as skipped.
        let folderPath = Boolean(path) && !statSync(path).isFile();
        let sources = folderPath ? listed.filter((source) => importable(role, source.name)) : listed;
        let skipped = folderPath ? listed.filter((source) => !importable(role, source.name)).map((source) => source.name) : [];
        if (!sources.length) throw new Error(`source.import: no ${role} files to import${skipped.length ? ` (skipped ${skipped.join(', ')})` : ''}`);
        let planned = sources.map((source) => {
          let target = targetOf(role, source.name, {
            slot,
            variant,
            count: sources.length,
          });
          let full = join(folder, target);
          let sha256 = sha256Hex(source.bytes);
          let existing = existsSync(full) ? sha256Hex(readFileSync(full)) : null;
          if (existing && existing !== sha256) throw new Error(`source.import: ${target} exists with other content; import it as another variant (variant) or under another name`);
          return {
            ...source,
            target,
            full,
            sha256,
            existing,
          };
        });
        assertWriter(folder);
        for (let entry of planned) {
          if (entry.existing) continue;
          mkdirSync(dirname(entry.full), { recursive: true });
          if (path && sources.length === 1 && statSync(path).isFile()) copyFileSync(path, entry.full);
          else writeFileSync(entry.full, entry.bytes);
        }
        return {
          role,
          files: planned.map(({ target, sha256, existing }) => ({
            file: target,
            sha256,
            kept: Boolean(existing),
          })),
          skipped,
          next: role === 'voice' ? 'robla_phrases_list' : 'robla_workspace_inventory',
        };
      },
    },
  };
}
