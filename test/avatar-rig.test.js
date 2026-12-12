import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { createIdleDriver, createPhysics, createRig, validateAvatar } from '../src/avatar/index.js';

const example = JSON.parse(readFileSync(new URL('../examples/avatar/avatar.json', import.meta.url), 'utf8'));
const output = (rig, values, id) => rig.evaluate(values).find((layer) => layer.id === id);
const near = (actual, expected, label) => assert.ok(Math.abs(actual - expected) < 0.05, `${label}: ${actual} vs ${expected}`);

/** A one-layer avatar: a 10 x 10 square at `rect` hanging from the node `parent`. */
function tiny({ parameters = [], nodes, layer = {}, physics }) {
  return {
    schemaVersion: 'robla-avatar-v2',
    id: 'tiny',
    name: 'tiny',
    canvas: { width: 200, height: 200 },
    atlas: { file: 'atlas.svg', width: 10, height: 10 },
    parameters,
    nodes,
    layers: [{ id: 'square', parent: nodes.at(-1).id, order: 0, mesh: { grid: { cols: 1, rows: 1 } }, rect: [0, 0, 10, 10], frames: { default: [0, 0, 10, 10] }, ...layer }],
    ...(physics ? { physics } : {}),
  };
}

test('the example avatar is valid, and broken references, keyform counts and physics are reported', () => {
  assert.deepEqual(validateAvatar(example), { valid: true, errors: [], warnings: [] });
  const broken = structuredClone(example);
  broken.nodes[1].parent = 'nowhere';
  broken.nodes[1].keyforms.pop();
  broken.physics[0].outputs[0].parameter = broken.physics[1].outputs[0].parameter;
  const { errors } = validateAvatar(broken);
  assert.ok(errors.some((error) => error.includes('unknown parent "nowhere"')));
  assert.ok(errors.some((error) => error.includes('expected 9 keyforms')));
  assert.ok(errors.some((error) => error.includes('is already written by physics')));
  assert.throws(() => createRig(broken), /Invalid avatar/);
});

test('keyforms interpolate across parameters, and a child warp deforms before its parent bone turns', () => {
  const avatar = tiny({
    parameters: [{ id: 'turn', min: -1, max: 1, default: 0, keys: [-1, 0, 1] }, { id: 'push', min: 0, max: 1, default: 0 }],
    nodes: [
      { id: 'arm', type: 'bone', pivot: [0, 0], axes: ['turn'], keyforms: [[-90, 0, 0, 1, 1], [0, 0, 0, 1, 1], [90, 0, 0, 1, 1]] },
      { id: 'bulge', type: 'warp', parent: 'arm', rect: [0, 0, 20, 20], grid: { cols: 1, rows: 1 }, axes: ['push'], keyforms: [[0, 0, 0, 0, 0, 0, 0, 0], [10, 0, 10, 0, 10, 0, 10, 0]] },
    ],
    layer: { rect: [10, 0, 10, 10] },
  });
  const rig = createRig(avatar);
  const corner = (values) => output(rig, values, 'square').positions.slice(0, 2);
  // Halfway to turn=1 is half the angle: (10, 0) turned 45 degrees clockwise on screen.
  const [hx, hy] = corner({ turn: 0.5 });
  near(hx, 10 * Math.SQRT1_2, 'x at 45 degrees');
  near(hy, 10 * Math.SQRT1_2, 'y at 45 degrees');
  // The warp pushes (10, 0) to (20, 0) in the bone's rest space, then the bone turns it 90 degrees to (0, 20).
  const [x, y] = corner({ turn: 1, push: 1 });
  near(x, 0, 'x after warp then bone');
  near(y, 20, 'y after warp then bone');
});

