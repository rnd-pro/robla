// Paper Robla Robot (paper-robla-robot) - a torn-paper robot on the standard upright rig. Every part is its own
// generated layer on the master's canvas, with real alpha and its hidden areas drawn in, placed where
// `avatars/tools/register.mjs` finds it on the master:
//   torso     - the body with its dial, and a neck that runs up under the head; v2: the dial without its needle
//   needle    - the dial's orange needle with its hub, cut from the torso: the gauge gesture swings it
//   arm.r/l   - whole arms in front of the body: shoulder disc, upper arm, elbow disc, forearm and claw; each joint
//               turns about the middle of its disc, so the round disc hides the turn
//   head      - the oval head with the antenna, the ear ports, the visor rim and the visor, without eyes or mouth
//   mouths    - five paper mouth pieces from one sprite sheet laid over the mouthless visor, so the face is the same
//               pixels in every mouth frame
//   eyes      - eye whites, full round pupils, closed lids, and the two brows; the lids and
//               brows are new pieces with nothing on the master to register on
// Sources are read from tmp/avatar-paper-robla-robot (or ROBOT_SOURCES): master.png and layers/*.png. avatar.json and
// the atlases go to tmp/avatar-paper-robla-robot/out (or ROBOT_OUT).
//   node avatars/paper-robla-robot/build.mjs
import { join } from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

import { packAvatar } from '../../src/avatar/pack.js';
import { writeAvatar } from '../tools/atlas.mjs';
import { bipedRig } from '../tools/biped.mjs';
import { columns, composite, dropSpecks, generatedLayers, onCanvas, opaqueBox, piecePlacer } from '../tools/layers.mjs';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const SOURCES = process.env.ROBOT_SOURCES ?? join(ROOT, 'tmp/avatar-paper-robla-robot');
const OUT = process.env.ROBOT_OUT ?? join(ROOT, 'tmp/avatar-paper-robla-robot/out');
const CANVAS = {
  width: 1024,
  height: 1536,
};
const MIDDLE = CANVAS.width / 2;
/** The master's closed mouth: its centre column, its top row and its width. */
const MOUTH = {
  centre: 510.5,
  top: 835,
  width: 147,
};
/** The sprite sheet holds the five mouths in five equal cells, in this order. */
const SHEET_CELLS = ['default', 'slight', 'a', 'ee', 'oh'];
/** The brows come out touching the eye whites: lifted, they have room to lower for a frown. */
const BROW_LIFT = 15;

/**
 * The custom gesture of the gauge: the needle swings across the scale, settles at its far end and comes back. Times are
 * shares of the gesture's length.
 */
const NEEDLE_SWING = {
  durationMs: 2400,
  tracks: {
    'dial.needle': [
      [0, 0],
      [0.4, 1],
      [0.5, 0.92],
      [0.6, 1],
      [1, 0],
    ],
  },
};

const { load, placed, toCanvas } = generatedLayers(SOURCES, CANVAS);

/** The five mouth pieces at the sheet's one scale (the closed mouth as wide as the master's). */
function mouthPieces() {
  let sheet = dropSpecks(load('layers/mouths.png'));
  let cell = sheet.width / SHEET_CELLS.length;
  let rect = (k) => [Math.round(k * cell), 0, Math.round((k + 1) * cell) - Math.round(k * cell), sheet.height];
  let place = piecePlacer({ image: sheet, rect: rect(0) }, MOUTH, toCanvas);
  return Object.fromEntries(SHEET_CELLS.map((name, k) => [name, place(sheet, rect(k))]));
}

/**
 * Each half of a canvas image moved sideways by its own shift.
 * @param {object} image
 * @param {number} left
 * @param {number} right
 */
function shiftHalves(image, left, right) {
  let half = (from, shift) => toCanvas(columns(image, from, from + MIDDLE), {
    scale: 1,
    x: shift,
    y: 0,
  });
  return composite(half(0, left), half(MIDDLE, right));
}

