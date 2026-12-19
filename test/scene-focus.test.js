import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

import { createSkeletalAvatar } from '../src/avatar/avatar.js';
import { createSceneCompositor } from '../src/scene/compositor.js';
import { MAX_BLUR, blurOf, createFocusEase } from '../src/scene/focus.js';
import { stateAt } from '../src/scene/timeline.js';
import { fakeCanvas, recordingGl } from './helpers/recording-gl.js';
import { sceneFixture } from './helpers/scene.js';

const example = JSON.parse(readFileSync(new URL('../examples/avatar/avatar.json', import.meta.url), 'utf8'));

test('blur grows with the distance from the focus, stays nil at the focus while the camera dollies, and is capped', () => {
  let focus = {
    depth: 3,
    aperture: 10,
  };
  assert.equal(blurOf(focus, 3, 0), 0);
  assert.equal(blurOf(focus, 3, 0.7), 0, 'the focused depth stays sharp through the dolly');
  assert.ok(blurOf(focus, 14, 0) < blurOf(focus, 60, 0), 'farther behind the focus is blurrier');
  assert.ok(blurOf(focus, 2, 0) < blurOf(focus, 1.6, 0), 'nearer in front of it too');
  assert.equal(blurOf({
    depth: 60,
    aperture: 10,
  }, 1.6, 0), MAX_BLUR);
  assert.equal(blurOf(null, 60, 0), 0);
  assert.equal(blurOf({
    depth: 3,
    aperture: 0,
  }, 60, 0), 0);
});

test('the focus eases towards a new depth in inverse depth, opens and closes, and jumps with reduced motion', () => {
  let ease = createFocusEase({ depth: 3 });
  assert.equal(ease.step(0.016), null, 'off until an aperture is asked for');
  ease.set({ aperture: 10 });
  let opening = ease.step(0.05);
  assert.ok(opening.aperture > 0 && opening.aperture < 10);
  ease.set({ depth: 60 });
  let depths = [];
  for (let i = 0; i < 60; i += 1) depths.push(ease.step(1 / 60).depth);
  assert.ok(depths.every((depth, i) => i === 0 || depth >= depths[i - 1]), 'the depth moves one way');
  assert.ok(depths[5] < 10 && depths.at(-1) > 40, 'smoothly, not at once');
  ease.set({ depth: 1.6 });
  assert.equal(ease.step(0.016, true).depth, 1.6, 'reduced motion jumps');
  ease.set({ aperture: 0 });
  let closed = null;
  for (let i = 0; i < 120 && closed !== undefined; i += 1) {
    if (ease.step(1 / 60) === null) closed = undefined;
  }
  assert.equal(closed, undefined, 'closing turns it off');
  assert.deepEqual(ease.goal(), {
    depth: 1.6,
    aperture: 0,
  });
});

test('with a focus, an avatar away from it is drawn offscreen, mipmapped and drawn blurred; one in focus directly', () => {
  let scene = sceneFixture();
  let canvas = fakeCanvas(1600, 900);
  let { gl, log } = recordingGl(canvas);
  let compositor = null;
  let live = createSkeletalAvatar({
    gl,
    avatar: example,
    atlas: example.atlas,
    reducedMotion: true,
    mask: () => compositor.mask(),
    target: () => compositor.target(),
  });
  let drawFrame = live.drawFrame;
  live.drawFrame = (timeMs) => {
    log.push('actor host');
    drawFrame(timeMs);
  };
  compositor = createSceneCompositor({
    gl,
    scene,
    images: new Map(scene.assets.map((asset) => [asset.id, asset])),
    actors: [
      {
        id: 'host',
        canvas: example.canvas,
        live,
      },
    ],
  });
  /** The calls from the compositor's draw call before the actor to its next one. */
  let actorCalls = () => {
    let from = log.lastIndexOf('drawArrays', log.indexOf('actor host')) + 1;
    let to = log.findIndex((call, i) => i > from && call === 'drawArraysInstanced');
    return log.slice(from, to);
  };
  let state = stateAt(scene, 'desktop', 0);
  log.length = 0;
  compositor.draw({
    ...state,
    focus: {
      depth: 3,
      aperture: 10,
    },
  }, 'desktop', 0);
  assert.ok(!actorCalls().includes('generateMipmap'), 'the avatar in focus is drawn straight onto the frame');
  assert.equal(compositor.target(), null);
  log.length = 0;
  compositor.draw({
    ...state,
    focus: {
      depth: 50,
      aperture: 10,
    },
  }, 'desktop', 16);
  let calls = actorCalls();
  assert.ok(calls.indexOf('createTexture') < calls.indexOf('actor host'), 'the layer target is made on first use');
  assert.ok(calls.indexOf('bindFramebuffer(offscreen)') < calls.indexOf('actor host'), 'and bound for the avatar');
  assert.ok(calls.indexOf('drawElements') < calls.indexOf('generateMipmap'), 'drawn into the target, then mipmapped');
  let composite = calls.lastIndexOf('drawArrays');
  assert.ok(composite > calls.indexOf('generateMipmap'), 'and drawn onto the frame');
  assert.ok(calls.lastIndexOf('bindFramebuffer(default)', composite) > calls.indexOf('generateMipmap'), 'the frame bound again');
  assert.equal(compositor.target(), null, 'later avatars draw onto the frame again');
  log.length = 0;
  compositor.draw({
    ...state,
    focus: {
      depth: 50,
      aperture: 10,
    },
  }, 'desktop', 32);
  assert.ok(!log.includes('createTexture'), 'the target is kept between frames');
  live.dispose();
  compositor.dispose();
  let count = (name) => log.filter((call) => call === name).length;
  assert.ok(count('deleteFramebuffer') >= 1, 'dispose frees the target');
});
