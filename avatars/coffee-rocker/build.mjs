// Coffee Rocker: mouthless static head base + separate mouth layers (zero fur flicker, zero background mouth),
// arm bases between torso & head + foreground hands/mug, rigid goggles + far strap, 2-wisp physics steam,
// upward-gaze eyelid lift (`gazeLift`), depth-map inner fur parallax, and soft-tissue mobility map (`mass.png`).
//   node avatars/coffee-rocker/build.mjs
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

import { packAvatar } from '../../src/avatar/pack.js';
import { decodePng } from '../../src/avatar/png.js';
import { writeAvatar } from '../tools/atlas.mjs';
import { bipedRig } from '../tools/biped.mjs';
import { blendByMask, defringe, featherMask, insidePolygon, keep, maskLayer, perimeterMask } from '../tools/cut.mjs';
import { addMass } from '../tools/mass.mjs';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const SOURCES = process.env.ROCKER_SOURCES ?? join(ROOT, 'tmp/avatar-rocker/sources');
const OUT = process.env.ROCKER_OUT ?? join(ROOT, 'examples/dialog-tour/assets/rocker');

const load = (name) => {
  const image = decodePng(readFileSync(join(SOURCES, `${name}.png`)));
  for (let i = 3; i < image.data.length; i += 4) {
    if (image.data[i] < 8) image.data[i] = 0;
    else if (image.data[i] >= 240) image.data[i] = 255;
  }
  return image;
};

// `register.mjs` outputs `scale` = parentPixelsPerLayerPixel (`size`); `packAvatar` expects `1 / size`.
const onCanvas = (image, size = 1, x = 0, y = 0) => ({ ...image, placement: { origin: [x, y], scale: 1 / size } });

const columns = (image, from, to) => {
  const data = new Uint8Array(image.data.length);
  for (let y = 0; y < image.height; y += 1) {
    const row = y * image.width * 4;
    data.set(image.data.subarray(row + from * 4, row + to * 4), row + from * 4);
  }
  return { ...image, data };
};

const dilateMask = (width, height, mask, radius = 2) => {
  const out = new Uint8Array(width * height);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      if (!mask[y * width + x]) continue;
      for (let dy = -radius; dy <= radius; dy += 1) {
        const ny = y + dy;
        if (ny < 0 || ny >= height) continue;
        for (let dx = -radius; dx <= radius; dx += 1) {
          const nx = x + dx;
          if (nx >= 0 && nx < width && dx * dx + dy * dy <= radius * radius) out[ny * width + nx] = 1;
        }
      }
    }
  }
  return out;
};

const completeIrises = (image) => {
  const data = new Uint8Array(image.data);
  const { width, height } = image;
  for (const [x0, x1] of [[380, 512], [512, 680]]) {
    let minY = height;
    for (let y = 460; y < 580; y += 1) {
      for (let x = x0; x < x1; x += 1) {
        if (data[(y * width + x) * 4 + 3] > 64 && y < minY) minY = y;
      }
    }
    const pivotY = minY + 4;
    for (let dy = 1; dy <= 28; dy += 1) {
      const srcY = pivotY + dy;
      const dstY = pivotY - dy;
      if (srcY >= height || dstY < 0) continue;
      for (let x = x0; x < x1; x += 1) {
        const srcI = (srcY * width + x) * 4;
        const dstI = (dstY * width + x) * 4;
        if (data[srcI + 3] > data[dstI + 3]) {
          data[dstI] = data[srcI];
          data[dstI + 1] = data[srcI + 1];
          data[dstI + 2] = data[srcI + 2];
          data[dstI + 3] = data[srcI + 3];
        }
      }
    }
  }
  return { ...image, data };
};

const makeGoggleShine = (width, height) => {
  const data = new Uint8Array(width * height * 4);
  const streaks = [
    { cx: 405, cy: 390, w: 20 },
    { cx: 442, cy: 390, w: 9 },
    { cx: 590, cy: 358, w: 18 },
    { cx: 622, cy: 358, w: 8 },
  ];
  for (let y = 310; y < 445; y += 1) {
    for (let x = 290; x < 700; x += 1) {
      let alpha = 0;
      for (const s of streaks) {
        const d = Math.abs((x - s.cx) + 0.55 * (y - s.cy));
        if (d < s.w) alpha = Math.max(alpha, Math.round(175 * (1 - d / s.w)));
      }
      if (alpha > 0) {
        const i = (y * width + x) * 4;
        data[i] = 255; data[i + 1] = 250; data[i + 2] = 240; data[i + 3] = alpha;
      }
    }
  }
  return { width, height, data };
};

