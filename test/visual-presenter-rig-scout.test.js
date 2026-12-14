import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  MAX_PRESENTER_EXTENT_PX,
  PRESENTER_CHARACTERS,
  presenterCharacterPlacement,
  presenterCharacterProblems,
  resolvePresenterCharacter,
} from '../src/player/visual/index.js';
import { EDGE_TARGETS, expectedCoverage, flyCharacterTo, idsOfTwo, playCharacter } from './helpers/presenter-character-checks.js';

const SCOUT = PRESENTER_CHARACTERS['scout-robla-robot'];

/** The Scout's own parts: spinning fans and the antenna light. */
const probe = {
  own(body, seen) {
    let fans = [...body.querySelectorAll('[data-scout-fan]')];
    if (fans.some((fan) => /rotate\(-?[1-9]/.test(fan.getAttribute('transform')))) seen.add('fans:spin');
    if (Number(body.querySelector('[data-scout-led]').getAttribute('opacity')) >= 0.9) seen.add('led:lit');
  },
  ownPose: (body) => [...body.querySelectorAll('[data-scout-fan]')].map((fan) => fan.getAttribute('transform')).join(' '),
};

test('the Scout is a complete character, chosen by its id, with its own placement', () => {
  assert.deepEqual(presenterCharacterProblems(SCOUT), []);
  assert.equal(resolvePresenterCharacter('scout-robla-robot'), SCOUT);
  let placement = presenterCharacterPlacement(SCOUT);
  for (let side of ['left', 'right', 'top', 'bottom']) {
    assert.ok(placement.extent[side] >= placement.collision && placement.extent[side] <= MAX_PRESENTER_EXTENT_PX, side);
  }
  assert.equal(SCOUT.arms.claw.paths(0).length, 3);
  assert.notDeepEqual(SCOUT.arms.claw.paths(0), SCOUT.arms.claw.paths(1));
  assert.ok(SCOUT.faces.order.length >= 3);
});

test('a placement past the footprint, or a claw without its fingers, is refused', () => {
  let problems = presenterCharacterProblems({
    ...SCOUT,
    geometry: {
      ...SCOUT.geometry,
      collision: 0,
      extent: {
        ...SCOUT.geometry.extent,
        left: MAX_PRESENTER_EXTENT_PX + 1,
      },
      eye: {
        x: 0,
      },
    },
    arms: {
      ...SCOUT.arms,
      claw: {
        ...SCOUT.arms.claw,
        markup: '<path data-claw-finger/>',
      },
    },
  });
  assert.deepEqual(problems, [
    'geometry.collision: a positive number',
    `geometry.extent: left, right, top and bottom, each positive and at most ${MAX_PRESENTER_EXTENT_PX}`,
    'geometry.eye: { x, y }',
    'arms.claw: { paths, markup } with one [data-claw-finger] per path',
  ]);
});

test('the Scout plays the fixed script and reaches every gesture and action the Robla Robot does', () => {
  let { seen, marks, played, rigs } = playCharacter(SCOUT, probe);
  assert.ok(rigs.every(({ options }) => options.character === SCOUT.id));
  let expected = expectedCoverage(SCOUT);
  expected.tour.push('roll', 'fans:spin', 'led:lit');
  for (let [name, items] of Object.entries(expected)) {
    for (let item of items) assert.ok(seen[name].has(item), `${name} shows ${item}: ${[...seen[name]].join(', ')}`);
  }
  // A click on the paused face plays the show.
  assert.equal(played, 1);
  // Subtitles off hide the cloud while it speaks; away sends it beside the player; hide takes it off the stage.
  assert.equal(marks['tour:subtitles-off'].cloud, 0);
  let rest = 1040 - SCOUT.geometry.extent.right - 18;
  assert.ok(Math.abs(marks['tour:away'].x - rest) < 20, `away at ${marks['tour:away'].x}, rest ${rest}`);
  assert.equal(marks['tour:hidden'].opacity, 0);
});

test('the Scout leans harder than the Robla Robot, within its limit, and holds still under reduced motion', () => {
  let { poses, marks } = playCharacter(SCOUT, probe);
  let moving = poses.filter((sample) => sample.scenario !== 'reduced-motion').map((sample) => Math.abs(sample.roll));
  let limit = SCOUT.motion.roll.limitDeg + SCOUT.motion.hover.wobble.amplitude;
  assert.ok(Math.max(...moving) > 16, `largest roll ${Math.max(...moving)}`);
  assert.ok(Math.max(...moving) <= limit + 1e-9, `largest roll ${Math.max(...moving)} over ${limit}`);
  let still = poses.filter((sample) => sample.scenario === 'reduced-motion');
  assert.ok(still.every((sample) => sample.roll === 0));
  assert.equal(marks['reduced-motion:speech'].own, marks['reduced-motion:rest'].own);
});

test('the Scout keeps its whole drawing on screen at every edge and corner, at body scale 1 and 1.5', () => {
  for (let scale of [1, 1.5]) {
    for (let [x, y] of EDGE_TARGETS) {
      let point = {
        x,
        y,
      };
      assert.deepEqual(flyCharacterTo(SCOUT, scale, point).slice(0, 1), [], `reaching ${x},${y} at scale ${scale}`);
      assert.deepEqual(flyCharacterTo(SCOUT, scale, point, {
        drag: true,
      }).slice(0, 1), [], `flung to ${x},${y} at scale ${scale}`);
    }
  }
});

test('two Scouts on one page share no element ids', () => {
  let ids = idsOfTwo(SCOUT);
  assert.equal(new Set(ids).size, ids.length);
});
