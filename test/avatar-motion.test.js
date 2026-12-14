// An avatar's motion as data (src/avatar/motion.js): its own steering and limits within bounds, tuned by overrides,
// and the motion checks: a part on a chain that leads a turn (motion.order) and the background showing through the
// figure at the limits of its motion (motion.limits).

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { humanRig } from '../avatars/tools/human-rig.mjs';
import {
  applyOverrides,
  checkAvatar,
  createOverrides,
  describeOverrides,
  limitInputs,
  MOTION_TUNING,
  resolveMotion,
  setOverride,
  STEERED,
  validateAvatar,
  validateOverrides,
} from '../src/avatar/index.js';
import { packAvatar } from '../src/avatar/pack.js';

const CANVAS = {
  width: 200,
  height: 300,
};
const SOLID = [90, 60, 40, 255];

/**
 * A canvas-sized image with rectangles [x0, y0, x1, y1] filled, and some of them cut out again.
 *
 * @param {number[][]} filled
 * @param {number[][]} [cut]
 */
function image(filled, cut = []) {
  let data = new Uint8Array(CANVAS.width * CANVAS.height * 4);
  let paint = ([x0, y0, x1, y1], colour) => {
    for (let y = y0; y < y1; y += 1) {
      for (let x = x0; x < x1; x += 1) data.set(colour, 4 * (y * CANVAS.width + x));
    }
  };
  for (let rect of filled) paint(rect, SOLID);
  for (let rect of cut) paint(rect, [0, 0, 0, 0]);
  return {
    ...CANVAS,
    data,
  };
}

/**
 * A figure with a narrow window in its body that a patch on the head covers at rest: turning the head moves the patch
 * away and the background shows through the window.
 *
 * @param {any} [motion] the avatar's `motion`
 */
function windowFigure(motion) {
  let rig = {
    schemaVersion: 'robla-avatar-v2',
    id: 'window',
    name: 'Window',
    canvas: CANVAS,
    atlas: {
      file: 'atlas.png',
      width: 1,
      height: 1,
    },
    parameters: [
      {
        id: 'head.yaw',
        min: -1,
        max: 1,
        default: 0,
      },
    ],
    nodes: [
      {
        id: 'body',
        type: 'bone',
        pivot: [100, 150],
        axes: [],
        keyforms: [[0, 0, 0, 1, 1]],
      },
      {
        id: 'head',
        type: 'bone',
        pivot: [100, 150],
        axes: ['head.yaw'],
        keyforms: [
          [0, -30, 0, 1, 1],
          [0, 30, 0, 1, 1],
        ],
      },
    ],
    layers: [
      {
        id: 'art.body',
        parent: 'body',
        order: 0,
        mesh: { grid: { cols: 4, rows: 4 } },
        rect: [0, 0, 200, 300],
        frames: { default: [0, 0, 1, 1] },
      },
      {
        id: 'art.patch',
        parent: 'head',
        order: 1,
        mesh: { grid: { cols: 2, rows: 2 } },
        rect: [0, 0, 200, 300],
        frames: { default: [0, 0, 1, 1] },
      },
    ],
    ...(motion && { motion }),
  };
  return packAvatar({
    rig,
    skin: {
      'art.body': { default: image([[20, 20, 180, 280]], [[96, 120, 104, 180]]) },
      'art.patch': { default: image([[96, 120, 104, 180]]) },
    },
  });
}

test('an avatar\'s motion sets its steering and limits within bounds, and the engine holds its inputs within the limits', () => {
  let { avatar } = windowFigure({
    steering: {
      'body.yaw': 0.24,
    },
    limits: {
      'head.yaw': 0.4,
    },
  });
  assert.deepEqual(validateAvatar(avatar).errors, []);
  let motion = resolveMotion(avatar);
  assert.equal(motion.steering['body.yaw'], 0.24);
  assert.equal(motion.steering['head.yaw'], STEERED['head.yaw'], 'an input the avatar does not steer keeps the engine\'s');
  assert.deepEqual(limitInputs({
    'head.yaw': -0.85,
    'gaze.x': 1,
  }, motion.limits), {
    'head.yaw': -0.4,
    'gaze.x': 1,
  });
  assert.deepEqual(resolveMotion({}).limits, {}, 'without motion nothing is limited');

  let errors = validateAvatar({
    ...avatar,
    motion: {
      steering: {
        'head.yaw': 0,
        'mouth.smile': 0.1,
      },
      limits: {
        'gaze.x': 0.5,
        'head.roll': 2,
      },
      speed: {},
    },
  }).errors;
  assert.deepEqual(errors.length, 5, errors.join('\n'));
  assert.ok(errors.some((error) => error.includes(`steering of head.yaw must be a number in ${MOTION_TUNING.steering.min}`)));
  assert.ok(errors.some((error) => error.includes('unknown group "speed"')));
});

