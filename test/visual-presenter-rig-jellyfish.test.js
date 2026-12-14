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

const JELLYFISH = PRESENTER_CHARACTERS['lumen-jellyfish'];
const SCOUT = PRESENTER_CHARACTERS['scout-robla-robot'];
const LARGEST_ROLL = JELLYFISH.motion.roll.limitDeg + JELLYFISH.motion.hover.wobble.amplitude;

const bell = (body) => body.querySelector('[data-lumen-bell]');
const frills = (body) => [...body.querySelectorAll('[data-lumen-frill] path')].map((path) => path.getAttribute('d'));

/** The jellyfish's own parts: the pulsing bell and the swaying frills. */
const probe = {
  own(body, seen) {
    let [, sx] = /scale\(([\d.]+)/.exec(bell(body).getAttribute('transform')) ?? [];
    if (Number(sx) < 0.96) seen.add('bell:contracted');
    if (Number(sx) === 1) seen.add('bell:relaxed');
    seen.add(`frills:${frills(body).join('|')}`);
  },
  ownPose: (body) => `${bell(body).getAttribute('transform')} ${frills(body).join(' ')}`,
};

test('the Lumen Jellyfish is a complete character, chosen by its id, with its own placement and arms', () => {
  assert.deepEqual(presenterCharacterProblems(JELLYFISH), []);
  assert.equal(resolvePresenterCharacter('lumen-jellyfish'), JELLYFISH);
  let placement = presenterCharacterPlacement(JELLYFISH);
  for (let side of ['left', 'right', 'top', 'bottom']) {
    assert.ok(placement.extent[side] >= placement.collision && placement.extent[side] <= MAX_PRESENTER_EXTENT_PX, side);
  }
  // Tentacles: a sagging, solid, lilac arm whose curled tip closes round the point it holds.
  assert.equal(JELLYFISH.arms.rigid, false);
  assert.deepEqual(JELLYFISH.arms.hoseDash, [1, 0]);
  assert.match(JELLYFISH.arms.hoseStyle, /--robla-ink:/);
  assert.notDeepEqual(JELLYFISH.arms.claw.paths(0), JELLYFISH.arms.claw.paths(1));
  assert.ok(JELLYFISH.faces.order.length >= 3);
});

test('a hose with a stripe pattern that cannot draw, or a style that is not CSS text, is refused', () => {
  let problems = presenterCharacterProblems({
    ...JELLYFISH,
    arms: {
      ...JELLYFISH.arms,
      hoseDash: [0, 4],
      hoseStyle: 7,
    },
  });
  assert.deepEqual(problems, [
    'arms.hoseDash: [dash, gap], a positive dash and a gap of 0 or more',
    'arms.hoseStyle: CSS text',
  ]);
});

test('the jellyfish plays the fixed script and reaches every gesture and action the Robla Robot does', () => {
  let { seen, marks, played, rigs } = playCharacter(JELLYFISH, probe);
  assert.ok(rigs.every(({ options }) => options.character === JELLYFISH.id));
  let expected = expectedCoverage(JELLYFISH);
  expected.tour.push('roll', 'bell:contracted', 'bell:relaxed');
  for (let [name, items] of Object.entries(expected)) {
    for (let item of items) assert.ok(seen[name].has(item), `${name} shows ${item}: ${[...seen[name]].join(', ')}`);
  }
  // The frills sway: many different shapes while it swims.
  assert.ok([...seen.tour].filter((item) => item.startsWith('frills:')).length > 100);
  assert.equal(played, 1);
  assert.equal(marks['tour:subtitles-off'].cloud, 0);
  let rest = 1040 - JELLYFISH.geometry.extent.right - 18;
  assert.ok(Math.abs(marks['tour:away'].x - rest) < 20, `away at ${marks['tour:away'].x}, rest ${rest}`);
  assert.equal(marks['tour:hidden'].opacity, 0);
});

test('the jellyfish moves gently: a small roll, slower than the Scout, and still under reduced motion', () => {
  let { poses, marks } = playCharacter(JELLYFISH, probe);
  let scout = playCharacter(SCOUT);
  let rolls = (list) => list.filter((pose) => pose.scenario === 'tour').map((pose) => Math.abs(pose.roll));
  assert.ok(Math.max(...rolls(poses)) <= LARGEST_ROLL + 1e-9, `largest roll ${Math.max(...rolls(poses))}`);
  assert.ok(Math.max(...rolls(poses)) < Math.max(...rolls(scout.poses)));
  assert.ok(cruiseSpeed(poses) < cruiseSpeed(scout.poses) * 0.7, `jellyfish ${cruiseSpeed(poses)} px/s, Scout ${cruiseSpeed(scout.poses)} px/s`);
  let still = poses.filter((pose) => pose.scenario === 'reduced-motion');
  assert.ok(still.every((pose) => pose.roll === 0));
  assert.equal(marks['reduced-motion:speech'].own, marks['reduced-motion:rest'].own);
});

test('the jellyfish draws inside its declared extent in every frame, at any roll it reaches', () => {
  let worst = {
    left: -Infinity,
    right: -Infinity,
    top: -Infinity,
    bottom: -Infinity,
  };
  playCharacter(JELLYFISH, {
    each(body) {
      let beyond = artBeyondExtent(body, JELLYFISH, LARGEST_ROLL);
      for (let side of Object.keys(worst)) worst[side] = Math.max(worst[side], beyond[side]);
    },
  });
  for (let [side, value] of Object.entries(worst)) assert.ok(value <= 0, `${side}: ${value.toFixed(2)} units past the extent`);
});

test('the jellyfish keeps its whole drawing on screen at every edge and corner, at body scale 1 and 1.5', () => {
  for (let scale of [1, 1.5]) {
    for (let [x, y] of EDGE_TARGETS) {
      let point = {
        x,
        y,
      };
      assert.deepEqual(flyCharacterTo(JELLYFISH, scale, point).slice(0, 1), [], `reaching ${x},${y} at scale ${scale}`);
      assert.deepEqual(flyCharacterTo(JELLYFISH, scale, point, {
        drag: true,
      }).slice(0, 1), [], `flung to ${x},${y} at scale ${scale}`);
    }
  }
});

test('two jellyfish on one page share no element ids', () => {
  let ids = idsOfTwo(JELLYFISH);
  assert.equal(new Set(ids).size, ids.length);
});