test('a warp bends its points along a smooth curve, not a broken line', () => {
  const avatar = tiny({
    parameters: [{ id: 'p', min: 0, max: 1, default: 1 }],
    nodes: [{ id: 'w', type: 'warp', rect: [0, 0, 10, 100], grid: { cols: 1, rows: 2 }, axes: ['p'],
      keyforms: [new Array(12).fill(0), [0, 0, 0, 0, 10, 0, 10, 0, 0, 0, 0, 0]] }],
    layer: { mesh: { grid: { cols: 1, rows: 4 } }, rect: [0, 0, 10, 100] },
  });
  const xs = output(createRig(avatar), { p: 1 }, 'square').positions.filter((_, i) => i % 4 === 0);
  // The middle row moves 10 px; a quarter of the way down a straight blend gives 5, the spline about 6.25.
  near(xs[2], 10, 'middle');
  near(xs[1], 6.25, 'quarter');
  near(xs[0], 0, 'top');
});

test('a turn node moves the middle of its ellipse by depth, keeps the edges and moves parts behind the other way', () => {
  const turned = (depth, rect) => {
    const avatar = tiny({
      parameters: [{ id: 'yaw', min: -1, max: 1, default: 0 }],
      nodes: [{ id: 'head', type: 'turn', center: [100, 100], radius: [50, 50], depth, yaw: 'yaw', pitch: null, angle: [30, 0] }],
      layer: { rect },
    });
    return output(createRig(avatar), { yaw: 1 }, 'square').positions[0];
  };
  near(turned(0, [100, 95, 10, 10]), 100 + 50 * Math.sin(Math.PI / 6), 'centre moves r·sin(yaw)');
  near(turned(0.5, [100, 95, 10, 10]), 100 + 75 * Math.sin(Math.PI / 6), 'a near layer moves (1 + depth) times as far');
  assert.ok(turned(-1.6, [100, 95, 10, 10]) < 100, 'a layer behind the head moves the other way');
  // The left edge of the sphere (u = -1) moves by r·(cos(yaw) - 1)·(-1): a few pixels inwards only.
  near(turned(0, [50, 95, 10, 10]), 50 + 50 * (1 - Math.cos(Math.PI / 6)), 'the edge barely moves');
});

test('a layer follows the average of its bound nodes, and opacity and frames follow the parameters', () => {
  const avatar = tiny({
    parameters: [{ id: 'fade', min: 0, max: 1, default: 1 }],
    nodes: [
      { id: 'right', type: 'bone', pivot: [0, 0], axes: [], keyforms: [[0, 10, 0, 1, 1]] },
      { id: 'left', type: 'bone', pivot: [0, 0], axes: [], keyforms: [[0, 0, 0, 1, 1]] },
    ],
    layer: {
      bind: [['left', 1], ['right', 1]], frames: { default: [0, 0, 10, 10], alt: [0, 0, 10, 10] },
      frameSwitch: { parameter: 'fade', steps: [[0.5, 'alt']] }, opacity: { axes: ['fade'], keyforms: [[0], [1]] },
    },
  });
  assert.deepEqual(validateAvatar(avatar), { valid: true, errors: [], warnings: [] });
  const rig = createRig(avatar);
  const faded = output(rig, { fade: 0 }, 'square');
  assert.deepEqual([faded.positions[0], faded.frame, faded.opacity], [5, 'default', 0]);
  const shown = output(rig, { fade: 1 }, 'square');
  assert.deepEqual([shown.positions[0], shown.frame, shown.opacity], [5, 'alt', 1]);
});

test('an order switch moves a layer behind another past its parameter step', () => {
  const quad = (id, order, extra = {}) => ({ id, parent: 'root', order, mesh: { grid: { cols: 1, rows: 1 } }, rect: [0, 0, 10, 10], frames: { default: [0, 0, 10, 10] }, ...extra });
  const avatar = tiny({
    parameters: [{ id: 'yaw', min: -1, max: 1, default: 0 }],
    nodes: [{ id: 'root', type: 'bone', pivot: [0, 0], axes: [], keyforms: [[0, 0, 0, 1, 1]] }],
  });
  const rig = createRig({ ...avatar, layers: [quad('face', 0), quad('lock', 1, { orderSwitch: { parameter: 'yaw', steps: [[0.5, -1]] } })] });
  const order = (yaw) => rig.evaluate({ yaw }).map((layer) => layer.id);
  assert.deepEqual(order(0), ['face', 'lock']);
  assert.deepEqual(order(0.8), ['lock', 'face']);
});

