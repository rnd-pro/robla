import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { encodePng } from '../../src/avatar/png.js';
import { createProductionCommands } from '../../src/production/commands.js';

/** A canvas with a filled rectangle of one colour. */
function card(width, height, [x0, y0, x1, y1], colour) {
  let data = new Uint8Array(width * height * 4);
  for (let y = y0; y < y1; y += 1) {
    for (let x = x0; x < x1; x += 1) data.set(colour, 4 * (y * width + x));
  }
  return {
    width,
    height,
    data,
  };
}

/** A shipped avatar with physics, inner parallax and a steam effect. */
export const ROCKER = fileURLToPath(new URL('../../examples/dialog-tour/assets/rocker/', import.meta.url));

/**
 * The rocker as the packed avatar of a character folder (`out/avatar.json` and its atlases).
 *
 * @param {string} folder
 */
export function addLiveAvatar(folder) {
  let out = join(folder, 'out');
  mkdirSync(out, { recursive: true });
  let avatar = JSON.parse(readFileSync(join(ROCKER, 'avatar.json'), 'utf8'));
  for (let file of ['avatar.json', avatar.atlas.file, ...avatar.atlas.variants.map((variant) => variant.file)]) {
    copyFileSync(join(ROCKER, file), join(out, file));
  }
  return avatar;
}

/**
 * A temporary character folder: a master, a head layer with two variants, its workspace and one snapshot.
 */
export function makeCharacter() {
  let folder = mkdtempSync(join(tmpdir(), 'robla-editor-'));
  mkdirSync(join(folder, 'layers', 'head'), { recursive: true });
  writeFileSync(join(folder, 'master.png'), encodePng(card(40, 60, [5, 5, 35, 60], [200, 10, 10, 255])));
  writeFileSync(join(folder, 'layers', 'head.png'), encodePng(card(40, 60, [10, 10, 30, 30], [200, 10, 10, 255])));
  writeFileSync(join(folder, 'layers', 'head', 'wide.png'), encodePng(card(40, 60, [8, 10, 32, 30], [200, 10, 10, 255])));
  let production = createProductionCommands();
  production.run('workspace.inventory', {
    folder,
    id: 'fixture',
    at: '2026-12-10T00:00:00.000Z',
  });
  production.run('snapshot.take', {
    folder,
    label: 'first',
    by: 'test',
  });
  return folder;
}
