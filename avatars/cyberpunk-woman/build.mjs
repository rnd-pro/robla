// Cyberpunk Bust (cyberpunk-woman-photorealistic-bust-03): the photorealistic cybernetic woman from the
// robla-site catalog, built as a waist-up master (1024x1536) decomposed by generated edits, a redrawn head
// group master registered onto it, and the standard upright rig (avatars/tools/biped.mjs) with a custom
// back-hair layer behind the torso.
//   node avatars/cyberpunk-woman/build.mjs
// Sources are read from tmp/avatar-cyberpunk/sources (or CYBER_SOURCES); avatar.json and the atlases go to
// tmp/avatar-cyberpunk/out (or CYBER_OUT: `examples/dialog-tour/assets/cyberpunk` for a tour page).
// Placements are register.mjs results against the parents named in the layer plan
// (tmp/avatar-cyberpunk/layer-plan.md); the eyepiece placement is a landmark similarity fit plus a rim
// alignment search, the lids placement a landmark fit (colour registration matches lid skin anywhere).
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

import { packAvatar } from '../../src/avatar/pack.js';
import { decodePng } from '../../src/avatar/png.js';
import { writeAvatar } from '../tools/atlas.mjs';
import { bipedRig } from '../tools/biped.mjs';
import { defringe, insidePolygon, keep } from '../tools/cut.mjs';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const SOURCES = process.env.CYBER_SOURCES ?? join(ROOT, 'tmp/avatar-cyberpunk/sources');
const OUT = process.env.CYBER_OUT ?? join(ROOT, 'tmp/avatar-cyberpunk/out');
/** Head group master on the body master: canvas units per head-master pixel is 600/1024, origin at x=212. */
const HEAD = { size: 600 / 1024, x: 212, y: 0 };
/** The head layer image (1024x1536, reframed by its generation) on the head master, from register.mjs. */
const HEADIMG = { size: 0.766, x: 120, y: -12.5 };

const load = (name) => {
  const image = decodePng(readFileSync(join(SOURCES, `${name}.png`)));
  for (let i = 3; i < image.data.length; i += 4) {
    if (image.data[i] < 8) image.data[i] = 0;
    else if (image.data[i] >= 240) image.data[i] = 255;
  }
  return image;
};
const onCanvas = (image, size = 1, x = 0, y = 0) => ({ ...image, placement: { origin: [x, y], scale: 1 / size } });
const onHead = (image, size = 1, x = 0, y = 0) =>
  onCanvas(image, HEAD.size * size, HEAD.x + HEAD.size * x, HEAD.y + HEAD.size * y);
const onHeadImg = (image, size = 1, x = 0, y = 0) =>
  onCanvas(image, HEAD.size * HEADIMG.size * size,
    HEAD.x + HEAD.size * (HEADIMG.x + HEADIMG.size * x),
    HEAD.y + HEAD.size * (HEADIMG.y + HEADIMG.size * y));
const columns = (image, from, to) => {
  const data = new Uint8Array(image.data.length);
  for (let y = 0; y < image.height; y += 1) {
    const row = y * image.width * 4;
    data.set(image.data.subarray(row + from * 4, row + to * 4), row + from * 4);
  }
  return { ...image, data };
};

const head = load('head');
const whites = load('whites');
const irisesGlinted = load('irises-glinted');
const brows = load('brows');
// The open-eye lid line, lash and winged liner: the dark strokes of the head image inside the eye band,
// outside the iris ellipses (the iris area itself belongs to the iris layer).
const eyeBoxes = [[394, 519], [638, 519]];
const eyeRim = keep(head, (x, y, [r, g, b]) => {
  if (x < 315 || x > 710 || y < 495 || y > 550 || Math.max(r, g, b) >= 110) return false;
  return eyeBoxes.every(([cx, cy]) => ((x - cx) / 32) ** 2 + ((y - cy) / 28) ** 2 > 1);
});
// The fringe strands crossing the eyepiece's outer edge, cut from the head image along their outline
// (head-image pixels; the same deformation as the head, drawn over the eyewear).
const snout = keep(head, insidePolygon([[744, 460], [816, 467], [835, 538], [802, 610], [764, 578], [751, 513]]));

