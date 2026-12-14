// The rig of a layered human (skills/robla/photoreal-human.md "Layered human"): the standard upright rig (biped.mjs)
// with every part a realistic head and body keep apart moving on its own. The face base, mouth, nose, ears, hair
// masses and coloured strands each turn with the head at their own depth (real parallax between separate layers, not
// one image bent by a depth map); hair masses and strands swing on their own physics chains, a pendant (an earring)
// swings from its piercing, the neck bends between head and body, and a hand may switch to gesture poses drawn as their
// own layers, each with its own shoulder and wrist.
//
// Images are canvas-sized. `parts` takes the bipedRig roles; the head roles are drawn as follows:
// - face: the head without its mouth (the closed mouth is the mouth's `default` frame), single image;
// - mouth { default, slight, a }, mouth.ee, mouth.oh, mouth.smile (optional, the closed smile of a smiling mood): mouth
//   patches with the skin around them, feathered into the face;
// - nose, neck (from the jaw to the collar: bends from the head to the body), ears [{ id, image, depth, behind }];
// - hair: { back: { image, depth, root, tip }, parts: [{ id, image, depth, root, tip, swing, stiffness, hangs }] }:
//   the back hair behind the body and every hair part in front of the face; `root` and `tip` [x, y] give the line the
//   part bends along, `hangs` [r0, r1] lets a long part follow the head within r0 of the head's centre and the body past r1;
// - pendants [{ id, image, pivot, swing, stiffness, damping }] (an earring on its piercing, in front of the ears and
//   hair; its chain's stiffness and damping default to PENDANT_CHAIN, a motion profile may set its own);
// - poses { 'arm.r': [{ id, image, from, pivot, wrist, toward, hand, hold, lift, wave }], 'arm.l': [...] }: hand
//   gestures drawn as their own arms, shown while the arm's input is at least `from` (and under the next pose's); each
//   swings into place about its `pivot` (the shoulder) from `lift` degrees out while the input rises past `from`, and
//   its hand (`hand` canvas units long from `wrist`, pointing `toward`) turns by `wave` degrees with the arm's wave;
//   `hold` planes [x, y, dx, dy] keep what lies past them still with the arm (a shoulder beside a raised hand). The
//   right arm's input is `arm.r` (the greeting), the left arm's `arm.l.raise`, which the avatar's own gestures drive.
// Anchors as for bipedRig; `head.depths` may also replace HUMAN_DEPTHS. With `head.rotation` (bipedRig) every part
// turns at its group's depth in the rotating head instead (ROTATION_GROUPS: ear, hair, hairBack, nose, mouth), and
// their own `depth` values are not used.

import { readFileSync } from 'node:fs';

import { AVATAR_MOODS } from '../../src/avatar/moods.js';
import { bipedRig } from './biped.mjs';
import { combinations, headRotation, headTurnOffset, nodeBuilders, smooth } from './rig-nodes.mjs';

let traitDefaults = (file) => JSON.parse(readFileSync(new URL(`../../catalog/traits/${file}`, import.meta.url), 'utf8')).defaults;

/** Depths of the parts this rig adds, as bipedRig's DEPTHS: [slide, curve, muzzle] canvas units at a full turn. */
export const HUMAN_DEPTHS = {
  hairBack: [-4, 6, 0],
  ear: [0, 10, 0],
  mouth: [7, 14, 16],
  nose: [10, 14, 22],
  // Hair in front lies on the head and turns with it.
  hair: [6, 14, 4],
};

/** The chain of a pendant (an earring) without a motion profile's values. */
export const PENDANT_CHAIN = Object.freeze({
  stiffness: 22,
  damping: 0.08,
});

/** A pendant's chain in the photoreal motion profile (trait/motion-photoreal-human): it settles without swinging far. */
export function photorealPendantChain() {
  let { stiffness, damping } = traitDefaults('motion-photoreal-human@1.0.0.json').pendantChain;
  return {
    stiffness,
    damping,
  };
}

/**
 * An avatar's `moods` entry in the photoreal motion profile (trait/speech-mood-arbitration): every state, the
 * engine's and the avatar's own, keeps only its `speakingSmile` share of the smile while a phrase plays.
 *
 * @param {Record<string, object>} [moods] the avatar's own mood values
 */
