import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mouthOpenForClock, smileShare, speechHoldsSmile } from '../src/avatar/index.js';

const clock = (positionMs, words) => ({ playing: true, positionMs, words });
const sample = (word, from, to, steps = 40) => Array.from({ length: steps }, (_, i) => mouthOpenForClock(clock(from + ((to - from) * i) / steps, [word])));

test('the mouth is shut when nothing is spoken and between words', () => {
  const words = [{ text: 'да', startMs: 0, endMs: 300 }, { text: 'нет', startMs: 600, endMs: 900 }];
  assert.ok(mouthOpenForClock({ playing: false, positionMs: 100, words }) <= 0.05);
  assert.ok(mouthOpenForClock(clock(450, words)) <= 0.05);
});

test('a vowel opens the mouth wide and a bilabial nearly shuts it', () => {
  const open = Math.max(...sample({ text: 'а', startMs: 0, endMs: 400 }, 0, 400));
  const lips = Math.max(...sample({ text: 'м', startMs: 0, endMs: 400 }, 0, 400));
  assert.ok(open > 0.8, `vowel ${open}`);
  assert.ok(lips < 0.2, `lips ${lips}`);
});

test('a word of consonants does not keep the mouth open the whole time', () => {
  const values = sample({ text: 'встр', startMs: 0, endMs: 300 }, 0, 300);
  assert.ok(Math.max(...values) < 0.4, `max ${Math.max(...values)}`);
});

test('a word moves between its vowels: the mouth changes position, it does not close', () => {
  const values = sample({ text: 'мама', startMs: 0, endMs: 600 }, 0, 600, 60);
  assert.ok(Math.max(...values) - Math.min(...values) > 0.4, `range ${Math.max(...values) - Math.min(...values)}`);
  assert.ok(Math.min(...values) > 0.1, `slit ${Math.min(...values)}`);
});

test('speech holds a mood\'s smile back through a phrase and lets it come back in a pause and after', () => {
  const words = [
    {
      text: 'hello',
      startMs: 400,
      endMs: 500,
    },
    {
      text: 'there',
      startMs: 600,
      endMs: 900,
    },
    {
      text: 'friend',
      startMs: 1500,
      endMs: 1800,
    },
  ];
  const holds = (positionMs) => speechHoldsSmile(clock(positionMs, words));
  assert.equal(holds(0), false, 'before the phrase');
  assert.equal(holds(300), true, 'just before the first word');
  assert.equal(holds(550), true, 'a short gap between words');
  assert.equal(holds(1000), false, 'a pause');
  assert.equal(holds(1700), true);
  assert.equal(holds(1850), false, 'after the last word');
  assert.equal(speechHoldsSmile({ playing: false, positionMs: 300, words }), false);

  const mood = {
    speakingSmile: 0.3,
    smileReturnMs: 250,
  };
  assert.equal(smileShare(mood, 0), 0.3, 'held back while speech holds it');
  assert.ok(Math.abs(smileShare(mood, 125) - 0.65) < 1e-9, 'half way back');
  assert.equal(smileShare(mood, 250), 1, 'the whole smile after its return time');
  assert.equal(smileShare(mood, Infinity), 1, 'never spoken');
  assert.equal(smileShare({}, 0), 1, 'a mood without a share keeps its whole smile while it speaks');
});
