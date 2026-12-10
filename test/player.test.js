import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

import { estimateNarrationTimings } from '../src/align.js';
import { buildTimeline, createTourPlayer, timeNarrationText } from '../src/player/index.js';
import { findExclusiveCollisions } from '../src/player/schedule.js';
import { assertNoCollisions } from '../src/player/schedule.js';

const here = dirname(fileURLToPath(import.meta.url));
const example = JSON.parse(readFileSync(join(here, '../examples/zero-audio-tour/compiled.json'), 'utf8'));

/** Deterministic clock: frames run every 16ms of simulated time. */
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

function recorder() {
  const performed = [];
  const events = [];
  return {
    performed,
    events,
    presenter: { perform: (event) => performed.push(event.cellId), clear() {} },
    onEvent: (type, detail) => {
      if (type === 'cue') events.push(detail.event.cellId);
    },
  };
}

describe('timeNarrationText', () => {
  it('matches the compiler word-timing estimate exactly', () => {
    const text = 'Welcome to a guided tour, read it here. Second sentence now';
    const words = text.split(/\s+/u).map((token) => ({ text: token }));
    const expected = estimateNarrationTimings(words, { wordsPerMinute: 150 });
    const timed = timeNarrationText(text, 150);
    assert.equal(timed.durationMs, expected.durationMs);
    assert.deepEqual(timed.words.map((word) => [word.text, word.startMs, word.endMs]),
      expected.words.map((word) => [word.text, word.startMs, word.endMs]));
  });
});

