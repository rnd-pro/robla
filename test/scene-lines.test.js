// Runtime lines of a scene: the script's rules with their paths, and the list's events against a clock and a voice
// that the test controls. The browser voice itself is checked live (see the card report).
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { createLiveVoiceAudio } from '../src/player/live-voice.js';
import { createSceneLines } from '../src/scene/lines.js';
import { createLineRun } from '../src/scene/line-run.js';
import { createAmbientClock, createMotionClock } from '../src/scene/ambient.js';
import { lineErrors, lineSources, planLines } from '../src/scene/line-plan.js';
import { prepareSceneSpeech } from '../src/scene/pronunciation.js';
import { stateAt } from '../src/scene/timeline.js';
import { sceneFixture } from './helpers/scene.js';

const scene = sceneFixture();

function script(lines = [
  { id: 'a', actor: 'host', text: 'Good morning friend' },
  { id: 'b', actor: 'host', atMs: 4000, text: 'It is cold', cues: [{ at: { word: 1 }, kind: 'look', value: [0.2, 0] }] },
]) {
  return { lines };
}

test('pitch reaches only the intended browser line and leaves its word timings intact', async () => {
  let source = script();
  let original = planLines(source);
  for (let pitch of ['1', NaN, 0.49, 2.01]) {
    source.lines[0].pitch = pitch;
    assert.deepEqual(lineErrors(source, scene), ['lines[0].pitch: must be 0.5..2']);
  }
  source.lines[0].pitch = 0.96;
  assert.deepEqual(lineErrors(source, scene), []);
  let plan = planLines(source);
  assert.deepEqual(plan[0].words, original[0].words);
  let said = [];
  let voice = createLiveVoiceAudio({
    lines: lineSources(plan).entries,
    audio: Object.assign(new EventTarget(), { pause() {} }),
    synth: {
      speak(utterance) {
        said.push(utterance.pitch);
        utterance.onend();
      },
    },
    createUtterance: () => ({ pitch: 1 }),
  });
  try {
    for (let line of plan) {
      voice.src = 'line:' + line.id;
      await voice.play();
    }
    assert.deepEqual(said, [0.96, 1]);
  } finally {
    voice.dispose();
  }
});

test('Rioplatense speech is opt-in, locale-bound and keeps the caption and cue indices', async () => {
  let text = '¿Ya llegó? Mirá el brillo.';
  let languages = ['es-AR', 'es', 'es-ES', 'es-MX', 'ru-RU', 'en-US'];
  let source = script(languages.map((lang, i) => ({ id: 's' + i, actor: 'host', text, lang })));
  assert.deepEqual(await prepareSceneSpeech(source), source);
  let filtered = await prepareSceneSpeech(source, { rioplatense: true });
  assert.deepEqual(filtered.lines.slice(1), source.lines.slice(1));
  let plan = planLines(filtered, 3000);
  let voice = lineSources(plan).entries.get('line:s0');
  assert.equal(voice.words.map(word => word.text).join(' '), '¿sha shegó? Mirá el brisho.');
  assert.equal(plan[0].words.map(word => word.text).join(' '), text);
  assert.equal(voice.words.at(-1).startMs + 3000, plan[0].words.at(-1).startMs);
  assert.equal(source.lines[0].dictionary, undefined);
});

test('manual readings override accent hints without shifting the next word', async () => {
  let line = { id: 's', actor: 'host', text: 'Ya   llegó', lang: 'es-AR', dictionary: { Ya: 'Ahora mismo' } };
  let prepared = await prepareSceneSpeech(script([line]), { rioplatense: true });
  let plan = planLines(prepared);
  let spoken = lineSources(plan).entries.get('line:s').words;
  assert.deepEqual(spoken.map(word => word.text), ['Ahora', 'mismo', 'shegó']);
  assert.equal(plan[0].words[1].startMs, spoken[2].startMs);
});

