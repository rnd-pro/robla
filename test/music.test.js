import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createGrooveDriver, validateAvatar } from '../src/avatar/index.js';
import { analyzeMusic } from '../src/music.js';

const SAMPLE_RATE = 22050;
const BPM = 96;
const START_MS = 310;
const BEAT_MS = 60_000 / BPM;

/** Kick on 1 and 3, snare on 2 and 4, hats on every half beat. */
function drumTrack(seconds) {
  let samples = new Float32Array(seconds * SAMPLE_RATE);
  let seed = 1;
  let noise = () => { seed = (seed * 16807) % 2147483647; return (seed / 2147483647) * 2 - 1; };
  let hit = (ms, lengthMs, sound) => {
    let from = Math.round((ms / 1000) * SAMPLE_RATE);
    for (let i = 0; i < (lengthMs / 1000) * SAMPLE_RATE && from + i < samples.length; i += 1) {
      samples[from + i] += sound(i / SAMPLE_RATE) * Math.exp((-5 * i) / ((lengthMs / 1000) * SAMPLE_RATE));
    }
  };
  for (let beat = 0; START_MS + beat * BEAT_MS < seconds * 1000; beat += 1) {
    let ms = START_MS + beat * BEAT_MS;
    if (beat % 2 === 0) hit(ms, 160, (t) => (beat % 4 ? 0.5 : 0.8) * Math.sin(2 * Math.PI * 60 * t));
    else hit(ms, 120, (t) => 0.5 * Math.sin(2 * Math.PI * 1900 * t) + 0.1 * noise());
    for (let half of [0, 0.5]) hit(ms + half * BEAT_MS, 40, (t) => 0.2 * Math.sin(2 * Math.PI * 9500 * t));
  }
  return samples;
}

const beats = Array.from({ length: 16 }, (_, i) => ({ ms: i * 600, bar: i % 4, low: 1, mid: 1, high: 1, energy: 1 }));

/** Dances up to a moment, then reads the pose. */
function poseAt(groove, positionMs, { singing = false, music = beats, stopped = 0 } = {}) {
  let driver = createGrooveDriver(groove);
  for (let i = 0; i < 100; i += 1) driver.at({ playing: true, positionMs, beats: music }, { singing, dtMs: 50 });
  let pose = driver.at({ playing: true, positionMs, beats: music }, { singing, dtMs: 0 });
  for (let i = 0; i < stopped; i += 1) pose = driver.at({ playing: false, positionMs, beats: music }, { singing, dtMs: 50 });
  return pose;
}

test('the tempo, the downbeat and the bands of a drum pattern are found', () => {
  let music = analyzeMusic(drumTrack(40), SAMPLE_RATE);
  assert.ok(Math.abs(music.bpm - BPM) < 0.1, `${music.bpm} bpm`);
  let [downbeat] = music.beats.filter(({ bar }) => bar === 0);
  assert.ok(Math.abs(downbeat.ms - START_MS) < 25, `downbeat at ${downbeat.ms}`);
  let bar = music.beats.slice(8, 12).sort((a, b) => a.bar - b.bar);
  assert.ok(bar[0].low > 2 * bar[1].low, 'the kick is on the first beat');
  assert.ok(Math.min(bar[1].mid, bar[3].mid) > 1.4 * Math.max(bar[0].mid, bar[2].mid), 'the snare is on the second and fourth');
});

test('a nod is lowest on the beat and the head is back up between two', () => {
  let groove = { nod: { amount: 1 } };
  assert.ok(poseAt(groove, 1200)['head.pitch'] < -0.95);
  assert.ok(Math.abs(poseAt(groove, 1200 + 600 * 0.68)['head.pitch']) < 0.01);
});

test('the body sways to the other side every two beats, and the hands open on the second and fourth', () => {
  let sway = { sway: { amount: 1 } };
  assert.ok(poseAt(sway, 2400, { singing: true })['body.yaw'] > 0.95);
  assert.ok(poseAt(sway, 3600, { singing: true })['body.yaw'] < -0.95);
  let hands = { hands: { amount: 1, alternate: true } };
  assert.equal(poseAt(hands, 2400)['arm.l.wave'] ?? 0, 0);
  assert.ok(poseAt(hands, 3000)['arm.l.wave'] > 0.3 && poseAt(hands, 3000)['arm.r.wave'] === 0);
  assert.ok(poseAt(hands, 4200)['arm.r.wave'] > 0.3 && poseAt(hands, 4200)['arm.l.wave'] === 0);
});

test('a singer nods less than a listener, quiet music is not danced to, and a pause lets the dance ease out', () => {
  let groove = { nod: { amount: 1 } };
  let listening = poseAt(groove, 1200)['head.pitch'];
  assert.ok(Math.abs(poseAt(groove, 1200, { singing: true })['head.pitch']) < Math.abs(listening) / 2);
  assert.deepEqual(poseAt(groove, 1200, { music: beats.map((beat) => ({ ...beat, energy: 0.1 })) }), {});
  let easing = poseAt(groove, 1200, { stopped: 2 })['head.pitch'];
  assert.ok(easing > listening && easing < -0.5);
  assert.deepEqual(poseAt(groove, 1200, { stopped: 120 }), {});
});

test('a wrong groove is reported', () => {
  let avatar = { schemaVersion: 'robla-avatar-v2', canvas: { width: 1, height: 1 }, atlas: { file: 'a', width: 1, height: 1 }, parameters: [], nodes: [], layers: [] };
  let { errors } = validateAvatar({ ...avatar, groove: { spin: { amount: 1 }, nod: { amount: 2, band: 'loud' } } });
  assert.equal(errors.length, 3);
  assert.deepEqual(validateAvatar({ ...avatar, groove: { nod: { amount: 0.3, band: 'mid' } } }).errors, []);
});
