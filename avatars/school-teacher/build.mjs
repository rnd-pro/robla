// School Teacher (school-teacher) - a photoreal single-master bust (skills/robla/photoreal-human.md) cut into depth
// layers (avatars/tools/bust-depth.mjs): one generated bust on a white studio background is the only art source, and
// same-image edits supply closed eyes, the four extra mouth shapes and the clean-shaven neck. The whole bust lies inside
// the canvas, cut only by the bottom edge. Layers, back to front, by anatomy and by his short, full-topped haircut:
//   torso       - the skin of the body: neck, throat and the chest in the open collar. Under the beard the neck runs up
//                 to the ear lobes inside its own outline (clean-shaven edit skin, carried outward), and under the collar
//                 it runs on; its upper part turns with the head, so a turn never uncovers a cut edge
//   torso.front - the clothes: the shirt and its collar, in front of the neck
//   hair.rear   - the hair at the back of the head: its outer rim and the sides above the ears
//   ears        - both ears, behind the face, nearer the turn's axis than the face
//   head        - the face, beard and forehead, in five mouth frames (default, slight, a; head.ee, head.oh)
//   hair.middle - the crown, over the head
//   eyes        - both eyes with their lids and whites, over the face
//   eye.irises  - the irises, moved by the gaze and shown through the openings (eye.opening, never drawn itself);
//                 eye.lids, the closed-eye edit, blinks over them
//   nose        - the nose, the nearest part of the face
//   hair.front  - the curls of the front hairline
// The face parts and the front hair are decals: they keep the master's pixels under them, and their depth warps fade to
// no motion at their edges. The parts that end at the silhouette (rear hair, ears) move whole over a layer that reaches
// under them by more than the shift between them. The irises are lifted off the master, which keeps the eye whites in
// their place, and the face moves with the moods by warps (./face.mjs).
// Sources are read from tmp/avatar-teacher/v2/sources-raw (or TEACHER_SOURCES): master.png, closed.png,
// mouth-slight.png, mouth-a.png, mouth-ee.png, mouth-oh.png, shaved.png. avatar.json and the atlases go to
// tmp/avatar-teacher/v2/out (or TEACHER_OUT); with TEACHER_LAYERS set, every layer frame as a canvas-sized PNG too,
// for review.
//   node avatars/school-teacher/build.mjs
import { mkdirSync, writeFileSync } from 'node:fs';
import process from 'node:process';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { packAvatar, skinFileName } from '../../src/avatar/pack.js';
import { encodePng } from '../../src/avatar/png.js';
import { writeAvatar } from '../tools/atlas.mjs';
import { bipedRig, headRotation } from '../tools/biped.mjs';
import { alignTo, compositeMouth, editLayer, findJaw, headAboveJaw, readSource, removeWhiteBackground } from '../tools/bust.mjs';
import { carrySkin, cutLayer, depthWarp, ellipseWeight, regionMask, soften } from '../tools/bust-depth.mjs';
import { separateIrises } from '../tools/bust-face.mjs';
import { insidePolygon } from '../tools/cut.mjs';
import { cornerWarp, EYES as EYE_PARTS, gazeBone, irisLayers, moodWarps, mouthMoodWarp } from './face.mjs';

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
/** The collar's highest point: above it, light pixels are the beard's edge, not the shirt. */
const SHIRT_TOP = 840;
/** The lowest jaw line beside the neck, just above the shirt collar's tips. */
const SIDE_JAW = 832;
/** The neck between its outlines: beyond them the head owns everything down to `SIDE_JAW`. */
const NECK_COLUMNS = [380, 660];
/** The base of the nose: the mouth's warps leave everything above it still. */
const NOSE_BASE = 712;
const JAW = {
  chinX: 520,
  neck: [366, 676],
  from: 930,
  to: 690,
  earLine: 722,
};
/** The beard's hair tips below the jaw line belong to the head: within `FRINGE` px all of it, down to `HAIR_TIPS` px
 * whatever is neither skin nor shirt. */