/** A clock the test moves by hand, and a voice that records what it was asked to do. */
function harness({ noAvatar = false } = {}) {
  let log = [];
  let clock = {
    at: 0,
    held: 0,
    running: false,
    destroyed: false,
    ended: null,
  };
  let voice = {
    silent: false,
    disposed: false,
    onStandIn: null,
  };
  let bridges = [];
  let live = {
    setState: (value) => log.push(`mood:${value}`),
    playGesture: (value) => log.push(`gesture:${value}`),
    lookAt: (x) => log.push(`look:${x}`),
  };
  let events = [];
  let jumps = [];
  let lines = createSceneLines({
    actorOf: (id) => (id === 'host' && !noAvatar ? live : null),
    emit: (event) => events.push(event),
    onJump: (jump) => jumps.push(jump),
    synth: {},
    createAudio: (entries, onStandIn) => {
      voice.onStandIn = onStandIn;
      return {
        setSilent: (on) => { voice.silent = on; },
        dispose: () => { voice.disposed = true; },
      };
    },
    createClock: () => ({
      position: () => (clock.running ? clock.at : clock.held),
      speechSnapshot: () => null,
      start: (ms) => { clock.at = ms; clock.running = true; },
      stop: () => { clock.held = clock.at; clock.running = false; },
      destroy: () => { clock.destroyed = true; },
      onEnded: (callback) => { clock.ended = callback; },
    }),
    createBridge: () => {
      let bridge = {
        disposed: false,
        dispose: () => { bridge.disposed = true; },
        state: () => {},
        time: () => {},
      };
      bridges.push(bridge);
      return bridge;
    },
  });
  return {
    lines,
    clock,
    voice,
    events,
    jumps,
    log,
    bridges,
    at(ms) {
      clock.at = ms;
      lines.step();
    },
    kinds: () => events.map((event) => (event.type === 'word' ? `word:${event.text}` : `${event.type}${event.id ? `:${event.id}` : ''}${event.reason ? `:${event.reason}` : ''}`)),
  };
}

test('a script is refused with the path of each problem; a valid one is accepted', () => {
  assert.deepEqual(lineErrors(script(), scene), []);
  let refusals = [
    [{ lines: [] }, 'lines: 1..200 lines'],
    [script([{ id: 'a', actor: 'nobody', text: 'Hi' }]), 'lines[0].actor: no actor "nobody" in the scene'],
    [script([{ id: 'a', actor: 'host', text: '   ' }]), 'lines[0].text: must be non-empty text'],
    [script([{ id: 'a', actor: 'host', text: 'x'.repeat(601) }]), 'lines[0].text: at most 600 characters'],
    [script([{ id: 'a', actor: 'host', text: 'Hi' }, { id: 'a', actor: 'host', text: 'Ho' }]), 'lines[1].id: duplicate "a"'],
    [script([{ id: 'a', actor: 'host', text: 'Hi', atMs: 900 }, { id: 'b', actor: 'host', text: 'Ho', atMs: 100 }]), 'lines[1].atMs: must not decrease'],
    [script([{ id: 'a', actor: 'host', text: 'Hi', cues: [{ at: 'start', kind: 'wave', value: 'x' }] }]), 'lines[0].cues[0].kind: must be mood, gesture or look'],
    [script([{ id: 'a', actor: 'host', text: 'Hi', cues: [{ at: 'end', kind: 'mood', value: 'calm' }] }]), 'lines[0].cues[0].at: must be "start" or { word: n }'],
    [script([{ id: 'a', actor: 'host', text: 'Hi', cues: [{ at: 'start', kind: 'look', value: [2, 0] }] }]), 'lines[0].cues[0].value: a look is [x, y] in -1..1'],
  ];
  for (let [value, message] of refusals) {
    assert.ok(lineErrors(value, scene).includes(message), `${message} in ${JSON.stringify(lineErrors(value, scene))}`);
  }
});

test('a line without atMs starts where the previous speech and pause end', () => {
  let plan = planLines(script([
    { id: 'a', actor: 'host', text: 'Good morning' },
    { id: 'b', actor: 'host', text: 'Second' },
  ]));
  assert.equal(plan[0].atMs, 0);
  assert.equal(plan[1].atMs, plan[0].durationMs);
  assert.equal(plan[1].words[0].startMs, plan[1].atMs + 150);
});

