// Paper Robla Robot (paper-robla-robot) - a felt-paper robot built as a cutout of stiff pieces (`bipedRig` with
// `rigid`). Each main part has a base reference made in its own image chat from the master, and the pieces of that
// part come from the unchanged base in the same chat; a piece keeps the pixels its base shows of it and only its
// hidden area is generated (`mergeVisible`), and fully visible pieces are cut from the base by colour:
//   chats/head   - head-base -> shell, ears (whole discs with their bolts), antenna (its stalk continued under the
//                  shell), visor (without eyes and mouth); the rim ring is cut from the base
//   chats/torso  - torso-base (body and neck, arms removed) -> torso-plain (the dial without its needle); the needle
//                  with its hub is cut from the base
//   chats/arms   - arms-base -> upper arms, forearms, claws; the shoulder and elbow discs are cut from the base
//   layers/      - the first build's face pieces: eye whites, pupils, closed lids, brows and the mouth sheet
// Sources are read from tmp/avatar-paper-robla-robot (or ROBOT_SOURCES): master.png, chats/ and layers/. avatar.json
// and the atlases go to tmp/avatar-paper-robla-robot/out (or ROBOT_OUT).
//   node avatars/paper-robla-robot/build.mjs
import { join } from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

import { packAvatar } from '../../src/avatar/pack.js';
import { writeAvatar } from '../tools/atlas.mjs';
import { bipedRig } from '../tools/biped.mjs';
import { keep, mergeVisible, solidRegion } from '../tools/cut.mjs';
import { columns, composite, dropSpecks, generatedLayers, onCanvas, opaqueBox, piecePlacer } from '../tools/layers.mjs';
import { registerLayer } from '../tools/register.mjs';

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
/** A placement found by registration is used only when it raises the colour match by this much and stays this
 * close to where the image model drew the piece: a smaller gain is noise, and moving the pixels would only resample
 * them; a far fit lays a mostly hidden piece of one colour (a visor, ear discs) onto some other place of that colour. */