/**
 * The placement that lays the opaque box of `layer` (a layer as generated) over the box `target` [x0, y0, x1, y1].
 * @param {object} layer
 * @param {number[]} target
 */
function boxOnto(layer, target) {
  let [x0, y0, x1] = opaqueBox(layer);
  let scale = (target[2] - target[0]) / (x1 - x0);
  return {
    scale,
    x: target[0] - x0 * scale,
    y: target[1] - y0 * scale,
  };
}

const torso = placed('torso/v2');
const needle = placed('dial-needle', torso.placement);
const armR = placed('arm-screen-left');
const armL = placed('arm-screen-right');
const head = placed('head');
const whites = placed('eye-whites');
const whitesBox = opaqueBox(whites.image);
// The pupils come out looking inwards: each is moved to the middle of its eye white, so the robot looks ahead at rest.
const pupils = placed('eye-pupils');
const centreShift = (from) => {
  let [wx0, , wx1] = opaqueBox(whites.image, [from, 0, MIDDLE, CANVAS.height]);
  let [px0, , px1] = opaqueBox(pupils.image, [from, 0, MIDDLE, CANVAS.height]);
  return Math.round((wx0 + wx1) / 2 - (px0 + px1) / 2);
};
const centredPupils = shiftHalves(pupils.image, centreShift(0), centreShift(MIDDLE));
const lids = placed('eyes-closed', boxOnto(load('layers/eyes-closed.png'), whitesBox));
const brows = placed('brows', {
  scale: 1,
  x: 0,
  y: -BROW_LIFT,
});
const mouths = mouthPieces();
const headWith = (mouth) => onCanvas(composite(head.image, mouths[mouth]));

const { rig, skin } = bipedRig({
  id: 'paper-robla-robot',
  name: 'Paper Robla Robot',
  canvas: CANVAS,
  anchors: {
    head: {
      center: [511, 718],
      half: 300,
      muzzle: [511, 860, 110],
      pivot: [511, 1030],
      // The antenna's stem meets the head's top here; the ring stands above the head turn's reach.
      crown: [510, 418],
    },
    // The paper mouths are drawn shapes: no corner warp bends them.
    mouthCorner: null,
    eyes: {
      top: 624,
      shut: 744,
    },
    'brow.r': {
      rect: [326, 565, 157, 64],
      inner: 'right',
    },
    'brow.l': {
      rect: [540, 565, 157, 64],
      inner: 'left',
    },
    // The needle turns about the middle of its hub, from where it points across the half dial to the mirrored angle.
    dial: {
      pivot: [509.5, 1244],
      sweep: -79,
    },
    torso: {
      center: 511,
      half: 185,
      chest: 1180,
      waist: 1400,
      feet: 1535,
    },
    // The arms lie over the body: each joint is the middle of its disc. A raised arm swings out past the head's side
    // and folds up at the elbow, so the claw waves beside the head.
    'arm.r': {
      shoulder: [313, 1150],
      elbow: [257, 1272],
      wrist: [245, 1375],
      hand: [245, 1440],
      raiseAngle: 70,
      forearmRaiseAngle: 100,
      handRaiseAngle: 10,
    },
    'arm.l': {
      shoulder: [708, 1145],
      elbow: [768, 1272],
      wrist: [777, 1375],
      hand: [781, 1440],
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
    'eye.irises': onCanvas(centredPupils),
    'eye.lids': onCanvas(lids.image),
    'dial.needle': onCanvas(needle.image),
    'brow.r': onCanvas(columns(brows.image, 0, MIDDLE)),
    'brow.l': onCanvas(columns(brows.image, MIDDLE, CANVAS.width)),
  },
});
// Responsive head framing: the oval head from its top to its chin, the ear ports included; the antenna ring stands
// above it. The eye line runs through the middle of the eye whites.
rig.head = [80, 420, 864, 610];
rig.eyeLine = Math.round((whitesBox[1] + whitesBox[3]) / 2);
rig.gestures = {
  custom: {
    'needle-swing': NEEDLE_SWING,
  },
};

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
