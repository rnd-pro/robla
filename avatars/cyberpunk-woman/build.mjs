// Cyberpunk Woman (cyberpunk-woman) - a photoreal single-master bust (skills/robla/photoreal-human.md): one generated
// bust on a white studio background is the only art source, and same-image edits of it supply the closed eyes, the
// four extra mouths and the faces of the happy, hint and wrong moods; an edit of each mood face closes its eyes. avatars/tools/bust.mjs cuts them,
// avatars/tools/bust-rig.mjs rigs them. Her own: the side hair hangs past the jaw and bends from the head to the body,
// and the pink neon of her implant, eyepiece and shoulder chevrons flares in a custom gesture.
// Sources are read from tmp/avatar-cyberpunk (or CYBER_SOURCES), the character folder of the production editor:
// candidates/<master>.png (the picked master, raw) and layers/<slot>/<variant>.png (the edits, raw). avatar.json, the
// atlases and the cut master (master.png, the editor's master) go to tmp/avatar-cyberpunk/out (or CYBER_OUT).
//   node avatars/cyberpunk-woman/build.mjs
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

import { packAvatar } from '../../src/avatar/pack.js';
import { encodePng } from '../../src/avatar/png.js';
import { writeAvatar } from '../tools/atlas.mjs';
import { alignTo, browMask, compositeEdit, editLayer, findJaw, headAboveJaw, readSource, removeWhiteBackground, torsoBelowJaw } from '../tools/bust.mjs';
import { bustRig } from '../tools/bust-rig.mjs';
import { featherMask, insidePolygon, keep } from '../tools/cut.mjs';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const SOURCES = process.env.CYBER_SOURCES ?? join(ROOT, 'tmp/avatar-cyberpunk');
const OUT = process.env.CYBER_OUT ?? join(ROOT, 'tmp/avatar-cyberpunk/out');
const CANVAS = {
  width: 1024,
  height: 1536,
};
const MASTER = 'candidates/master-4';
/** The variant used in each edit slot. */
const EDITS = {
  closed: 'v1',
  'mouth-slight': 'v1',
  'mouth-a': 'v1',
  'mouth-ee': 'v1',
  'mouth-oh': 'v1',
  'mood-happy': 'v1',
  'mood-hint': 'v1',
  'mood-wrong': 'v1',
  'closed-happy': 'v1',
  'closed-hint': 'v1',
  'closed-wrong': 'v1',
};

/** The background enclosed by her curls and beside her neck, and the hair it shows through, kept clear of her face. */
const MATTE = {
  pockets: {
    minArea: 24,
    protect: [[510, 520, 150, 170]],
  },
  seeThrough: [[235, 560, 95, 260], [790, 560, 95, 260], [510, 240, 330, 100]],
};
/** Measured on the master: the band each edit may change, as an ellipse [cx, cy, rx, ry]. */
const EYE_BAND = [506, 460, 130, 30];
/** The upper face of a mood ends above the lips, so it never shows a mood's mouth over a speaking one. */
const FACE_BAND = [508, 460, 178, 88];
/**
 * Brows are found from their dark pixels above the eyes; a closed-eye layer keeps out of every brow. Over the eyepiece
 * they end at its rim, so the hair seen through the glass never leads down into the lashes.
 */