test('speaking moves the list on the clock: start, one word event per word, end, then the next line', () => {
  let h = harness();
  assert.deepEqual(h.lines.speak(script(), { scene, playing: true }), { status: 'speaking' });
  let plan = planLines(script());
  h.at(0);
  assert.deepEqual(h.kinds(), ['start:a']);
  for (let word of plan[0].words) h.at(word.startMs);
  assert.ok(h.kinds().includes('word:Good'), h.kinds().join(' '));
  h.at(plan[0].durationMs);
  assert.ok(h.kinds().includes('end:a'));
  h.at(4000);
  assert.ok(h.kinds().includes('start:b'));
  h.at(plan[1].words[1].startMs);
  assert.deepEqual(h.log, ['look:0.2'], 'the cue of word 1 of line b moves the look once');
});

test('pause holds the list, and resume continues on the same word without repeating it', () => {
  let h = harness();
  let long = script([{ id: 'a', actor: 'host', text: 'Good morning my dear friend' }]);
  h.lines.speak(long, { scene, playing: true });
  let plan = planLines(long);
  h.at(plan[0].words[1].startMs);
  let before = h.events.length;
  h.lines.pause();
  h.at(plan[0].words[3].startMs);
  assert.equal(h.events.length, before, 'no word while paused');
  h.lines.resume();
  h.at(plan[0].words[1].startMs + 10);
  assert.equal(h.events.filter((event) => event.type === 'word' && event.index === 1).length, 1);
});

test('a queued list waits for resume; a muted list reports its timing as an estimate', () => {
  let h = harness();
  assert.deepEqual(h.lines.speak(script(), { scene, playing: false }), { status: 'queued' });
  h.at(0);
  assert.deepEqual(h.events, [], 'no event before the list starts');
  h.lines.resume();
  h.at(0);
  assert.deepEqual(h.kinds(), ['start:a']);
  h.lines.setMuted(true);
  assert.equal(h.voice.silent, true);
  h.lines.speak(script(), { scene, playing: true });
  h.at(0);
  assert.equal(h.events.at(-1).timing, 'estimate');
});

test('a queued list started later plans its lines from the scene time it starts at', () => {
  let h = harness();
  h.lines.speak(script([{ id: 'a', actor: 'host', text: 'Good morning friend' }]), { scene, playing: false });
  h.lines.resume({ at: 5000 });
  h.at(4000);
  assert.deepEqual(h.kinds(), [], 'the first line waits for its planned start, not the time of speak');
  h.at(5000);
  assert.deepEqual(h.kinds(), ['start:a']);
});

test('a stand-in reports no-voice with the line it is on; the list goes on', () => {
  let h = harness();
  h.lines.speak(script(), { scene, playing: true });
  h.at(0);
  h.voice.onStandIn('timeout');
  assert.deepEqual(h.events.at(-1), {
    type: 'no-voice',
    id: 'a',
    reason: 'timeout',
  });
});

test('a line that falls back to its estimate before it starts reports the estimate as its timing', () => {
  let h = harness();
  h.lines.speak(script(), { scene, playing: true });
  h.voice.onStandIn('blocked');
  h.at(0);
  assert.equal(h.events.find((event) => event.type === 'start').timing, 'estimate');
});

test('a new script replaces the list in progress; stop and dispose cancel with their reasons and release the clock', () => {
  let h = harness();
  h.lines.speak(script(), { scene, playing: true });
  h.at(0);
  h.lines.speak(script([{ id: 'c', actor: 'host', text: 'New list' }]), { scene, playing: true });
  assert.deepEqual(h.events.filter((event) => event.type === 'cancel'), [{
    type: 'cancel',
    id: 'a',
    reason: 'replaced',
  }]);
  h.at(0);
  h.lines.stop('stopped');
  assert.equal(h.events.at(-1).reason, 'stopped');
  assert.equal(h.clock.destroyed, true);
  assert.equal(h.voice.disposed, true);
  h.lines.speak(script(), { scene, playing: true });
  h.at(0);
  h.lines.dispose();
  assert.equal(h.events.at(-1).reason, 'disposed');
  assert.equal(h.lines.active(), false);
});

