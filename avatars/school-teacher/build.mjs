// School Teacher (school-teacher) - a photoreal single-master bust (skills/robla/photoreal-human.md) cut into depth
// layers (avatars/tools/bust-depth.mjs): one generated bust on a white studio background is the master, and generated
// same-frame edits of it supply the states it does not show (closed and lowered lids, four extra mouth shapes) and what
// its moving parts hide: visible pixels come from the master, hidden ones from an edit, cut by masks in code. The whole
// bust lies inside the canvas, cut only by the bottom edge. Layers, back to front, by anatomy and by his short,
// full-topped haircut:
//   torso       - the skin of the body: neck, throat and the chest in the open collar. Under the beard and the collar
//                 the neck is the neck-open edit (of the clean-shaven one) inside the neck's own outline; its upper part
//                 turns with the head, so a turn never uncovers a cut edge
//   torso.front - the clothes: the shirt and its collar, in front of the neck
//   head.back   - what the side hair and the ears hide: the scalp (hairless edit) and the sides of the head without
//                 the ears (ear-off edit)
//   hair.rear   - the hair at the back of the head: its outer rim and the hair at the sides above the ears
//   ears        - both ears, behind the face, nearer the turn's axis than the face
//   head        - the face, beard and forehead, in five mouth frames (default, slight, a; head.ee, head.oh)
//   hair.middle - the crown, over the head
//   eyes        - both eyes with their lids and whites, over the face
//   eye.irises  - the irises, moved by the gaze and shown through the openings (eye.opening, never drawn itself);
//                 eye.lids blinks over them, lowering through a quarter and a half lid to the closed one and back
//   nose        - the nose, the nearest part of the face
//   hair.front  - the curls of the front hairline
// The face parts and the front hair are decals: their depth warps fade to no motion at their edges. Under the eyes and
// the nose the head shows the face-bare edit and under the crown the hairless scalp, where the part over it is opaque,
// so no feature is drawn twice and the rest frame stays the master's. The parts that end at the silhouette (rear hair,
// ears) move whole over the layers that reach under them. The eye whites are the eyes-no-iris edit where the master
// shows the iris, the irises' hidden parts the irises-full edit, and the face moves with the moods by warps (./face.mjs).
// Sources are read from tmp/avatar-teacher/v2/sources-raw (or TEACHER_SOURCES): master.png, closed.png,
// mouth-slight.png, mouth-a.png, mouth-ee.png, mouth-oh.png, shaved.png, and the edits placed on the canvas (transparent
// outside the crop they were made on): eyes-no-iris.png, irises-full.png, face-bare.png, hairless.png, ear-off.png,
// neck-open.png (an edit of shaved.png), lids-quarter.png and lids-half.png. avatar.json and the atlases go to
// tmp/avatar-teacher/v2/out (or TEACHER_OUT); with TEACHER_LAYERS set, every layer frame as a canvas-sized PNG too,
// and the eye whites (review.eye.whites), for review.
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
import { cutLayer, depthWarp, ellipseWeight, regionMask, soften } from '../tools/bust-depth.mjs';
import { eyeOpenings, loweredLids } from '../tools/bust-face.mjs';
import { insidePolygon } from '../tools/cut.mjs';
import { blendIn, differs, ellipseMask, eyeFromEdits, maskMath, matchTone, polygonMask } from '../tools/human-cut.mjs';
import { photorealMoods } from '../tools/human-rig.mjs';
import { composite, dropSpecks, onCanvas } from '../tools/layers.mjs';
import { warpOnRect } from '../tools/rig-nodes.mjs';
import { cornerWarp, EYES as EYE_PARTS, gazeBone, irisLayers, moodWarps, mouthMoodWarp } from './face.mjs';
import {
  CANVAS, DEPTH_GROUP, EAR_UNDER, EARS, EYE_BAND, EYE_DECALS, FRINGE, FRONT_HAIR, HAIR_SIDES, HAIR_TIPS, HAIR_ZONE,
  HAIRLINE, HEAD, JAW, LID_BAND, LID_STEPS, MOUTH_BAND, MOUTH_CENTRE, NECK, NECK_BEND, NECK_COLUMNS, NECK_HIDDEN,
  NOSE_BASE, NOSE_BRIDGE, NOSE_TIP, RIM, RIM_BOTTOM, ROTATION, SHIRT_TOP, SIDE_JAW, UNDER_COLLAR,
} from './geometry.mjs';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const SOURCES = process.env.TEACHER_SOURCES ?? join(ROOT, 'tmp/avatar-teacher/v2/sources-raw');
const OUT = process.env.TEACHER_OUT ?? join(ROOT, 'tmp/avatar-teacher/v2/out');

