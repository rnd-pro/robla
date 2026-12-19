// Reduced motion keeps what an avatar says with its face: a hosted avatar asked to (as a scene's actors are) still
// blinks, and a raised hand still waves, smaller.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

import { createSkeletalAvatar } from '../src/avatar/avatar.js';
import { fakeCanvas, recordingGl } from './helpers/recording-gl.js';

const example = JSON.parse(readFileSync(new URL('../examples/avatar/avatar.json', import.meta.url), 'utf8'));

/**
 * @param {Record<string, unknown>} options
 */
function hosted(options) {
  let { gl } = recordingGl(fakeCanvas(1280, 720));
  return createSkeletalAvatar({
    gl,
    avatar: example,
    atlas: example.atlas,
    random: () => 0.5,
    ...options,
  });
}

/**
 * The values of one parameter frame by frame.
 *
 * @param {any} avatar
 * @param {string} id
 * @param {number} fromMs
 * @param {number} toMs
 */
function trace(avatar, id, fromMs, toMs) {
  let values = [];
  for (let timeMs = fromMs; timeMs <= toMs; timeMs += 16) {
    avatar.drawFrame(timeMs);
    values.push(avatar.getRendererInfo().values[id]);
  }
  return values;
}

test('with reduced motion an avatar holds its eyes open unless it is asked to keep blinking, and never breathes', () => {
  let still = hosted({ reducedMotion: true });
  assert.ok(trace(still, 'eyes.open', 0, 8000).every((value) => value === undefined), 'no blinks by default');
  let blinking = hosted({
    reducedMotion: true,
    blinkWhenStill: true,
  });
  let eyes = trace(blinking, 'eyes.open', 0, 8000);
  assert.ok(Math.min(...eyes) < 0.2, 'it blinks');
  assert.ok(eyes.filter((value) => value === 1).length > eyes.length * 0.9, 'and keeps its eyes open between blinks');
  assert.equal(blinking.getRendererInfo().values.breath, undefined, 'it does not breathe');
});

test('with reduced motion a wave asked for is smaller', () => {
  let swing = (reducedMotion) => {
    let avatar = hosted({ reducedMotion });
    trace(avatar, 'arm.r.wave', 0, 400);
    avatar.wave();
    let values = trace(avatar, 'arm.r.wave', 416, 1800);
    return Math.max(...values) - Math.min(...values);
  };
  let full = swing(false);
  let reduced = swing(true);
  assert.ok(reduced > 0, 'the hand still waves');
  assert.ok(reduced < full * 0.5, `smaller: ${reduced.toFixed(3)} against ${full.toFixed(3)}`);
});