test('replay restarts the line in progress with its start again; an actor removed cancels its line', () => {
  let h = harness();
  h.lines.speak(script(), { scene, playing: true });
  h.at(0);
  h.at(4000);
  h.lines.replay();
  h.at(4000);
  assert.equal(h.events.filter((event) => event.type === 'start' && event.id === 'b').length, 2);
  h.lines.dropActors(['host']);
  assert.equal(h.events.at(-1).reason, 'actor-removed');
  assert.equal(h.lines.active(), false);
});

test('an actor without an avatar never throws: its line plays with no mouth', () => {
  let h = harness({ noAvatar: true });
  h.lines.speak(script([{ id: 'a', actor: 'host', text: 'Hi there' }]), { scene, playing: true });
  assert.doesNotThrow(() => h.at(0));
  assert.equal(h.bridges.length, 0, 'no bridge without an avatar');
});

test('a start at the current scene time is not a jump; a start elsewhere on the scene clock is one', () => {
  let here = harness();
  here.lines.speak(script(), { scene, playing: true, at: 0 });
  assert.deepEqual(here.jumps, []);
  let away = harness();
  away.lines.speak(script([{ id: 'a', actor: 'host', atMs: 3000, text: 'Hello there' }]), { scene, playing: true, at: 0 });
  assert.deepEqual(away.jumps, [{ from: 0, to: 3000 }]);
});

test('a replay after the clock moved on is a jump back to the line; the line is spoken again from its start', () => {
  let h = harness();
  h.lines.speak(script(), { scene, playing: true });
  h.at(0);
  h.at(4500);
  h.lines.replay();
  assert.deepEqual(h.jumps.at(-1), { from: 4500, to: 4000 });
  h.at(4000);
  assert.equal(h.events.filter((event) => event.type === 'start' && event.id === 'b').length, 2);
});

test('an explicit atMs in a later pass of a looping scene is taken within that pass; a non-looping scene has one pass', () => {
  let line = script([{ id: 'x', actor: 'host', atMs: 1500, text: 'Hi' }]);
  assert.equal(planLines(line, 12000, { loop: true, durationMs: 10000 })[0].atMs, 11500);
  assert.equal(planLines(line, 12000, { loop: false, durationMs: 10000 })[0].atMs, 1500);
});

test('ambient time advances with the real time while a list holds the scene, stops with pause, and keeps its offset', () => {
  let ambient = createAmbientClock();
  ambient.step(0, 0, true);
  ambient.step(16, 16, true);
  assert.equal(ambient.offset(), 0, 'the scene moves with the real time: no offset');
  ambient.step(16, 16, true);
  assert.equal(ambient.at(16), 32, 'the scene held for one frame: ambient time went on');
  ambient.step(16, 16, false);
  assert.equal(ambient.at(16), 32, 'paused: nothing added');
  ambient.step(40, 24, true);
  assert.equal(ambient.at(40), 56, 'the scene moved with the real time again: the offset stays');
});

test('a jump of the scene clock leaves ambient time where it was; a seek brings it back to the scene time', () => {
  let ambient = createAmbientClock();
  ambient.step(4500, 0, false);
  let before = ambient.at(4500);
  ambient.jump(4500, 4000);
  assert.equal(ambient.at(4000), before, 'ambient time does not jump with the scene clock');
  ambient.reset(5000);
  assert.equal(ambient.at(5000), 5000);
});

test('a corrected word advances the mechanism continuously while pause holds and replay resets its time', () => {
  let clock = createMotionClock();
  let cue = 1000;
  clock.step(cue, 0, true);
  cue += 277;
  let shown = clock.step(cue, 17, true);
  assert.ok(shown > 1016 && shown < 1020);
  let corrected = stateAt(scene, 'desktop', cue, { motionMs: shown });
  assert.deepEqual(corrected.layers, stateAt(scene, 'desktop', shown).layers);
  assert.deepEqual(corrected.camera, stateAt(scene, 'desktop', cue).camera);
  assert.equal(clock.step(cue, 0, true), shown);
  for (let frame = 0; frame < 120; frame++) {
    cue += 17;
    let next = clock.step(cue, 17, false);
    assert.ok(next >= shown && next - shown < 29);
    shown = next;
  }
  assert.ok(Math.abs(shown - cue) < 1);
  clock.reset();
  assert.equal(clock.step(300, 17, true), 300);
});

