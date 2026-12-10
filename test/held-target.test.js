import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createHeldTarget } from '../src/player/recording.js';

const frame = (targetId) => ({ kind: 'focus:frame', targetId });

test('a frame on what the gesture before it drew on is a repeat', () => {
  let held = createHeldTarget();
  assert.deepEqual([frame('a'), frame('a'), frame('a'), frame('b')].map(held.repeats), [false, true, true, false]);
  assert.equal(held.repeats({ kind: 'interaction:select', targetId: 'c' }), false);
  assert.equal(held.repeats(frame('c')), true);
  assert.equal(held.repeats({ kind: 'annotation', targetId: 'c' }), false, 'another gesture on it is drawn');
});

test('a frame is drawn again after a click, a scroll or once the marks are gone', () => {
  for (let kind of ['interaction:click', 'interaction:scroll']) {
    let held = createHeldTarget();
    held.repeats({ kind, targetId: 'a' });
    assert.equal(held.repeats(frame('a')), false);
  }
  let held = createHeldTarget();
  held.repeats(frame('a'));
  held.release();
  assert.equal(held.repeats(frame('a')), false);
});
