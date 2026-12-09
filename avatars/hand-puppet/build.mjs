// Stage Hand Puppet (hand-puppet-01) - a felt hand puppet on the performer's forearm, on the standard upright rig.
// Every part is its own generated layer on the master's canvas, with real alpha and its hidden areas sewn in, placed
// where `avatars/tools/register.mjs` finds it on the master:
//   torso     - waistcoat, collar, bow tie, the performer's forearm and a neck that runs up under the head
//   arm.r/l   - whole felt mitten arms, their roots tucked behind the waistcoat
//   head      - cap, hair tufts, ears, face, eye rims and cheeks, without eyes, brows, moustache or lower jaw: it ends
//               along the mouth line
//   jaws      - five felt lower jaws from one sprite sheet hung from the head's mouth line, under the moustache and
//               the nose, so the face is the same pixels in every mouth frame
//   eyes      - eye whites (the clip for the pupils and the lids), button pupils, closed felt lids, and the two brows
// Sources are read from tmp/avatar-hand-puppet (or PUPPET_SOURCES): master.png and layers/*.png. avatar.json and the
// atlases go to tmp/avatar-hand-puppet/out (or PUPPET_OUT).
//   node avatars/hand-puppet/build.mjs
import { join } from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

import { packAvatar } from '../../src/avatar/pack.js';
import { writeAvatar } from '../tools/atlas.mjs';
import { bipedRig } from '../tools/biped.mjs';
import { columns, composite, dropSpecks, generatedLayers, onCanvas, opaqueBox, piecePlacer } from '../tools/layers.mjs';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const SOURCES = process.env.PUPPET_SOURCES ?? join(ROOT, 'tmp/avatar-hand-puppet');
const OUT = process.env.PUPPET_OUT ?? join(ROOT, 'tmp/avatar-hand-puppet/out');
const CANVAS = {
  width: 1024,
  height: 1536,
};
/** The sprite sheet is a grid of two columns and three rows; the five jaws fill its cells in reading order. */
const SHEET = {
  columns: 2,
  rows: 3,
  cells: ['default', 'slight', 'a', 'ee', 'oh'],
};
/** The character's right arm's wave turns at the shoulder, elbow and wrist, degrees: positive opens it out. */
const WAVE = {
  waveAngle: -9,
  forearmWaveAngle: -15,
  handWaveAngle: -8,
};
/** The empty column between the two brows, canvas units. */
const BROW_SPLIT = 516;

const { load, placed, toCanvas } = generatedLayers(SOURCES, CANVAS);

/** The five jaws at the sheet's one scale: the closed jaw as wide as the master's, its top on the master's. */
function jawPieces(jaw) {
  let [x0, top, x1] = opaqueBox(jaw.image);
  let sheet = dropSpecks(load('layers/jaws.png'));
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

/** `image` where `mask` is opaque. */
const clipped = (image, mask) => ({
  ...image,
  data: image.data.map((value, i) => (i % 4 === 3 ? Math.round((value * mask.data[i]) / 255) : value)),
});

const torso = placed('torso');
const armR = placed('arm-screen-left');
const armL = placed('arm-screen-right');
const head = placed('head');
// The jaw was sewn whole, below the chin the collar hides, which misleads registration: its top curve matches the
// head's mouth line 40 px higher.
const jaws = jawPieces(placed('mouth', {
  scale: 1,
  x: 0,
  y: -40,
}));
const moustache = placed('moustache');
// The nose stands in front of the moustache.
const nose = placed('nose');
const whites = placed('eye-whites');
const pupils = placed('eye-pupils');
// The closed lids came drawn on the whole puppet in place: the eye whites cut them out.
const lids = placed('eyes-closed', {
  scale: 1,
  x: 0,
  y: 0,
});
const brows = placed('brows');
const headWith = (jaw) => onCanvas([jaws[jaw], moustache.image, nose.image].reduce(composite, head.image));

const { rig, skin } = bipedRig({
  id: 'hand-puppet-01',
  name: 'Stage Hand Puppet',
  canvas: CANVAS,
  anchors: {
    head: {
      center: [512, 470],
      half: 250,
      muzzle: [512, 560, 140],
      pivot: [512, 760],
    },
    // The felt jaws are sewn shapes: no corner warp bends them.
    mouthCorner: null,
    eyes: {
      top: 398,
      shut: 480,
    },
    'brow.r': {
      rect: [320, 331, 176, 82],
      inner: 'right',
    },
    'brow.l': {
      rect: [540, 331, 164, 82],
      inner: 'left',
    },
    torso: {
      center: 512,
      half: 295,
      chest: 880,
      waist: 1200,
      feet: 1500,
    },
    // The mitten arms stand raised out of the armholes, behind the waistcoat. They point up, so the rig's turns that
    // open a hanging arm would tip them in toward the head: their waves turn the other way, and a raised arm turns
    // in to stand upright.
    'arm.r': {
      shoulder: [290, 1010],
      elbow: [235, 890],
      wrist: [180, 800],
      hand: [140, 745],
      behind: true,
      raiseAngle: 20,
      ...WAVE,
    },
    'arm.l': {
      shoulder: [735, 1010],
      elbow: [790, 890],
      wrist: [845, 800],
      hand: [885, 745],
      behind: true,
      ...Object.fromEntries(Object.entries(WAVE).map(([key, angle]) => [key, -angle])),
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
    'eye.lids': onCanvas(clipped(lids.image, whites.image)),
    'brow.r': onCanvas(columns(brows.image, 0, BROW_SPLIT)),
    'brow.l': onCanvas(columns(brows.image, BROW_SPLIT, CANVAS.width)),
  },
});
// Responsive head framing: the face from under the cap to the chin, and the eye line inside it.
rig.head = [280, 300, 464, 520];
rig.eyeLine = 448;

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