test('a physics chain lags behind its anchor, swings back and settles; a held output is not written', () => {
  const avatar = tiny({
    parameters: [{ id: 'move', min: -1, max: 1, default: 0 }, { id: 'sway', min: -1, max: 1, default: 0 }],
    nodes: [{ id: 'root', type: 'bone', pivot: [0, 0], axes: [], keyforms: [[0, 0, 0, 1, 1]] }],
    physics: [{ id: 'lock', inputs: [{ parameter: 'move', type: 'x', weight: 10 }], chain: { segments: 3, length: 30 }, outputs: [{ parameter: 'sway', type: 'angle', segment: 0, scale: 1 / 30 }] }],
  });
  assert.equal(validateAvatar(avatar).valid, true);
  const physics = createPhysics(avatar);
  const values = { move: 0 };
  physics.step(values, 16);
  assert.equal(values.sway, 0);
  values.move = 1;
  const trace = [];
  for (let i = 0; i < 300; i += 1) trace.push(physics.step(values, 1000 / 60).sway);
  assert.ok(trace[0] < 0, 'moving the anchor right leaves the strand behind, to the left');
  assert.ok(Math.max(...trace.slice(1, 60)) > 0, 'it swings past the rest direction');
  assert.ok(Math.abs(trace.at(-1)) < 0.01, 'and settles');
  const held = { sway: 0.5, move: -1 };
  physics.step(held, 100, { has: (id) => id === 'sway' });
  assert.equal(held.sway, 0.5);
});

test('the example blinks and opens its mouth by warps, turns by sliding layers; the idle drift stays small', () => {
  const idle = createIdleDriver({ random: () => 0 });
  assert.equal(idle.at(0)['eyes.open'], 1);
  assert.equal(idle.at(2200 + 90)['eyes.open'], 0);
  for (let t = 0; t < 60000; t += 997) {
    const { drift } = idle.at(t);
    assert.ok(Math.abs(drift.yaw) < 0.12 && Math.abs(drift.pitch) < 0.09 && Math.abs(drift.roll) < 0.1);
  }
  const rig = createRig(example);
  const height = (values, id) => {
    const ys = output(rig, values, id).positions.filter((_, i) => i % 2 === 1);
    return Math.max(...ys) - Math.min(...ys);
  };
  assert.ok(height({ 'eyes.open': 0 }, 'eye.white.l') < 0.15 * height({ 'eyes.open': 1 }, 'eye.white.l'), 'a closed eye is squashed flat');
  assert.ok(height({ 'mouth.open': 0 }, 'mouth.shape') < 0.3 * height({ 'mouth.open': 1 }, 'mouth.shape'), 'a closed mouth folds onto its lip line');
  // The head turns by sliding layers: near ones with the turn, the back hair against it, none out of shape.
  const left = (yaw, id) => Math.min(...output(rig, { 'head.yaw': yaw }, id).positions.filter((_, i) => i % 2 === 0));
  const slide = (id) => left(1, id) - left(0, id);
  assert.ok(slide('nose') > slide('face.skin') && slide('face.skin') > slide('hair.back'), 'near parts slide further');
  const width = (yaw) => {
    const xs = output(rig, { 'head.yaw': yaw }, 'hairpin').positions.filter((_, i) => i % 2 === 0);
    return Math.max(...xs) - Math.min(...xs);
  };
  assert.ok(Math.abs(width(1) - width(0)) < 3, 'a turned layer keeps its shape');
  assert.equal(output(rig, { blush: 0 }, 'blush').opacity, 0);
  // The arms wait below the canvas and rise for a gesture, with an open or a pointing hand.
  for (const id of ['hand.r', 'sleeve.l']) {
    assert.ok(output(rig, {}, id).positions.every((value, i) => i % 2 === 0 || value > 800), `${id} is out of sight`);
  }
  const raised = output(rig, { 'arm.r': 1 }, 'hand.r');
  // The mesh spans both hand frames, so its middle stands for the hand.
  const middle = [0, 1].map((axis) => {
    const values = raised.positions.filter((_, i) => i % 2 === axis);
    return (Math.min(...values) + Math.max(...values)) / 2;
  });
  assert.ok(middle[0] > 300 && middle[0] < 600 && middle[1] > 300 && middle[1] < 700, 'the raised hand is beside the chest');
  assert.deepEqual([raised.frame, output(rig, { 'arm.r': 1, 'arm.r.point': 1 }, 'hand.r').frame], ['default', 'point']);
});

