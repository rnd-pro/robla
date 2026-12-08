// School Teacher (school-teacher) - a photoreal single-master bust, built like the Cyberpunk Bust
// (avatars/cyberpunk-woman/build-bust.mjs): one generated bust on a white studio background is the only art source,
// and same-image edits supply closed eyes and the four extra mouth shapes. See cut.mjs for how they are cut.
//   head      - the bust above the beard line; ears and hair travel with it
//   torso     - the bust below the beard line; between the neck outlines it runs 60 px up under the head with the
//               skin of a clean-shaven edit, so a turned or lifted head uncovers neck
//   eye.lids  - the whole head with the closed-eye edit composited into the eye band: a blink swaps in this head
//   mouths    - the head with each mouth edit composited into the mouth band
// Sources are read from tmp/avatar-teacher/sources-raw (or TEACHER_SOURCES): master.png, closed.png,
// mouth-slight.png, mouth-a.png, mouth-ee.png, mouth-oh.png, shaved.png. avatar.json and the atlases go to
// tmp/avatar-teacher/out (or TEACHER_OUT).
//   node avatars/school-teacher/build.mjs
import process from 'node:process';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { packAvatar } from '../../src/avatar/pack.js';
import { writeAvatar } from '../tools/atlas.mjs';
import { bipedRig } from '../tools/biped.mjs';
import { alignTo, compositeEdit, findJaw, headAboveJaw, readSource, removeWhiteBackground, torsoBelowJaw } from './cut.mjs';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const SOURCES = process.env.TEACHER_SOURCES ?? join(ROOT, 'tmp/avatar-teacher/sources-raw');
const OUT = process.env.TEACHER_OUT ?? join(ROOT, 'tmp/avatar-teacher/out');
const CANVAS = {
  width: 1024,
  height: 1536,
};
/** Measured on the master: the band each edit may change, as an ellipse [cx, cy, rx, ry]. */
const EYE_BAND = [512, 562, 190, 36];
const MOUTH_BAND = [514, 805, 150, 88];
/** The neck between its outlines, where the torso runs on hidden under the head. */
const NECK_COLUMNS = [318, 712];
/** Above the collar the torso is only the neck: thin face-edge slivers there are dropped. */
const COLLAR_TOP = 980;
const JAW = {
  chinX: 512,
  neck: [300, 732],
  from: 1060,
  to: 650,
  earLine: 762,
};

const master = removeWhiteBackground(readSource(SOURCES, 'master'));
const jaw = findJaw(master, JAW);
const aligned = (name) => {
  let { image, placement } = alignTo(master, removeWhiteBackground(readSource(SOURCES, name)));
  process.stdout.write(`${name}: placed at scale ${placement.scale.toFixed(4)}, offset ${placement.x.toFixed(1)},${placement.y.toFixed(1)}, match ${placement.match.toFixed(3)}\n`);
  return image;
};
const edited = (name, near) => headAboveJaw(compositeEdit(master, aligned(name), { near }), jaw);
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
  collarTop: COLLAR_TOP,
});

const { rig, skin } = bipedRig({
  id: 'school-teacher',
  name: 'School Teacher',
  canvas: CANVAS,
  anchors: {
    head: {
      center: [512, 562],
      half: 290,
      muzzle: [514, 805, 160],
      pivot: [512, 990],
    },
    jawLift: 6,
    mouthCorner: [432, 792],
    eyes: {
      top: 548,
      shut: 568,
    },
    'brow.r': {
      rect: [300, 488, 165, 48],
      inner: 'right',
    },
    'brow.l': {
      rect: [560, 488, 165, 48],
      inner: 'left',
    },
    torso: {
      center: 512,
      half: 300,
      chest: 1180,
      waist: 1480,
      feet: 1536,
    },
    // The arms are out of frame; their bones still exist, so the anchors sit beyond the canvas edges.
    'arm.r': {
      shoulder: [40, 1200],
      elbow: [-40, 1330],
      wrist: [-120, 1480],
      hand: [-150, 1560],
      raiseAngle: 30,
      forearmRaiseAngle: -12,
      handRaiseAngle: 8,
    },
    'arm.l': {
      shoulder: [984, 1200],
      elbow: [1064, 1330],
      wrist: [1144, 1480],
      hand: [1174, 1560],
      raiseAngle: 30,
      forearmRaiseAngle: -12,
      handRaiseAngle: 8,
    },
  },
  parts: {
    torso: onCanvas(torso),
    head: {
      default: onCanvas(head),
      slight: onCanvas(edited('mouth-slight', MOUTH_BAND)),
      a: onCanvas(edited('mouth-a', MOUTH_BAND)),
    },
    'head.ee': onCanvas(edited('mouth-ee', MOUTH_BAND)),
    'head.oh': onCanvas(edited('mouth-oh', MOUTH_BAND)),
    // Roles the standard rig requires but a single-master bust does not separate: eyes and brows live inside the
    // head image, a blink swaps in the closed-eye head, and the arms are out of frame.
    'eye.whites': blank(),
    'eye.irises': blank(),
    'eye.lids': onCanvas(edited('closed', EYE_BAND)),
    'brow.r': blank(),
    'brow.l': blank(),
    'arm.r': blank(),
    'arm.l': blank(),
  },
});

// The engine keeps the bones of the dropped roles, but no empty layer is packed.
const DROPPED = ['art.eye.whites', 'art.eye.irises', 'art.brow.r', 'art.brow.l', 'art.arm.r', 'art.arm.l'];
rig.layers = rig.layers.filter((layer) => !DROPPED.includes(layer.id));
for (let id of DROPPED) delete skin[id];
rig.layers.forEach((layer, index) => {
  layer.order = index;
});
// The closed-eye head is a whole head: it follows the head turn, not the eye depth.
rig.layers.find((layer) => layer.id === 'art.eye.lids').parent = 'turn.head';
// Responsive head framing: the head silhouette with motion allowance, and the pupil line inside it.
rig.head = [200, 120, 624, 900];
rig.eyeLine = 562;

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
