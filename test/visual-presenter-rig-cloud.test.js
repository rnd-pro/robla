import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseHTML } from 'linkedom';

import createPresenterRig from '../src/player/visual/rig.js';

const WORDS = [
  { text: 'Write', startMs: 0, endMs: 300 },
  { text: 'it', startMs: 300, endMs: 500 },
  { text: 'once.', startMs: 500, endMs: 900 },
];

/** A rig in a DOM without a frame loop of its own: the test runs its frames, 16 ms apart. */
function makeRig(options) {
  let { window } = parseHTML('<!doctype html><html><body></body></html>');
  Object.defineProperty(window, 'innerWidth', { configurable: true, value: 800 });
  Object.defineProperty(window, 'innerHeight', { configurable: true, value: 600 });
  let time = 0;
  let frames = [];
  window.performance = { now: () => time };
  window.requestAnimationFrame = (callback) => { frames.push(callback); return frames.length; };
  window.cancelAnimationFrame = () => {};
  let overlay = window.document.createElement('div');
  window.document.body.appendChild(overlay);
  let rig = createPresenterRig(overlay, () => null, { isPaused: () => false, isWaiting: () => false, ...options });
  rig.move(300, 200);
  return {
    document: window.document,
    overlay,
    now: () => time,
    run(until) {
      for (; time <= until; time += 16) {
        let due = frames;
        frames = [];
        for (let callback of due) callback(time);
      }
    },
  };
}

const marked = (overlay) => [...overlay.querySelector('.pc-rig-cloud').children]
  .find((span) => span.style.background.includes('accent'))?.textContent ?? null;

test('with a narration clock the cloud marks the word of the current frame', () => {
  let { overlay, run, now } = makeRig({
    captionsFromClock: true,
    speechClock: () => ({ turnId: 'chorus', words: WORDS, positionMs: Math.max(0, now() - 1000), playing: true }),
  });
  run(1296);
  assert.equal(marked(overlay), 'Write');
  // The clock enters "it" at 1300 ms; the next frame, 12 ms later, is the first one inside the word.
  run(1312);
  assert.equal(marked(overlay), 'it');
  run(1520);
  assert.equal(marked(overlay), 'once.');
});

test('without a narration clock the cloud follows the caption highlight on its poll', () => {
  let { document, overlay, run } = makeRig({});
  let nodes = WORDS.map((word) => {
    let node = document.createElement('span');
    node.className = 'chat-show-caption-word';
    node.textContent = word.text;
    document.body.appendChild(node);
    return node;
  });
  nodes[0].setAttribute('active', '');
  run(400);
  assert.equal(marked(overlay), 'Write');
  nodes[0].removeAttribute('active');
  nodes[1].setAttribute('active', '');
  run(448);
  assert.equal(marked(overlay), 'Write');
  run(560);
  assert.equal(marked(overlay), 'it');
});
