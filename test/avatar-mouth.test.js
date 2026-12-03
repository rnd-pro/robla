import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mouthOpenForClock } from '../src/avatar/index.js';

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