test('per-vertex bind weights blend each vertex between its nodes', () => {
  const avatar = tiny({
    parameters: [{ id: 'reach', min: 0, max: 1, default: 0 }],
    nodes: [
      { id: 'root', type: 'bone', pivot: [0, 0], axes: [], keyforms: [[0, 0, 0, 1, 1]] },
      { id: 'arm', type: 'bone', pivot: [0, 0], axes: ['reach'], keyforms: [[0, 0, 0, 1, 1], [0, 10, 0, 1, 1]] },
    ],
    layer: { bind: [['root', [1, 0, 0.5, 0]], ['arm', [0, 1, 0.5, 1]]] },
  });
  assert.deepEqual(validateAvatar(avatar), { valid: true, errors: [], warnings: [] });
  const moved = output(createRig(avatar), { reach: 1 }, 'square').positions;
  assert.deepEqual([...moved], [0, 0, 20, 0, 5, 10, 20, 10], 'the arm moves only its own share of each vertex');
  avatar.layers[0].bind = [['root', [1, 0, 0, 0]], ['arm', [0, 0, 0.5]]];
  const { errors } = validateAvatar(avatar);
  assert.ok(errors.some((error) => error.includes('a weight in 0..1 for each of its 4 vertices')));
  avatar.layers[0].bind = [['root', [1, 0, 0, 0]], ['arm', [0, 0, 1, 1]]];
  assert.ok(validateAvatar(avatar).errors.some((error) => error.includes('bind leaves vertex 1 with no weight')));
});

test('inner parallax moves each vertex by its own weight times the offset its parameters give', () => {
  const avatar = tiny({
    parameters: [{ id: 'turn', min: -1, max: 1, default: 0, keys: [-1, 0, 1] }],
    nodes: [{ id: 'root', type: 'bone', pivot: [0, 0], axes: [], keyforms: [[0, 0, 0, 1, 1]] }],
    layer: { parallax: { id: 'hair', weights: [1, 0, 0.5, 0.25] } },
  });
  avatar.parallax = [{ id: 'hair', axes: ['turn'], keyforms: [[-4, 0], [0, 0], [4, 2]] }];
  assert.deepEqual(validateAvatar(avatar), { valid: true, errors: [], warnings: [] });
  const rig = createRig(avatar);
  assert.deepEqual([...output(rig, { turn: 0 }, 'square').positions], [0, 0, 10, 0, 0, 10, 10, 10], 'at rest nothing moves');
  const turned = output(rig, { turn: 0.5 }, 'square').positions;
  assert.deepEqual([...turned], [2, 1, 10, 0, 1, 10.5, 10.5, 10.25], 'offset [2, 1] times each weight');
  avatar.layers[0].parallax = { id: 'nowhere', weights: [2] };
  const { errors } = validateAvatar(avatar);
  assert.ok(errors.some((error) => error.includes('parallax.id must name a parallax entry')));
  assert.ok(errors.some((error) => error.includes('parallax.weights needs a weight in 0..1 for each of its 4 vertices')));
});