const FRINGE = 10;
const HAIR_TIPS = 50;
/** The skin reaches this many px under the clothes. */
const UNDER_COLLAR = 8;
/** The neck stays this many px inside the master's silhouette, so it never shows at rest. */
const NECK_HIDDEN = 3;

/**
 * The neck's skin, as a polygon: from under the chin and behind the ear lobes, where the beard hides it, down its
 * outlines into the collar, which hides it again, and into the open collar on the chest.
 */
const NECK = [
  [366, 708], [402, 760], [452, 796], [520, 806], [588, 796], [638, 760], [672, 708],
  [670, 760], [663, 800], [657, 840], [654, 880], [664, 930], [676, 990], [600, 1130], [520, 1180], [440, 1130],
  [364, 990], [376, 930], [385, 880], [381, 840], [375, 800], [369, 760],
];
/** The ears, outside the face's outline at the temples and cheeks. */
const EARS = [
  [[371, 574], [300, 574], [300, 728], [371, 728]],
  [[665, 574], [740, 574], [740, 728], [665, 728]],
];
/** How far each ear layer reaches under the face, so a turn never uncovers its cut. */
const EAR_UNDER = 16;
/** The hair at the sides of the head, behind the face: outside the temples, above the ears. */
const HAIR_SIDES = [
  [[372, 360], [250, 360], [250, 600], [370, 600], [368, 520]],
  [[662, 360], [780, 360], [780, 600], [666, 600], [666, 520]],
];
/** The rim of the hair at the top of the head: within this many px of the silhouette, above `RIM_BOTTOM`. */
const RIM = 22;
const RIM_BOTTOM = 470;
/** The front hairline a little into the forehead, [x, y]: the crown reaches down to it and does not move there. */
const HAIRLINE = [[330, 600], [372, 520], [388, 488], [430, 462], [520, 442], [600, 452], [646, 482], [666, 520], [710, 600]];
/** The curls of the front hairline (an ellipse), the eyes and the nose (ellipses around the tip and the bridge). */
const FRONT_HAIR = [520, 432, 150, 46];
const EYES = [
  [447, 594, 58, 30],
  [588, 594, 58, 30],
];
const NOSE_TIP = [520, 672, 54, 44];
const NOSE_BRIDGE = [520, 622, 24, 42];
const HEAD = {
  center: [516, 594],
  half: 200,
  muzzle: [520, 750, 110],
  pivot: [516, 895],
};
/**
 * The head turns as a rigid rotation of its proxy (headRotation in rig-nodes.mjs): degrees at a full input, the brow
 * line, the skull's top under the hair and the chin. The nose decal stands out as far as the nose painted under it.
 */
const ROTATION = {
  yaw: 7,
  pitch: 3.5,
  width: 0.7,
  sharpness: 4,
  roundness: 1,
  brow: 520,
  top: 360,
  chin: 845,
  recede: 0.2,
  bodyFollow: 0.1,
  groups: {
    head: {
      follow: 1,
      lift: 0,
      muzzle: 0.25,
    },
    nose: {
      follow: 1,
      lift: 0,
      muzzle: 0.55,
    },
  },
};
/** The neck bends from the jaw (it turns with the head there) down to the collar, which the body holds. */
const NECK_BEND = {
  x: 520,
  half: 140,
  top: 820,
  base: 980,
};
/** The rotation group of each depth layer: it moves by its group's depth less the face's under it. */
const DEPTH_GROUP = {
  'hair.rear': 'hairSide',
  ears: 'ear',
  'hair.middle': 'hair',
  eyes: 'eyes',
  irises: 'irises',
  nose: 'nose',
  'hair.front': 'hair',
};