const makeSecondarySteam = (primary, pivotX = 865, dx = -8, dy = -6, alphaScale = 0.58) => {
  const { width, height } = primary;
  const data = new Uint8Array(primary.data.length);
  for (let y = 0; y < height; y += 1) {
    const sy = y - dy;
    if (sy < 0 || sy >= height) continue;
    for (let x = 512; x < width; x += 1) {
      const sx = Math.round(2 * pivotX - (x - dx));
      if (sx < 512 || sx >= width) continue;
      const si = (sy * width + sx) * 4;
      const di = (y * width + x) * 4;
      data[di] = primary.data[si];
      data[di + 1] = primary.data[si + 1];
      data[di + 2] = primary.data[si + 2];
      data[di + 3] = Math.round(primary.data[si + 3] * alphaScale);
    }
  }
  return { width, height, data };
};

const arms = defringe(load('arms'), 2, ([r, g, b]) => r > 60 || g > 60 || b > 60);
const armR = columns(arms, 0, 512);
const armRFist = columns(defringe(load('arm-r-fist'), 2, ([r, g, b]) => r > 60 || g > 60 || b > 60), 0, 512);
const armRPoint = columns(defringe(load('arm-r-point'), 2, ([r, g, b]) => r > 60 || g > 60 || b > 60), 0, 512);
const armL = defringe(load('arm-l-mug'), 2, ([r, g, b]) => r > 60 || g > 60 || b > 60);
const handLMugFront = defringe(load('hand-l-mug-front'), 2, ([r, g, b]) => r > 60 || g > 60 || b > 60);
const makeQuad = (w = 8, h = 8) => ({ width: w, height: h, data: new Uint8Array(w * h * 4).fill(255) });

const torso = load('torso');
const head = load('head');
const mouthMask = load('mouth-mask');
const headSlight = blendByMask(head, load('head-slight'), mouthMask);
const headA = blendByMask(head, load('head-a'), mouthMask);
const headEe = blendByMask(head, load('head-ee'), mouthMask);
const headOh = blendByMask(head, load('head-oh'), mouthMask);
const noseSnout = maskLayer(head, featherMask(load('nose-mask'), { feather: 10 }));

const whites = load('eye-whites');
const strictSclera = new Uint8Array(whites.width * whites.height);
for (let y = 0; y < whites.height; y += 1) {
  for (let x = 0; x < whites.width; x += 1) {
    const i = (y * whites.width + x) * 4;
    if (whites.data[i + 3] > 128 && whites.data[i] - whites.data[i + 1] < 62 && whites.data[i + 1] > 105 && whites.data[i] > 120) {
      strictSclera[y * whites.width + x] = 1;
    }
  }
}
const scleraMask = dilateMask(whites.width, whites.height, strictSclera, 2);
const irises = completeIrises(load('irises'));
const lids = load('lids');
const brows = load('brows-clean');

const gogglesFront = load('goggles-front');
const gogglesFar = load('goggles-far');
const lensPolyL = insidePolygon([[328, 408], [355, 368], [435, 356], [480, 378], [474, 412], [392, 430], [334, 426]]);
const lensPolyR = insidePolygon([[532, 356], [565, 334], [622, 340], [648, 364], [634, 380], [575, 376], [534, 368]]);
const eyewearLens = keep(gogglesFront, (x, y) => lensPolyL(x, y) || lensPolyR(x, y));
const eyewearShine = makeGoggleShine(gogglesFront.width, gogglesFront.height);
const depthMap = load('depth');

