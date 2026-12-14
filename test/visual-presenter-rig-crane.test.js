import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  MAX_PRESENTER_EXTENT_PX,
  PRESENTER_CHARACTERS,
  presenterCharacterPlacement,
  presenterCharacterProblems,
  resolvePresenterCharacter,
} from '../src/player/visual/index.js';
import {
  artBeyondExtent, cruiseSpeed, EDGE_TARGETS, expectedCoverage, flyCharacterTo, idsOfTwo, playCharacter,
} from './helpers/presenter-character-checks.js';

const CRANE = PRESENTER_CHARACTERS['origami-crane'];
const JELLYFISH = PRESENTER_CHARACTERS['lumen-jellyfish'];
const LARGEST_ROLL = CRANE.motion.roll.limitDeg + CRANE.motion.hover.wobble.amplitude;
const GLIDE_DEG = 6;

const wingAngle = (body) => Number(/rotate\(([-\d.]+)/.exec(body.querySelector('[data-crane-wing]').getAttribute('transform'))[1]);
// The ports are the body's last two children: where the threads leave the wing tips.
const ports = (body) => [...body.children].slice(-2).map((port) => `${port.style.left},${port.style.top}`).join(' ');

// A glide: the wings held near their glide angle for a quarter of a second.
const GLIDE_FRAMES = 15;
let gliding = 0;

/** The crane's own parts: the wing beats, the glides between them, and the threads that leave the moving wing tips. */
const probe = {
  own(body, seen) {
    let angle = wingAngle(body);
    if (Math.abs(angle - GLIDE_DEG) > 10) seen.add('wings:beat');
    gliding = Math.abs(angle - GLIDE_DEG) < 0.5 ? gliding + 1 : 0;
    if (gliding >= GLIDE_FRAMES) seen.add('wings:glide');
    seen.add(`ports:${ports(body)}`);
  },
  ownPose: (body) => `${wingAngle(body)} ${ports(body)}`,
};

test('the Origami Crane is a complete character, chosen by its id, with its own placement and arms', () => {
  assert.deepEqual(presenterCharacterProblems(CRANE), []);
  assert.equal(resolvePresenterCharacter('origami-crane'), CRANE);
  let placement = presenterCharacterPlacement(CRANE);
  for (let side of ['left', 'right', 'top', 'bottom']) {
    assert.ok(placement.extent[side] >= placement.collision && placement.extent[side] <= MAX_PRESENTER_EXTENT_PX, side);
  }
  // Threads with paper clips: a thin, solid, sagging arm; the clip's inner wire closes on the point it holds.
  assert.equal(CRANE.arms.rigid, false);
  assert.ok(CRANE.arms.hoseWidth < 2);
  assert.equal(CRANE.arms.claw.paths(0).length, 2);
  assert.notDeepEqual(CRANE.arms.claw.paths(0), CRANE.arms.claw.paths(1));
  assert.ok(CRANE.faces.order.length >= 3);
});

test('the crane plays the fixed script and reaches every gesture and action the Robla Robot does', () => {
  let { seen, marks, played, rigs } = playCharacter(CRANE, probe);
  assert.ok(rigs.every(({ options }) => options.character === CRANE.id));
  let expected = expectedCoverage(CRANE);
  expected.tour.push('roll', 'wings:beat', 'wings:glide');
  for (let [name, items] of Object.entries(expected)) {
    for (let item of items) assert.ok(seen[name].has(item), `${name} shows ${item}: ${[...seen[name]].join(', ')}`);
  }
  // The thread ports ride on the wing tips.
  assert.ok([...seen.tour].filter((item) => item.startsWith('ports:')).length > 100);
  assert.equal(played, 1);
  assert.equal(marks['tour:subtitles-off'].cloud, 0);
  let rest = 1040 - CRANE.geometry.extent.right - 18;
  assert.ok(Math.abs(marks['tour:away'].x - rest) < 20, `away at ${marks['tour:away'].x}, rest ${rest}`);
  assert.equal(marks['tour:hidden'].opacity, 0);
});

test('the crane banks harder and flies faster than the jellyfish, and holds still under reduced motion', () => {
  let { poses, marks } = playCharacter(CRANE, probe);
  let jellyfish = playCharacter(JELLYFISH);
  let rolls = (list) => list.filter((pose) => pose.scenario === 'tour').map((pose) => Math.abs(pose.roll));
  assert.ok(Math.max(...rolls(poses)) > 16, `largest roll ${Math.max(...rolls(poses))}`);
  assert.ok(Math.max(...rolls(poses)) <= LARGEST_ROLL + 1e-9, `largest roll ${Math.max(...rolls(poses))}`);
  assert.ok(Math.max(...rolls(poses)) > Math.max(...rolls(jellyfish.poses)));
  assert.ok(cruiseSpeed(poses) > cruiseSpeed(jellyfish.poses) * 1.25, `crane ${cruiseSpeed(poses)} px/s, jellyfish ${cruiseSpeed(jellyfish.poses)} px/s`);
  let still = poses.filter((pose) => pose.scenario === 'reduced-motion');
  assert.ok(still.every((pose) => pose.roll === 0));
  assert.equal(marks['reduced-motion:speech'].own, marks['reduced-motion:rest'].own);
});

test('the crane draws inside its declared extent in every frame, at any wing angle and roll it reaches', () => {
  let worst = {
    left: -Infinity,
    right: -Infinity,
    top: -Infinity,
    bottom: -Infinity,
  };
  playCharacter(CRANE, {
    each(body) {
      let beyond = artBeyondExtent(body, CRANE, LARGEST_ROLL);
      for (let side of Object.keys(worst)) worst[side] = Math.max(worst[side], beyond[side]);
    },
  });
  for (let [side, value] of Object.entries(worst)) assert.ok(value <= 0, `${side}: ${value.toFixed(2)} units past the extent`);
});

test('the crane keeps its whole drawing on screen at every edge and corner, at body scale 1 and 1.5', () => {
  for (let scale of [1, 1.5]) {
    for (let [x, y] of EDGE_TARGETS) {
      let point = {
        x,
        y,
      };
      assert.deepEqual(flyCharacterTo(CRANE, scale, point).slice(0, 1), [], `reaching ${x},${y} at scale ${scale}`);
      assert.deepEqual(flyCharacterTo(CRANE, scale, point, {
        drag: true,
      }).slice(0, 1), [], `flung to ${x},${y} at scale ${scale}`);
    }
  }
});

test('two cranes on one page share no element ids', () => {
  let ids = idsOfTwo(CRANE);
  assert.equal(new Set(ids).size, ids.length);
});