const master = removeWhiteBackground(readSource(SOURCES, 'master'));
/** A generated edit of the master, registered and placed on the canvas when it was made. */
const placed = (name) => readSource(SOURCES, name);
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
const at = (mask, x, y) => mask.data[(y * CANVAS.width + x) * 4] >= 128;
const isSkin = (rgba) => rgba[3] > 200 && rgba[0] > 120 && rgba[0] - rgba[2] > 30;
/** Where a placed edit shows the figure: not the studio white, 1 px in from its light fringe. */
const figure = (image) => soften(regionMask(CANVAS, (x, y) => {
  let rgba = rgbaAt(image, x, y);
  return rgba[3] >= 128 && Math.min(rgba[0], rgba[1], rgba[2]) <= 236;
}), -1, 0);
/** Inside a soft mask where it is opaque: 0 within `inset` px of its opaque region's edge, 1 from 4 px further in. */
const opaqueCore = (mask, inset = 2) => soften(regionMask(CANVAS, (x, y) => mask.data[(y * CANVAS.width + x) * 4] === 255), -inset - 2, 4);

// The eyes: the white is the eyes-no-iris edit where the master shows the iris, and each iris a whole disc, the
// master's where the opening shows it and the irises-full edit's under the lids, its highlights with it.
const eyes = EYE_PARTS.map(({ iris, opening }) => eyeFromEdits(master, {
  bare: placed('eyes-no-iris'),
  full: placed('irises-full'),
  opening,
  iris,
  cover: soften(ellipseMask(CANVAS, [iris[0], iris[1], iris[2] + 2, iris[2] + 2]), 0, 3),
}));
const whites = eyes.reduce((layer, eye) => composite(layer, eye.whites), blank());
const plate = composite(master, whites);
const irises = eyes.reduce((layer, eye) => composite(composite(layer, eye.iris), eye.glints), blank());
const opening = eyeOpenings(CANVAS, EYE_PARTS);

// What the side hair and the ears hide. The hair is what the hairless edit changes (closed over its gaps), the ears
// what the ear-off edit changes in their boxes; the scalp takes the forehead's tone, where both show the same skin.
const hairless = placed('hairless');
const earOff = placed('ear-off');
const hair = soften(maskMath((d, z) => d * z, soften(differs(master, hairless, 30), 3, 0), regionMask(CANVAS, HAIR_ZONE)), 0, 4);
const earBoxes = maskMath(Math.max, ...EARS.map((points) => polygonMask(CANVAS, points)));
const earShape = maskMath((d, b) => d * b, soften(soften(differs(master, earOff, 40), -3, 0), 3, 0), earBoxes);
const forehead = regionMask(CANVAS, (x, y) => y > 440 && y < 560 && x > 400 && x < 640);
const scalp = matchTone(hairless, master, maskMath((f, h) => f * (1 - h), forehead, soften(hair, 6, 0)), 48);

// Regions, as soft masks on the canvas.
const silhouette = regionMask(CANVAS, (x, y) => rgbaAt(master, x, y)[3] > 0);
const inner = soften(silhouette, -RIM, 1);
const hairline = along(HAIRLINE);
const sides = HAIR_SIDES.map(insidePolygon);
/** How far in from the master's outline a part that ends there draws it alone. */
const EDGE = 4;
// At the sides the rear hair is the hair, and the outline beside it, which only one layer may draw.
const outlineBand = soften(silhouette, -EDGE, 0);
const rearCore = regionMask(CANVAS, (x, y) => {
  if (!at(silhouette, x, y)) return false;
  if (sides.some((inside) => inside(x, y))) return at(hair, x, y) || !at(outlineBand, x, y);
  return y < RIM_BOTTOM && y < hairline(x) && !at(inner, x, y);
});
const above = regionMask(CANVAS, (x, y) => y < hairline(x));
const decal = (ellipses, feather) => soften(regionMask(CANVAS, (x, y) => ellipses.some((ellipse) => inEllipse(ellipse)(x, y))), 0, feather);