const { rig, skin } = bipedRig({
  id: 'coffee-rocker',
  name: 'Coffee Rocker',
  canvas: { width: 1024, height: 1536 },
  anchors: {
    head: { center: [500, 615], half: 275, muzzle: [535, 665, 180], pivot: [500, 860] },
    jawLift: 6,
    mouthCorner: [320, 625],
    eyes: { top: 490, shut: 550, gazeLift: 30 },
    eyewear: { rigid: true },
    'brow.r': { rect: [260, 400, 260, 110], inner: 'right' },
    'brow.l': { rect: [515, 395, 270, 110], inner: 'left' },
    torso: { center: 500, half: 260, chest: 860, waist: 1020, feet: 1380 },
    // Arm bases sit between `torso` (back body) and `head` (front face); hands/mug sit in front of `head`.
    'arm.r': {
      shoulder: [345, 795], elbow: [218, 895], wrist: [172, 795], hand: [180, 695],
      raiseAngle: 14, forearmRaiseAngle: -18, handRaiseAngle: 10, raiseY: 0,
      waveAngle: 10, forearmWaveAngle: -16, handWaveAngle: 10, waveY: 0,
    },
    'arm.l': {
      shoulder: [680, 795], elbow: [770, 910], wrist: [855, 815], hand: [850, 745],
      waveAngle: -10, forearmWaveAngle: 16, handWaveAngle: -10, waveY: 0,
    },
  },
  parts: {
    torso: onCanvas(torso, 1, 0.5, -1),
    head: {
      default: onCanvas(head, 1.004, -2, -1),
      slight: onCanvas(headSlight, 1.004, -2, -1),
      a: onCanvas(headA, 1.004, -2, -1),
    },
    'head.ee': onCanvas(headEe, 1.004, -2, -1),
    'head.oh': onCanvas(headOh, 1.004, -2, -1),
    snout: onCanvas(noseSnout, 1.004, -2, -1),
    'eye.whites': onCanvas(keep(whites, (x, y) => scleraMask[y * whites.width + x]), 1.04, -12.5, -30.7),
    'eye.rim': onCanvas(keep(whites, (x, y) => !strictSclera[y * whites.width + x]), 1.04, -12.5, -30.7),
    'eye.irises': onCanvas(irises, 1.003, -1.5, -2.8),
    'eye.glints': onCanvas(keep(irises, (_x, _y, [r, g, b]) => Math.min(r, g, b) > 190), 1.003, -1.5, -2.8),
    'eye.lids': onCanvas(lids, 0.944, 43.8, 11.2),
    'brow.r': onCanvas(columns(brows, 0, 525), 1, 0, 0),
    'brow.l': onCanvas(columns(brows, 525, brows.width), 1, 0, 0),
    'arm.r': onCanvas(armR, 1, 0, 0),
    'arm.l': onCanvas(armL, 1, 0, 0),
    'arm.r.front': onCanvas(armR, 1, 0, 0),
    'arm.l.front': onCanvas(handLMugFront, 1, 0, 0),
    eyewear: onCanvas(gogglesFront, 1, 0, 0),
    'eyewear.far': onCanvas(gogglesFar, 1, 0, 0),
    'eyewear.lens': onCanvas(eyewearLens, 1, 0, 0),
    'eyewear.shine': onCanvas(eyewearShine, 1, 0, 0),
  },
});

// 3 character-specific hand poses on `arm.r` & `arm.r.front`:
// driven by steady cue gesture `arm.r` (no rapid oscillation from `arm.r.wave`):
// default = relaxed fist, `point` while raising (`>= 0.25`), `horns` at full gesture (`>= 0.75`).
const armRFrameSwitch = { parameter: 'arm.r', steps: [[0.25, 'point'], [0.75, 'horns']] };
for (const layerId of ['art.arm.r', 'art.arm.r.front']) {
  const layer = rig.layers.find((l) => l.id === layerId);
  layer.frames = { default: null, horns: null, point: null };
  layer.frameSwitch = armRFrameSwitch;
  skin[layerId] = {
    default: onCanvas(armRFist, 1, 0, 0),
    horns: onCanvas(armR, 1, 0, 0),
    point: onCanvas(armRPoint, 1, 0, 0),
  };
}

