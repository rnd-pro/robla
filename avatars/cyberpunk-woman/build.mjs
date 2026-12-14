// Cyberpunk Woman (cyberpunk-woman) - a layered photoreal human (skills/robla/photoreal-human.md "Layered human"): the
// approved master kept pixel for pixel, extended to her hands, with her arms relaxed at her sides (generated edits),
// and cut into every part a real head and body keep apart. Face base, mouth, nose, eyes, brows, ear, hoop, visor, hair
// masses and pink strands each move at their own depth (avatars/tools/human-rig.mjs); her arms bend at shoulder, elbow
// and wrist: the greeting lifts her right hand a little, explaining and offering are small motions of the forearms; the
// pink neon of her implant, visor and shoulder chevrons flares in a custom gesture.
// Sources are read from tmp/avatar-cyberpunk (or CYBER_SOURCES), her character folder (see sources.mjs). avatar.json,
// the atlases and master.png go to tmp/avatar-cyberpunk/out (or CYBER_OUT).
//   node avatars/cyberpunk-woman/build.mjs
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

import { packAvatar } from '../../src/avatar/pack.js';
import { encodePng } from '../../src/avatar/png.js';
import { writeAvatar } from '../tools/atlas.mjs';
import { humanRig, photorealMoods, photorealPendantChain } from '../tools/human-rig.mjs';
import { cutBody, restFrame } from './body.mjs';
import { ARMS, BROWS, EAR, EYES, HEAD, NECK, TORSO } from './geometry.mjs';
import { cutHair, hairMask } from './hair.mjs';
import { cutHead, withoutVisor } from './head.mjs';
import { CANVAS, readSources } from './sources.mjs';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const SOURCES = process.env.CYBER_SOURCES ?? join(ROOT, 'tmp/avatar-cyberpunk');
const OUT = process.env.CYBER_OUT ?? join(ROOT, 'tmp/avatar-cyberpunk/out');

/**
 * The head turns as a rigid rotation of its proxy (headRotation in rig-nodes.mjs): degrees at a full input, the brow
 * line, the skull's top under the hair and the chin.
 */
const ROTATION = {
  yaw: 7,
  pitch: 3.5,
  brow: 420,
  top: 190,
  chin: 960,
  bodyFollow: 0.15,
};
/** The neck bends from the chin (it turns with the head there) down to the collar, which the body holds. */
const NECK_BEND = {
  x: (NECK.sides[0] + NECK.sides[1]) / 2,
  half: (NECK.sides[1] - NECK.sides[0]) / 2,
  top: 960,
  base: 1150,
};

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
/** Her right forearm comes forward a little while she explains, the head tilted a little toward it. */
const EXPLAIN = {
  durationMs: 2600,
  tracks: {
    'arm.r': [
      [0, 0],
      [0.2, 0.6],
      [0.5, 0.45],
      [0.8, 0.6],
      [1, 0],
    ],
    'head.roll': [
      [0, 0],
      [0.25, -0.25],
      [0.8, -0.25],
      [1, 0],
    ],
  },
};
/** Her left forearm comes forward, the hand offered toward the listener, her body turned a little to it. */
const OFFER = {
  durationMs: 2400,
  tracks: {
    'arm.l.wave': [
      [0, 0],
      [0.25, -0.7],
      [0.8, -0.7],
      [1, 0],
    ],
    'body.yaw': [
      [0, 0],
      [0.25, -0.2],
      [0.8, -0.2],
      [1, 0],
    ],
  },
};

const { master, edits } = readSources(SOURCES);
const plain = withoutVisor(master, edits);
const hair = hairMask(plain, edits);
const head = cutHead(master, edits, hair);
const hairs = cutHair(plain, edits, hair, master, head.faceMask);
// At rest her arms hang relaxed: the rig follows the master with those arms.
const frame = restFrame(master, edits);
const body = cutBody(frame, edits, head.jaw);

/**
 * Her arms at rest bend a little at shoulder, elbow and wrist: the greeting (arm.r) brings her right forearm forward
 * and lifts the hand; her left forearm comes forward as far when the wave input turns it inward (the offer), and a mood's
 * or the speech beat's small waves sway both. Past these angles a hand leaves the canvas at her side.
 */
const ARM_ANGLES = {
  r: {
    raiseAngle: 3,
    forearmRaiseAngle: -26,
    handRaiseAngle: -12,
    waveAngle: 2,
    forearmWaveAngle: 6,
    handWaveAngle: 8,
  },
  l: {
    waveAngle: -2,
    forearmWaveAngle: -22,
    handWaveAngle: -10,
    inwardScale: 1,
  },
};
const armAnchors = (side) => {
  let { shoulder, elbow, wrist, hand } = ARMS[side];
  return {
    shoulder,
    elbow,
    wrist,
    hand,
    behind: false,
    ...ARM_ANGLES[side],
  };
};

