// Paper Cutout Boy (paper-cutout-boy) - a cut-paper puppet on the standard upright rig. Every part is its own
// generated layer on the master's canvas, with real alpha and its hidden areas drawn in, placed where
// `avatars/tools/register.mjs` finds it on the master:
//   torso     - jacket, hood, T-shirt, trousers and a neck that runs up under the head
//   arm.r/l   - whole sleeves with hands, pinned behind the jacket, so a raised arm never shows its top edge
//   head      - beanie, hair, ears, face and plaster, without eyes, brows or mouth
//   mouths    - five paper mouth pieces from one sprite sheet laid over the mouthless head, so the face is the same
//               pixels in every mouth frame
//   eyes      - eye whites (the clip for the pupils), full round pupils, closed paper lids, and the two brows
// Sources are read from tmp/avatar-paper-boy (or BOY_SOURCES): master.png and layers/*.png. avatar.json and the
// atlases go to tmp/avatar-paper-boy/out (or BOY_OUT).
//   node avatars/paper-cutout-boy/build.mjs
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

import { packAvatar } from '../../src/avatar/pack.js';
import { decodePng } from '../../src/avatar/png.js';
import { writeAvatar } from '../tools/atlas.mjs';
import { bipedRig } from '../tools/biped.mjs';
import { connected } from '../tools/cut.mjs';
import { blank, blit } from '../tools/palette-sheet.mjs';
import { registerLayer } from '../tools/register.mjs';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const SOURCES = process.env.BOY_SOURCES ?? join(ROOT, 'tmp/avatar-paper-boy');
const OUT = process.env.BOY_OUT ?? join(ROOT, 'tmp/avatar-paper-boy/out');
const CANVAS = {
  width: 1024,
  height: 1536,
};
/** The master's closed mouth: its centre column, its top row and its width. */
const MOUTH = {
  centre: 524.5,
  top: 712,
  width: 115,
};
/** The sprite sheet holds the five mouths in five equal cells, in this order. */
const SHEET_CELLS = ['default', 'slight', 'a', 'ee', 'oh'];
/** The gap between the two brows on their shared layer, in that layer's pixels. */
const BROW_SPLIT = 517;

const load = (file) => {
  let image = decodePng(readFileSync(join(SOURCES, file)));
  for (let i = 3; i < image.data.length; i += 4) {
    if (image.data[i] < 8) image.data[i] = 0;
    else if (image.data[i] >= 240) image.data[i] = 255;
  }
  return image;
};
const master = load('master.png');
/** The columns `from` to `to` of `image` drawn on a blank canvas where `placement` (as `registerLayer` gives it) puts them. */
const toCanvas = (image, { scale, x, y }, from = 0, to = image.width) => {
  let canvas = blank(CANVAS.width, CANVAS.height);
  blit(image, [from, 0, to - from, image.height], canvas, [x + from * scale, y, (to - from) * scale, image.height * scale]);
  return canvas;
};
const placed = (name, placement) => {
  let layer = load(`layers/${name}.png`);
  let found = placement ?? registerLayer(layer, master);
  process.stdout.write(`${name}: scale ${found.scale.toFixed(4)}, offset ${found.x.toFixed(1)},${found.y.toFixed(1)}${found.match ? `, match ${found.match.toFixed(3)}` : ''}\n`);
  return {
    image: toCanvas(layer, found),
    placement: found,
  };
};
const onCanvas = (image) => ({
  ...image,
  placement: {
    origin: [0, 0],
    scale: 1,
  },
});

/** The bounding box [x0, y0, x1, y1] of the opaque pixels of `image` between columns `from` and `to`. */
function opaqueBox(image, from = 0, to = image.width) {
  let box = [Infinity, Infinity, -1, -1];
  for (let y = 0; y < image.height; y += 1) {
    for (let x = from; x < to; x += 1) {
      if (image.data[(y * image.width + x) * 4 + 3] < 128) continue;
      box = [Math.min(box[0], x), Math.min(box[1], y), Math.max(box[2], x), Math.max(box[3], y)];
    }
  }
  return box;
}

/** Paper dust on a generated sheet: alpha islands smaller than `size` pixels become transparent. */
function dropSpecks(image, size = 50) {
  let data = new Uint8Array(image.data);
  let seen = new Set();
  for (let p = 0; p < image.width * image.height; p += 1) {
    if (seen.has(p) || !data[p * 4 + 3]) continue;
    let island = connected(image, [[p % image.width, Math.floor(p / image.width)]], (rgba) => rgba[3] > 0);
    for (let q of island) seen.add(q);
    if (island.size < size) for (let q of island) data[q * 4 + 3] = 0;
  }
  return { ...image, data };
}

/**
 * Each mouth piece at the sheet's one scale (the closed mouth as wide as the master's), its centre on the mouth's
 * centre column and its top on the master mouth's top row, so a mouth opens downward from a still upper edge.
 */