test('overrides tune an avatar\'s motion like its other sections', () => {
  let { avatar } = windowFigure();
  let sha256 = 'f'.repeat(64);
  let described = describeOverrides(avatar).motion;
  assert.deepEqual(described.map(({ group, fields }) => [group, fields.map(({ key, base }) => [key, base])]), [
    ['steering', [['head.yaw', STEERED['head.yaw']]]],
    ['limits', [['head.yaw', MOTION_TUNING.limits.max]]],
  ], 'the figure has only a head turn: its steering and its limit, the whole range');

  let overrides = setOverride(avatar, createOverrides(avatar, sha256), 'motion/limits/head.yaw', 0.5);
  assert.deepEqual(overrides.motion, {
    limits: {
      'head.yaw': 0.5,
    },
  });
  let applied = applyOverrides(avatar, overrides, { sha256 });
  assert.equal(applied.valid, true, applied.errors.join('\n'));
  assert.equal(resolveMotion(applied.avatar).limits['head.yaw'], 0.5);
  assert.deepEqual(setOverride(avatar, overrides, 'motion/limits/head.yaw', MOTION_TUNING.limits.max).motion, undefined, 'the packed value is left out');

  let refused = validateOverrides(avatar, {
    ...createOverrides(avatar, sha256),
    motion: {
      limits: {
        'head.yaw': 1.5,
      },
      steering: {
        'body.yaw': 0.2,
      },
    },
  }, { sha256 });
  assert.equal(refused.valid, false);
  assert.equal(refused.errors.length, 2, refused.errors.join('\n'));
});

test('motion.limits draws the figure at the limits of its motion and reports the background showing through it', () => {
  let { avatar, atlas } = windowFigure();
  let report = checkAvatar(avatar, { atlas });
  let holes = Object.fromEntries(report.motion.limits.map((pose) => [pose.name, pose.holes]));
  assert.ok(holes['look right'] > 0 && holes['look left'] > 0, JSON.stringify(holes));
  assert.deepEqual(report.findings.filter((finding) => finding.check === 'motion.limits').map((finding) => finding.subject), ['look right', 'look left']);
  assert.equal(checkAvatar(avatar).motion.limits, null, 'without its atlas it is not drawn');

  let held = windowFigure({
    limits: {
      'head.yaw': 0,
    },
  });
  let limited = checkAvatar(held.avatar, { atlas: held.atlas });
  assert.ok(limited.motion.limits.every((pose) => pose.holes === 0), 'a limit within what the layers cover');
  assert.ok(!limited.findings.some((finding) => finding.check === 'motion.limits'));
});

/** A small layered human with an earring and arms on physics chains. */
function chainedHuman() {
  let draw = (...rects) => {
    let data = new Uint8Array(256 * 384 * 4);
    for (let [x0, y0, x1, y1] of rects) {
      for (let y = y0; y < y1; y += 1) {
        for (let x = x0; x < x1; x += 1) data.set(SOLID, 4 * (y * 256 + x));
      }
    }
    return {
      width: 256,
      height: 384,
      data,
    };
  };
  let arm = (x0, x1) => ({
    shoulder: [x0, 250],
    elbow: [x0, 300],
    wrist: [x1, 340],
    hand: [x1, 360],
    behind: false,
  });
  return humanRig({
    id: 'chained',
    name: 'Chained',
    canvas: {
      width: 256,
      height: 384,
    },
    anchors: {
      head: {
        center: [128, 150],
        half: 60,
        muzzle: [128, 200, 30],
        pivot: [128, 250],
      },
      mouthCorner: [108, 201],
      eyes: {
        top: 120,
        shut: 126,
      },
      torso: {
        center: 128,
        half: 60,
        chest: 300,
        waist: 360,
        feet: 383,
      },
      'arm.r': arm(70, 100),
      'arm.l': arm(186, 156),
    },
    parts: {
      torso: draw([90, 250, 166, 384]),
      'arm.r': draw([60, 250, 90, 370]),
      'arm.l': draw([166, 250, 196, 370]),
      face: draw([70, 60, 186, 250]),
      mouth: {
        default: draw([108, 200, 148, 203]),
        slight: draw([108, 198, 148, 206]),
        a: draw([112, 194, 144, 220]),
      },
      'mouth.ee': draw([100, 198, 156, 208]),
      'mouth.oh': draw([118, 196, 138, 214]),
      'eye.whites': draw([96, 118, 120, 126], [136, 118, 160, 126]),
      'eye.irises': draw([104, 118, 112, 126], [144, 118, 152, 126]),
      'eye.lids': draw([94, 116, 122, 128], [134, 116, 162, 128]),
    },
    ears: [
      {
        id: 'ear.r',
        image: draw([62, 130, 72, 160]),
      },
    ],
    pendants: [
      {
        id: 'hoop',
        image: draw([64, 160, 70, 170]),
        pivot: [67, 158],
        on: 'ear.r',
      },
    ],
  });
}

test('motion.order finds a part on a chain that leads a turn, and steering that turns the body before the head', () => {
  let { avatar } = packAvatar(chainedHuman());
  let trailing = checkAvatar(avatar);
  assert.ok(trailing.motion.order.parts.some((part) => part.id === 'art.hoop'), 'the earring is timed');
  assert.ok(!trailing.findings.some((finding) => finding.check === 'motion.order'), trailing.problems.join('\n'));

  // The sign error of the published rigs: the chains' outputs turn the parts ahead of the turn.
  let leading = structuredClone(avatar);
  for (let chain of leading.physics) for (let output of chain.outputs) output.scale = -output.scale;
  let subjects = checkAvatar(leading).findings.filter((finding) => finding.check === 'motion.order').map((finding) => finding.subject);
  assert.ok(subjects.includes('art.hoop') && subjects.includes('art.arm.r'), subjects.join(', '));

  let reversed = {
    ...avatar,
    motion: {
      steering: {
        'head.yaw': 0.3,
        'body.yaw': 0.1,
      },
    },
  };
  assert.deepEqual(checkAvatar(reversed).findings.filter((finding) => finding.check === 'motion.order').map((finding) => finding.subject), ['body.yaw']);
});