const FIT = {
  gain: 0.02,
  shift: 8,
  scale: 0.01,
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

/** The felt colours of the robot, by hue: teal discs and rims, orange ring, bolts, needle and claws. */
const teal = ([r, g, b]) => r < 90 && g > 70 && Math.abs(g - b) < 45;
const orange = ([r, g, b]) => r > 170 && g > 50 && g < 170 && b < 90;

/** `file` of a chat on the canvas where it lies on `parent`, and merged with the pixels `parent` shows of it. */
function piece(file, parent) {
  let image = load(`chats/${file}`);
  let found = registerLayer(image, parent);
  let near = Math.hypot(found.x, found.y) <= FIT.shift && Math.abs(found.scale - 1) <= FIT.scale;
  let placement = near && found.match - found.atGuess >= FIT.gain ? found : {
    scale: 1,
    x: 0,
    y: 0,
  };
  let { image: merged, shown } = mergeVisible(toCanvas(image, placement), parent);
  process.stdout.write(`${file}: offset ${placement.x.toFixed(1)},${placement.y.toFixed(1)}, match ${found.atGuess.toFixed(3)}, ${Math.round(shown * 100)}% from its parent\n`);
  return merged;
}

/** The pixels of `image` in the solid piece of colour `alike` around `seed`. */
const cut = (image, seed, alike) => keep(image, solidRegion(image, [seed], alike));

/** The centre of the opaque pixels of `image`. */
function centre(image) {
  let [x0, y0, x1, y1] = opaqueBox(image);
  return [Math.round((x0 + x1) / 2), Math.round((y0 + y1) / 2)];
}

/** The pixel indices of `region` (an image `width` wide) without those within `steps` px of its edge. */
function shrink(region, width, steps) {
  let inner = region;
  for (let n = 0; n < steps; n += 1) {
    let previous = inner;
    inner = new Set([...previous].filter((i) => previous.has(i - 1) && previous.has(i + 1) && previous.has(i - width) && previous.has(i + width)));
  }
  return inner;
}

/** The first opaque pixel of colour `alike`, row by row. */
function firstOf(image, alike) {
  for (let i = 0; i < image.width * image.height; i += 1) {
    if (image.data[i * 4 + 3] > 250 && alike(image.data.subarray(i * 4, i * 4 + 4))) return [i % image.width, Math.floor(i / image.width)];
  }
  throw new Error('no such colour');
}

/** The opaque pixel of `image` farthest from its edge: the middle of its widest round part, as a needle's hub. */
function thickest(image) {
  let [x0, y0, x1, y1] = opaqueBox(image);
  let solid = (x, y) => image.data[(y * image.width + x) * 4 + 3] >= 128;
  let best = [0, 0, -1];
  for (let y = y0; y <= y1; y += 1) {
    for (let x = x0; x <= x1; x += 1) {
      if (!solid(x, y)) continue;
      let reach = 1;
      while (solid(x + reach, y) && solid(x - reach, y) && solid(x, y + reach) && solid(x, y - reach)
        && solid(x + reach * 0.7 | 0, y + reach * 0.7 | 0) && solid(x - reach * 0.7 | 0, y - reach * 0.7 | 0)
        && solid(x + reach * 0.7 | 0, y - reach * 0.7 | 0) && solid(x - reach * 0.7 | 0, y + reach * 0.7 | 0)) reach += 1;
      if (reach > best[2]) best = [x, y, reach];
    }
  }
  return best.slice(0, 2);
}

/** The first pixel of colour `alike` from `from` straight up. */
function upTo(image, [x, from], alike) {
  for (let y = from; y > 0; y -= 1) {
    let i = (y * image.width + x) * 4;
    if (image.data[i + 3] > 250 && alike(image.data.subarray(i, i + 4))) return [x, y];
  }
  throw new Error(`no such colour above ${x},${from}`);
}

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

const headBase = piece('head/head-base.png', master);
const shell = piece('head/head-shell-2.png', headBase);
const ears = piece('head/head-ears.png', headBase);
const antenna = piece('head/head-antenna.png', headBase);
const headCentre = [511, 718];
const rimSeed = upTo(headBase, headCentre, teal);
const rim = cut(headBase, rimSeed, teal);
// The visor comes out as wide as the rim: it is kept 8 px inside the rim's outer edge, so it never shows past it.
const visor = keep(piece('head/head-visor.png', headBase), shrink(solidRegion(headBase, [rimSeed], teal, Infinity), CANVAS.width, 8));
const bolts = ['r', 'l'].map((side) => {
  let half = side === 'r' ? columns(ears, 0, MIDDLE) : columns(ears, MIDDLE, CANVAS.width);
  let [x0, y0, x1, y1] = opaqueBox(half);
  let seed = upTo(half, [Math.round(side === 'r' ? x0 + (x1 - x0) * 0.35 : x1 - (x1 - x0) * 0.35), y1], orange);
  return cut(half, seed, orange);
});
// The antenna turns about the middle of its stalk where it meets the shell's top edge.
const antennaRoot = [centre(antenna)[0], opaqueBox(columns(shell, centre(antenna)[0], centre(antenna)[0] + 1))[1]];

const torsoBase = piece('torso/torso-base.png', master);
const torso = piece('torso/torso-plain.png', torsoBase);

const needle = cut(torsoBase, firstOf(torsoBase, orange), orange);
const hub = thickest(needle);

const armsBase = piece('arms/arms-base.png', master);
const upper = piece('arms/arms-upper.png', armsBase);
const fore = piece('arms/arms-fore.png', armsBase);
const claws = piece('arms/arms-claws.png', armsBase);
/** The arm pieces of one side ('r' is the left of the screen), with its joints at the middle of its discs. */
function arm(side, { shoulder, elbow, ...rest }) {
  let half = (image) => (side === 'r' ? columns(image, 0, MIDDLE) : columns(image, MIDDLE, CANVAS.width));
  let shoulderDisc = cut(half(armsBase), shoulder, teal);
  let elbowDisc = cut(half(armsBase), elbow, teal);
  return {
    anchors: {
      ...rest,
      shoulder: centre(shoulderDisc),
      elbow: centre(elbowDisc),
    },
    parts: {
      [`arm.${side}.upper`]: onCanvas(half(upper)),
      [`arm.${side}.fore`]: onCanvas(half(fore)),
      [`arm.${side}.hand`]: onCanvas(half(claws)),
      [`arm.${side}.elbow`]: onCanvas(elbowDisc),
      [`arm.${side}.shoulder`]: onCanvas(shoulderDisc),
    },
  };
}
// A raised arm swings out past the head's side and folds up at the elbow, so the claw waves beside the head.
const armR = arm('r', {
  shoulder: [313, 1150],
  elbow: [257, 1272],
  wrist: [245, 1375],
  hand: [245, 1440],
  raiseAngle: 70,
  forearmRaiseAngle: 100,
  handRaiseAngle: 10,
});
const armL = arm('l', {
  shoulder: [708, 1145],
  elbow: [768, 1272],
  wrist: [777, 1375],
  hand: [781, 1440],
});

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
const faceWith = (mouth) => onCanvas(composite(visor, mouths[mouth]));

const { rig, skin } = bipedRig({
  id: 'paper-robla-robot',
  name: 'Paper Robla Robot',
  canvas: CANVAS,
  rigid: true,
  anchors: {
    head: {
      center: headCentre,
      half: 300,
      muzzle: [511, 860, 110],
      pivot: [511, 1030],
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
    torso: {
      center: 511,
      half: 185,
      chest: 1180,
      waist: 1400,
      feet: 1535,
    },
    'arm.r': armR.anchors,
    'arm.l': armL.anchors,
    'head.antenna': {
      root: antennaRoot,
      angle: 12,
    },
    // The needle swings up the dial as the robot speaks, a little with each breath.
    dial: {
      pivot: hub,
      sweep: -79,
      speak: 28,
      breath: 5,
    },
  },
  parts: {
    torso: onCanvas(torso),
    'dial.needle': onCanvas(needle),
    ...armR.parts,
    ...armL.parts,
    'head.ears': onCanvas(ears),
    'head.ears.front': onCanvas(composite(...bolts)),
    'head.antenna': onCanvas(antenna),
    'head.shell': onCanvas(shell),
    head: {
      default: faceWith('default'),
      slight: faceWith('slight'),
      a: faceWith('a'),
    },
    'head.ee': faceWith('ee'),
    'head.oh': faceWith('oh'),
    'head.rim': onCanvas(rim),
    'eye.whites': onCanvas(whites.image),
    'eye.irises': onCanvas(centredPupils),
    'eye.lids': onCanvas(lids.image),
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