test('ambient time drives only particles, sway and lightning: the camera keeps the scene time', () => {
  let base = stateAt(scene, 'desktop', 1000);
  let moved = stateAt(scene, 'desktop', 1000, { ambientMs: 3000 });
  assert.equal(moved.particleSeconds, base.particleSeconds === null ? null : 3);
  assert.deepEqual(moved.camera, base.camera);
  assert.deepEqual(moved.actors, base.actors);
  assert.deepEqual(stateAt(scene, 'desktop', 1000, { ambientMs: 1000 }), base);
});

test('a line ends when its speech ends, not at its estimate; the next line waits for that speech', () => {
  let plan = planLines(script([
    { id: 'a', actor: 'host', text: 'The total is 1,234,567,890 today.' },
    { id: 'b', actor: 'host', text: 'Thank you.' },
  ]), 0, scene);
  let turn = 'a';
  let events = [];
  let clock = {
    position: () => 0,
    speechSnapshot: () => ({ turnId: turn }),
    seek: () => {},
  };
  let run = createLineRun({
    plan,
    clock,
    actorOf: () => null,
    emit: (event) => events.push(event),
    createBridge: () => ({ state: () => {}, time: () => {}, dispose: () => {} }),
    isMuted: () => false,
    synth: {},
  });
  let overrun = plan[0].atMs + plan[0].durationMs + 2000;
  run.step(plan[0].atMs);
  run.step(plan[1].atMs);
  run.step(overrun);
  assert.deepEqual(events.filter((event) => event.id === 'a' && event.type === 'end'), []);
  assert.deepEqual(events.filter((event) => event.id === 'b'), []);
  turn = 'b';
  run.step(overrun + 100);
  let kinds = events.filter((event) => event.type === 'end' || event.type === 'start').map((event) => `${event.type}:${event.id}`);
  assert.deepEqual(kinds, ['start:a', 'end:a', 'start:b']);
});

for (let boundary of [false, true]) {
  for (let tempo of ['fast', 'slow']) {
    test(`live line: ${tempo} speech, boundary=${boundary}, preserves the authored tail and word events`, () => {
      let ms = 0;
      let speaking;
      let exitAt;
      let face;
      let events = [];
      let source = script([{ id: 'talk', actor: 'host', atMs: 300, text: 'Hello there friend' }]);
      let [planned] = planLines(source);
      let lines = createSceneLines({
        actorOf: () => ({}),
        emit: (event) => events.push(event),
        onEnd: (at) => { exitAt = at; },
        synth: {},
        createAudio: (entries, onStandIn) => createLiveVoiceAudio({
          audio: Object.assign(new EventTarget(), { pause() {} }),
          lines: entries, onStandIn, now: () => ms,
          createUtterance: (text) => ({ text }),
          synth: {
            speak(utterance) {
              speaking = utterance;
              utterance.onstart();
            },
            cancel() {},
          },
        }),
        createBridge: ({ speechClock }) => {
          face = speechClock;
          return { time() {}, state() {}, dispose() {} };
        },
      });
      lines.speak(source, { scene });
      lines.step();
      assert.equal(lines.audibleLine(), source.lines[0].text);
      ms = 180;
      if (boundary) speaking.onboundary({ name: 'word', charIndex: 6 });
      lines.step();
      let end = planned.atMs + planned.durationMs;
      if (tempo === 'slow') {
        ms = planned.durationMs + 500;
        lines.step();
        let first = face().positionMs;
        ms += 150;
        lines.step();
        assert.notEqual(face().positionMs, first);
        assert.equal(lines.positionMs(), end);
        assert.equal(events.filter((e) => e.type === 'word').length, planned.words.length);
        assert.equal(exitAt, undefined);
      } else assert.ok(lines.positionMs() < end);
      speaking.onend();
      assert.equal(lines.audibleLine(), null);
      assert.equal(exitAt, end);
      assert.deepEqual(events.filter((e) => e.type === 'end').map((e) => e.id), ['talk']);
      lines.dispose();
    });
  }
}
