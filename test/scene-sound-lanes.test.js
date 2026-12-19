// The sound lanes of the Scene workspace and the waveform outlines they draw: plays where the player plays them,
// lined up with the cues, and the outline the library ships for each file.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

import { laneCues, peaksByClip, soundLanes } from '../src/production/editor/scene-sound-lanes.js';
import { clipPeaks, PEAKS_PER_SECOND, peakLevels } from '../src/scene/sound-peaks.js';
import { playsOf } from '../src/scene/sound-timeline.js';
import { soundSceneFixture } from './helpers/scene.js';

const LIBRARY = JSON.parse(readFileSync(new URL('../assets/sounds/library.json', import.meta.url), 'utf8'));

test('a lane per source: loops tiled, one-shots at the seeded times the player uses, the gesture after its cues', () => {
  let doc = soundSceneFixture();
  let peaks = peaksByClip({
    files: [
      {
        clip: 'bed',
        peaks: 'AAEC',
      },
      {
        clip: null,
        peaks: 'AAAA',
      },
    ],
  });
  let lanes = soundLanes(doc, peaks, (id) => id.toUpperCase());
  assert.deepEqual(lanes.map((lane) => [lane.key, lane.label]), [
    ['sound:bed', 'bed (AMBIENCE)'],
    ['sound:bird-left', 'bird-left (BIRDS)'],
    ['sound:rustle', 'rustle (ACTIONS)'],
    ['sound:wing', 'wing (ACTIONS)'],
  ]);
  let [bed, bird, rustle, wing] = lanes;
  assert.deepEqual(bed.plays.map((play) => play.atMs), [0, 4000, 8000]);
  assert.equal(bed.plays[0].peaks, 'AAEC');
  let seeded = playsOf(doc, doc.sound.sources[1], 0);
  assert.deepEqual(bird.plays.map((play) => [play.atMs, play.clip]), seeded.map((play) => [play.atMs, play.clip]));
  for (let [index, play] of bird.plays.entries()) {
    let clip = doc.sound.clips.find((item) => item.id === play.clip);
    assert.equal(play.durationMs, clip.durationMs / seeded[index].rate, 'a higher pitch plays shorter');
    assert.equal(play.peaks, null);
  }
  assert.deepEqual(rustle.plays.map((play) => play.atMs), [3000, 7000]);
  assert.deepEqual(wing.plays.map((play) => [play.atMs, play.expected]), [[6000, true]]);
  assert.deepEqual(laneCues(doc).map((cue) => [cue.key, cue.kind, cue.atMs]), [
    ['cue:hello', 'line', 2000],
    ['cue:wave', 'gesture', 6000],
  ]);
});

test('waveform outlines: the loudest sample per slice, and one for every library file at its length', () => {
  let rate = 1000;
  let left = new Float32Array(rate).map((_, index) => (index < 500 ? 0.5 : 0));
  let right = new Float32Array(rate).map((_, index) => (index >= 980 ? -1 : 0));
  let levels = peakLevels(clipPeaks([left, right], rate));
  assert.equal(levels.length, PEAKS_PER_SECOND);
  assert.ok(Math.abs(levels[0] - 0.5) < 0.01);
  assert.equal(levels[30], 0);
  assert.equal(levels.at(-1), 1);
  for (let file of LIBRARY.files) {
    let outline = peakLevels(file.peaks);
    assert.ok(Math.abs(outline.length - (file.durationMs / 1000) * PEAKS_PER_SECOND) <= 1, `${file.id} outline covers the clip`);
    assert.ok(Math.max(...outline) > 0.2, `${file.id} is not silent`);
  }
});
