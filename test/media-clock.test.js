import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import {
  buildTimeline,
  createMediaClock,
  createTourPlayer,
  timingFromAlignedSequence,
} from '../src/player/index.js';

/** Deterministic frame loop: frames run every 16ms of simulated time. */
function fakeDriver() {
  let t = 0;
  let queue = [];
  let nextHandle = 1;
  return {
    now: () => t,
    requestFrame(callback) {
      const handle = nextHandle;
      nextHandle += 1;
      queue.push({ handle, callback });
      return handle;
    },
    cancelFrame(handle) {
      queue = queue.filter((item) => item.handle !== handle);
    },
    advance(ms) {
      const end = t + ms;
      while (t < end) {
        t = Math.min(end, t + 16);
        const due = queue;
        queue = [];
        for (const item of due) item.callback();
      }
    },
  };
}

/** Stand-in for HTMLAudioElement: the test moves `currentTime` and fires `ended`. */
function fakeAudio() {
  const listeners = {};
  return {
    src: '',
    currentTime: 0,
    playbackRate: 1,
    paused: true,
    play() {
      this.paused = false;
      return Promise.resolve();
    },
    pause() {
      this.paused = true;
    },
    addEventListener(type, callback) {
      (listeners[type] ??= []).push(callback);
    },
    dispatch(type) {
      for (const callback of listeners[type] ?? []) callback();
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
    {
      id: 'c2',
      kind: 'cue',
      turnId: 'n2',
      timing: { at: { anchor: 'turn-start' }, leadMs: 0, gestureDurationMs: 0 },
      cue: { kind: 'interaction', interaction: { type: 'scroll' }, targetId: 'steps' },
    },
  ],
};

// Recorded word timing, as read from aligned sequences. n1 lasts 2000 ms, n2 1500 ms.
const timings = {
  n1: {
    durationMs: 2000,
    words: [
      { text: 'Hello', startMs: 100, endMs: 600 },
      { text: 'there', startMs: 600, endMs: 1200 },
      { text: 'world', startMs: 1300, endMs: 1900 },
    ],
  },
  n2: {
    durationMs: 1500,
    words: [
      { text: 'Second', startMs: 0, endMs: 500 },
      { text: 'part', startMs: 500, endMs: 900 },
      { text: 'here', startMs: 900, endMs: 1400 },
    ],
  },
};

function setup() {
  const timeline = buildTimeline(project, { timings });
  const audio = fakeAudio();
  const driver = fakeDriver();
  const clock = createMediaClock({
    timeline,
    sources: { n1: 'clips/n1.opus', n2: 'clips/n2.opus' },
    createAudio: () => audio,
    now: driver.now,
  });
  const performed = [];
  const cues = [];
  const player = createTourPlayer({
    project,
    timings,
    clock,
    driver,
    presenter: { perform: (event) => performed.push(event.cellId), clear() {} },
    onEvent: (type, detail) => {
      if (type === 'cue') cues.push(detail.event.cellId);
    },
  });
  return { audio, driver, player, performed, cues, timeline };
}

describe('timingFromAlignedSequence', () => {
  it('reads word times and the media duration from an aligned sequence', () => {
    const sequence = {
      media: { durationMs: 2000 },
      turns: [{ words: [{ text: 'Hi', startMs: 100, endMs: 300 }, { text: 'there', startMs: 300, endMs: 800 }] }],
    };
    const timing = timingFromAlignedSequence(sequence);
    assert.equal(timing.durationMs, 2000);
    assert.deepEqual(timing.words.map((word) => [word.text, word.startMs, word.charStart]), [
      ['Hi', 100, 0],
      ['there', 300, 3],
    ]);
  });
});

describe('buildTimeline with recorded timings', () => {
  it('uses the recorded durations and word times instead of the estimate', () => {
    const timeline = buildTimeline(project, { timings });
    assert.equal(timeline.turns[0].durationMs, 2000);
    assert.equal(timeline.turns[1].startMs, 2000);
    const c1 = timeline.events.find((event) => event.cellId === 'c1');
    assert.equal(c1.startMs, 1300, 'speech anchor resolves to the recorded word start');
  });
});

describe('createMediaClock', () => {
  it('refuses to build when a turn has no audio source', () => {
    const timeline = buildTimeline(project, { timings });
    assert.throws(
      () => createMediaClock({ timeline, sources: { n1: 'clips/n1.opus' }, createAudio: fakeAudio }),
      /n2/u,
    );
  });

  it('fires cues when the audio reaches them, not when wall time passes', () => {
    const { audio, driver, player, performed, cues } = setup();
    player.play();
    assert.equal(audio.src, 'clips/n1.opus');
    assert.equal(audio.paused, false);

    driver.advance(500);
    assert.deepEqual(cues, [], 'wall time alone does not move the tour');

    audio.currentTime = 1.4;
    driver.advance(16);
    assert.deepEqual(cues, ['c1']);
    assert.deepEqual(performed, ['c1']);
  });

  it('moves to the next clip when the current one ends', () => {
    const { audio, driver, player, cues } = setup();
    player.play();
    audio.currentTime = 2.0;
    audio.dispatch('ended');
    assert.equal(audio.src, 'clips/n2.opus');
    assert.equal(audio.paused, false);

    audio.currentTime = 0.5;
    driver.advance(16);
    assert.equal(player.state().turn, 'n2');
    assert.equal(player.state().position, 2500);
    assert.deepEqual(cues, ['c1', 'c2']);
  });

  it('ends the tour after the last clip', () => {
    const { audio, driver, player } = setup();
    player.play();
    audio.currentTime = 2.0;
    audio.dispatch('ended');
    audio.currentTime = 1.5;
    audio.dispatch('ended');
    driver.advance(16);
    assert.equal(player.state().playing, false);
    assert.equal(player.state().position, 3500);
  });

  it('pauses and seeks into another clip without playing by itself', () => {
    const { audio, driver, player } = setup();
    player.play();
    driver.advance(16);
    player.pause();
    assert.equal(audio.paused, true);

    player.seek(2100);
    assert.equal(audio.src, 'clips/n2.opus');
    assert.ok(Math.abs(audio.currentTime - 0.1) < 1e-9);
    assert.equal(audio.paused, true);

    player.play();
    assert.equal(audio.paused, false);
    assert.equal(player.state().position, 2100);
  });

  it('keeps the tour running by wall time after the last clip, until a trailing cue', async () => {
    const trailing = {
      cells: [
        ...project.cells,
        {
          id: 'c3',
          kind: 'cue',
          turnId: 'n2',
          timing: { at: { anchor: 'turn-end' }, leadMs: 0, gestureDurationMs: 800 },
          cue: { kind: 'focus', focus: { mode: 'frame' }, targetId: 'end' },
        },
      ],
    };
    const timeline = buildTimeline(trailing, { timings });
    const audio = fakeAudio();
    const driver = fakeDriver();
    const clock = createMediaClock({
      timeline,
      sources: { n1: 'clips/n1.opus', n2: 'clips/n2.opus' },
      createAudio: () => audio,
      now: driver.now,
    });
    const cues = [];
    const player = createTourPlayer({
      project: trailing,
      timings,
      clock,
      driver,
      onEvent: (type, detail) => {
        if (type === 'cue') cues.push(detail.event.cellId);
      },
    });
    player.play();
    audio.currentTime = 2.0;
    audio.dispatch('ended');
    audio.currentTime = 1.0;
    audio.dispatch('ended');
    // The audio ended at 3000 ms; the cue lasts until the timeline end at 3500 ms.
    driver.advance(400);
    assert.equal(player.state().playing, true);
    assert.ok(player.state().position >= 3000 && player.state().position < timeline.durationMs);
    driver.advance(400);
    assert.equal(player.state().playing, false);
    assert.equal(player.state().position, timeline.durationMs);
    assert.ok(cues.includes('c3'), 'the trailing cue still fires after the clips end');
  });

  it('reports blocked playback and stops the tour instead of playing in silence', async () => {
    const timeline = buildTimeline(project, { timings });
    const driver = fakeDriver();
    const audio = fakeAudio();
    audio.play = () => Promise.reject(Object.assign(new Error('blocked'), { name: 'NotAllowedError' }));
    const clock = createMediaClock({
      timeline,
      sources: { n1: 'clips/n1.opus', n2: 'clips/n2.opus' },
      createAudio: () => audio,
      now: driver.now,
    });
    const events = [];
    const player = createTourPlayer({
      project,
      timings,
      clock,
      driver,
      onEvent: (type) => events.push(type),
    });
    player.play();
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(player.state().playing, false);
    assert.ok(events.includes('blocked'));
  });

  it('reports a source failure as an error, not as autoplay blocking', async () => {
    const timeline = buildTimeline(project, { timings });
    const driver = fakeDriver();
    const audio = fakeAudio();
    audio.play = () => Promise.reject(Object.assign(new Error('no source'), { name: 'NotSupportedError' }));
    const clock = createMediaClock({
      timeline,
      sources: { n1: 'clips/n1.opus', n2: 'clips/n2.opus' },
      createAudio: () => audio,
      now: driver.now,
    });
    const events = [];
    const player = createTourPlayer({
      project,
      timings,
      clock,
      driver,
      onEvent: (type, detail) => events.push([type, detail.name]),
    });
    player.play();
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(player.state().playing, false);
    assert.deepEqual(events.find(([type]) => type === 'error'), ['error', 'NotSupportedError']);
    assert.ok(!events.some(([type]) => type === 'blocked'));
  });

  it('applies the player default rate to the audio from the start', () => {
    const timeline = buildTimeline(project, { timings });
    const audio = fakeAudio();
    const driver = fakeDriver();
    const clock = createMediaClock({
      timeline,
      sources: { n1: 'clips/n1.opus', n2: 'clips/n2.opus' },
      createAudio: () => audio,
      now: driver.now,
    });
    createTourPlayer({ project, timings, clock, driver, rate: 2 });
    assert.equal(audio.playbackRate, 2, 'the panel rate and the audio rate agree before Play');
  });

  it('applies the playback rate to the audio element', () => {
    const { audio, player } = setup();
    player.setRate(2);
    assert.equal(audio.playbackRate, 2);
  });
});