export function photorealMoods(moods = {}) {
  let { speakingSmile, smileReturnMs } = traitDefaults('speech-mood-arbitration@1.0.0.json').moods;
  let states = new Set([
    ...Object.keys(AVATAR_MOODS),
    ...Object.keys(moods),
  ]);
  return Object.fromEntries([...states].map((state) => [state, {
    ...moods[state],
    speakingSmile,
    smileReturnMs,
  }]));
}

/** Layers back to front; a role not listed keeps its place after the one before it. */
const ORDER = [
  'hair.back', 'arm.far', 'torso', 'neck', 'torso.front', 'arm.near', 'ear.behind', 'face', 'mouth', 'eye',
  'nose', 'brow', 'hair', 'strand', 'eyewear', 'ear.front', 'pendant',
];
/** The canvas rectangle of an image's visible pixels, grown by `pad`. */
const boundsOf = ({ width, height, data }, pad) => {
  let [x0, y0, x1, y1] = [width, height, -1, -1];
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      if (data[(y * width + x) * 4 + 3] < 4) continue;
      x0 = Math.min(x0, x);
      x1 = Math.max(x1, x);
      y0 = Math.min(y0, y);
      y1 = Math.max(y1, y);
    }
  }
  return [x0 - pad, y0 - pad, x1 - x0 + 1 + 2 * pad, y1 - y0 + 1 + 2 * pad];
};
const union = ([ax, ay, aw, ah], [bx, by, bw, bh]) => {
  let [x0, y0] = [Math.min(ax, bx), Math.min(ay, by)];
  return [x0, y0, Math.max(ax + aw, bx + bw) - x0, Math.max(ay + ah, by + bh) - y0];
};

const rankOf = (id, kinds) => {
  let role = id.replace(/^art\./, '');
  let kind = kinds.get(role) ?? (role.startsWith('eye.') ? 'eye'
    : role.startsWith('brow.') ? 'brow'
      : role.startsWith('eyewear') ? 'eyewear'
        : role.startsWith('mouth') ? 'mouth' : role);
  let rank = ORDER.indexOf(kind);
  return rank < 0 ? ORDER.length : rank;
};

/**
 * @param {Object} options
 * @param {string} options.id
 * @param {string} options.name
 * @param {{ width: number, height: number }} options.canvas
 * @param {any} options.anchors bipedRig anchors
 * @param {Record<string, any>} options.parts bipedRig roles plus face, mouth*, nose, neck (see the header)
 * @param {{ id: string, image: any, depth?: number[], behind?: boolean }[]} [options.ears]
 * @param {{ back?: any, parts?: any[] }} [options.hair]
 * @param {{ id: string, image: any, pivot: number[], swing?: number, stiffness?: number, damping?: number }[]} [options.pendants]
 * @param {Record<string, any[]>} [options.poses]
 * @param {any} [options.master]
 * @param {'independent' | 'jaw' | 'anatomical'} [options.mouthMechanics]
 */
