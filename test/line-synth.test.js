import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { createLineSynth } from '../src/scene/line-synth.js';

/** Fake speech synthesis; utterances are event targets the test fires by hand. Timers run only when the test says so. */
function fakeEnv() {
  const sent = [];
  let cancels = 0;
  let pending = [];
  const synth = {
    speak(utterance) { sent.push(utterance.text); },
    cancel() { cancels += 1; },
    getVoices() { return ['voice']; },
  };
  const utter = (text) => {
    const listeners = {};
    return {
      text,
      addEventListener(type, fn) { (listeners[type] ??= []).push(fn); },
      fire(type) { for (const fn of listeners[type] ?? []) fn(); },
    };
  };
  const timers = {
    setTimer(run, ms) {
      const timer = { run, ms, done: false };
      pending.push(timer);
      return timer;
    },
    clearTimer(timer) { timer.done = true; },
    advance(ms) {
      for (const timer of pending) {
        if (!timer.done && timer.ms <= ms) {
          timer.done = true;
          timer.run();
        }
      }
      pending = pending.filter((timer) => !timer.done);
    },
  };
  return { synth, sent, utter, timers, cancelCount: () => cancels };
}

describe('line synth wrapper', () => {
  it('sends a speak after a cancel once the cancelled utterance has ended and the settle delay passed', () => {
    let env = fakeEnv();
    let wrapped = createLineSynth(env.synth, { setTimer: env.timers.setTimer, clearTimer: env.timers.clearTimer });
    let first = env.utter('first');
    wrapped.speak(first);
    wrapped.cancel();
    let second = env.utter('second');
    wrapped.speak(second);
    assert.deepEqual(env.sent, ['first']);
    first.fire('error');
    assert.deepEqual(env.sent, ['first'], 'held until the settle delay');
    env.timers.advance(150);
    assert.deepEqual(env.sent, ['first', 'second']);
  });

  it('a cancel while a speak waits drops it, so nothing is sent later', () => {
    let env = fakeEnv();
    let wrapped = createLineSynth(env.synth, { setTimer: env.timers.setTimer, clearTimer: env.timers.clearTimer });
    let first = env.utter('first');
    wrapped.speak(first);
    wrapped.cancel();
    wrapped.speak(env.utter('held'));
    wrapped.cancel();
    first.fire('error');
    env.timers.advance(1000);
    assert.deepEqual(env.sent, ['first']);
    assert.equal(env.cancelCount(), 2);
  });
});