const master = removeWhiteBackground(readSource(SOURCES, 'master'));
// The face is cut from the plate: the master with its irises lifted off, the whites carried over their place.
const { plate, irises, opening } = separateIrises(master, EYE_PARTS);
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
const inEllipse = ([cx, cy, rx, ry]) => (x, y) => ((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2 <= 1;
const along = (points) => (x) => {
  let next = points.findIndex(([px]) => px >= x);
  if (next <= 0) return points[Math.max(0, next)][1];
  let [[x0, y0], [x1, y1]] = [points[next - 1], points[next]];
  return y0 + ((y1 - y0) * (x - x0)) / (x1 - x0);
};
const rgbaAt = (image, x, y) => image.data.subarray((y * CANVAS.width + x) * 4, (y * CANVAS.width + x) * 4 + 4);

// Regions, as soft masks on the canvas.
const silhouette = regionMask(CANVAS, (x, y) => rgbaAt(master, x, y)[3] > 0);
const inner = soften(silhouette, -RIM, 1);
const hairline = along(HAIRLINE);
const sides = HAIR_SIDES.map(insidePolygon);
const rearCore = regionMask(CANVAS, (x, y) => {
  let i = (y * CANVAS.width + x) * 4;
  if (!silhouette.data[i]) return false;
  if (sides.some((inside) => inside(x, y))) return true;
  return y < RIM_BOTTOM && y < hairline(x) && inner.data[i] < 128;
});
const ears = EARS.map(insidePolygon);
const earCore = regionMask(CANVAS, (x, y) => ears.some((inside) => inside(x, y)));
const earReach = regionMask(CANVAS, (x, y) => EARS.some((points, side) => {
  let xs = points.map(([px]) => px);
  let [lo, hi] = side === 0 ? [Math.min(...xs), xs[0] + EAR_UNDER] : [xs[0] - EAR_UNDER, Math.max(...xs)];
  return x >= lo && x <= hi && y >= points[0][1] && y <= points[2][1];
}));
const above = regionMask(CANVAS, (x, y) => y < hairline(x));
const decal = (ellipses, feather) => soften(regionMask(CANVAS, (x, y) => ellipses.some((ellipse) => inEllipse(ellipse)(x, y))), 0, feather);

// Each part is a hard region softened at its own edges. Where a part reaches the silhouette it alone carries the
// pixels there: two layers that both drew a half-transparent edge pixel would show it more opaque than the master.
const at = (mask, x, y) => mask.data[(y * CANVAS.width + x) * 4] >= 128;
// The rear hair's zone takes the background beside it, so the face never reaches the silhouette there.
const nearRear = soften(rearCore, 8, 1);
const rearZone = regionMask(CANVAS, (x, y) => at(rearCore, x, y) || (!at(silhouette, x, y) && at(nearRear, x, y)));
const rimCover = soften(regionMask(CANVAS, (x, y) => y < RIM_BOTTOM && at(rearCore, x, y)), 8, 1);
const masks = {
  'hair.rear': soften(rearCore, 14, 6),
  ears: soften(regionMask(CANVAS, (x, y) => at(earReach, x, y) && !at(rearCore, x, y)), 0, 4),
  // The face reaches up under the crown, whose rim hides its cut at the top.
  head: soften(regionMask(CANVAS, (x, y) => !at(rearZone, x, y) && !at(earCore, x, y) && !at(rimCover, x, y)), 0, 4),
  'hair.middle': soften(regionMask(CANVAS, (x, y) => at(silhouette, x, y) && at(above, x, y) && !at(rearCore, x, y)), 3, 6),
  eyes: decal(EYES, 8),
  nose: decal([NOSE_TIP, NOSE_BRIDGE], 8),
  'hair.front': decal([FRONT_HAIR], 10),
};

// The body: below the head the beard's last hair tips go with the head; from the collar down, the shirt (blue or
// white) and the shadow inside its collar are the clothes; the rest is the skin of the neck and the chest. The neck
// stays inside the master's silhouette, hidden where the head covers it.
const isSkin = (rgba) => rgba[3] > 200 && rgba[0] > 120 && rgba[0] - rgba[2] > 30;
const isShirt = (rgba) => rgba[3] > 0 && (rgba[2] >= rgba[0] - 8 || Math.min(rgba[0], rgba[1], rgba[2]) > 200);
const isBeard = (rgba) => rgba[3] > 0 && rgba[0] - rgba[2] > 10 && !isSkin(rgba) && !isShirt(rgba);
const belowHead = (x, y) => y >= jaw[x] + FRINGE;
const isHairTip = (x, y) => belowHead(x, y) && y < jaw[x] + HAIR_TIPS && x > NECK_COLUMNS[0] + 12 && x < NECK_COLUMNS[1] - 12 && isBeard(rgbaAt(master, x, y));
const isShirtAt = (x, y) => belowHead(x, y) && y >= SHIRT_TOP && !isHairTip(x, y) && (isShirt(rgbaAt(master, x, y)) || (rgbaAt(master, x, y)[3] > 200 && !isSkin(rgbaAt(master, x, y))));
const hidden = soften(silhouette, -NECK_HIDDEN, 1);
const inNeck = insidePolygon(NECK);
const neckArea = (x, y) => inNeck(x, y) && hidden.data[(y * CANVAS.width + x) * 4] >= 128;
const shaved = aligned('shaved');
const bodySource = {
  ...CANVAS,
  data: new Uint8Array(master.data),
};
for (let y = 0; y < CANVAS.height; y += 1) {
  for (let x = 0; x < CANVAS.width; x += 1) {
    if (!belowHead(x, y) && neckArea(x, y)) bodySource.data.set(rgbaAt(shaved, x, y), (y * CANVAS.width + x) * 4);
  }
}
const shirt = regionMask(CANVAS, isShirtAt);
const keptSkin = (x, y) => belowHead(x, y) && rgbaAt(master, x, y)[3] > 0 && !isShirtAt(x, y) && !isHairTip(x, y);
const skinKept = regionMask(CANVAS, keptSkin);
// The skin reaches `UNDER_COLLAR` px under the clothes, so a bend of the neck never opens a crack at the collar.
const underCollar = soften(skinKept, UNDER_COLLAR, 1);
const skinArea = regionMask(CANVAS, (x, y) => neckArea(x, y) || keptSkin(x, y) || (at(underCollar, x, y) && at(shirt, x, y)));
// Under the collar, the beard and its hair tips the skin runs on; elsewhere below the head it is the master's.
const body = carrySkin(bodySource, skinArea, isSkin, {
  blur: 16,
});
for (let y = 0; y < CANVAS.height; y += 1) {
  for (let x = 0; x < CANVAS.width; x += 1) {
    if (keptSkin(x, y)) body.data.set(rgbaAt(master, x, y), (y * CANVAS.width + x) * 4);
  }
}
const torso = cutLayer(body, soften(skinArea, 0, 2));
const clothes = cutLayer(master, soften(shirt, 1, 2));

// The face: five mouth frames, each the head with its mouth edit (and the beard's hair tips), cut to the face.
const face = (image) => {
  let head = headAboveJaw(image, jaw, {
    fringe: FRINGE,
  });
  for (let y = 0; y < CANVAS.height; y += 1) {
    for (let x = 0; x < CANVAS.width; x += 1) {
      if (isHairTip(x, y)) head.data[(y * CANVAS.width + x) * 4 + 3] = rgbaAt(image, x, y)[3];
    }
  }
  return cutLayer(head, masks.head);
};
const mouth = (name) => face(compositeMouth(plate, aligned(name), {
  near: MOUTH_BAND,
  centre: MOUTH_CENTRE,
}));
const lids = editLayer(master, aligned('closed'), {
  near: EYE_BAND,
  grow: 4,
  feather: 10,
});
const part = (id) => cutLayer(plate, masks[id]);

const { rig, skin } = bipedRig({
  id: 'school-teacher',
  name: 'School Teacher',
  canvas: CANVAS,
  mouthMechanics: 'anatomical',
  anchors: {
    head: {
      ...HEAD,
      // The head's warps reach past the beard's lowest tips, so a nod moves the whole beard.
      rect: [246, 324, 540, 620],
      rotation: ROTATION,
    },
    neck: NECK_BEND,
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
    'torso.front': onCanvas(clothes),
    head: {
      default: onCanvas(face(plate)),
      slight: onCanvas(mouth('mouth-slight')),
      a: onCanvas(mouth('mouth-a')),
    },
    'head.ee': onCanvas(mouth('mouth-ee')),
    'head.oh': onCanvas(mouth('mouth-oh')),
    // Roles the standard rig requires but this bust has in parts of its own (the eyes and irises, below) or not at
    // all: the brows stay on the forehead and move with it, and the arms are out of frame.
    'eye.whites': blank(),
    'eye.irises': blank(),
    'eye.lids': onCanvas(lids),
    'brow.r': blank(),
    'brow.l': blank(),
    'arm.r': blank(),
    'arm.l': blank(),
  },
});

// No empty layer is packed: the eyes, irises and their opening come from the master below. The engine keeps the arms'
// bones; the standard eye and brow nodes give way to the face's own (./face.mjs).
const DROPPED = ['art.eye.opening', 'art.eye.whites', 'art.eye.irises', 'art.brow.r', 'art.brow.l', 'art.arm.r', 'art.arm.l'];
rig.layers = rig.layers.filter((layer) => !DROPPED.includes(layer.id));
for (let id of DROPPED) delete skin[id];
const FACE_NODES = ['turn.eyes', 'eyes.smile', 'eyes.blink', 'turn.irises', 'gaze', 'glint', 'turn.brows', 'brow.r', 'brow.l'];
rig.nodes = rig.nodes.filter((node) => !FACE_NODES.includes(node.id));
const keysOf = (id) => {
  let { keys, min, max } = rig.parameters.find((parameter) => parameter.id === id);
  return keys ?? [min, max];
};
// The moods move the whole face (the head frames, its eyes and nose) on the head turn, and the corners of every mouth
// frame; mouth.form moves both corners of the closed and open mouths.
const nodeAt = (id) => rig.nodes.findIndex((node) => node.id === id);
rig.nodes.splice(nodeAt('turn.head') + 1, 0, ...moodWarps('turn.head', keysOf), mouthMoodWarp('face.mood', keysOf, NOSE_BASE));
rig.nodes[nodeAt('mouth.corner')] = cornerWarp('mouth.mood', keysOf, NOSE_BASE);

// Anatomical mouth: nothing above the nose base moves with the mouth. The wide and round vowels, whose frames draw
// their own lip shapes, follow the jaw but not the corners: under them their lips were dragged off-centre.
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
  parent: 'mouth.mood',
});
rig.nodes.filter((node) => node.id.startsWith('mouth.')).forEach(stillAboveNose);
for (let id of ['art.head.ee', 'art.head.oh']) rig.layers.find((layer) => layer.id === id).parent = 'mouth.jaw.vowels';

