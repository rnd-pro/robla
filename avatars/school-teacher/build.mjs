// School Teacher (school-teacher) - a photoreal single-master bust (skills/robla/photoreal-human.md): one generated
// bust on a white studio background is the only art source, and same-image edits supply closed eyes and the four extra
// mouth shapes, cut with avatars/tools/bust.mjs. The whole bust lies inside the canvas, cut only by the bottom edge.
//   head      - the bust above the beard line; ears and hair travel with it
//   torso     - the bust below the beard line; between the neck outlines it runs 60 px up under the head with the
//               skin of a clean-shaven edit, so a turned or lifted head uncovers neck
//   eye.lids  - the whole head with the closed-eye edit composited into the eye band: a blink swaps in this head
//   mouths    - the head with each mouth edit composited over the lips and the opening only
// Sources are read from tmp/avatar-teacher/v2/sources-raw (or TEACHER_SOURCES): master.png, closed.png,
// mouth-slight.png, mouth-a.png, mouth-ee.png, mouth-oh.png, shaved.png. avatar.json and the atlases go to
// tmp/avatar-teacher/v2/out (or TEACHER_OUT).
//   node avatars/school-teacher/build.mjs
import process from 'node:process';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { packAvatar } from '../../src/avatar/pack.js';
import { writeAvatar } from '../tools/atlas.mjs';
import { bipedRig } from '../tools/biped.mjs';
import { alignTo, compositeEdit, compositeMouth, findJaw, headAboveJaw, readSource, removeWhiteBackground, torsoBelowJaw } from '../tools/bust.mjs';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const SOURCES = process.env.TEACHER_SOURCES ?? join(ROOT, 'tmp/avatar-teacher/v2/sources-raw');
const OUT = process.env.TEACHER_OUT ?? join(ROOT, 'tmp/avatar-teacher/v2/out');
const CANVAS = {
  width: 1024,
  height: 1536,
};
/** Measured on the master: the band each edit may change, as an ellipse [cx, cy, rx, ry]. */
const EYE_BAND = [516, 594, 132, 25];
const MOUTH_BAND = [520, 750, 90, 50];
/** The middle of the lips, where the mouth region of each frame starts. */
const MOUTH_CENTRE = [520, 748];
/** The neck between its outlines, where the torso runs on hidden under the head, from `NECK_TOP` down. */
const NECK_COLUMNS = [380, 660];
const NECK_TOP = 790;
/** Above the collar the torso is only the neck: thin face-edge slivers there are dropped. */
const COLLAR_TOP = 860;
/** The lowest jaw line beside the neck, just above the shirt collar's tips. */
const SIDE_JAW = 832;
/** The base of the nose: the mouth's warps leave everything above it still. */
const NOSE_BASE = 712;
const JAW = {
  chinX: 520,
  neck: [366, 676],
  from: 930,
  to: 690,
  earLine: 722,
};

const master = removeWhiteBackground(readSource(SOURCES, 'master'));
const jaw = findJaw(master, JAW);
// Beside the neck there is no torso above the collar, only the face edge, the ears and background: those columns
// belong to the head down to the collar, so a light beard edge the jaw scan misses still turns with the head.
for (let x = 0; x < jaw.length; x += 1) {
  if (x < NECK_COLUMNS[0] || x > NECK_COLUMNS[1]) jaw[x] = Math.max(jaw[x], SIDE_JAW);
}
const aligned = (name) => {
  let { image, placement } = alignTo(master, removeWhiteBackground(readSource(SOURCES, name)));
  process.stdout.write(`${name}: placed at scale ${placement.scale.toFixed(4)}, offset ${placement.x.toFixed(1)},${placement.y.toFixed(1)}, match ${placement.match.toFixed(3)}\n`);
  return image;
};
const closedEyes = headAboveJaw(compositeEdit(master, aligned('closed'), {
  near: EYE_BAND,
  grow: 4,
  feather: 10,
}), jaw);
const mouth = (name) => headAboveJaw(compositeMouth(master, aligned(name), {
  near: MOUTH_BAND,
  centre: MOUTH_CENTRE,
}), jaw);
const onCanvas = (image) => ({
  ...image,
  placement: {
    origin: [0, 0],
    scale: 1,
  },
});
const blank = () => ({
  ...CANVAS,
  data: new Uint8Array(CANVAS.width * CANVAS.height * 4),
});

const head = headAboveJaw(master, jaw);
const torso = torsoBelowJaw(master, jaw, {
  under: aligned('shaved'),
  neckColumns: NECK_COLUMNS,
  neckTop: NECK_TOP,
  collarTop: COLLAR_TOP,
});

