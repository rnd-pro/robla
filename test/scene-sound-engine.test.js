// createSceneSound against a stand-in audio context and fetch: what it makes and fetches before and after the
// visitor's click, muted and not.
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { createSceneSound } from '../src/scene/sound.js';
import { soundSceneFixture } from './helpers/scene.js';

/** A live audio context that records its state; its nodes accept every call. */
function standInContext() {
  let node = () => ({
    gain: param(),
    frequency: param(),
    pan: param(),
    connect(next) {
      return next;
    },
    disconnect() {},
  });
  let param = () => ({
    value: 1,
    setTargetAtTime() {},
    setValueAtTime() {},
    linearRampToValueAtTime() {},
    cancelScheduledValues() {},
  });
  return {
    state: 'suspended',
    currentTime: 0,
    destination: node(),
    createGain: node,
    createBiquadFilter: node,
    createStereoPanner: node,
    async resume() {
      this.state = 'running';
    },
    async suspend() {
      this.state = 'suspended';
    },
    async close() {
      this.state = 'closed';
    },
    async decodeAudioData() {
      return {
        duration: 1,
      };
    },
  };
}

/** Counts the clip requests made while `run` goes on. */
async function requestsDuring(t, run) {
  let requests = [];
  let original = globalThis.fetch;
  globalThis.fetch = async (url) => {
    requests.push(String(url));
    return new Response(new Uint8Array(4));
  };
  t.after(() => {
    globalThis.fetch = original;
  });
  await run();
  return requests;
}

test('a muted scene makes no audio context and fetches no clip until its sound is turned on, then fetches each clip once', async (t) => {
  let scene = soundSceneFixture();
  let contexts = [];
  let sound = createSceneSound(scene, {
    base: 'https://example.test/scene/',
    muted: true,
    createContext: () => {
      contexts.push(standInContext());
      return contexts.at(-1);
    },
  });
  let muted = await requestsDuring(t, async () => {
    await sound.unlock();
    sound.setScene(structuredClone(scene));
  });
  assert.deepEqual(muted, []);
  assert.equal(contexts.length, 0);
  assert.equal(sound.stats().state, 'none');

  let on = await requestsDuring(t, async () => {
    let first = sound.setMuted(false);
    // A second click while the clips are on their way asks for none of them again.
    let second = sound.unlock();
    await Promise.all([
      first,
      second,
    ]);
  });
  assert.equal(contexts.length, 1);
  assert.equal(contexts[0].state, 'running');
  assert.deepEqual(on.sort(), scene.sound.clips.map((clip) => `https://example.test/scene/${clip.src}`).sort());
  assert.equal(sound.stats().clips, scene.sound.clips.length);

  sound.setMuted(true);
  let again = await requestsDuring(t, () => sound.setMuted(false));
  assert.deepEqual(again, [], 'decoded clips are not fetched again');
  sound.dispose();
  assert.equal(contexts[0].state, 'closed');
});

test('a scene whose sound is on makes nothing before the click, and the click starts it', async (t) => {
  let made = 0;
  let sound = createSceneSound(soundSceneFixture(), {
    base: 'https://example.test/scene/',
    createContext: () => {
      made += 1;
      return standInContext();
    },
  });
  let before = await requestsDuring(t, () => {
    sound.step({
      elapsedMs: 0,
      timeMs: 0,
      playing: true,
      composition: 'desktop',
      camera: {
        x: 0,
        y: 0,
        z: 0,
        focusDepth: 3,
      },
      speaking: false,
      actor: () => null,
    });
  });
  assert.deepEqual(before, []);
  assert.equal(made, 0);
  let after = await requestsDuring(t, () => sound.unlock());
  assert.equal(made, 1);
  assert.ok(after.length > 0);
  sound.dispose();
});

test('a stalled clip times out, reports its failure and releases the pending request', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let failures = [];
  let requests = [];
  t.mock.method(globalThis, 'fetch', (_, { signal }) => {
    requests.push(signal);
    return new Promise(() => {});
  });
  let sound = createSceneSound(soundSceneFixture(), {
    base: 'https://example.test/scene/',
    muted: false,
    createContext: standInContext,
    onTrace(type, { clip }) {
      if (type === 'clip-error') failures.push(clip);
    },
  });
  let ready = sound.unlock();
  assert.ok(requests.length > 0);
  t.mock.timers.tick(15001);
  await ready;
  assert.ok(requests.every((signal) => signal.aborted));
  assert.equal(failures.length, requests.length);
  assert.equal(sound.stats().fetching, 0);
  sound.dispose();
});
