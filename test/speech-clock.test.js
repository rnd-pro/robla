import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { buildTimeline, createSpeechClock, createTourPlayer } from '../src/player/index.js';

/** Stand-in for speechSynthesis: records utterances, the test fires their events. */
function fakeSynth() {
  const spoken = [];
  let cancels = 0;
  return {
    spoken,
    get cancels() {
      return cancels;
    },
    speak(utterance) {
      spoken.push(utterance);
    },
    cancel() {
      cancels += 1;
    },
  };
}

function fakeClock() {
  let t = 0;
  return {
    now: () => t,
    set(ms) {
      t = ms;
    },
  };
}

const project = {
  cells: [
    { id: 'n1', kind: 'narration', turn: { id: 'n1', text: 'Hello there world' } },
    { id: 'n2', kind: 'narration', turn: { id: 'n2', text: 'Second part here' } },
    {
      id: 'c1',
      kind: 'cue',
      turnId: 'n1',
      timing: { at: { anchor: 'speech', quote: 'world' }, leadMs: 0, gestureDurationMs: 500 },
      cue: { kind: 'focus', focus: { mode: 'frame' }, targetId: 'hero' },
    },
  ],
};

// Estimated timing (no recorded audio): 150 words per minute.
function setup() {
  const timeline = buildTimeline(project);
  const synth = fakeSynth();
  const clock = fakeClock();
  const ended = [];
  const speech = createSpeechClock({
    timeline,
    synth,
    createUtterance: (text) => ({ text, rate: 1 }),
    now: clock.now,
    onEnded: () => ended.push(true),
  });
  return { timeline, synth, clock, speech, ended };
}

describe('createSpeechClock', () => {
  it('speaks the turns in order with the playback rate', () => {
    const { synth, speech, clock } = setup();
    speech.setRate(2);
    speech.start(0);
    assert.equal(synth.spoken.length, 1);
    assert.equal(synth.spoken[0].text, 'Hello there world');
    assert.equal(synth.spoken[0].rate, 2, 'rate applies when a turn starts');
    assert.equal(speech.position(), 0);
    clock.set(100);
    assert.ok(speech.position() > 0, 'position moves with wall time while speaking');
  });

  it('corrects the position from word boundary events', () => {
    const { synth, speech, clock, timeline } = setup();
    speech.start(0);
    const utterance = synth.spoken[0];
    const world = timeline.turns[0].words[2];
    clock.set(1000);
    utterance.onboundary({ name: 'word', charIndex: world.charStart });
    assert.equal(speech.position(), world.startMs, 'boundary sets the position to the word start');
    clock.set(1100);
    assert.equal(speech.position(), world.startMs + 100);
  });

  it('ignores boundaries from an utterance it already replaced', () => {
    const { synth, speech, clock, timeline } = setup();
    speech.start(0);
    const stale = synth.spoken[0];
    speech.seek(timeline.turns[1].startMs);
    clock.set(500);
    stale.onboundary({ name: 'word', charIndex: 0 });
    // Only the wall time since the seek counts; the stale word (charIndex 0) would have reset it to the turn start.
    assert.equal(speech.position(), timeline.turns[1].startMs + 500);
  });

  it('starts the next turn when an utterance ends, and reports the end of the tour', () => {
    const { synth, speech, ended } = setup();
    speech.start(0);
    synth.spoken[0].onend();
    assert.equal(synth.spoken.length, 2);
    assert.equal(synth.spoken[1].text, 'Second part here');
    synth.spoken[1].onend();
    assert.deepEqual(ended, [true]);
  });

  it('restarts the turn a seek lands in while playing', () => {
    const { synth, speech, timeline } = setup();
    speech.start(0);
    speech.seek(timeline.turns[1].startMs + 50);
    assert.equal(synth.spoken.length, 2);
    assert.equal(synth.spoken[1].text, 'Second part here');
    assert.ok(synth.cancels >= 2, 'the old utterance is cancelled');
  });

  it('stop cancels speech and ignores late events', () => {
    const { synth, speech, ended } = setup();
    speech.start(0);
    speech.stop();
    synth.spoken[0].onend();
    assert.deepEqual(ended, []);
    assert.equal(synth.spoken.length, 1);
  });

  it('drives the player: a cue fires when the speech boundary passes its word', () => {
    const timeline = buildTimeline(project);
    const synth = fakeSynth();
    const clock = fakeClock();
    const speech = createSpeechClock({
      timeline,
      synth,
      createUtterance: (text) => ({ text, rate: 1 }),
      now: clock.now,
    });
    const cues = [];
    let frame = null;
    const player = createTourPlayer({
      project,
      clock: speech,
      driver: {
        now: clock.now,
        requestFrame: (callback) => {
          frame = callback;
          return 1;
        },
        cancelFrame() {
          frame = null;
        },
      },
      onEvent: (type, detail) => {
        if (type === 'cue') cues.push(detail.event.cellId);
      },
    });
    player.play();
    const world = timeline.turns[0].words[2];
    // The browser reports the word; the next player frame must see it and fire the cue once.
    clock.set(1000);
    synth.spoken[0].onboundary({ name: 'word', charIndex: world.charStart });
    frame();
    assert.deepEqual(cues, ['c1']);
    frame?.();
    assert.deepEqual(cues, ['c1'], 'the cue is not fired twice');
  });
});