// The depth layers: a warp per part on the head turn, moving it by its group's depth in the rotating head.
const hairWeight = (x, y) => Math.min(1, Math.max(0, (hairline(x) - y) / 60));
const rotation = headRotation(HEAD, ROTATION);
const relativeTurn = (group) => (x, y, v) => {
  let [gx, gy] = rotation.offset(group)(x, y, v);
  let [hx, hy] = rotation.offset('head')(x, y, v);
  return [gx - hx, gy - hy];
};
const depthNode = (id, rect, options) => depthWarp(`depth.${id}`, {
  parent: ['eyes', 'nose'].includes(id) ? 'face.mood' : 'turn.head',
  rect,
  offset: relativeTurn(DEPTH_GROUP[id]),
  ...options,
});
const depthNodes = [
  depthNode('hair.rear', [240, 280, 560, 340]),
  depthNode('ears', [290, 560, 460, 180]),
  depthNode('hair.middle', [240, 280, 560, 340], {
    weight: hairWeight,
  }),
  depthNode('eyes', [380, 556, 276, 76], {
    weight: (x, y) => Math.max(...EYES.map((ellipse) => ellipseWeight(ellipse, 0.45)(x, y))),
  }),
  depthNode('nose', [460, 572, 120, 152], {
    weight: (x, y) => Math.max(ellipseWeight(NOSE_TIP, 0.35)(x, y), 0.5 * ellipseWeight(NOSE_BRIDGE, 0.3)(x, y)),
  }),
  depthNode('hair.front', [360, 380, 320, 104], {
    weight: ellipseWeight(FRONT_HAIR, 0.35),
  }),
  // The irises move whole at the eyes' depth, and not with the moods: the lids close over them, the eyeball stays.
  depthWarp('depth.irises', {
    parent: 'turn.head',
    rect: [380, 556, 276, 76],
    grid: 4,
    offset: relativeTurn(DEPTH_GROUP.irises),
  }),
  gazeBone('depth.irises', keysOf),
];
rig.nodes.splice(nodeAt('mouth.jaw.vowels') + 1, 0, ...depthNodes);
const depthLayer = (id) => {
  skin[`art.${id}`] = {
    default: onCanvas(part(id)),
  };
  return {
    id: `art.${id}`,
    parent: `depth.${id}`,
    order: 0,
    frames: {
      default: null,
    },
  };
};
const insertAt = (index, ...layers) => rig.layers.splice(index, 0, ...layers);
const indexOf = (id) => rig.layers.findIndex((layer) => layer.id === id);
insertAt(indexOf('art.head'), depthLayer('hair.rear'), depthLayer('ears'));
insertAt(indexOf('art.head.oh') + 1, depthLayer('hair.middle'), depthLayer('eyes'));
// The irises show through the openings (a clip, never drawn itself) while the eyes are open.
skin['art.eye.opening'] = {
  default: onCanvas(opening),
};
skin['art.eye.irises'] = {
  default: onCanvas(irises),
};
insertAt(indexOf('art.eyes') + 1, ...irisLayers('depth.eyes', keysOf));
insertAt(indexOf('art.eye.lids') + 1, depthLayer('nose'), depthLayer('hair.front'));
// The closed eyes blink over the open ones and move with them.
rig.layers.find((layer) => layer.id === 'art.eye.lids').parent = 'depth.eyes';
// The neck's skin bends with the neck (bipedRig's neck.bend) between the turning head and the body.
const torsoLayer = rig.layers.find((layer) => layer.id === 'art.torso');
delete torsoLayer.parallax;
rig.layers.forEach((layer, index) => {
  layer.order = index;
});
// Responsive head framing: the head silhouette (hair from y 307, beard to 870) with the room its motion takes (a nod
// and a breath lift the hair by up to 17 units), and the pupil line inside it.
rig.head = [282, 288, 460, 622];
rig.eyeLine = 594;

// The head frames swap with the mouth, so they must sample alike: on one shelf, each starts at a multiple of 8 texels,
// which stays a whole texel at the mip levels and in the smaller atlases. At odd offsets a swapped frame moved the
// face's edges by half a texel.
const HEAD_FRAME_ALIGN = 8;
// The neck's turn fades out just above the collar tips, and the moods move the brows a few pixels above the lids: the
// meshes are dense enough to follow both (canvas units per cell; the default cells of up to 48 stepped the collar).
const MESH_CELL = 12;
const packed = packAvatar({
  rig,
  skin,
  atlasWidth: 4096,
  align: HEAD_FRAME_ALIGN,
  cellSize: MESH_CELL,
});
const headFrames = packed.avatar.layers
  .filter(({ id }) => id.startsWith('art.head'))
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
if (process.env.TEACHER_LAYERS) {
  mkdirSync(process.env.TEACHER_LAYERS, { recursive: true });
  for (let [id, frames] of Object.entries(skin)) {
    for (let [frame, image] of Object.entries(frames)) writeFileSync(join(process.env.TEACHER_LAYERS, skinFileName(id, frame)), encodePng(image));
  }
}
