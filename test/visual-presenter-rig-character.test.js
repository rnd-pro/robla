import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseHTML } from 'linkedom';

import { createFrameExport } from '../src/player/frame-export.js';
import createPresenterRig from '../src/player/visual/rig.js';
import {
  DEFAULT_PRESENTER_CHARACTER,
  PRESENTER_CHARACTERS,
  presenterCharacterProblems,
  resolvePresenterCharacter,
} from '../src/player/visual/index.js';

const ROBOT = PRESENTER_CHARACTERS['robla-robot'];

/** A rig at its rest point beside a player, in a DOM whose frames the test runs. */
function presentRig(options) {
  let { window } = parseHTML('<!doctype html><html><head></head><body></body></html>');
  Object.defineProperty(window, 'innerWidth', {
    configurable: true,
    value: 1280,
  });
  Object.defineProperty(window, 'innerHeight', {
    configurable: true,
    value: 800,
  });
  window.performance = { now: () => 0 };
  let clock = createFrameExport(window);
  let overlay = window.document.createElement('div');
  let player = window.document.createElement('div');
  player.getBoundingClientRect = () => ({
    left: 1000,
    top: 700,
    width: 200,
    height: 40,
    right: 1200,
    bottom: 740,
  });
  window.document.body.append(overlay, player);
  let rig = createPresenterRig(overlay, () => player, options);
  rig.present();
  return {
    body: overlay.querySelector('.pc-rig-body'),
    cloud: overlay.querySelector('.pc-rig-cloud'),
    run(ms) {
      for (let time = 0; time < ms; time += 16) clock.advance(16);
    },
  };
}

test('the Robla Robot is the default character and a complete one', () => {
  assert.equal(DEFAULT_PRESENTER_CHARACTER, 'robla-robot');
  assert.deepEqual(presenterCharacterProblems(ROBOT), []);
  assert.equal(ROBOT.geometry.radius, 30);
  for (let choice of [undefined, null, 'robla-robot', 'no-such-character', 'constructor']) {
    assert.equal(resolvePresenterCharacter(choice), ROBOT, String(choice));
  }
});

test('an incomplete character is refused with what it lacks', () => {
  let { reach, ...motion } = ROBOT.motion;
  let broken = {
    ...ROBOT,
    geometry: { radius: 0 },
    faces: {
      ...ROBOT.faces,
      fallback: 'none',
    },
    motion,
  };
  let problems = presenterCharacterProblems(broken);
  assert.deepEqual(problems, [
    'geometry.radius: a positive number',
    'faces.fallback: one of the face plates',
    'motion.reach: a number',
  ]);
  assert.throws(() => resolvePresenterCharacter(broken), /incomplete: geometry\.radius/);
  assert.throws(() => presentRig({ character: broken }), TypeError);
});

test('a character is the size and the motion it declares', () => {
  let robot = presentRig({});
  let large = presentRig({
    character: {
      ...ROBOT,
      id: 'large-still-robot',
      geometry: { radius: 45 },
      motion: {
        ...ROBOT.motion,
        hover: {
          bob: [
            {
              period: 900,
              amplitude: 0,
            },
          ],
          drift: {
            period: 1250,
            amplitude: 0,
          },
          wobble: {
            period: 1100,
            amplitude: 0,
          },
        },
      },
    },
  });
  assert.equal(robot.body.style.width, '60px');
  assert.equal(large.body.style.width, '90px');
  assert.match(large.cloud.style.cssText, /font:\s*800 18px/);
  robot.run(1600);
  large.run(1600);
  // Beside the player, its own radius away; the robot bobs and rocks there, the still one does not.
  assert.match(large.body.style.transform, /^translate\(937px, 720px\) rotate\(0deg\) scale\(1\)$/);
  assert.doesNotMatch(robot.body.style.transform, /rotate\(0deg\)/);
});
