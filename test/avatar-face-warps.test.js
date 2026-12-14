// Face warps baked from landmarks (avatars/tools/mls.mjs, avatars/school-teacher/face.mjs): the rigid moving-least-
// squares field passes through its landmarks and keeps pins still, and the School Teacher's brows move without his
// upper lids while his mouth corners go where their landmarks say.

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { cornerWarp, EYES, moodWarps, mouthMoodWarp } from '../avatars/school-teacher/face.mjs';
import { mlsRigid } from '../avatars/tools/mls.mjs';
import { createRig } from '../src/avatar/index.js';

const NOSE_BASE = 712;
const KEYS = {
  'brows.y': [-1, 0, 1],
  'brows.angle': [-1, 0, 1],
  'eyes.smile': [0, 1],
  'mouth.form': [-1, 0.2, 1],
};
const keysOf = (id) => KEYS[id];

/** The Teacher's face warps alone on a canvas, with a layer whose vertices are `points`, under `parent`. */
function probeRig(points, parent) {
  let nodes = [...moodWarps('', keysOf), mouthMoodWarp('face.mood', keysOf, NOSE_BASE), cornerWarp('mouth.mood', keysOf, NOSE_BASE)];
  delete nodes[0].parent;
  return createRig({
    schemaVersion: 'robla-avatar-v2',
    id: 'probe',
    name: 'Probe',
    canvas: {
      width: 1024,
      height: 1536,
    },
    parameters: Object.entries(KEYS).map(([id, keys]) => ({
      id,
      min: keys[0],
      max: keys.at(-1),
      default: id === 'mouth.form' ? 0.2 : 0,
      keys,
    })),
    nodes,
    layers: [
      {
        id: 'art.probe',
        parent,
        order: 0,
        frames: {
          default: [0, 0, 1, 1],
        },
        mesh: {
          vertices: points.map(([x, y]) => [x, y, 0, 0]),
          triangles: [
            [0, 1, 2],
          ],
        },
      },
    ],
    atlas: {
      width: 4,
      height: 4,
      file: 'atlas.png',
    },
  });
}

const movesOf = (rig, values) => {
  let rest = Array.from(rig.evaluate({})[0].positions);
  let moved = rig.evaluate(values)[0].positions;
  return rest.flatMap((value, i) => (i % 2 ? [] : [[moved[i] - value, moved[i + 1] - rest[i + 1]]]));
};

test('a rigid MLS field passes through its landmarks, keeps its pins and carries a shared move whole', () => {
  let landmarks = [
    { at: [0, 0], move: [0, 0] },
    { at: [100, 0], move: [0, 0] },
    { at: [50, 40], move: [3, -8] },
  ];
  let field = mlsRigid(landmarks);
  for (let { at, move } of landmarks) assert.deepEqual(field(...at).map((v) => Math.round(v * 1e6) / 1e6), move);
  assert.ok(Math.hypot(...field(1, 0)) < 0.5, 'a point beside a pin barely moves');
  let shared = mlsRigid(landmarks.map(({ at }) => ({ at, move: [4, 2] })));
  for (let point of [[20, 70], [-30, 5], [60, 39]]) assert.deepEqual(shared(...point).map((v) => Math.round(v * 1e6) / 1e6), [4, 2]);
});

test('the Teacher\'s brows move and his upper lids stay; his mouth corners go where their landmarks say', () => {
  let lids = EYES.flatMap(({ opening }) => opening.slice(1, 8));
  let rig = probeRig([...lids, [440, 562], [600, 564]], 'face.mood');
  for (let values of [{ 'brows.y': 1 }, { 'brows.y': -1 }, { 'brows.angle': 1 }, { 'brows.angle': -1 }]) {
    let moves = movesOf(rig, values);
    let lidMove = Math.max(...moves.slice(0, lids.length).map((move) => Math.hypot(...move)));
    assert.ok(lidMove < 0.05, `the upper lids stay at ${JSON.stringify(values)} (moved ${lidMove.toFixed(2)})`);
  }
  let lift = movesOf(rig, { 'brows.y': 1 }).slice(lids.length);
  for (let [dx, dy] of lift) assert.ok(dy < -7 && Math.abs(dx) < 1, `the brows lift (${dx.toFixed(1)}, ${dy.toFixed(1)})`);

  let mouth = probeRig([[464, 747], [576, 747], [520, 700]], 'mouth.corner');
  let [left, right, aboveNose] = movesOf(mouth, { 'eyes.smile': 1 });
  assert.ok(Math.hypot(left[0] + 6, left[1] + 15) < 1 && Math.hypot(right[0] - 6, right[1] + 15) < 1, `a smile lifts both corners up and out (${left}, ${right})`);
  assert.deepEqual(aboveNose, [0, 0]);
  let [wideLeft] = movesOf(mouth, { 'mouth.form': 1 });
  assert.ok(Math.hypot(wideLeft[0] + 6 * 0.8, wideLeft[1] + 7 * 0.8) < 1, `mouth.form widens the corners (${wideLeft})`);
});
