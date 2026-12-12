// The sources of the Cyberpunk Woman in her character folder: the master (source/master-r2.png: the approved master at
// 1:1 on a larger canvas, the generated extension around it) and the same-frame edits (gen/<step>/result.png, each
// made from gen/<step>/input.png, a crop of the master). Every edit is registered to its input and placed back on the
// canvas; its match is printed, as the passport of a layer records it.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import process from 'node:process';

import { decodePng } from '../../src/avatar/png.js';
import { registerLayer } from '../../src/production/register.js';
import { placeEdit } from '../tools/human-cut.mjs';

export const CANVAS = {
  width: 1728,
  height: 2592,
};

/** The canvas crop each edit was made on, [x, y, width, height]: the head at 1:1, the whole figure, an arm. */
const HEAD = [352, 0, 1024, 1536];
const FIGURE = [0, 0, CANVAS.width, CANVAS.height];
const ARM_R = [0, 1100, 864, 1296];
const ARM_L = [864, 1100, 864, 1296];
const EDITS = {
  'visor-off': HEAD,
  'eyes-closed': HEAD,
  'face-bare': HEAD,
  hairless: HEAD,
  'ear-off': HEAD,
  'hair-back': HEAD,
  'hair-nopink': HEAD,
  'mouth-slight': HEAD,
  'mouth-a': HEAD,
  'mouth-ee': HEAD,
  'mouth-oh': HEAD,
  'mouth-smile': HEAD,
  'torso-no-arms': FIGURE,
  'arm-r-mid': ARM_R,
  'arm-r-raised': ARM_R,
  'arm-l-open': ARM_L,
};
/** An edit that matches its input less than this has redrawn too much to be trusted where it is used. */
const MIN_MATCH = 0.5;

const read = (folder, path) => decodePng(readFileSync(join(folder, path)));

/**
 * The master and every edit on the canvas, by step name.
 * @param {string} folder the character folder
 */
export function readSources(folder) {
  let master = read(folder, 'source/master-r2.png');
  let edits = Object.fromEntries(Object.entries(EDITS).map(([step, [rx, ry, rw]]) => {
    let input = read(folder, `gen/${step}/input.png`);
    let result = read(folder, `gen/${step}/result.png`);
    let { scale, x, y, match } = registerLayer(result, input, [input.width / result.width, 0, 0]);
    if (match < MIN_MATCH) throw new Error(`${step}: matches its input ${match.toFixed(3)}, under ${MIN_MATCH}`);
    process.stdout.write(`${step}: scale ${scale.toFixed(4)}, offset ${x.toFixed(1)},${y.toFixed(1)}, match ${match.toFixed(3)}\n`);
    // Canvas units per input pixel: the crop may have been enlarged for the edit.
    let k = rw / input.width;
    return [step, placeEdit(CANVAS, result, [rx + x * k, ry + y * k, result.width * scale * k, result.height * scale * k])];
  }));
  return {
    master,
    edits,
  };
}
