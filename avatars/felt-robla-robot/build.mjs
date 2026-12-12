// Felt Robla Robot (felt-robla-robot) - a cut-and-stitched felt robot on the standard upright rig. Every part is its own
// generated layer on the master's canvas (hidden parts drawn in), placed where `avatars/tools/register.mjs` finds it on
// the master:
//   torso     - body with the dial and a neck that runs up under the head; v2: the dial without its needle and with
//               the end of its scale the needle hid, mirrored from the other end (the scale is symmetric)
//   needle    - the dial's navy needle with its cream hub, cut from the torso: the gauge gesture swings it
//   arm.r/l   - whole arms (shoulder end, upper arm, orange band at the elbow, mitten hand), behind the torso where the
//               master shows them behind it
//   head      - the head with antenna, ear discs and the screen panel, without eyes and mouth
//   mouths    - five felt mouths from one sprite sheet laid over the mouthless screen, and the flat and frowning closed
//               mouths of the hint and wrong moods from a second sheet
//   eyes      - whites, pupils and closed lids; no brows: the master has none, and the rig follows the master. A blink
//               closes the eyes to the middle of the circles, through the pupils' centres; the closed lids' v2 has its
//               stitched line moved up to that middle
// Sources are read from tmp/avatar-felt-robot (or FELT_SOURCES): master.png and layers/*.png. avatar.json and the
// atlases go to tmp/avatar-felt-robot/out (or FELT_OUT). FFMPEG names an ffmpeg with libwebp when it is not on the path.
//   node avatars/felt-robla-robot/build.mjs
import { join } from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

import { packAvatar } from '../../src/avatar/pack.js';
import { writeAvatar } from '../tools/atlas.mjs';
import { bipedRig } from '../tools/biped.mjs';
import { composite, dropSpecks, generatedLayers, onCanvas, opaqueBox } from '../tools/layers.mjs';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const SOURCES = process.env.FELT_SOURCES ?? join(ROOT, 'tmp/avatar-felt-robot');
const OUT = process.env.FELT_OUT ?? join(ROOT, 'tmp/avatar-felt-robot/out');
const CANVAS = {
  width: 1024,
  height: 1536,
};
/** The master's closed smile: its centre column, its top row and its width. */
const MOUTH = {
  centre: 504.5,
  top: 721,
  width: 197,
};
const SHEET_CELLS = ['default', 'slight', 'a', 'ee', 'oh'];
/** The mood mouth sheet repeats the closed smile first, as its scale reference. */
const MOOD_CELLS = ['closed', 'flat', 'frown'];
const IDENTITY = {
  scale: 1,
  x: 0,
  y: 0,
};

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

const { master, load, placed, toCanvas } = generatedLayers(SOURCES, CANVAS);

/** The a mouth comes out too tall for the screen and the oh too small: each piece is scaled about its top centre. */
const MOUTH_SCALE = {
  a: 0.74,
  oh: 1.05,
};

/**
 * The pieces of a mouth sheet on the canvas, by cell name; the first cell is the closed smile, which sets the scale.
 * @param {string} file
 * @param {string[]} cells
 */
function mouthPieces(file, cells) {
  let sheet = dropSpecks(load(file));
  let cell = sheet.width / cells.length;
  let rect = (k) => [Math.round(k * cell), 0, Math.round((k + 1) * cell) - Math.round(k * cell), sheet.height];
  let [x0, , x1] = opaqueBox(sheet, rect(0));
  let base = MOUTH.width / (x1 - x0);
  return Object.fromEntries(cells.map((name, k) => {
    let [px0, py0, px1] = opaqueBox(sheet, rect(k));
    let scale = base * (MOUTH_SCALE[name] ?? 1);
    return [name, toCanvas(sheet, {
      scale,
      x: MOUTH.centre - ((px1 - px0) * scale) / 2 - px0 * scale,
      y: MOUTH.top - py0 * scale,
    }, rect(k))];
  }));
}

const torso = placed('torso/v2', IDENTITY);
const needle = placed('dial-needle', IDENTITY);
const armR = placed('arm-screen-left', IDENTITY);
const armL = placed('arm-screen-right', IDENTITY);
// v2: v1 without its one faint speck (alpha 12 at 547,388).
const head = placed('head/v2', IDENTITY);
const whites = placed('eye-whites', IDENTITY);
const whitesBox = opaqueBox(whites.image);
const pupils = placed('eye-pupils', IDENTITY);
const pupilsBox = opaqueBox(pupils.image);
const lids = placed('eyes-closed/v2', IDENTITY);
const mouths = {
  ...mouthPieces('layers/mouths/v2.png', SHEET_CELLS),
  // The closed mouths of the doubtful and the worried moods: the base emotions on a face without brows.
  // v2: v1 without its two faint single-pixel specks (alpha 22 and 23 at row 485), over the baseline of 20/255.
  ...mouthPieces('layers/mouths-mood/v2.png', MOOD_CELLS),
};
const headWith = (mouth) => onCanvas(composite(head.image, mouths[mouth]));

const { rig, skin } = bipedRig({
  id: 'felt-robla-robot',
  name: 'Felt Robla Robot',
  canvas: CANVAS,
  anchors: {
    head: {
      // Centred above the face's middle so the brows' pitch motion separates from the pupils' (four depths for head.pitch).
      center: [505, 600],
      half: 300,
      muzzle: [505, 760, 110],
      pivot: [497, 930],
      // The antenna's stem meets the head's top here; the ball's top stands above the head turn's reach.
      crown: [510, 388],
    },
    // The felt mouths are drawn shapes: no corner warp bends them.
    mouthCorner: null,
    eyes: {
      top: whitesBox[1],
      // The lids close to the middle of the eye circles, through the pupils' centres.
      shut: Math.round((pupilsBox[1] + pupilsBox[3]) / 2),
    },
    // The needle turns about the middle of its hub, from the end of the scale it points at to the other end.
    dial: {
      pivot: [491.5, 1213],
      sweep: -102,
    },
    torso: {
      center: 497,
      half: 240,
      chest: 1050,
      waist: 1350,
      feet: 1535,
    },
    // The arms hang beside the body from the shoulder corners; the band is the elbow. A raised arm swings out and folds
    // up at the band, so the mitten waves beside the head.
    'arm.r': {
      shoulder: [272, 1010],
      elbow: [186, 1206],
      wrist: [165, 1345],
      hand: [160, 1440],
      raiseAngle: 33,
      forearmRaiseAngle: 128,
      handRaiseAngle: 10,
    },
    'arm.l': {
      shoulder: [738, 1015],
      elbow: [810, 1207],
      wrist: [840, 1345],
      hand: [840, 1440],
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
    'head.flat': headWith('flat'),
    'head.frown': headWith('frown'),
    'eye.whites': onCanvas(whites.image),
    'eye.irises': onCanvas(pupils.image),
    'eye.lids': onCanvas(lids.image),
    'dial.needle': onCanvas(needle.image),
  },
  master,
});
rig.head = [108, 387, 792, 510];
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