export function humanRig({ id, name, canvas, anchors, parts, ears = [], hair = {}, pendants = [], poses = {}, master = null, mouthMechanics = 'anatomical' }) {
  // A pose swings into place over `span` of its input past `from`, then holds until the next pose's `from`.
  let spanOf = (list, n) => Math.min(0.15, ((list[n + 1]?.from ?? 1) - list[n].from) / 2);
  let poseSteps = (side) => (poses[side] ?? []).flatMap(({ from }, n, list) => [from - 0.001, from, from + spanOf(list, n)]);
  let { rig, skin } = bipedRig({
    id,
    name,
    canvas,
    anchors,
    master,
    mouthMechanics,
    parameterKeys: {
      ...(poses['arm.r'] && { 'arm.r': [0, ...poseSteps('arm.r'), 1] }),
      ...(parts['mouth.smile'] && { 'eyes.smile': [0, 0.499, 0.5, 1] }),
    },
    parts: {
      ...parts,
      head: parts.mouth,
      'head.ee': parts['mouth.ee'],
      'head.oh': parts['mouth.oh'],
    },
  });
  let unitX = canvas.width / 1024;
  let turnUnit = unitX * (anchors.head.turn ?? 1);
  let { head } = anchors;
  let depthOf = (name) => head.depths?.[name] ?? HUMAN_DEPTHS[name];
  let rotation = head.rotation ? headRotation(head, head.rotation) : null;
  if (poses['arm.l']) rig.parameters.push({ id: 'arm.l.raise', min: 0, max: 1, default: 0, keys: [0, ...poseSteps('arm.l'), 1] });
  let { keysOf, bone, warp } = nodeBuilders(rig.parameters);
  let kinds = new Map();
  let nodes = [];
  let layers = [];
  let physics = [];
  let parallax = [];
  let add = (layer, kind, image) => {
    kinds.set(layer.id, kind);
    layers.push({ frames: { default: null }, ...layer, id: `art.${layer.id}` });
    skin[`art.${layer.id}`] = { default: image };
  };
  // A warp moves only the points inside its rectangle: each covers the head and the whole of its own layer.
  let pad = 60 * unitX;
  let headRect = head.rect ?? [head.center[0] - head.half * 1.35, head.center[1] - head.half * 1.35, head.half * 2.7, head.half * 2.7];
  // A part turns at its group's depth in a rotating head (see headRotation), or by its own depth's slides.
  let turn = (node, group, depth, image = null) => {
    let rect = image ? union(headRect, boundsOf(image, pad)) : headRect;
    let grid = rotation ? 12 : 6;
    nodes.push(warp(node, 'neck', rect, grid, grid, ['head.yaw', 'head.pitch'], rotation ? rotation.offset(group) : headTurnOffset(head, turnUnit, depth)));
    return node;
  };
  let chain = (key, { stiffness = 14, damping = 0.12, length = 80 } = {}) => {
    rig.parameters.push({ id: key, min: -1, max: 1, default: 0, keys: [-1, 0, 1] });
    physics.push({
      id: key,
      inputs: [
        { parameter: 'head.yaw', type: 'x', weight: 30 },
        { parameter: 'body.yaw', type: 'x', weight: 40 },
        { parameter: 'head.roll', type: 'angle', weight: 10 },
        { parameter: 'head.pitch', type: 'y', weight: 16 },
        { parameter: 'breath', type: 'y', weight: -6 },
      ],
      chain: { segments: 1, length, stiffness, damping },
      outputs: [{ parameter: key, type: 'angle', segment: 0, scale: 0.05 }],
    });
    return key;
  };
  // A part that bends along root -> tip: nothing moves at the root, the swing grows to `swing` canvas units at the tip.
  let bend = (node, parent, { image, root, tip, swing = 14 }, input) => {
    let [x0, y0] = root;
    let [x1, y1] = tip;
    let length = Math.hypot(x1 - x0, y1 - y0);
    nodes.push(warp(node, parent, boundsOf(image, pad), 5, 6, [input], (x, y, v) => {
      let t = ((x - x0) * (x1 - x0) + (y - y0) * (y1 - y0)) / (length * length);
      let reach = smooth(0, 1, t) * unitX * swing * v[input];
      // Perpendicular to the part's line: a sideways swing that lifts a little toward the tip.
      return [reach * ((y1 - y0) / length), -reach * ((x1 - x0) / length) * 0.35];
    }));
    return node;
  };
  let hangs = (node, near) => (near ? { bind: [[node, { near: [...head.center, ...near] }], ['torso', 'rest']] } : {});

  if (hair.back) {
    let { image, depth = depthOf('hairBack'), root, tip, swing = 10, stiffness = 9, near } = hair.back;
    let node = bend('bend.hair.back', turn('turn.hair.back', 'hairBack', depth, image), { image, root, tip, swing }, chain('hair.back.sway', { stiffness }));
    add({ id: 'hair.back', parent: node, ...hangs(node, near) }, 'hair.back', image);
    parallax.push(shift('skin.hair.back', ['head.yaw', 'hair.back.sway'], (v) => [-3 * v['head.yaw'] + 4 * v['hair.back.sway'], 0]));
    layers.at(-1).parallax = { id: 'skin.hair.back', root: [0.1, 0.7, 0] };
  }
  for (let part of hair.parts ?? []) {
    let { depth = part.behind ? depthOf('hairBack') : depthOf('hair'), stiffness = 14, near, strand = false } = part;
    let node = bend(`bend.hair.${part.id}`, turn(`turn.hair.${part.id}`, part.behind ? 'hairBack' : 'hair', depth, part.image), part, chain(`hair.${part.id}.sway`, { stiffness, length: part.length ?? 80 }));
    add({ id: `hair.${part.id}`, parent: node, ...hangs(node, near) }, part.behind ? 'hair.back' : strand ? 'strand' : 'hair', part.image);
    parallax.push(shift(`skin.hair.${part.id}`, ['head.yaw', `hair.${part.id}.sway`], (v) => [3 * v['head.yaw'] + 3 * v[`hair.${part.id}.sway`], 0]));
    layers.at(-1).parallax = { id: `skin.hair.${part.id}`, root: [0.1, 0.7, 0] };
  }
  for (let ear of ears) {
    let node = turn(`turn.${ear.id}`, 'ear', ear.depth ?? depthOf('ear'), ear.image);
    add({ id: ear.id, parent: node }, ear.behind ? 'ear.behind' : 'ear.front', ear.image);
  }
  for (let pendant of pendants) {
    let input = chain(`${pendant.id}.swing`, {
      stiffness: pendant.stiffness ?? PENDANT_CHAIN.stiffness,
      damping: pendant.damping ?? PENDANT_CHAIN.damping,
      length: 40,
    });
    let parent = ears.find((ear) => ear.id === pendant.on) ? `turn.${pendant.on}` : 'turn.head';
    // The chain's angle and the bone's turn the opposite way (as bipedRig's arms): the pendant trails the head.
    nodes.push(bone(`pendant.${pendant.id}`, parent, pendant.pivot, [input], (v) => ({ angle: -(pendant.swing ?? 16) * v[input] })));
    add({ id: pendant.id, parent: `pendant.${pendant.id}` }, 'pendant', pendant.image);
  }
  if (parts.nose) add({ id: 'nose', parent: turn('turn.nose', 'nose', depthOf('nose'), parts.nose) }, 'nose', parts.nose);
  if (parts.neck) {
    let [nx, ny] = head.pivot;
    let placement = rotation && anchors.neck
      ? { parent: 'neck.bend' }
      : { parent: 'torso', bind: [['neck', { near: [nx, ny - head.half * 0.25, head.half * 0.2, head.half * 0.75] }], ['torso', 'rest']] };
    add({ id: 'neck', ...placement }, 'neck', parts.neck);
  }

  // The mouth: bipedRig's head frames are the mouth patches; they turn at the mouth's own depth, over the face base.
  let mouthTurn = turn('turn.mouth', 'mouth', depthOf('mouth'));
  rig.nodes.find((node) => node.id === 'mouth.corner').parent = mouthTurn;
  for (let layer of rig.layers) {
    if (!/^art\.head(\.|$)/.test(layer.id)) continue;
    let renamed = layer.id.replace(/^art\.head/, 'art.mouth');
    skin[renamed] = skin[layer.id];
    delete skin[layer.id];
    layer.id = renamed;
  }
  let mouthParent = rig.layers.find((layer) => layer.id === 'art.mouth').parent;
  if (parts['mouth.smile']) {
    // The closed smile replaces the closed mouth while a smiling mood lifts the corners: the mouth closed and wide
    // (mouth.form at least 0.5) and the eyes smiling (eyes.smile at least 0.5). A vowel passing a wide form between
    // syllables does not smile, and while a phrase plays the engine lowers the mood's smile (its speakingSmile).
    let closed = rig.layers.find((layer) => layer.id === 'art.mouth');
    let mouthAxes = closed.opacity.axes;
    let mouthKey = (v) => mouthAxes.map((axis) => v[axis]).join();
    let closedAt = new Map(combinations(mouthAxes, keysOf).map((v, n) => [mouthKey(v), closed.opacity.keyforms[n][0]]));
    let axes = [
      ...mouthAxes,
      'eyes.smile',
    ];
    let shown = (v) => v['mouth.open'] < 0.15 && v['mouth.form'] >= 0.5 && v['eyes.smile'] >= 0.5;
    for (let input of ['mouth.form', 'eyes.smile']) {
      if (!keysOf(input).includes(0.499)) throw new Error(`${id}: ${input} needs a step at 0.5 for the smile`);
    }
    closed.opacity = {
      axes,
      keyforms: combinations(axes, keysOf).map((v) => [shown(v) ? 0 : closedAt.get(mouthKey(v))]),
    };
    layers.push({ id: 'art.mouth.smile', parent: mouthParent, frames: { default: null }, opacity: { axes, keyforms: combinations(axes, keysOf).map((v) => [shown(v) ? 1 : 0]) } });
    kinds.set('mouth.smile', 'mouth');
    skin['art.mouth.smile'] = { default: parts['mouth.smile'] };
  }
  add({ id: 'face', parent: 'turn.head' }, 'face', parts.face);

  for (let side of ['r', 'l']) {
    let list = poses[`arm.${side}`];
    if (!list) continue;
    let input = side === 'r' ? 'arm.r' : 'arm.l.raise';
    let wave = `arm.${side}.wave`;
    let rest = rig.layers.find((layer) => layer.id === `art.arm.${side}`);
    let froms = [...list.map(({ from }) => from), 2];
    rest.opacity = { axes: [input], keyforms: keysOf(input).map((v) => [v < froms[0] ? 1 : 0]) };
    list.forEach((pose, n) => {
      let lift = pose.lift ?? 10;
      let { wrist, toward = [0, -1] } = pose;
      let size = pose.hand ?? 0.3 * Math.hypot(wrist[0] - pose.pivot[0], wrist[1] - pose.pivot[1]);
      let [dx, dy] = toward.map((d) => d / Math.hypot(...toward));
      let arm = bone(`pose.${pose.id}`, 'torso', pose.pivot, [input], (v) => ({
        // Coming in from the pose before it, the arm still swings toward this one.
        angle: (side === 'r' ? 1 : -1) * lift * (1 - smooth(pose.from, pose.from + spanOf(list, n), v[input])),
      }));
      let hand = bone(`pose.${pose.id}.hand`, arm.id, wrist, [wave], (v) => ({ angle: (pose.wave ?? 12) * v[wave] }));
      nodes.push(arm, hand);
      add({
        id: pose.id,
        parent: arm.id,
        // The hand: around its middle, a hand's length past the wrist; a plane through the wrist would also take an
        // arm that folds back past it (a raised palm, an offered hand beside the elbow).
        // `hold` planes [x, y, dx, dy] keep what lies past them with the arm (a shoulder beside a raised hand).
        bind: [
          ...(pose.hold ?? []).map(([px, py, hx, hy]) => [arm.id, { past: [px, py, hx, hy, 16 * unitX] }]),
          [hand.id, { near: [wrist[0] + dx * size * 0.5, wrist[1] + dy * size * 0.5, size * 0.9, size * 1.35] }],
          [arm.id, 'rest'],
        ],
        opacity: { axes: [input], keyforms: keysOf(input).map((v) => [v >= pose.from && v < froms[n + 1] ? 1 : 0]) },
      }, 'arm.near', pose.image);
    });
  }

  for (let layer of rig.layers) {
    let role = layer.id.replace(/^art\./, '');
    if (role === 'torso') kinds.set(role, 'torso');
    else if (role === 'torso.front') kinds.set(role, 'torso.front');
    else if (/^arm\.[rl]$/.test(role)) kinds.set(role, 'arm.near');
  }
  rig.nodes.push(...nodes);
  rig.physics.push(...physics);
  rig.parallax.push(...parallax);
  let all = [...rig.layers, ...layers];
  let indexed = all.map((layer, n) => ({ layer, n, rank: rankOf(layer.id, kinds) }));
  indexed.sort((a, b) => a.rank - b.rank || a.n - b.n);
  rig.layers = indexed.map(({ layer }, order) => ({ ...layer, order }));
  for (let layerId of Object.keys(skin)) if (!rig.layers.some((layer) => layer.id === layerId)) delete skin[layerId];
  return { rig, skin };

  function shift(key, axes, offset) {
    return {
      id: key,
      axes,
      keyforms: combinations(axes, keysOf).map((v) => offset(v).map((value) => Math.round(value * unitX * 100) / 100)),
    };
  }
}
