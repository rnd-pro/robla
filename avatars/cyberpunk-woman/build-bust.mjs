// Cyberpunk Bust (cyberpunk-woman-photorealistic-bust-03) - one continuous bust master.
//
// Method (owner decisions 2026-12-08): a single generated bust is the ONLY art source, so every joint
// shares pixels with its neighbour and no seam can appear. The bust is cut, not redrawn:
//   head        - the bust above the jaw contour (hair below the jaw travels with the head)
//   torso       - the bust below (jaw - 60), so the neck runs up hidden under the face
//   eye.lids    - the same bust with closed eyes, composited back over the master everywhere except
//                 the eye band: blinking swaps in the whole head with shut lids, so no eye layer has to
//                 be separated from a photoreal face (the eyepiece stays part of the head)
//   mouths      - the same bust with four mouth shapes, each composited back over the master outside
//                 the mouth band
// Nothing here repaints art: the build cuts, composites, registers and packs.
//   node avatars/cyberpunk-woman/build.mjs
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

import { packAvatar } from '../../src/avatar/pack.js';
import { decodePng } from '../../src/avatar/png.js';
import { writeAvatar } from '../tools/atlas.mjs';
import { bipedRig } from '../tools/biped.mjs';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const SOURCES = process.env.CYBER_SOURCES ?? join(ROOT, 'tmp/avatar-cyberpunk/bust/sources');
const OUT = process.env.CYBER_OUT ?? join(ROOT, 'tmp/avatar-cyberpunk/out-bust');

const load = (name) => {
  const image = decodePng(readFileSync(join(SOURCES, `${name}.png`)));
  for (let i = 3; i < image.data.length; i += 4) {
    if (image.data[i] < 8) image.data[i] = 0;
    else if (image.data[i] >= 240) image.data[i] = 255;
  }
  return image;
};
// Fully transparent canvas-sized placeholder for rig roles this method does not separate.
const blank = () => ({ width: 1024, height: 1536, data: new Uint8Array(1024 * 1536 * 4) });
const onCanvas = (image) => ({ ...image, placement: { origin: [0, 0], scale: 1 } });

const head = load('head');
const torso = load('torso');
const lids = load('head-closed');

const { rig, skin } = bipedRig({
  id: 'cyberpunk-woman',
  name: 'Cyberpunk Bust',
  canvas: { width: 1024, height: 1536 },
  anchors: {
    // measured on the bust (qa-bust-anchors/anchors.txt)
    head: { center: [508, 470], half: 231, muzzle: [510, 731, 150], pivot: [511, 879] },
    jawLift: 6,
    mouthCorner: [417, 733],
    eyes: { top: 470, shut: 500 },
    'brow.r': { rect: [330, 424, 120, 46], inner: 'right' },
    'brow.l': { rect: [560, 424, 124, 46], inner: 'left' },
    torso: { center: 512, half: 280, chest: 1091, waist: 1402, feet: 1536 },
    'arm.r': { shoulder: [48, 1104], elbow: [-40, 1240], wrist: [-120, 1420], hand: [-150, 1500],
      raiseAngle: 30, forearmRaiseAngle: -12, handRaiseAngle: 8 },
    'arm.l': { shoulder: [975, 1108], elbow: [1050, 1240], wrist: [1120, 1420], hand: [1150, 1500],
      raiseAngle: 30, forearmRaiseAngle: -12, handRaiseAngle: 8 },
  },
  parts: {
    torso: onCanvas(torso),
    head: { default: onCanvas(head), slight: onCanvas(load('mouth-slight')), a: onCanvas(load('mouth-a')) },
    'head.ee': onCanvas(load('mouth-ee')),
    'head.oh': onCanvas(load('mouth-oh')),
    // Roles the standard rig requires but this method does not separate: the eyes, brows and the
    // eyepiece live inside the head image, and blinking swaps in the closed-eye head instead.
    'eye.whites': blank(),
    'eye.irises': blank(),
    'eye.lids': onCanvas(lids),
    'brow.r': blank(),
    'brow.l': blank(),
    'arm.r': blank(),
    'arm.l': blank(),
  },
});

// Roles this method does not separate (eyes, brows and arms live inside the head/torso or are out of
// frame) are dropped from the rig: the engine keeps their bones but no empty layer is packed.
for (const id of ['art.eye.whites', 'art.eye.irises', 'art.brow.r', 'art.brow.l', 'art.arm.r', 'art.arm.l']) {
  rig.layers = rig.layers.filter((l) => l.id !== id);
  delete skin[id];
}
rig.layers.forEach((layer, index) => { layer.order = index; });

// The closed-eye head is a whole head: it must follow the head turn, not the eye depth.
for (const id of ['art.eye.lids']) {
  const layer = rig.layers.find((l) => l.id === id);
  if (layer) layer.parent = 'turn.head';
}
// Responsive head framing: head silhouette with motion allowance, pupil line inside it.
rig.head = [250, 0, 520, 900];
rig.eyeLine = 482;

const packed = packAvatar({ rig, skin, atlasWidth: 4096 });
writeAvatar(OUT, packed, { density: 1, widths: [1536, 1024] });
process.stdout.write(`${packed.avatar.id}: ${packed.avatar.layers.length} layers, atlas ${packed.atlas.width}x${packed.atlas.height}\n`);