describe('buildTimeline', () => {
  it('lays narration turns back to back and resolves speech anchors', () => {
    const timeline = buildTimeline(example);
    assert.equal(timeline.turns.length, 1);
    const turn = timeline.turns[0];
    assert.ok(turn.leadInMs > 0, 'the setup cue delays the narration');
    assert.equal(turn.startMs, turn.leadInMs);
    assert.equal(timeline.events[0].startMs, 0);
    const scroll = timeline.events.find((event) => event.cellId === 'show:cue:quickstart.02:scroll');
    const anchorWord = turn.words.find((word) => word.text === 'architecture');
    assert.ok(scroll.startMs < anchorWord.startMs, 'scroll leads its speech anchor');
  });

  it('pushes a frame after its settled scroll dependency', () => {
    const timeline = buildTimeline(example);
    const scroll = timeline.events.find((event) => event.cellId === 'show:cue:quickstart.02:scroll');
    const frame = timeline.events.find((event) => event.cellId === 'show:cue:quickstart.02');
    assert.ok(frame.startMs >= scroll.endMs);
  });

  it('keeps events sorted by start time and reports a duration covering every event', () => {
    const timeline = buildTimeline(example);
    const starts = timeline.events.map((event) => event.startMs);
    assert.deepEqual(starts, [...starts].sort((a, b) => a - b));
    assert.ok(timeline.durationMs >= Math.max(...timeline.events.map((event) => event.endMs)));
  });

  it('anchors a speech cue on its compiled word index, not on the quote text', () => {
    const base = buildTimeline(example);
    const cell = example.cells.find((item) => item.timing?.at?.anchor === 'speech');
    const index = base.turns[0].words.findIndex((word) => word.text === 'architecture');
    const edited = structuredClone(example);
    const target = edited.cells.find((item) => item.id === cell.id);
    target.timing.at = { ...target.timing.at, quote: 'text that is not spoken', wordIndex: index };
    const expected = base.events.find((event) => event.cellId === cell.id);
    const actual = buildTimeline(edited).events.find((event) => event.cellId === cell.id);
    assert.ok(index >= 0);
    assert.equal(actual.startMs, expected.startMs);
  });

  it('fails loudly when a speech anchor points at no word', () => {
    const edited = structuredClone(example);
    const cell = edited.cells.find((item) => item.timing?.at?.anchor === 'speech');
    cell.timing.at = { ...cell.timing.at, quote: 'text that is not spoken', wordIndex: 100000 };
    assert.throws(() => buildTimeline(edited), /has no word in turn/);
  });

  it('rejects two gestures that overlap in one exclusive collision domain', () => {
    const edited = structuredClone(example);
    const domains = new Set(edited.policy.collisionDomains.filter((domain) => domain.exclusive).map((domain) => domain.id));
    const gesture = edited.cells.find((item) => item.kind === 'cue'
      && domains.has(edited.layers.find((layer) => layer.id === item.layerId)?.collisionDomainId));
    assert.ok(gesture, 'the fixture has a gesture cue in an exclusive domain');
    edited.cells.push({ ...structuredClone(gesture), id: `${gesture.id}:overlap`, dependsOn: [] });
    const { collisions } = buildTimeline(edited);
    assert.ok(collisions.length > 0, 'the overlap is reported');
    assert.throws(() => assertNoCollisions({ collisions }), /starts \d+ ms before/);
  });

  it('reports every gesture that a long gesture overlaps, not only the next one', () => {
    const event = (cellId, startMs, endMs) => ({
      cellId, startMs, endMs, collisionDomainId: 'presenter', hand: 'robot',
    });
    const collisions = findExclusiveCollisions(
      [event('long', 0, 5000), event('short', 1000, 1500), event('later', 2000, 2500)],
      [{ id: 'presenter', exclusive: true }],
    );
    let pairs = collisions.map(({ before, after }) => `${before.cellId}>${after.cellId}`);
    assert.deepEqual(pairs, ['long>short', 'long>later']);
  });

  const handProject = (...cues) => ({
    layers: [{ id: 'hand', collisionDomainId: 'presenter' }],
    policy: { collisionDomains: [{ id: 'presenter', exclusive: true }] },
    cells: cues.map(([id, fromMs, toMs]) => ({
      kind: 'cue', id, layerId: 'hand', turnId: null,
      timing: { at: { anchor: 'turn-start', offsetMs: fromMs }, gestureDurationMs: toMs - fromMs },
    })),
  });
  const times = (timeline) => timeline.events.map(({ cellId, startMs, endMs }) => [cellId, startMs, endMs]);

  it('fits overlapping gestures: cuts the earlier one short, then delays the next', () => {
    const timeline = buildTimeline(handProject(['first', 0, 2000], ['second', 1200, 2200], ['third', 1300, 2300]));
    assert.deepEqual(times(timeline), [['first', 0, 1200], ['second', 1200, 2000], ['third', 2000, 3000]]);
    assert.deepEqual(timeline.collisions, []);
  });

  it('keeps the times of gestures that do not overlap', () => {
    const timeline = buildTimeline(handProject(['first', 0, 2000], ['second', 2500, 3000]));
    assert.deepEqual(times(timeline), [['first', 0, 2000], ['second', 2500, 3000]]);
  });

  it('takes the timings of a track and never delays its narration', () => {
    let turns = Object.fromEntries(buildTimeline(example).turns.map(({ id, text }) => {
      let words = text.split(' ').map((word, index) => ({ text: word, startMs: index * 300, endMs: index * 300 + 200 }));
      return [id, { durationMs: words.length * 300, words }];
    }));
    let timeline = buildTimeline({ ...example, track: { url: 'song.mp3', durationMs: 1, turns } });
    assert.ok(timeline.turns.every((turn) => turn.leadInMs === 0 && turn.durationMs === turns[turn.id].durationMs));
    assert.ok(timeline.events.every((event) => event.startMs >= timeline.turns
      .find((turn) => turn.id === event.turnId).startMs));
  });
});

