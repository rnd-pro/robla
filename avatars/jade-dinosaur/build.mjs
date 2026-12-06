// The jade dinosaur: layer images (generated, registered by avatars/tools/register.mjs) placed on the approved
// full-body master and put on the standard upright rig.
//   node avatars/jade-dinosaur/build.mjs
// MASS=1 adds the experimental soft-tissue motion from the mass.png source and writes to out-mass.
// Sources are read from tmp/avatar-dino/sources (or DINO_SOURCES); avatar.json and the atlases go to tmp/avatar-dino/out
// (or DINO_OUT: `examples/dialog-tour/assets/dino` for the tour page).
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

import { packAvatar } from '../../src/avatar/pack.js';
import { decodePng } from '../../src/avatar/png.js';
import { writeAvatar } from '../tools/atlas.mjs';
import { bipedRig } from '../tools/biped.mjs';
import { connected, defringe, insidePolygon, keep } from '../tools/cut.mjs';
import { addMass } from '../tools/mass.mjs';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const SOURCES = process.env.DINO_SOURCES ?? join(ROOT, 'tmp/avatar-dino/sources');
const MASS = Boolean(process.env.MASS);
const OUT = process.env.DINO_OUT ?? join(ROOT, `tmp/avatar-dino/out${MASS ? '-mass' : ''}`);
/** The head images' pixels on the master: canvas units per pixel, and the canvas point of their corner. */
const HEAD = { size: 0.511, x: 274.6, y: 60.6 };

/** An image with generation noise removed: faint alpha dropped, nearly opaque interiors made opaque. */
let load = (name) => {
  let image = decodePng(readFileSync(join(SOURCES, `${name}.png`)));
  for (let i = 3; i < image.data.length; i += 4) {
    if (image.data[i] < 8) image.data[i] = 0;
    else if (image.data[i] >= 240) image.data[i] = 255;
  }
  return image;
};
/** `size`, `x`, `y`: where registration put the image on its parent, in parent pixels. */
let onCanvas = (image, size = 1, x = 0, y = 0) => ({ ...image, placement: { origin: [x, y], scale: 1 / size } });
let onHead = (image, size = 1, x = 0, y = 0) => onCanvas(image, HEAD.size * size, HEAD.x + HEAD.size * x, HEAD.y + HEAD.size * y);
/** One of two parts drawn side by side on one image: the columns from `from` to `to`. */
let columns = (image, from, to) => {
  let data = new Uint8Array(image.data.length);
  for (let y = 0; y < image.height; y += 1) {
    let row = y * image.width * 4;
    data.set(image.data.subarray(row + from * 4, row + to * 4), row + from * 4);
  }
  return { ...image, data };
};

/** The upper muzzle in the head image's pixels: along the outer edge of its top outline, then through plain skin. */
const SNOUT = [
  [652, 676], [660, 652], [680, 622], [700, 605], [740, 588], [800, 580], [900, 580], [1000, 582], [1050, 586],
  [1090, 593], [1120, 611], [1180, 640], [1190, 740], [1170, 805], [1130, 830], [1000, 800], [880, 785], [750, 750],
  [660, 710],
];
/** The far temple above the right frame, in the eyewear image's pixels: its own pixels end at the frame's top
 * outline, and the part drawn behind the head reaches a little under the frame. */
const FAR_TEMPLE = [[1008, 415], [1013, 390], [1030, 377], [1052, 374], [1134, 413]];
const FAR_TEMPLE_ROOT = [[1134, 413], [1130, 426], [1010, 428], [1008, 415]];
/** A point inside each lens, in the eyewear image's pixels. */
const LENSES = [[575, 550], [1010, 535]];
/** The widest channel difference from the seed colour that still belongs to a flat lens. */
const LENS_TONE = 12;
/** The part of the long reflections a lens can ever show, in the eyewear image's pixels. */
const SHINE = [[330, 390], [1200, 390], [1200, 710], [330, 710]];

