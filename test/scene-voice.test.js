// A scene's line clips loaded before their cues: the line then plays from the clip in memory, on the element that
// loaded it, without loading it again (the audio started about 0.4 s after its cue when it was first requested then).

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { createSceneVoice } from '../src/scene/voice.js';

/** A media element that counts how often a clip is loaded into it. */
class FakeAudio {
  loads = 0;
  currentTime = 0;
  paused = true;
  preload = '';
  #src = '';

  get src() {
    return this.#src;
  }

  set src(value) {
    this.#src = value;
    this.loads += 1;
  }

  load() {}

  play() {
    this.paused = false;
    return Promise.resolve();
  }

  pause() {
    this.paused = true;
  }

  addEventListener() {}

  removeEventListener() {}
}

test('a preloaded line plays from memory on the element that loaded it', async (t) => {
  let fetched = [];
  let original = globalThis.fetch;
  globalThis.fetch = async (url) => {
    fetched.push(String(url));
    return new Response(new Blob([
      new Uint8Array(16),
    ], {
      type: 'audio/ogg',
    }));
  };
  t.after(() => {
    globalThis.fetch = original;
  });
  let made = [];
  let voice = createSceneVoice({
    recordings: {
      guest: {
        url: 'http://127.0.0.1/voice/guest.opus',
        alignment: {
          media: {
            durationMs: 900,
          },
          turns: [
            {
              words: [
                {
                  text: 'Hey',
                  startMs: 100,
                  endMs: 400,
                },
              ],
            },
          ],
        },
      },
    },
    createAudio() {
      let audio = new FakeAudio();
      made.push(audio);
      return audio;
    },
  });

  await voice.preload([
    '094-guest',
    '094-guest',
    'missing',
  ]);
  assert.deepEqual(fetched, [
    'http://127.0.0.1/voice/guest.opus',
  ]);
  assert.equal(made.length, 1);
  assert.match(made[0].src, /^blob:/);

  let cue = {
    id: 'line',
    atMs: 0,
    kind: 'line',
    actor: 'crow',
    turn: '094-guest',
  };
  assert.equal(voice.say(cue, {}), true);
  assert.equal(made.length, 1, 'no new element for the line');
  assert.equal(made[0].loads, 1, 'the clip is not loaded again');
  assert.equal(made[0].paused, false);
  made[0].currentTime = .315;
  voice.pause();
  assert.equal(made[0].paused, true);
  assert.equal(voice.positionMs(), 315);
  assert.equal(voice.speaking(), null);
  voice.resume();
  assert.equal(made[0].paused, false);
  assert.equal(made[0].currentTime, .315);
  assert.equal(voice.speaking(), 'guest');
  voice.dispose();
  assert.equal(voice.positionMs(), null);
  assert.equal(made[0].paused, true);
});