const { rig, skin } = humanRig({
  id: 'cyberpunk-woman',
  name: 'Cyberpunk Woman',
  canvas: CANVAS,
  master: frame,
  mouthMechanics: 'anatomical',
  anchors: {
    head: {
      ...HEAD,
      rect: [360, 0, 1060, 1180],
      rotation: ROTATION,
    },
    neck: NECK_BEND,
    mouthCorner: [858, 832],
    // Her drawn smile and open mouths carry the shapes: the corners only lean into them.
    mouthPull: 0.25,
    eyes: {
      top: EYES.top,
      shut: EYES.shut,
      squint: 0.12,
      // Her upper lids follow the irises up, so a look upward never rolls the eyes under the lids.
      gazeLift: 5,
    },
    'brow.r': BROWS.r,
    'brow.l': BROWS.l,
    torso: TORSO,
    'arm.r': armAnchors('r'),
    'arm.l': armAnchors('l'),
  },
  parts: {
    torso: body.torso,
    'arm.r': body['arm.r'],
    'arm.l': body['arm.l'],
    face: head.face,
    mouth: {
      default: head.mouths.default,
      slight: head.mouths.slight,
      a: head.mouths.a,
    },
    'mouth.ee': head.mouths.ee,
    'mouth.oh': head.mouths.oh,
    'mouth.smile': head.mouths.smile,
    'eye.whites': head.eyes.whites,
    'eye.irises': head.eyes.irises,
    'eye.glints': head.eyes.glints,
    'eye.rim': head.eyes.rim,
    'eye.lids': head.eyes.lids,
    'brow.r': head.brows.r,
    'brow.l': head.brows.l,
    eyewear: head.visor,
    nose: head.nose,
  },
  ears: [
    {
      id: 'ear.r',
      image: head.ear,
    },
  ],
  pendants: [
    {
      id: 'hoop',
      image: head.hoop,
      pivot: EAR.piercing,
      on: 'ear.r',
      swing: 14,
      ...photorealPendantChain(),
    },
  ],
  hair: hairs,
});

// Her catchlights are broad window reflections on the iris's top, next to the upper lid (the rig's default keeps a glint
// nearly still, which leaves them on the white): they move with the iris aside and down; up they rise a third as far,
// staying on the iris (it rises past them) instead of a light line under the lid.
const GLINT_UP = 0.3;
rig.nodes.find((node) => node.id === 'glint').keyforms = rig.nodes.find((node) => node.id === 'gaze').keyforms
  .map(([angle, x, y, scaleX, scaleY]) => [angle, x, y < 0 ? y * GLINT_UP : y, scaleX, scaleY]);

// The neon: an added glow over the implant (with the face), the visor (with it) and the chevrons (with the body).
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
const torsoLayer = rig.layers.find((layer) => layer.id === 'art.torso');
const glows = [
  ['art.glow.body', 'art.torso', { parent: torsoLayer.parent, ...(torsoLayer.bind && { bind: torsoLayer.bind }) }, body.glows.body],
  ['art.glow.face', 'art.face', { parent: 'turn.head' }, body.glows.face],
  ['art.glow.visor', 'art.eyewear', { parent: 'turn.eyewear' }, body.glows.visor],
];
for (let [id, after, placement, image] of glows) {
  rig.layers.splice(rig.layers.findIndex((layer) => layer.id === after) + 1, 0, {
    id,
    ...placement,
    order: 0,
    frames: { default: null },
    blend: 'add',
    opacity: flare,
  });
  skin[id] = { default: image };
}
rig.layers.forEach((layer, order) => {
  layer.order = order;
});

rig.gestures = {
  custom: {
    'neon-flare': NEON_FLARE,
    nod: NOD,
    explain: EXPLAIN,
    offer: OFFER,
  },
};
// Responsive head framing: the head with its hair and motion allowance, and the eye line inside it.
rig.head = [380, 40, 1020, 1000];
rig.eyeLine = 584;
rig.moods = photorealMoods(rig.moods);

// Mouth frames swap for one another: aligned, the scaled atlas copies sample them alike and the lips do not flicker.
const packed = packAvatar({
  rig,
  skin,
  atlasWidth: 4096,
  align: 8,
});
writeAvatar(OUT, packed, {
  density: 1,
  widths: [2048, 1024],
});
writeFileSync(join(OUT, 'master.png'), encodePng(master));
process.stdout.write(`${packed.avatar.id}: ${packed.avatar.layers.length} layers, atlas ${packed.atlas.width}x${packed.atlas.height}\n`);