const BROWS = {
  near: [506, 430, 150, 50],
  seedRows: [400, 425],
  below: (x) => (x < 530 ? 446 : 436 - (x - 530) * 0.1),
};
const MOUTH_BAND = [512, 628, 112, 70];
/** The jaw between the neck's outlines is the shadow under the chin; beside it the head reaches down to the collar. */
const JAW = {
  chinX: 512,
  neck: [448, 604],
  from: 740,
  to: 620,
  earLine: 640,
  dark: 104,
};
/** The head's lower edge outside the neck, [x, y] corners: her hair hangs to the shoulders, behind the collar flaps. */
const SIDES = [[0, 788], [281, 788], [282, 694], [385, 646], [447, 660], [605, 652], [616, 652], [617, 800], [640, 800], [690, 690], [745, 700], [746, 796], [1024, 796]];
/** The head's hair tips below the jaw line; a jaw dropped for "a" and "oh" stays inside them. */
const FRINGE = 14;
const NECK = {
  neckColumns: [452, 600],
  neckTop: 640,
  collarTop: 800,
  // The collar flaps and hair under the head's hair on both sides of the face, uncovered when the head turns.
  sideRunOn: [[150, 284, 110], [285, 384, 60], [385, 451, 40], [601, 616, 40], [617, 700, 160], [701, 880, 120]],
};
/**
 * Where her neon glows: the implant, the eyepiece's rim and the shoulder chevrons; hair streaks of the same pink stay
 * out. Each glow goes with the image it lies on: above the head's lower edge with the head, below it with the body.
 */
const GLOW = [
  [[330, 300], [475, 300], [475, 800], [330, 800]],
  [[520, 408], [700, 408], [700, 522], [520, 522]],
  [[150, 770], [310, 770], [310, 880], [150, 880]],
  [[715, 770], [880, 770], [880, 880], [715, 880]],
];
const isNeon = ([r, g, b, a]) => a > 0 && r > 200 && b > 110 && g < 140 && r - g > 110;
/** The neon flares twice and settles. */
const NEON_FLARE = {
  durationMs: 1800,
  tracks: {
    glow: [
      [0, 0],
      [0.2, 1],
      [0.4, 0.35],
      [0.6, 1],
      [1, 0],
    ],
  },
};
/** A slow, agreeing nod. */
const NOD = {
  durationMs: 1400,
  tracks: {
    'head.pitch': [
      [0, 0],
      [0.3, 0.55],
      [0.55, -0.1],
      [0.8, 0.35],
      [1, 0],
    ],
  },
};

const master = removeWhiteBackground(readSource(SOURCES, MASTER), MATTE);
const edit = (slot) => {
  let { image, placement } = alignTo(master, readSource(join(SOURCES, 'layers', slot), EDITS[slot]));
  process.stdout.write(`${slot}: placed at scale ${placement.scale.toFixed(4)}, offset ${placement.x.toFixed(1)},${placement.y.toFixed(1)}, match ${placement.match.toFixed(3)}\n`);
  return image;
};
const outline = (corners) => (x) => {
  let next = corners.findIndex(([cx]) => cx >= x);
  if (next <= 0) return corners[Math.max(0, next)][1];
  let [[x0, y0], [x1, y1]] = [corners[next - 1], corners[next]];
  return y0 + ((y1 - y0) * (x - x0)) / (x1 - x0);
};

const jaw = findJaw(master, JAW);
let side = outline(SIDES);
for (let x = 0; x < jaw.length; x += 1) {
  if (x < JAW.neck[0] || x > JAW.neck[1]) jaw[x] = Math.round(side(x));
}
const head = (image) => headAboveJaw(image, jaw, {
  fringe: FRINGE,
});
// The neck hidden under the chin: the skin just below the jaw shadow carried up, column by column.
const under = (() => {
  let data = new Uint8Array(master.data);
  for (let x = NECK.neckColumns[0]; x <= NECK.neckColumns[1]; x += 1) {
    let from = (jaw[x] + FRINGE + 14) * CANVAS.width + x;
    for (let y = jaw[x] - 70; y < jaw[x] + FRINGE + 14; y += 1) data.set(master.data.subarray(from * 4, from * 4 + 4), (y * CANVAS.width + x) * 4);
  }
  return { ...master, data };
})();
const mouth = (image, near = MOUTH_BAND) => head(compositeEdit(master, image, {
  near,
  threshold: 24,
  grow: 4,
  feather: 8,
}));
// A low threshold: under the tinted eyepiece glass the open lashes differ from the closed lid only faintly.
const lids = (open, closed) => editLayer(open, closed, {
  near: EYE_BAND,
  threshold: 14,
  grow: 6,
  feather: 10,
  keepOut: browMask([
    open,
    closed,
  ], BROWS),
});
const mood = (name) => {
  let image = edit(`mood-${name}`);
  return {
    face: editLayer(master, image, {
      near: FACE_BAND,
      threshold: 22,
      grow: 8,
      feather: 18,
    }),
    mouth: mouth(image),
    lids: lids(image, edit(`closed-${name}`)),
  };
};
const glow = (onHead) => {
  let shape = keep(master, (x, y, rgba) => isNeon(rgba)
    && y < jaw[x] + FRINGE === onHead
    && GLOW.some((points) => insidePolygon(points)(x, y)));
  let bloom = featherMask(shape, {
    offset: 3,
    feather: 9,
    channel: 3,
  });
  let data = new Uint8Array(master.data.length);
  for (let i = 0; i < data.length; i += 4) data.set([255, 70, 190, bloom.data[i]], i);
  return { ...master, data };
};