// Each part is a hard region softened at its own edges. Where a part reaches the silhouette it alone carries the
// pixels there: two layers that both drew a half-transparent edge pixel would show it more opaque than the master.
// The rear hair's zone takes the background beside it, so the face never reaches the silhouette there.
const nearRear = soften(rearCore, 8, 1);
const rearZone = regionMask(CANVAS, (x, y) => at(rearCore, x, y) || (!at(silhouette, x, y) && at(nearRear, x, y)));
const rimCover = soften(regionMask(CANVAS, (x, y) => y < RIM_BOTTOM && at(rearCore, x, y)), 8, 1);
// Each ear reaches under the face by `EAR_UNDER` px, so a turn never uncovers its cut, and draws the outline there.
const earReach = soften(earShape, EAR_UNDER, 0);
const masks = {
  'hair.rear': soften(rearCore, 14, 6),
  ears: soften(regionMask(CANVAS, (x, y) => at(earReach, x, y) && !at(rearCore, x, y)), 0, 4),
  // The face reaches up under the crown, whose rim hides its cut at the top.
  head: soften(regionMask(CANVAS, (x, y) => !at(rearZone, x, y) && !at(earShape, x, y) && !(at(earReach, x, y) && !at(outlineBand, x, y)) && !at(rimCover, x, y)), 0, 4),
  'hair.middle': soften(regionMask(CANVAS, (x, y) => at(silhouette, x, y) && at(above, x, y) && !at(rearCore, x, y)), 3, 6),
  eyes: decal(EYE_DECALS, 8),
  nose: decal([NOSE_TIP, NOSE_BRIDGE], 8),
  'hair.front': decal([FRONT_HAIR], 10),
};
// Behind everything of the head, never at the master's outline: each edit's own pixels where it paints the hidden,
// the ear-off edit around the ears, the scalp elsewhere under the hair.
const earZone = soften(earBoxes, 18, 0);
const deepInside = soften(silhouette, -3, 1);
const headBack = dropSpecks(composite(
  cutLayer(scalp, maskMath((h, s, e, inside) => h * s * (1 - e) * inside, hair, figure(scalp), earZone, deepInside)),
  cutLayer(earOff, maskMath((e, o, inside) => e * o * inside, earZone, figure(earOff), deepInside)),
));
// Under the eyes and the nose the face without them, under the crown the scalp: only where the part over it is opaque.
const faceBare = placed('face-bare');
const bareUnder = opaqueCore(maskMath(Math.max, masks.eyes, masks.nose));
const scalpUnder = maskMath((h, c, s) => h * c * s, hair, opaqueCore(masks['hair.middle']), figure(scalp));
const underParts = (image) => blendIn(blendIn(image, faceBare, bareUnder), scalp, scalpUnder);

// The body: below the head the beard's last hair tips go with the head; from the collar down, the shirt (blue or
// white) and the shadow inside its collar are the clothes; the rest is the skin of the neck and the chest. The neck
// stays inside the master's silhouette, hidden where the head covers it.
const isShirt = (rgba) => rgba[3] > 0 && (rgba[2] >= rgba[0] - 8 || Math.min(rgba[0], rgba[1], rgba[2]) > 200);
const isBeard = (rgba) => rgba[3] > 0 && rgba[0] - rgba[2] > 10 && !isSkin(rgba) && !isShirt(rgba);
const belowHead = (x, y) => y >= jaw[x] + FRINGE;
const isHairTip = (x, y) => belowHead(x, y) && y < jaw[x] + HAIR_TIPS && x > NECK_COLUMNS[0] + 12 && x < NECK_COLUMNS[1] - 12 && isBeard(rgbaAt(master, x, y));
const isShirtAt = (x, y) => belowHead(x, y) && y >= SHIRT_TOP && !isHairTip(x, y) && (isShirt(rgbaAt(master, x, y)) || (rgbaAt(master, x, y)[3] > 200 && !isSkin(rgbaAt(master, x, y))));
const withinOutline = soften(silhouette, -NECK_HIDDEN, 1);
const inNeck = insidePolygon(NECK);
const neckArea = (x, y) => inNeck(x, y) && at(withinOutline, x, y);
const shirt = regionMask(CANVAS, isShirtAt);
const keptSkin = (x, y) => belowHead(x, y) && rgbaAt(master, x, y)[3] > 0 && !isShirtAt(x, y) && !isHairTip(x, y);
const skinKept = regionMask(CANVAS, keptSkin);
// The skin reaches `UNDER_COLLAR` px under the clothes, so a bend of the neck never opens a crack at the collar.
const underCollar = soften(skinKept, UNDER_COLLAR, 1);
const skinArea = regionMask(CANVAS, (x, y) => neckArea(x, y) || keptSkin(x, y) || (at(underCollar, x, y) && at(shirt, x, y)));
// Under the beard, its hair tips and the collar the neck-open edit (where it shows the neck: the polygon reaches past
// it behind the ear lobes), toned to the master's neck where both show it; elsewhere below the head the master's skin.
const neckOpen = placed('neck-open');
const neck = matchTone(neckOpen, master, soften(skinKept, -4, 0), 48);
const neckShown = maskMath(Math.max, figure(neckOpen), skinKept);
const torso = cutLayer(blendIn(neck, master, skinKept), maskMath((a, f) => a * f, soften(skinArea, 0, 2), neckShown));
const clothes = cutLayer(master, soften(shirt, 1, 2));