const { rig, skin } = bipedRig({
  id: 'school-teacher',
  name: 'School Teacher',
  canvas: CANVAS,
  mouthMechanics: 'anatomical',
  anchors: {
    head: {
      center: [516, 594],
      half: 200,
      muzzle: [520, 750, 110],
      pivot: [516, 895],
    },
    jawLift: 5,
    mouthCorner: [464, 746],
    eyes: {
      top: 584,
      shut: 598,
    },
    'brow.r': {
      rect: [375, 545, 120, 36],
      inner: 'right',
    },
    'brow.l': {
      rect: [545, 545, 120, 36],
      inner: 'left',
    },
    torso: {
      center: 516,
      half: 420,
      chest: 1150,
      waist: 1480,
      feet: 1536,
    },
    // The arms hang out of frame below the bottom edge; their bones still exist, so the anchors sit beyond it.
    'arm.r': {
      shoulder: [110, 1100],
      elbow: [40, 1400],
      wrist: [0, 1600],
      hand: [-10, 1680],
      raiseAngle: 30,
      forearmRaiseAngle: -12,
      handRaiseAngle: 8,
    },
    'arm.l': {
      shoulder: [922, 1100],
      elbow: [992, 1400],
      wrist: [1032, 1600],
      hand: [1042, 1680],
      raiseAngle: 30,
      forearmRaiseAngle: -12,
      handRaiseAngle: 8,
    },
  },
  parts: {
    torso: onCanvas(torso),
    head: {
      default: onCanvas(head),
      slight: onCanvas(mouth('mouth-slight')),
      a: onCanvas(mouth('mouth-a')),
    },
    'head.ee': onCanvas(mouth('mouth-ee')),
    'head.oh': onCanvas(mouth('mouth-oh')),
    // Roles the standard rig requires but a single-master bust does not separate: eyes and brows live inside the
    // head image, a blink swaps in the closed-eye head, and the arms are out of frame.
    'eye.whites': blank(),
    'eye.irises': blank(),
    'eye.lids': onCanvas(closedEyes),
    'brow.r': blank(),
    'brow.l': blank(),
    'arm.r': blank(),
    'arm.l': blank(),
  },
});

// The engine keeps the bones of the dropped roles, but no empty layer is packed (the eye opening is the whites' shape).
const DROPPED = ['art.eye.opening', 'art.eye.whites', 'art.eye.irises', 'art.brow.r', 'art.brow.l', 'art.arm.r', 'art.arm.l'];
rig.layers = rig.layers.filter((layer) => !DROPPED.includes(layer.id));
for (let id of DROPPED) delete skin[id];
rig.layers.forEach((layer, index) => {
  layer.order = index;
});
// The closed-eye head is a whole head: it follows the head turn, not the eye depth.
rig.layers.find((layer) => layer.id === 'art.eye.lids').parent = 'turn.head';
// Anatomical mouth: nothing above the nose base moves with the mouth. The mood's corner warp pulls one corner only,
// so the wide and round vowels, whose frames draw their own lip shapes, follow the jaw but not that warp: under it
// their lips were dragged off-centre.
const stillAboveNose = (node) => {
  let { rect, grid } = node;
  node.keyforms = node.keyforms.map((points) => points.map((value, index) => {
    let row = Math.floor(index / 2 / (grid.cols + 1));
    return rect[1] + (rect[3] * row) / grid.rows <= NOSE_BASE ? 0 : value;
  }));
};
const jawNode = rig.nodes.find((node) => node.id === 'mouth.jaw');
rig.nodes.splice(rig.nodes.indexOf(jawNode) + 1, 0, {
  ...jawNode,
  id: 'mouth.jaw.vowels',
  parent: 'turn.head',
});
rig.nodes.filter((node) => node.id.startsWith('mouth.')).forEach(stillAboveNose);
for (let id of ['art.head.ee', 'art.head.oh']) rig.layers.find((layer) => layer.id === id).parent = 'mouth.jaw.vowels';
// Responsive head framing: the head silhouette with motion allowance, and the pupil line inside it.
rig.head = [282, 270, 460, 640];
rig.eyeLine = 594;

// The head frames swap with the mouth and the blink, so they must sample alike: on one shelf, each starts at a
// multiple of 8 texels (padding 9 with a 1014 wide torso and 407 wide head frames), which stays a whole texel at the
// mip levels and in the smaller atlases. At odd offsets a swapped frame moved the hair and eye edges by half a texel.
const HEAD_FRAME_ALIGN = 8;
const packed = packAvatar({
  rig,
  skin,
  atlasWidth: 4096,
  padding: 9,
});
const headFrames = packed.avatar.layers
  .filter(({ id }) => id.startsWith('art.head') || id === 'art.eye.lids')
  .flatMap((layer) => Object.entries(layer.frames).map(([frame, [x, y]]) => ({
    name: `${layer.id} ${frame}`,
    x,
    y,
  })));
for (let { name, x, y } of headFrames) {
  if (x % HEAD_FRAME_ALIGN || y !== headFrames[0].y) throw new Error(`${name} is not aligned: ${x},${y}`);
}
writeAvatar(OUT, packed, {
  density: 1,
  widths: [1536, 1024],
});
process.stdout.write(`${packed.avatar.id}: ${packed.avatar.layers.length} layers, atlas ${packed.atlas.width}x${packed.atlas.height}\n`);
