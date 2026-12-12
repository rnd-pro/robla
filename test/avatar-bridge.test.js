import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { createAvatarBridge } from '../src/player/recording.js';

function fakeAdapter() {
  const calls = [];
  const record = (name) => (...args) => calls.push([name, ...args]);
  return {
    calls,
    setState: record('setState'),
    setSpeechClock: record('setSpeechClock'),
    onCue: record('onCue'),
    onCueEnd: record('onCueEnd'),
    dispose: record('dispose'),
  };
}

const cue = (cellId, targetId = null, kind = 'annotation', endMs = 1000) => ({
  cellId, kind, targetId, endMs, refinements: {}, cue: { annotation: { marker: 'underline' } },
});

describe('createAvatarBridge', () => {
  it('hands the avatar its speech clock and starts idle', () => {
    const adapter = fakeAdapter();
    const clock = () => ({ playing: false });
    createAvatarBridge({ adapter, speechClock: clock });
    assert.equal(adapter.calls[0][0], 'setSpeechClock');
    assert.equal(adapter.calls[0][1], clock);
    assert.deepEqual(adapter.calls[1], ['setState', 'idle']);
  });

  it('speaks while playing and goes idle when playback stops', () => {
    const adapter = fakeAdapter();
    const bridge = createAvatarBridge({ adapter, speechClock: () => null });
    bridge.state(true);
    bridge.state(false);
    const states = adapter.calls.filter(([name]) => name === 'setState').map(([, value]) => value);
    assert.deepEqual(states, ['idle', 'speaking', 'idle']);
  });

  it('points the avatar at the control of a cue and ends the previous cue first', () => {
    const adapter = fakeAdapter();
    const rect = { left: 10, top: 20, width: 30, height: 40 };
    const element = { getBoundingClientRect: () => rect };
    const bridge = createAvatarBridge({ adapter, speechClock: () => null, resolveTarget: () => element });
    bridge.cue(cue('a', 'button'));
    bridge.cue(cue('b', 'button', 'interaction:select'));
    const cues = adapter.calls.filter(([name]) => name === 'onCue' || name === 'onCueEnd');
    assert.deepEqual(cues.map(([name, detail]) => `${name}:${detail.type}`), ['onCue:marker', 'onCueEnd:marker', 'onCue:select']);
    assert.equal(cues[0][1].element, element);
    assert.deepEqual(cues[0][1].rect, rect);
    assert.equal(cues[0][1].shape, 'underline');
  });

  it('speaks the gesture vocabulary of the lesson runtime and skips cues that are not gestures', () => {
    const adapter = fakeAdapter();
    const bridge = createAvatarBridge({ adapter, speechClock: () => null });
    for (const kind of ['interaction:scroll', 'focus:frame', 'interaction:click', 'interaction:select', 'annotation', 'media']) {
      bridge.cue(cue(kind, null, kind));
    }
    const types = adapter.calls.filter(([name]) => name === 'onCue').map(([, detail]) => detail.type);
    assert.deepEqual(types, ['scroll', 'focus', 'click', 'select', 'marker']);
  });

  it('ends a gesture once playback passes its end', () => {
    const adapter = fakeAdapter();
    const bridge = createAvatarBridge({ adapter, speechClock: () => null });
    bridge.cue(cue('a', null, 'annotation', 1000));
    bridge.time(999);
    assert.equal(adapter.calls.filter(([name]) => name === 'onCueEnd').length, 0);
    bridge.time(1000);
    bridge.time(1200);
    assert.deepEqual(adapter.calls.filter(([name]) => name === 'onCueEnd'), [['onCueEnd', { type: 'marker' }]]);
  });

  it('leaves the avatar to the page on dispose', () => {
    const adapter = fakeAdapter();
    const bridge = createAvatarBridge({ adapter, speechClock: () => null });
    bridge.cue(cue('a'));
    bridge.dispose();
    const names = adapter.calls.map(([name]) => name);
    assert.ok(!names.includes('dispose'));
    assert.deepEqual(adapter.calls.slice(-2), [['onCueEnd', { type: 'marker' }], ['setState', 'idle']]);
  });

  it('ends the last cue when the tour ends, once', () => {
    const adapter = fakeAdapter();
    const bridge = createAvatarBridge({ adapter, speechClock: () => null });
    bridge.cue(cue('a'));
    bridge.end();
    bridge.end();
    assert.equal(adapter.calls.filter(([name]) => name === 'onCueEnd').length, 1);
  });

  it('keeps the tour running when the avatar throws', () => {
    const adapter = { setState() { throw new Error('gpu lost'); }, onCue() { throw new Error('boom'); } };
    const bridge = createAvatarBridge({ adapter, speechClock: () => null });
    assert.doesNotThrow(() => {
      bridge.state(true);
      bridge.cue(cue('a'));
      bridge.end();
    });
  });

  it('plays the gesture of a line of its own once, as the line starts', () => {
    const played = [];
    const adapter = {
      ...fakeAdapter(),
      playGesture: (name) => played.push(name),
    };
    let line = { id: 'hello', gesture: 'needle-swing' };
    let listening = false;
    const bridge = createAvatarBridge({ adapter, speechClock: () => null, lineOf: () => line, listens: () => listening });
    bridge.time(0);
    assert.deepEqual(played, [], 'not while paused');
    bridge.state(true);
    bridge.time(100);
    bridge.state(false);
    bridge.state(true);
    assert.deepEqual(played, ['needle-swing'], 'once per line, also after a pause');
    line = { id: 'question', gesture: 'needle-swing' };
    listening = true;
    bridge.time(200);
    line = { id: 'plain' };
    listening = false;
    bridge.time(300);
    assert.deepEqual(played, ['needle-swing'], 'not on a line it listens to, nor on a line without a gesture');
  });

  it('works without an avatar', () => {
    const bridge = createAvatarBridge({ adapter: null, speechClock: () => null });
    assert.doesNotThrow(() => {
      bridge.state(true);
      bridge.cue(cue('a'));
      bridge.time(5000);
      bridge.end();
      bridge.dispose();
    });
  });
});
