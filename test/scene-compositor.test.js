import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

import { createSkeletalAvatar } from '../src/avatar/avatar.js';
import { createSceneCompositor } from '../src/scene/compositor.js';
import { layerRect, project, stageFit } from '../src/scene/geometry.js';
import { stateAt } from '../src/scene/timeline.js';
import { defaultClears, fakeCanvas, recordingGl } from './helpers/recording-gl.js';
import { sceneFixture } from './helpers/scene.js';

const example = JSON.parse(readFileSync(new URL('../examples/avatar/avatar.json', import.meta.url), 'utf8'));

/** The fixture with two actors of the example avatar, hosted in one recording context. */
function hostedScene() {
  let scene = sceneFixture();
  scene.actors.push({
    ...scene.actors[0],
    id: 'guest',
    depth: 2.5,
    x: 400,
  });
  let canvas = fakeCanvas(1600, 900);
  let { gl, log } = recordingGl(canvas);
  let compositor = null;
  let actors = scene.actors.map((actor) => {
    let live = createSkeletalAvatar({
      gl,
      avatar: example,
      atlas: example.atlas,
      reducedMotion: true,
      mask: () => compositor.mask(),
      target: () => compositor.target(),
    });
    // Marks where in the log each actor is drawn.
    let drawFrame = live.drawFrame;
    live.drawFrame = (timeMs) => {
      log.push(`actor ${actor.id}`);
      drawFrame(timeMs);
    };
    return {
      id: actor.id,
      canvas: example.canvas,
      live,
    };
  });
  let images = new Map(scene.assets.map((asset) => [asset.id, {
    width: asset.width,
    height: asset.height,
  }]));
  compositor = createSceneCompositor({
    gl,
    scene,
    images,
    actors,
  });
  return {
    scene,
    canvas,
    log,
    actors,
    compositor,
  };
}

/** The compositor's own draw calls and the hosted actors' draws, in order. */
function draws(log) {
  return log.filter((call) => call.startsWith('drawArrays') || call.startsWith('actor '));
}

test('projection: the dolly scales around the stage centre and the pan shifts nearer items more', () => {
  let stage = {
    width: 1600,
    height: 900,
  };
  let rect = {
    x: 700,
    y: 400,
    width: 200,
    height: 100,
  };
  let camera = {
    x: 0,
    y: 0,
    z: 0,
    focusDepth: 3,
  };
  assert.deepEqual(project({
    ...rect,
    depth: 3,
  }, camera, stage), rect, 'at rest an item is its rest rectangle');
  let dolly = project({
    ...rect,
    depth: 2,
  }, {
    ...camera,
    z: 1,
  }, stage);
  assert.deepEqual(dolly, {
    x: 600,
    y: 350,
    width: 400,
    height: 200,
  });
  let pan = {
    ...camera,
    x: 30,
  };
  let near = project({
    ...rect,
    depth: 1.5,
  }, pan, stage);
  let far = project({
    ...rect,
    depth: 30,
  }, pan, stage);
  assert.equal(project({
    ...rect,
    depth: 3,
  }, pan, stage).x, 670, 'the focus depth moves by the pan');
  assert.ok(rect.x - near.x > rect.x - far.x, 'parallax: the near item moves more');
  assert.deepEqual(stageFit(stage, 800, 900), {
    scale: 1,
    x: -400,
    y: 0,
  }, 'the stage covers the buffer, centred');
});

test('one context draws far to near, each actor at its place in the order, cleared once by the compositor', () => {
  let { scene, canvas, log, actors, compositor } = hostedScene();
  assert.deepEqual(compositor.order, ['sky', 'fog', 'host', 'guest', 'motes', 'grass']);
  assert.equal(canvas.contexts, 0, 'nothing asks the canvas for a context of its own');
  assert.equal(log.filter((call) => call === 'createFramebuffer').length, 1, 'one mask buffer, shared by both actors');
  log.length = 0;
  compositor.draw(stateAt(scene, 'desktop', 2500), 'desktop', 1000);
  assert.deepEqual(draws(log), ['drawArrays', 'drawArrays', 'actor host', 'actor guest', 'drawArraysInstanced', 'drawArrays']);
  assert.ok(log.includes('drawElements'), 'the actors draw their layers');
  assert.equal(defaultClears(log), 1, 'actors draw over the frame without clearing it');
  assert.ok(log.includes('bindFramebuffer(offscreen)'), 'clip layers use the shared mask buffer');
  assert.equal(log.filter((call) => call === 'createFramebuffer').length, 0, 'no buffer is made while drawing');
  log.length = 0;
  compositor.draw(stateAt(scene, 'desktop', 2500, { reducedMotion: true }), 'desktop', 1016);
  assert.ok(log.includes('drawArraysInstanced'), 'the fixture keeps still dust with reduced motion');
  log.length = 0;
  compositor.draw({
    ...stateAt(scene, 'desktop', 2500),
    dustSeconds: null,
  }, 'desktop', 1032);
  assert.ok(!log.includes('drawArraysInstanced'), 'dust that is off is not drawn');
  for (let actor of actors) actor.live.dispose();
  compositor.dispose();
});

test('a resize sizes the canvas, the shared mask and the hosted actors; a lost context draws nothing until restored', () => {
  let { scene, canvas, log, actors, compositor } = hostedScene();
  log.length = 0;
  compositor.resize(800, 450);
  assert.deepEqual([canvas.width, canvas.height], [800, 450]);
  assert.equal(log.filter((call) => call === 'createFramebuffer').length, 1, 'the one mask buffer is made again');
  canvas.dispatch('webglcontextlost');
  assert.equal(compositor.lost(), true);
  log.length = 0;
  compositor.draw(stateAt(scene, 'desktop', 0), 'desktop', 0);
  assert.equal(draws(log).length, 0);
  canvas.dispatch('webglcontextrestored');
  assert.equal(compositor.lost(), false);
  assert.equal(log.filter((call) => call === 'texImage2D').length, scene.assets.length + 1 + actors.length, 'plates, the mask and each atlas uploaded again');
  log.length = 0;
  compositor.draw(stateAt(scene, 'desktop', 0), 'desktop', 0);
  assert.equal(draws(log).length, 6);
  for (let actor of actors) actor.live.dispose();
  compositor.dispose();
});

test('dispose releases the compositor textures, programs and listeners', () => {
  let { canvas, log, actors, compositor } = hostedScene();
  for (let actor of actors) actor.live.dispose();
  compositor.dispose();
  let count = (name) => log.filter((call) => call === name).length;
  assert.equal(count('deleteTexture'), count('createTexture'));
  assert.equal(count('deleteProgram'), count('createProgram'));
  assert.equal(count('deleteFramebuffer'), count('createFramebuffer'));
  assert.equal(canvas.listeners.size, 0);
});

test('a layer rectangle follows its keys, its composition placement and the asset proportions', () => {
  let scene = sceneFixture();
  let rest = layerRect(scene, 'desktop', scene.layers[1], stateAt(scene, 'desktop', 0));
  assert.equal(rest.height / rest.width, 16 / 64);
  let moved = layerRect(scene, 'desktop', scene.layers[1], {
    ...stateAt(scene, 'desktop', 0),
    layers: {
      grass: {
        dx: -100,
        dy: 0,
        opacity: 1,
      },
    },
  });
  assert.ok(moved.x < rest.x);
  let portrait = layerRect(scene, 'portrait', scene.layers[1], stateAt(scene, 'portrait', 0));
  assert.notEqual(portrait.width, rest.width, 'the portrait composition places it again');
});