// The face: five mouth frames, each the head with its mouth edit (and the beard's hair tips), cut to the face.
const face = (image) => {
  let head = headAboveJaw(underParts(image), jaw, {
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
// The blink's lids: the closed edit, and the quarter and half lowered lids, toned to the master's skin just around their
// band (outside it, above the iris centres, not the brows), so the band keeps the tone of the face it lies on.
const openings = maskMath(Math.max, ...EYE_PARTS.map(({ opening: points }) => polygonMask(CANVAS, points)));
const lidSkin = maskMath(
  (outer, band, skin) => outer * (1 - band) * skin,
  soften(openings, LID_BAND.band + LID_BAND.ring, 0),
  soften(openings, LID_BAND.band, 0),
  regionMask(CANVAS, (x, y) => isSkin(rgbaAt(master, x, y)) && EYE_PARTS.some(({ iris: [, cy] }) => y < cy)),
);
const lowered = (name) => loweredLids(matchTone(placed(name), master, lidSkin, LID_BAND.toneRadius), EYE_PARTS, LID_BAND);
const lids = {
  default: onCanvas(editLayer(master, aligned('closed'), {
    near: EYE_BAND,
    grow: 4,
    feather: 10,
  })),
  half: onCanvas(lowered('lids-half')),
  quarter: onCanvas(lowered('lids-quarter')),
};
const part = (id) => cutLayer(plate, masks[id]);

const { rig, skin } = bipedRig({
  id: 'school-teacher',
  name: 'School Teacher',
  canvas: CANVAS,
  mouthMechanics: 'anatomical',
  // The lids switch at more values of eyes.open: closed, half, quarter, open.
  parameterKeys: {
    'eyes.open': [0, ...[LID_STEPS.half, LID_STEPS.quarter, LID_STEPS.open].flatMap((step) => [step - 0.001, step]), 1],
  },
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
    'eye.lids': lids.default,
    'brow.r': blank(),
    'brow.l': blank(),
    'arm.r': blank(),
    'arm.l': blank(),
  },
});

// No empty layer is packed: the eyes, irises and their opening are layers of their own below. The engine keeps the
// arms' bones; the standard eye and brow nodes give way to the face's own (./face.mjs).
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
// The jaw's warp starts at the nose base: on the whole head its grid's spline lifted the cheeks under the eyes.
let jawAt = rig.nodes.findIndex((node) => node.id === 'mouth.jaw');
let [jawX, jawY, jawWidth, jawHeight] = rig.nodes[jawAt].rect;
rig.nodes[jawAt] = warpOnRect(rig.nodes[jawAt], [jawX, NOSE_BASE, jawWidth, jawY + jawHeight - NOSE_BASE]);
const jawNode = rig.nodes[jawAt];
rig.nodes.splice(jawAt + 1, 0, {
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
  depthNode('head.back', [240, 280, 560, 500]),
  depthNode('hair.rear', [240, 280, 560, 340]),
  depthNode('ears', [290, 560, 460, 180]),
  depthNode('hair.middle', [240, 280, 560, 340], {
    weight: hairWeight,
  }),
  depthNode('eyes', [380, 556, 276, 76], {
    weight: (x, y) => Math.max(...EYE_DECALS.map((ellipse) => ellipseWeight(ellipse, 0.45)(x, y))),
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
const depthLayer = (id, image = part(id)) => {
  skin[`art.${id}`] = {
    default: onCanvas(image),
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
insertAt(indexOf('art.head'), depthLayer('head.back', headBack), depthLayer('hair.rear'), depthLayer('ears'));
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
// The lids blink over the open eyes and move with them: lowered by a quarter, by half, then closed.
const lidsLayer = rig.layers.find((layer) => layer.id === 'art.eye.lids');
Object.assign(lidsLayer, {
  parent: 'depth.eyes',
  frames: {
    default: null,
    half: null,
    quarter: null,
  },
  frameSwitch: {
    parameter: 'eyes.open',
    steps: [
      [LID_STEPS.half, 'half'],
      [LID_STEPS.quarter, 'quarter'],
    ],
  },
  opacity: {
    axes: ['eyes.open'],
    keyforms: keysOf('eyes.open').map((value) => [value < LID_STEPS.open ? 1 : 0]),
  },
});
skin['art.eye.lids'] = lids;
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
rig.moods = photorealMoods(rig.moods);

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
  writeFileSync(join(process.env.TEACHER_LAYERS, skinFileName('review.eye.whites', 'default')), encodePng(whites));
}