// Place all goggles layers behind `art.brow.r` / `art.brow.l` (above `art.eye.lids`) so fluffy brows sit in front,
// and drive a subtle rigid spring bounce on the goggles from `brows.y` + `head.pitch` + `head.roll`.
const browR = rig.layers.find((l) => l.id === 'art.brow.r');
if (browR) {
  const baseOrder = browR.order;
  const goggleIds = ['art.eyewear.far', 'art.eyewear', 'art.eyewear.lens', 'art.eyewear.shine'];
  goggleIds.forEach((id, idx) => {
    const layer = rig.layers.find((l) => l.id === id);
    if (layer) layer.order = baseOrder - 0.8 + idx * 0.1;
  });
  rig.layers.sort((a, b) => a.order - b.order);
  rig.layers.forEach((l, idx) => { l.order = idx; });
}
rig.parameters.push({ id: 'eyewear.bump', min: -1, max: 1, default: 0, keys: [-1, 0, 1] });
rig.nodes.push({
  id: 'eyewear.physics',
  type: 'bone',
  parent: 'turn.eyewear',
  pivot: [500, 390],
  axes: ['brows.y', 'eyewear.bump'],
  keyforms: [-1, 0, 1].flatMap((by) => [-1, 0, 1].map((bump) => [
    1.5 * bump,
    0,
    -5 * Math.max(0, by) - 6 * bump,
    1,
    1,
  ])),
});
rig.physics.push({
  id: 'eyewear',
  inputs: [
    { parameter: 'brows.y', type: 'y', weight: 28 },
    { parameter: 'head.pitch', type: 'y', weight: 14 },
    { parameter: 'head.roll', type: 'x', weight: 10 },
  ],
  chain: { segments: 1, length: 45, direction: 90, gravity: 0, stiffness: 110, damping: 0.12 },
  outputs: [{ parameter: 'eyewear.bump', type: 'angle', segment: 0, scale: 0.08 }],
});
for (const id of ['art.eyewear.far', 'art.eyewear', 'art.eyewear.lens']) {
  const layer = rig.layers.find((l) => l.id === id);
  if (layer) layer.parent = 'eyewear.physics';
}
const shineNode = rig.nodes.find((n) => n.id === 'shine');
if (shineNode) shineNode.parent = 'eyewear.physics';

// Depth-map inner fur parallax on all head mouth layers
rig.parallax.push({
  id: 'head.depth',
  axes: ['head.yaw', 'head.pitch', 'breath'],
  keyforms: [-1, 0, 1].flatMap((yaw) => [-1, 0, 1].flatMap((pitch) => [0, 1].map((b) => [5 * yaw, -4 * pitch - 2 * b]))),
});
for (const layerId of ['art.head', 'art.head.ee', 'art.head.oh', 'art.snout']) {
  rig.layers.find((l) => l.id === layerId).parallax = { id: 'head.depth', source: 'depth', map: depthMap, root: [0, 0, 1] };
}

// Procedural WebGL2 vector/shader rising coffee steam (right before `art.arm.l.front` so wisps tuck behind the mug rim)
const armLFrontOrder = rig.layers.find((l) => l.id === 'art.arm.l.front').order;
for (const l of rig.layers) if (l.order >= armLFrontOrder) l.order += 1;
rig.layers.push({
  id: 'art.steam',
  order: armLFrontOrder,
  parent: 'hand.l',
  effect: { kind: 'steam', color: [0.68, 0.65, 0.63], speed: 0.42, curl: 1.45, density: 0.85, seed: 1.7 },
  frames: { default: null },
});
// 8x8 dummy atlas tile mapped to the exact [770, 440, 175, 255] plume rect above the mug rim
skin['art.steam'] = { default: { ...makeQuad(8, 12), placement: { origin: [770, 440], scale: 8 / 175 } } };

// Parametric fur-tip physics mask ONLY on the outer fur perimeter (face, eyes, mouth, goggles, arms stay 100% rigid)
const furTipMask = perimeterMask(head, { band: 52, bleed: 28, channel: 3 });
for (let i = 0; i < furTipMask.data.length; i += 4) {
  if (gogglesFront.data[i + 3] > 64) {
    furTipMask.data[i] = 0;
    furTipMask.data[i + 1] = 0;
    furTipMask.data[i + 2] = 0;
  }
}
addMass(rig, furTipMask, {
  bypassNodes: ['turn.eyewear', 'arm.r', 'arm.l'],
  motion: { x: 22, y: 16, swell: 12 },
});

const packed = packAvatar({ rig, skin });
writeAvatar(OUT, packed, { density: 1, widths: [1536, 1024] });
process.stdout.write(`${packed.avatar.id}: ${packed.avatar.layers.length} layers, atlas ${packed.atlas.width}x${packed.atlas.height}\n`);