describe('createTourPlayer', () => {
  it('dispatches frame and scroll cues in order while the clock runs', () => {
    const driver = fakeDriver();
    const rec = recorder();
    const player = createTourPlayer({ project: example, driver, presenter: rec.presenter, onEvent: rec.onEvent, rate: 1 });
    player.play();
    driver.advance(player.state().duration + 100);
    assert.deepEqual(rec.events, [
      'show:cue:quickstart.01',
      'show:cue:quickstart.02:scroll',
      'show:cue:quickstart.02',
      'show:cue:quickstart.03:scroll',
      'show:cue:quickstart.03',
    ]);
    // The presenter receives every cue; it decides what to draw (the DOM presenter draws frames and scrolls).
    assert.deepEqual(rec.performed, rec.events);
    assert.equal(player.state().playing, false, 'playback stops at the end');
  });

  it('plays cues that start near the end of the tour', () => {
    const driver = fakeDriver();
    const rec = recorder();
    const player = createTourPlayer({ project: example, driver, presenter: rec.presenter, onEvent: rec.onEvent, rate: 2 });
    player.play();
    driver.advance(player.state().duration + 200);
    assert.ok(rec.events.includes('show:cue:quickstart.03'), 'last cue must not be dropped at the end');
  });

  it('pauses and resumes without losing position', () => {
    const driver = fakeDriver();
    const player = createTourPlayer({ project: example, driver, rate: 1 });
    player.play();
    driver.advance(1000);
    player.pause();
    const paused = player.state().position;
    driver.advance(5000);
    assert.equal(player.state().position, paused);
    player.play();
    driver.advance(500);
    assert.ok(Math.abs(player.state().position - (paused + 500)) < 40);
  });

  it('advances faster at a higher rate', () => {
    const driver = fakeDriver();
    const player = createTourPlayer({ project: example, driver, rate: 1 });
    player.setRate(2);
    player.play();
    driver.advance(1000);
    assert.ok(Math.abs(player.state().position - 2000) < 40, `position ${player.state().position}`);
  });

  it('gives the speech clock of the line being spoken for lip-sync', () => {
    const driver = fakeDriver();
    const player = createTourPlayer({ project: example, driver, rate: 1 });
    const [turn] = player.timeline.turns;
    assert.equal(player.speech(), null);
    player.play();
    driver.advance(turn.startMs + 500);
    const speech = player.speech();
    assert.equal(speech.turnId, turn.id);
    assert.equal(speech.playing, true);
    assert.equal(speech.words, turn.words);
    assert.equal(speech.positionMs, player.state().position);
  });

  it('refuses unsupported rates', () => {
    const player = createTourPlayer({ project: example, driver: fakeDriver() });
    assert.throws(() => player.setRate(3), RangeError);
  });

  it('seeking forward skips past cues instead of replaying them', () => {
    const driver = fakeDriver();
    const rec = recorder();
    const player = createTourPlayer({ project: example, driver, presenter: rec.presenter, onEvent: rec.onEvent, rate: 1 });
    // Only the cue still active at the seek point is shown; cues that already ended are not replayed.
    const last = player.timeline.events.find((event) => event.cellId === 'show:cue:quickstart.03');
    player.seek(last.endMs - 50);
    assert.deepEqual(rec.events, ['show:cue:quickstart.03']);
    player.play();
    driver.advance(player.state().duration);
    assert.deepEqual(rec.events, ['show:cue:quickstart.03']);
  });

  it('seekTurn moves to the next and previous narration turn', () => {
    const driver = fakeDriver();
    const player = createTourPlayer({ project: example, driver });
    player.seekTurn(1);
    assert.equal(player.state().position, player.state().duration);
    player.seekTurn(-1);
    assert.equal(player.state().position, 0);
  });

  it('exposes the highlighted word for subtitles', () => {
    const driver = fakeDriver();
    const player = createTourPlayer({ project: example, driver, rate: 1 });
    const word = player.timeline.turns[0].words[3];
    player.seek(word.startMs + 1);
    const view = player.subtitle();
    assert.equal(view.turn, 'quickstart');
    assert.equal(view.wordIndex, 3);
    assert.equal(player.state().word, word.text);
  });

  it('notifies subscribers and stops receiving after unsubscribe', () => {
    const driver = fakeDriver();
    const player = createTourPlayer({ project: example, driver });
    const seen = [];
    const unsubscribe = player.subscribe((event) => seen.push(event.type));
    player.play();
    unsubscribe();
    driver.advance(100);
    assert.ok(seen.includes('state'));
    const count = seen.length;
    player.pause();
    assert.equal(seen.length, count);
  });
});

describe('browser portability', () => {
  it('player and timing modules import no Node built-ins', async () => {
    const { readdirSync } = await import('node:fs');
    const files = [
      join(here, '../src/timing.js'),
      ...readdirSync(join(here, '../src/player'), { recursive: true })
        .filter((name) => name.endsWith('.js'))
        .map((name) => join(here, '../src/player', name)),
    ];
    for (const file of files) {
      const source = readFileSync(file, 'utf8');
      assert.doesNotMatch(source, /from\s+['"]node:/u, `${file} imports a Node built-in`);
    }
  });
});