function mouthPieces() {
  let sheet = dropSpecks(load('layers/mouths.png'));
  let cell = sheet.width / SHEET_CELLS.length;
  let boxes = SHEET_CELLS.map((_, k) => opaqueBox(sheet, Math.round(k * cell), Math.round((k + 1) * cell)));
  let scale = MOUTH.width / (boxes[0][2] - boxes[0][0]);
  let piece = (image, [x0, y0, x1], from, to) => toCanvas(image, {
    scale,
    x: MOUTH.centre - ((x1 - x0) * scale) / 2 - x0 * scale,
    y: MOUTH.top - y0 * scale,
  }, from, to);
  let pieces = Object.fromEntries(SHEET_CELLS.map((name, k) => [name, piece(sheet, boxes[k], Math.round(k * cell), Math.round((k + 1) * cell))]));
  // The sheet's own `slight` was barely open; a regenerated piece in the sheet's style replaces it.
  let slight = dropSpecks(load('layers/mouth-slight.png'));
  pieces.slight = piece(slight, opaqueBox(slight), 0, slight.width);
  return pieces;
}

/** `over` drawn over `under` (both straight alpha, the same size). */
function composite(under, over) {
  let data = new Uint8Array(under.data.length);
  for (let i = 0; i < data.length; i += 4) {
    let a = over.data[i + 3] / 255;
    let b = under.data[i + 3] / 255;
    let alpha = a + b * (1 - a);
    for (let c = 0; c < 3; c += 1) {
      data[i + c] = alpha ? Math.round((over.data[i + c] * a + under.data[i + c] * b * (1 - a)) / alpha) : 0;
    }
    data[i + 3] = Math.round(alpha * 255);
  }
  return { ...under, data };
}

/** Only the columns from `from` to `to` of `image`. */
const columns = (image, from, to) => ({
  ...image,
  data: image.data.map((value, i) => {
    let x = (i >> 2) % image.width;
    return x >= from && x < to ? value : 0;
  }),
});

const torso = placed('torso');
const armR = placed('arm-screen-left');
const armL = placed('arm-screen-right');
const head = placed('head');
const whites = placed('eye-whites');
const pupils = placed('eye-pupils');
// The closed lids cover the eye whites exactly: they take the whites' placement.
const lids = placed('eyes-closed', { ...whites.placement, match: 0 });
const brows = placed('brows');
const browSplit = Math.round(brows.placement.x + BROW_SPLIT * brows.placement.scale);
const mouths = mouthPieces();
const headWith = (mouth) => onCanvas(composite(head.image, mouths[mouth]));

const { rig, skin } = bipedRig({
  id: 'paper-cutout-boy',
  name: 'Paper Cutout Boy',
  canvas: CANVAS,
  anchors: {
    head: {
      center: [528, 570],
      half: 280,
      muzzle: [524, 727, 110],
      pivot: [520, 850],
    },
    // The paper mouths are drawn shapes: no corner warp bends them.
    mouthCorner: null,
    eyes: {
      top: 470,
      shut: 605,
    },
    'brow.r': {
      rect: [320, 410, 150, 80],
      inner: 'right',
    },
    'brow.l': {
      rect: [575, 410, 150, 80],
      inner: 'left',
    },
    torso: {
      center: 512,
      half: 265,
      chest: 1000,
      waist: 1350,
      feet: 1500,
    },
    // The sleeves hang from behind the jacket shoulders: the shoulder joints sit inside the jacket.
    'arm.r': {
      shoulder: [362, 930],
      elbow: [290, 1130],
      wrist: [232, 1320],
      hand: [205, 1420],
      behind: true,
    },
    'arm.l': {
      shoulder: [662, 930],
      elbow: [728, 1130],
      wrist: [790, 1320],
      hand: [812, 1420],
      behind: true,
    },
  },
  parts: {
    torso: onCanvas(torso.image),
    'arm.r': onCanvas(armR.image),
    'arm.l': onCanvas(armL.image),
    head: {
      default: headWith('default'),
      slight: headWith('slight'),
      a: headWith('a'),
    },
    'head.ee': headWith('ee'),
    'head.oh': headWith('oh'),
    'eye.whites': onCanvas(whites.image),
    'eye.irises': onCanvas(pupils.image),
    'eye.lids': onCanvas(lids.image),
    'brow.r': onCanvas(columns(brows.image, 0, browSplit)),
    'brow.l': onCanvas(columns(brows.image, browSplit, CANVAS.width)),
  },
});
// Responsive head framing: the face from the beanie's brim to the chin, and the eye line inside it. The whole paper
// head (811 units wide with the hair spikes, the beanie on top) would frame the puppet small on the stage; with the
// face fitted, the beanie still clears the page header.
rig.head = [260, 250, 520, 600];
rig.eyeLine = 570;

const packed = packAvatar({
  rig,
  skin,
  atlasWidth: 4096,
});
writeAvatar(OUT, packed, {
  density: 1,
  widths: [1536, 1024],
});
process.stdout.write(`${packed.avatar.id}: ${packed.avatar.layers.length} layers, atlas ${packed.atlas.width}x${packed.atlas.height}\n`);
