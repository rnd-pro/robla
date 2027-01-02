import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';

import { createCast } from '../src/components/cast.js';

/** The browser globals the cast's gaze touches as it starts; its frames never run here. */
const BROWSER = {
  document: {
    documentElement: {
      addEventListener() {},
      removeEventListener() {},
    },
  },
  addEventListener() {},
  removeEventListener() {},
  matchMedia: () => ({
    matches: false,
  }),
  requestAnimationFrame: () => 0,
  cancelAnimationFrame() {},
};

const line = (id, persona, gesture) => ({
  kind: 'narration',
  turn: {
    id,
    persona,
    ...(gesture ? { gesture } : {}),
  },
});

function fakeAvatar() {
  let played = [];
  return {
    played,
    setState() {},
    setSpeechClock(read) {
      this.speech = read;
    },
    setMusicClock() {},
    playGesture: (name) => played.push(name),
  };
}

function fakeTour() {
  let listeners = [];
  let speech = null;
  let playing = false;
  return {
    player: {
      subscribe(listener) {
        listeners.push(listener);
        return () => listeners.splice(listeners.indexOf(listener), 1);
      },
      state: () => ({
        playing,
      }),
      timeline: {
        turns: [],
      },
    },
    getSpeechClock: () => speech,
    /** Plays on to a line, or pauses with `null`. */
    say(turnId) {
      playing = turnId !== null;
      speech = turnId ? {
        turnId,
        playing,
        positionMs: 0,
        words: [],
      } : speech;
      for (let listener of listeners) listener({ type: playing ? 'time' : 'state' });
    },
  };
}

describe('createCast', () => {
  let saved = {};
  before(() => {
    for (let [name, value] of Object.entries(BROWSER)) {
      saved[name] = Object.getOwnPropertyDescriptor(globalThis, name);
      Object.defineProperty(globalThis, name, {
        value,
        configurable: true,
        writable: true,
      });
    }
  });

  after(() => {
    for (let [name, descriptor] of Object.entries(saved)) {
      if (descriptor) Object.defineProperty(globalThis, name, descriptor);
      else delete globalThis[name];
    }
  });

  it('has the performers of a line play its gesture once, as the line starts', () => {
    let project = {
      cast: [
        {
          id: 'host',
          lead: true,
        },
        {
          id: 'guest',
        },
      ],
      cells: [
        line('hello', 'host', 'needle-swing'),
        line('answer', 'robot', 'needle-swing'),
        line('question', 'guest'),
        line('together', 'all', 'shrug'),
      ],
    };
    let host = fakeAvatar();
    let guest = fakeAvatar();
    let cast = createCast({
      project,
      members: {
        host: { avatar: host },
        guest: { avatar: guest },
      },
    });
    let tour = fakeTour();
    let stop = cast.attach(tour);
    cast.tourOptions.avatarAdapter.setSpeechClock();
    tour.say('hello');
    assert.equal(host.speech().turnId, 'hello');
    assert.equal(guest.speech(), null);
    tour.say('hello');
    tour.say(null);
    assert.equal(tour.getSpeechClock().turnId, 'hello');
    assert.equal(host.speech(), null);
    tour.say('hello');
    assert.equal(host.speech().turnId, 'hello');
    assert.deepEqual(host.played, ['needle-swing'], 'once per line, also after a pause');
    tour.say('answer');
    tour.say('question');
    assert.deepEqual(host.played, ['needle-swing'], 'not on the robot\'s line, nor on a line without a gesture');
    assert.deepEqual(guest.played, []);
    tour.say('together');
    assert.deepEqual(host.played, ['needle-swing', 'shrug']);
    assert.deepEqual(guest.played, ['shrug']);
    stop();
  });
});