const { rig, skin } = bustRig({
  id: 'cyberpunk-woman',
  name: 'Cyberpunk Woman',
  canvas: CANVAS,
  anchors: {
    head: {
      center: [510, 458],
      half: 170,
      muzzle: [512, 610, 110],
      pivot: [512, 790],
    },
    jawLift: 0,
    eyes: {
      top: 446,
      shut: 462,
    },
    torso: {
      center: 512,
      half: 400,
      chest: 1000,
      waist: 1420,
      feet: 1536,
    },
  },
  torso: torsoBelowJaw(master, jaw, {
    under,
    fringe: FRINGE,
    ...NECK,
  }),
  head: {
    default: head(master),
    slight: mouth(edit('mouth-slight')),
    a: mouth(edit('mouth-a')),
    ee: mouth(edit('mouth-ee')),
    oh: mouth(edit('mouth-oh')),
  },
  lids: lids(master, edit('closed')),
  moods: {
    happy: mood('happy'),
    hint: mood('hint'),
    wrong: mood('wrong'),
  },
  hair: {
    near: [510, 470, 300, 420],
  },
});

// The neon: an added glow over the implant and eyepiece (with the head) and the chevrons (with the body).
rig.parameters.push({
  id: 'glow',
  min: 0,
  max: 1,
  default: 0,
});
const flare = {
  axes: ['glow'],
  keyforms: [[0], [0.85]],
};
const lastLids = rig.layers.findLastIndex((layer) => layer.id.startsWith('art.eye.lids'));
rig.layers.splice(lastLids + 1, 0, {
  id: 'art.glow.head',
  parent: rig.layers[lastLids].parent,
  ...(rig.layers[lastLids].bind && { bind: rig.layers[lastLids].bind }),
  order: 0,
  frames: { default: null },
  blend: 'add',
  opacity: flare,
});
rig.layers.splice(rig.layers.findIndex((layer) => layer.id === 'art.torso') + 1, 0, {
  id: 'art.glow.torso',
  parent: 'torso',
  order: 0,
  frames: { default: null },
  blend: 'add',
  opacity: flare,
});
rig.layers.forEach((layer, order) => {
  layer.order = order;
});
const onCanvas = (image) => ({
  ...image,
  placement: {
    origin: [0, 0],
    scale: 1,
  },
});
skin['art.glow.head'] = { default: onCanvas(glow(true)) };
skin['art.glow.torso'] = { default: onCanvas(glow(false)) };
rig.gestures = {
  custom: {
    'neon-flare': NEON_FLARE,
    nod: NOD,
  },
};
// Responsive head framing: the head with its hair and motion allowance, and the eye line inside it.
rig.head = [250, 150, 524, 560];
rig.eyeLine = 458;

const packed = packAvatar({
  rig,
  skin,
  atlasWidth: 4096,
});
writeAvatar(OUT, packed, {
  density: 1,
  widths: [1536, 1024],
});
writeFileSync(join(OUT, 'master.png'), encodePng(master));
process.stdout.write(`${packed.avatar.id}: ${packed.avatar.layers.length} layers, atlas ${packed.atlas.width}x${packed.atlas.height}\n`);
