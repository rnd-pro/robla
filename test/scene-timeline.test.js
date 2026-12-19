import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  actorStatesAt,
  cuesBetween,
  ease,
  reducedMotionOf,
  sampleKeys,
  sceneTime,
  stateAt,
} from '../src/scene/timeline.js';
import { sceneFixture } from './helpers/scene.js';

const near = (actual, expected, label) => assert.ok(Math.abs(actual - expected) < 1e-9, `${label}: ${actual} != ${expected}`);

test('keys hold before the first and after the last, and ease between', () => {
  let keys = [
    {
      atMs: 1000,
      x: 0,
    },
    {
      atMs: 3000,
      x: 100,
      y: 10,
    },
  ];
  assert.deepEqual(sampleKeys(keys, 0), {
    x: 0,
    y: 0,
  });
  assert.deepEqual(sampleKeys(keys, 5000), {
    x: 100,
    y: 10,
  });
  near(sampleKeys(keys, 2000).x, 50, 'halfway');
  near(sampleKeys(keys, 1500).x, 100 * ease(0.25), 'a quarter of the way, eased');
  assert.ok(sampleKeys(keys, 1500).x < 25, 'eased in');
  assert.deepEqual(sampleKeys(undefined, 10, { opacity: 1 }), { opacity: 1 });
  near(sampleKeys([{
    atMs: 0,
    dx: 0,
  }, {
    atMs: 100,
    dx: 10,
    opacity: 0.5,
  }], 100, { opacity: 1 }).opacity, 0.5, 'a missing field takes its default');
});

test('the state at key boundaries is the key itself, per composition', () => {
  let scene = sceneFixture();
  let at = (name, t) => stateAt(scene, name, t);
  assert.deepEqual(at('desktop', 0).camera, {
    x: -100,
    y: 0,
    z: 0,
    focusDepth: 3,
  });
  assert.deepEqual(at('desktop', 5000).camera, {
    x: 100,
    y: -10,
    z: 0.8,
    focusDepth: 3,
  });
  assert.deepEqual(at('desktop', 5000).layers.grass, {
    dx: -800,
    dy: 0,
    opacity: 0.5,
  });
  assert.equal(at('portrait', 5000).camera.x, -50, 'the portrait camera has its own keys');
  assert.equal(at('portrait', 5000).layers.grass.dx, -800, 'a place override without keys keeps the layer keys');
  near(at('desktop', 2500).camera.x, -100 + 200 * ease(0.5), 'eased between keys');
  assert.equal(at('desktop', 3000).fogSeconds, 3);
  assert.equal(at('desktop', 3000).dustSeconds, 3);
});

test('cues come in time order, each once per pass, wrapped for a loop', () => {
  let scene = sceneFixture();
  assert.deepEqual(cuesBetween(scene, 0, 10000).map((cue) => cue.id), ['smile', 'hello', 'look-up', 'wave', 'look-back']);
  assert.deepEqual(cuesBetween(scene, 2000, 4000).map((cue) => cue.id), ['hello'], 'from included, to excluded');
  assert.equal(sceneTime(scene, 23000), 3000);
  assert.equal(sceneTime({
    ...scene,
    loop: false,
  }, 23000), 10000);
  scene.cues.push({
    id: 'also-smile',
    atMs: 1000,
    kind: 'mood',
    actor: 'host',
    value: 'hint',
  });
  assert.deepEqual(cuesBetween(scene, 1000, 1001).map((cue) => cue.id), ['smile', 'also-smile'], 'document order at one time');
});

test('scrubbing to a time gives the actor states that playing to it gives', () => {
  let scene = sceneFixture();
  let played = {
    host: {
      mood: 'idle',
      look: null,
    },
  };
  let apply = (cue) => {
    if (cue.kind === 'mood') played[cue.actor].mood = cue.value;
    if (cue.kind === 'look') played[cue.actor].look = cue.value;
  };
  let from = 0;
  for (let t = 16; t <= 10000; t += 16) {
    cuesBetween(scene, from, t).forEach(apply);
    from = t;
    // A frame at t has performed the cues before t; the scrubbed state at t - 1 ms holds the same.
    assert.deepEqual(actorStatesAt(scene, t - 1), played, `at ${t} ms`);
  }
  assert.deepEqual(actorStatesAt(scene, 4500).host, {
    mood: 'happy',
    look: [0.3, -0.4],
  });
  assert.deepEqual(actorStatesAt(scene, 9000).host, {
    mood: 'happy',
    look: null,
  });
});

test('reduced motion holds the rest frame: camera and layers at rest, fog still, dust as the document says', () => {
  let scene = sceneFixture();
  let rest = stateAt(scene, 'desktop', 0);
  for (let t of [1234, 5000, 9999]) {
    let held = stateAt(scene, 'desktop', t, { reducedMotion: true });
    assert.deepEqual(held.camera, rest.camera);
    assert.deepEqual(held.layers, rest.layers);
    assert.equal(held.fogSeconds, 0);
    assert.equal(held.dustSeconds, 0, 'the fixture keeps its dust still');
  }
  delete scene.motion;
  assert.equal(reducedMotionOf(scene).dust, 'off');
  assert.equal(stateAt(scene, 'desktop', 5000, { reducedMotion: true }).dustSeconds, null, 'no dust by default');
  assert.deepEqual(stateAt(scene, 'desktop', 5000, { reducedMotion: true }).actors.host.mood, 'happy', 'cues still set states');
});
