// Plush Mechanic (plush-mechanic-girl) - a felt plush mechanic girl on the standard upright rig. Every part is its own
// generated layer on the master's canvas, with real alpha and its hidden areas sewn in, placed where
// `avatars/tools/register.mjs` finds it on the master:
//   torso   - overalls with collar, undershirt, pocket tools, badge, belt and pouch, and a neck that runs up under the head
//   arm.r/l - whole sleeves with cuffs, forearms, gloves and hands, sewn on behind the overall shoulders
//   head    - yarn hair, ponytail, bandana, goggles, ears and face, without eyes, brows or mouth
//   mouths  - five felt mouth pieces from one sprite sheet laid over the mouthless head, so the face is the same
//             pixels in every mouth frame
//   eyes    - eye whites (the clip for the irises), oval irises, highlight dots, lash lines over them, closed felt
//             lids, and the two brows
// The eye pieces are sewn whole where the master hides them, which misleads registration: they keep the master's
// canvas and are laid on it as generated. Sources are read from tmp/avatar-plush-mechanic (or MECHANIC_SOURCES):
// master.png and layers/*.png. avatar.json and the atlases go to tmp/avatar-plush-mechanic/out (or MECHANIC_OUT).
//   node avatars/plush-mechanic/build.mjs
import { join } from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

import { packAvatar } from '../../src/avatar/pack.js';
import { writeAvatar } from '../tools/atlas.mjs';
import { bipedRig } from '../tools/biped.mjs';
import { columns, composite, dropSpecks, generatedLayers, onCanvas, opaqueBox, piecePlacer } from '../tools/layers.mjs';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const SOURCES = process.env.MECHANIC_SOURCES ?? join(ROOT, 'tmp/avatar-plush-mechanic');
const OUT = process.env.MECHANIC_OUT ?? join(ROOT, 'tmp/avatar-plush-mechanic/out');
const CANVAS = {
  width: 1024,
  height: 1536,
};
/** The sprite sheet is a grid of two columns and three rows; the five mouths fill its cells in reading order. */
const SHEET = {
  columns: 2,
  rows: 3,
  cells: ['default', 'slight', 'a', 'ee', 'oh'],
};
/** The empty column between the two brows, canvas units. */
const BROW_SPLIT = 505;
const AS_GENERATED = {
  scale: 1,
  x: 0,
  y: 0,
};

const { load, placed, toCanvas } = generatedLayers(SOURCES, CANVAS);

/** The five mouths at the sheet's one scale: the closed mouth as wide as the master's, its top on the master's. */
function mouthPieces(mouth) {
  let [x0, top, x1] = opaqueBox(mouth.image);
  let sheet = dropSpecks(load('layers/mouths.png'));
  let width = sheet.width / SHEET.columns;
  let height = sheet.height / SHEET.rows;
  let rect = (k) => [(k % SHEET.columns) * width, Math.floor(k / SHEET.columns) * height, width, height];
  let place = piecePlacer({ image: sheet, rect: rect(0) }, {
    centre: (x0 + x1) / 2,
    top,
    width: x1 - x0,
  }, toCanvas);
  return Object.fromEntries(SHEET.cells.map((name, k) => [name, place(sheet, rect(k))]));
}

const torso = placed('torso');
const armR = placed('arm-screen-left');
const armL = placed('arm-screen-right');
const head = placed('head');
const mouths = mouthPieces(placed('mouth', AS_GENERATED));
const whites = placed('eye-whites', AS_GENERATED);
const irises = placed('eye-irises', AS_GENERATED);
const glints = placed('eye-glints', AS_GENERATED);
const rim = placed('eye-rim', AS_GENERATED);
const lids = placed('eyes-closed', AS_GENERATED);
const brows = placed('brows', AS_GENERATED);
const headWith = (mouth) => onCanvas(composite(head.image, mouths[mouth]));

const { rig, skin } = bipedRig({
  id: 'plush-mechanic-girl',
  name: 'Plush Mechanic',
  canvas: CANVAS,
  anchors: {
    head: {
      center: [512, 590],
      half: 260,
      muzzle: [514, 655, 110],
      pivot: [512, 800],
    },
    // The felt mouths are sewn shapes: no corner warp bends them.
    mouthCorner: null,
    eyes: {
      top: 559,
      shut: 640,
    },
    'brow.r': {
      rect: [362, 501, 82, 36],
      inner: 'right',
    },
    'brow.l': {
      rect: [567, 500, 82, 37],
      inner: 'left',
    },
    torso: {
      center: 500,
      half: 257,
      chest: 950,
      waist: 1180,
      feet: 1520,
    },
    // The sleeves hang from behind the overall shoulders: the shoulder joints sit inside the overalls.
    'arm.r': {
      shoulder: [290, 930],
      elbow: [235, 1110],
      wrist: [180, 1280],
      hand: [150, 1400],
      behind: true,
      // A raised arm lifts a little at the shoulder and folds up at the elbow, so the hand waves beside the head.
      raiseAngle: 25,
      forearmRaiseAngle: 100,
      handRaiseAngle: 10,
    },
    'arm.l': {
      shoulder: [718, 930],
      elbow: [772, 1110],
      wrist: [830, 1280],
      hand: [862, 1400],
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
    'eye.irises': onCanvas(irises.image),
    'eye.glints': onCanvas(glints.image),
    'eye.rim': onCanvas(rim.image),
    'eye.lids': onCanvas(lids.image),
    'brow.r': onCanvas(columns(brows.image, 0, BROW_SPLIT)),
    'brow.l': onCanvas(columns(brows.image, BROW_SPLIT, CANVAS.width)),
  },
});
// Responsive head framing: the head from the goggles to the chin, and the eye line inside it; with the goggles in
// the box they clear the page header on a phone.
rig.head = [280, 290, 464, 530];
rig.eyeLine = 605;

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
