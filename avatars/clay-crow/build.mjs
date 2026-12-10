// Clay Crow (clay-crow-01) - a stop-motion plasticine crow bust on the standard upright rig. Every part is its own
// generated layer on the master's canvas, with real alpha and its hidden areas sculpted in, placed where
// `avatars/tools/register.mjs` finds it on the master:
//   torso       - chest, belly and a neck that runs up under the head, without the scarf
//   arm.r/l     - whole wings with their wing-hands, pressed on in front of the body
//   torso.front - the scarf, in front of the wing tops and behind the head
//   head        - feather tufts, cheeks and face, without eyes, brows or beak, ending along the scarf's top edge
//   beaks       - five clay beak pieces from one sprite sheet laid over the beakless head, so the head is the same
//                 pixels in every mouth frame
//   eyes        - eye whites (the clip for the pupils), full round pupils, closed clay lids, and the two brows
// Sources are read from tmp/avatar-clay-crow (or CROW_SOURCES): master.png and layers/*.png. avatar.json and the
// atlases go to tmp/avatar-clay-crow/out (or CROW_OUT).
//   node avatars/clay-crow/build.mjs
import { join } from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

import { packAvatar } from '../../src/avatar/pack.js';
import { writeAvatar } from '../tools/atlas.mjs';
import { bipedRig } from '../tools/biped.mjs';
import { columns, composite, dropSpecks, generatedLayers, onCanvas, opaqueBox, piecePlacer } from '../tools/layers.mjs';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const SOURCES = process.env.CROW_SOURCES ?? join(ROOT, 'tmp/avatar-clay-crow');
const OUT = process.env.CROW_OUT ?? join(ROOT, 'tmp/avatar-clay-crow/out');
const CANVAS = {
  width: 1024,
  height: 1536,
};
/** The sprite sheet is a grid of two columns and three rows; the five beaks fill its cells in reading order. */
const SHEET = {
  columns: 2,
  rows: 3,
  cells: ['default', 'slight', 'a', 'ee', 'oh'],
};
/** The empty column between the two brows, canvas units. */
const BROW_SPLIT = 510;

const { load, placed, toCanvas } = generatedLayers(SOURCES, CANVAS);

/** The five beak pieces at the sheet's one scale: the closed beak as wide as the master's, its top on the master's. */
function beakPieces(beak) {
  let [x0, top, x1] = opaqueBox(beak.image);
  let sheet = dropSpecks(load('layers/beaks.png'));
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
const scarf = placed('scarf');
const head = placed('head');
const beaks = beakPieces(placed('beak'));
const whites = placed('eye-whites');
const pupils = placed('eye-pupils');
// The closed lids were drawn over the eyes in place: registration against the open eyes finds no match for them.
const lids = placed('eyes-closed', {
  scale: 1,
  x: 0,
  y: 0,
});
const brows = placed('brows');
const headWith = (beak) => onCanvas(composite(head.image, beaks[beak]));

const { rig, skin } = bipedRig({
  id: 'clay-crow-01',
  name: 'Clay Crow',
  canvas: CANVAS,
  anchors: {
    head: {
      center: [512, 565],
      half: 270,
      muzzle: [509, 730, 150],
      pivot: [512, 880],
    },
    // The clay beaks are sculpted shapes: no corner warp bends them.
    mouthCorner: null,
    eyes: {
      top: 484,
      shut: 615,
    },
    'brow.r': {
      rect: [328, 405, 155, 100],
      inner: 'right',
    },
    'brow.l': {
      rect: [538, 405, 152, 100],
      inner: 'left',
    },
    torso: {
      center: 512,
      half: 300,
      chest: 1000,
      waist: 1300,
      feet: 1485,
    },
    // The wings hang from under the scarf, pressed on in front of the body.
    'arm.r': {
      shoulder: [275, 960],
      elbow: [205, 1110],
      wrist: [160, 1250],
      hand: [175, 1380],
      // A raised wing lifts out from the shoulder and folds up at the elbow, so the wing-hand waves beside the head.
      raiseAngle: 45,
      forearmRaiseAngle: 55,
      handRaiseAngle: 15,
    },
    'arm.l': {
      shoulder: [745, 960],
      elbow: [815, 1110],
      wrist: [860, 1250],
      hand: [845, 1380],
    },
  },
  parts: {
    torso: onCanvas(torso.image),
    'arm.r': onCanvas(armR.image),
    'arm.l': onCanvas(armL.image),
    'torso.front': onCanvas(scarf.image),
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
    'brow.r': onCanvas(columns(brows.image, 0, BROW_SPLIT)),
    'brow.l': onCanvas(columns(brows.image, BROW_SPLIT, CANVAS.width)),
  },
});
// Responsive head framing: the face from the tufts' roots to the beak's tip, and the eye line inside it. The tufts
// stand above it, so the bust fills the stage and on a phone the tufts still clear the page header.
rig.head = [280, 300, 464, 560];
rig.eyeLine = 566;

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