let arms = defringe(load('arms'), 2, ([r]) => r > 60);
let torso = load('torso');
const ARMS = { size: 1.004, x: -1.55, y: -4.1 };
const TORSO = { size: 0.999, x: 0.5, y: 1.3 };
let brows = load('brows');
let head = load('head');
let glasses = load('glasses');
let irises = load('irises-glinted');
let whites = load('eye-whites');
let farTemple = insidePolygon(FAR_TEMPLE);
let farRoot = insidePolygon(FAR_TEMPLE_ROOT);
let lens = connected(glasses, LENSES, ([r, g, b], [sr, sg, sb]) => (
  Math.max(Math.abs(r - sr), Math.abs(g - sg), Math.abs(b - sb)) <= LENS_TONE
));
let { rig, skin } = bipedRig({
  id: 'jade-dinosaur',
  name: 'Jade Dinosaur',
  canvas: { width: 1024, height: 1536 },
  anchors: {
    head: { center: [615, 335], half: 265, muzzle: [735, 450, 170], pivot: [600, 545] },
    mouthCorner: [458, 418],
    eyes: { top: 228, shut: 274 },
    'brow.r': { rect: [455, 150, 205, 115], inner: 'right' },
    'brow.l': { rect: [682, 165, 130, 100], inner: 'left' },
    torso: { center: 600, half: 270, chest: 760, waist: 1080, feet: 1330 },
    'arm.r': { shoulder: [440, 715], elbow: [325, 830], hand: [285, 990] },
    'arm.l': { shoulder: [735, 725], elbow: [815, 835], hand: [885, 990], behind: true },
    tail: { root: [415, 1070], middle: [150, 1040], tip: [90, 870], end: [175, 700] },
  },
  parts: {
    torso: onCanvas(torso, TORSO.size, TORSO.x, TORSO.y),
    head: {
      default: onHead(head),
      slight: onHead(load('head-slight')),
      a: onHead(load('head-a')),
    },
    'head.ee': onHead(load('head-ee')),
    'head.oh': onHead(load('head-oh')),
    'eye.whites': onHead(whites, 0.985, 14.4, 8.4),
    // The black lines drawn around the whites: the lid line and the lower lash line.
    'eye.rim': onHead(keep(whites, (x, y, [r, g, b]) => Math.max(r, g, b) < 150), 0.985, 14.4, 8.4),
    'eye.irises': onHead(load('irises'), 0.922, 65.2, 22.2),
    // The white dots of the irises as first drawn, which the plain irises were repainted from; set a little lower and
    // inwards than drawn, so a look up or aside does not slide them under the lid line.
    'eye.glints': onHead(keep(irises, (x, y, [r, g, b]) => Math.min(r, g, b) > 150), 0.922, 58, 33),
    // Registered on the closed-eyes drawing, then raised: at its own height the eyewear hides the closed lids.
    'eye.lids': onHead(load('lids'), 0.995, 5.2, -38),
    'brow.r': onHead(columns(brows, 0, 710), 0.943, 112.2, -7.7),
    'brow.l': onHead(columns(brows, 710, brows.width), 0.943, 112.2, -7.7),
    'arm.r': onCanvas(columns(arms, 0, 512), ARMS.size, ARMS.x, ARMS.y),
    'arm.l': onCanvas(columns(arms, 512, arms.width), ARMS.size, ARMS.x, ARMS.y),
    eyewear: onHead(keep(glasses, (x, y) => !farTemple(x, y)), 0.998, 2.9, 1.4),
    'eyewear.far': onHead(keep(glasses, (x, y) => farTemple(x, y) || farRoot(x, y)), 0.998, 2.9, 1.4),
    'eyewear.lens': onHead(keep(glasses, lens), 0.998, 2.9, 1.4),
    'eyewear.shine': onHead(keep(load('glasses-shine'), insidePolygon(SHINE)), 0.998, 2.9, 1.4),
    snout: onHead(keep(head, insidePolygon(SNOUT))),
    tail: onCanvas(load('tail'), 0.687, -7.9, 360.2),
  },
});

if (MASS) addMass(rig, load('mass'));

let packed = packAvatar({ rig, skin });
writeAvatar(OUT, packed, { density: 1, widths: [1536, 1024] });
process.stdout.write(`${packed.avatar.id}: ${packed.avatar.layers.length} layers, atlas ${packed.atlas.width}x${packed.atlas.height}\n`);
