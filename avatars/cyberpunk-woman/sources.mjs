// The sources of the Cyberpunk Woman in her character folder: the master (source/master-r2.png: the approved master at
// 1:1 on a larger canvas, the generated extension around it) and the same-frame edits (gen/<step>/result.png, each
// made from gen/<step>/input.png, a crop of the master or of a frame made from it: the left eye's edits were made on
// the visor-off frame, the torso under the relaxed arms on the frame with both relaxed arms). Every edit is registered
// to its input and placed back on the canvas; its match is printed, as the passport of a layer records it.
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

/** The canvas crop each edit was made on, [x, y, width, height]: the head at 1:1, eyes, neck, whole figure, an arm. */
const HEAD = [352, 0, 1024, 1536];
const FIGURE = [0, 0, CANVAS.width, CANVAS.height];
const EYES = [655, 390, 400, 600];
const NECK = [455, 300, 800, 1200];
const RELAXED_ARM_R = [0, 996, 1064, 1596];
const RELAXED_ARM_L = [664, 996, 1064, 1596];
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
  'eyes-no-iris-r': EYES,
  'eyes-no-iris-l': EYES,
  'irises-full': EYES,
  'neck-under-jaw': NECK,
  'hair-underside': HEAD,
  'arm-r-relaxed': RELAXED_ARM_R,
  'arm-l-relaxed': RELAXED_ARM_L,
  'torso-under-relaxed-arms': FIGURE,
};
/** An edit that matches its input less than this has redrawn too much to be trusted where it is used. */
const MIN_MATCH = 0.5;
/**
 * Edits that redraw part of their input by design, matched on the rest only (the share of rows from the top that the
 * match skips): the neck under the jaw is painted with the head taken away, so only the neck and the body below the
 * jaw (at 0.56 of the crop's height) must match.
 */
const MATCHED_BELOW = {
  'neck-under-jaw': 0.6,
};

const read = (folder, path) => decodePng(readFileSync(join(folder, path)));
const rowsFrom = (image, top) => ({
  width: image.width,
  height: image.height - top,
  data: image.data.subarray(top * image.width * 4),
});

/** Where an edit lies on its input ([scale, x, y] in input pixels) and how well it matches there. */
function placeOnInput(step, result, input) {
  let share = MATCHED_BELOW[step] ?? 0;
  let top = Math.round(result.height * share);
  let inputTop = Math.round(input.height * share);
  let { scale, x, y, match } = registerLayer(rowsFrom(result, top), rowsFrom(input, inputTop), [input.width / result.width, 0, 0]);
  return {
    scale,
    x,
    y: y + inputTop - top * scale,
    match,
  };
}

/**
 * The master and every edit on the canvas, by step name.
 * @param {string} folder the character folder
 */
export function readSources(folder) {
  let master = read(folder, 'source/master-r2.png');
  let edits = Object.fromEntries(Object.entries(EDITS).map(([step, [rx, ry, rw]]) => {
    let input = read(folder, `gen/${step}/input.png`);
    let result = read(folder, `gen/${step}/result.png`);
    let { scale, x, y, match } = placeOnInput(step, result, input);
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