const { rig, skin } = bipedRig({
  id: 'cyberpunk-woman',
  name: 'Cyberpunk Bust',
  canvas: { width: 1024, height: 1536 },
  anchors: {
    head: { center: [513, 283], half: 224, muzzle: [516, 343, 140], pivot: [515, 530] },
    jawLift: 6,
    mouthCorner: [473, 344],
    eyes: { top: 219, shut: 234 },
    'brow.r': { rect: [400, 172, 110, 52], inner: 'right' },
    'brow.l': { rect: [520, 172, 112, 52], inner: 'left' },
    torso: { center: 512, half: 280, chest: 567, waist: 1261, feet: 1536 },
    'arm.r': { shoulder: [199, 567], elbow: [177, 945], wrist: [101, 1341], hand: [130, 1527],
      raiseAngle: 30, forearmRaiseAngle: -12, handRaiseAngle: 8 },
    'arm.l': { shoulder: [823, 569], elbow: [843, 947], wrist: [914, 1341], hand: [894, 1530] },
    eyewear: { rigid: true },
  },
  parts: {
    // Pale fringe from the removed white background of the regenerated torso edit.
    torso: onCanvas(defringe(load('torso'), 2, ([r, g, b]) => Math.min(r, g, b) > 200)),
    head: {
      default: onHeadImg(head),
      slight: onHeadImg(load('head-slight')),
      a: onHeadImg(load('head-a')),
    },
    'head.ee': onHeadImg(load('head-ee')),
    'head.oh': onHeadImg(load('head-oh')),
    'eye.whites': onHead(whites),
    'eye.rim': onHeadImg(eyeRim),
    'eye.irises': onHead(load('irises')),
    'eye.glints': onHead(keep(irisesGlinted, (_x, _y, [r, g, b]) => Math.min(r, g, b) > 185)),
    'eye.lids': onHead(load('lids'), 0.7727, 121.4, 81.3),
    'brow.r': onHead(columns(brows, 0, 512), 0.994, 6.072, 1.608),
    'brow.l': onHead(columns(brows, 512, brows.width), 0.994, 6.072, 1.608),
    'arm.r': onCanvas(columns(load('arms'), 0, 512)),
    'arm.l': onCanvas(columns(load('arms'), 512, 1024)),
    eyewear: onHead(load('eyewear'), 0.3075, 416, 234),
    snout,
  },
});
skin['art.snout'].default = onHeadImg(snout);

// Back hair behind the torso: its own layer under a head-turn warp whose slide
// (back depth) fades out down the box, so the tips stay with the body.
const smooth = (from, to, v) => {
  const t = Math.min(1, Math.max(0, (v - from) / (to - from)));
  return t * t * (3 - 2 * t);
};
const hairRect = [250, -20, 520, 580];
rig.nodes.push({
  id: 'turn.hairback',
  type: 'warp',
  parent: 'neck',
  rect: hairRect,
  grid: { cols: 6, rows: 6 },
  axes: ['head.yaw', 'head.pitch'],
  keyforms: [-1, 0, 1].flatMap((yaw) => [-1, 0, 1].flatMap((pitch) => {
    const points = [];
    for (let r = 0; r <= 6; r += 1) {
      for (let c = 0; c <= 6; c += 1) {
        const x = hairRect[0] + (hairRect[2] * c) / 6;
        const y = hairRect[1] + (hairRect[3] * r) / 6;
        const u = (x - 513) / 224;
        const fade = 1 - smooth(0.55, 1, (y - hairRect[1]) / hairRect[3]);
        const depth = -3 + 5 * Math.max(0, 1 - 0.8 * u * u);
        points.push(Math.round(yaw * depth * fade * 10) / 10, Math.round(-pitch * 0.65 * depth * fade * 10) / 10);
      }
    }
    return [points];
  })),
});
for (const layer of rig.layers) layer.order += 1;
rig.layers.unshift({ id: 'art.hair-back', order: 0, parent: 'turn.hairback', frames: { default: null } });
// The jacket torso (with its shoulder straps and buckles) lies over the sleeve caps, as in the master:
// the standard order (arms over torso) hid the front harness under the sleeves at rest.
const frontOrder = ['art.hair-back', 'art.arm.r', 'art.arm.l', 'art.torso'];
rig.layers.sort((a, b) => {
  const rank = (l) => (frontOrder.includes(l.id) ? frontOrder.indexOf(l.id) : frontOrder.length + l.order);
  return rank(a) - rank(b);
});
rig.layers.forEach((layer, index) => { layer.order = index; });
skin['art.hair-back'] = { default: onCanvas(load('hair-back'), 0.987, 0.256, 0.634) };

// Responsive head framing (2026-12-06): head silhouette plus motion allowance, pupil line inside it.
rig.head = [275, -5, 480, 590];
rig.eyeLine = 226;

const packed = packAvatar({ rig, skin });
writeAvatar(OUT, packed, { density: 1, widths: [1536, 1024] });
process.stdout.write(`${packed.avatar.id}: ${packed.avatar.layers.length} layers, atlas ${packed.atlas.width}x${packed.atlas.height}\n`);