test('alternatives cross-fade without the background showing through them half-way', () => {
  // Two heads, one per mouth shape, keyed as a step that is 0.001 wide: a frame inside the step used to draw both at
  // 0.5, which covers only 0.75, and the page flashed through the whole head.
  const quad = (id, order, keyforms) => ({ id, parent: 'root', order, mesh: { grid: { cols: 1, rows: 1 } }, rect: [0, 0, 10, 10], frames: { default: [0, 0, 10, 10] }, opacity: { axes: ['form'], keyforms } });
  const avatar = tiny({
    parameters: [{ id: 'form', min: 0, max: 1, default: 0, keys: [0, 0.499, 0.5, 1] }],
    nodes: [{ id: 'root', type: 'bone', pivot: [0, 0], axes: [], keyforms: [[0, 0, 0, 1, 1]] }],
  });
  const layers = [quad('head', 0, [[1], [1], [0], [0]]), quad('head.ee', 1, [[0], [0], [1], [1]]), { ...quad('shine', 2, [[0], [0], [1], [1]]), blend: 'screen' }];
  const rig = createRig({ ...avatar, layers });
  const opacities = (form) => Object.fromEntries(rig.evaluate({ form }).map((layer) => [layer.id, layer.opacity]));
  const covered = ({ head, 'head.ee': ee }) => 1 - (1 - head) * (1 - ee);
  for (const form of [0, 0.499, 0.4993, 0.4995, 0.4998, 0.5, 1]) near(covered(opacities(form)), 1, `covered at ${form}`);
  const half = opacities(0.4995);
  near(half.head, 1, 'the lower alternative draws opaque');
  near(half['head.ee'], 0.5, 'the upper one at its share');
  near(half.shine, 0.5, 'a layer of another blend is not an alternative');
  assert.deepEqual(opacities(0), { head: 1, 'head.ee': 0, shine: 0 });
  assert.deepEqual(opacities(1), { head: 0, 'head.ee': 1, shine: 1 });
});

test('an open eye cross-fades with the closed lids as one set, so a blink never shows the whites through the pupils', () => {
  // The open eye is several layers sharing one fade (whites and pupils clipped to the opening, a rim); the lids fade
  // the other way in a step 0.001 wide. Drawn each at 0.5 inside the step, the whites showed through the pupils and the
  // eye lit up.
  const quad = (id, order, keyforms, extra = {}) => ({ id, parent: 'root', order, mesh: { grid: { cols: 1, rows: 1 } }, rect: [0, 0, 10, 10], frames: { default: [0, 0, 10, 10] }, opacity: { axes: ['open'], keyforms }, ...extra });
  const avatar = tiny({
    parameters: [{ id: 'open', min: 0, max: 1, default: 1, keys: [0, 0.199, 0.2, 1] }],
    nodes: [{ id: 'root', type: 'bone', pivot: [0, 0], axes: [], keyforms: [[0, 0, 0, 1, 1]] }],
  });
  const shown = [[0], [0], [1], [1]];
  const layers = [
    quad('opening', 0, [[0], [0], [0], [0]]),
    quad('whites', 1, shown, { clip: 'opening' }),
    quad('irises', 2, shown, { clip: 'opening' }),
    quad('rim', 3, shown),
    quad('lids', 4, [[1], [1], [0], [0]]),
  ];
  const rig = createRig({ ...avatar, layers });
  const opacities = (open) => Object.fromEntries(rig.evaluate({ open }).map((layer) => [layer.id, layer.opacity]));
  for (const open of [0.1992, 0.1995, 0.1998]) {
    const mid = opacities(open);
    for (const id of ['whites', 'irises', 'rim']) near(mid[id], 1, `${id} at ${open}: the open eye is drawn whole`);
    near(mid.lids, 1 - (open - 0.199) / 0.001, `lids at ${open}: at their share over it`);
    assert.equal(mid.opening, 0, 'a mask that is never shown stays hidden');
  }
  assert.deepEqual(opacities(0), { opening: 0, whites: 0, irises: 0, rim: 0, lids: 1 });
  assert.deepEqual(opacities(1), { opening: 0, whites: 1, irises: 1, rim: 1, lids: 0 });
});
