// The beats of a music track: its tempo, where the bars start and how hard each band of frequencies hits on every
// beat. Pure functions: no DOM and no files. The tempo is taken as steady, as in produced music.

export const MUSIC_SCHEMA_VERSION = 'robla-music-v1';
/** `low` is kick and bass, `mid` is snare and claps, `high` is hi-hats and shakers. */
export const MUSIC_BANDS = Object.freeze(['low', 'mid', 'high']);
export const BEATS_PER_BAR = 4;

const FILTERS = Object.freeze({
  low: { type: 'lowpass', hz: 120 },
  mid: { type: 'bandpass', hz: 2000 },
  high: { type: 'highpass', hz: 8000 },
});
const HOP_MS = 10;
/** Tempos searched; what is found is then halved or doubled into the range people move to. */
const SEARCHED_BPM = Object.freeze([60, 200]);
const FELT_BPM = Object.freeze([70, 140]);
/** A hit counts for a beat when it lands this close to it. */
const REACH_MS = 50;
const ENERGY_REACH_BEATS = 2;

const clamp = (value) => Math.max(0, Math.min(1, value));
const quantile = (values, share) => [...values].sort((a, b) => a - b)[Math.floor((values.length - 1) * share)] || 1;

/** One second-order filter (the Web Audio `BiquadFilterNode` formulas, Q = 0.7). */
function filtered(samples, sampleRate, { type, hz }) {
  let w = (2 * Math.PI * Math.min(hz, sampleRate * 0.45)) / sampleRate;
  let cos = Math.cos(w);
  let alpha = Math.sin(w) / 1.4;
  let numerators = {
    lowpass: [(1 - cos) / 2, 1 - cos, (1 - cos) / 2],
    highpass: [(1 + cos) / 2, -1 - cos, (1 + cos) / 2],
    bandpass: [alpha, 0, -alpha],
  };
  let [b0, b1, b2] = numerators[type].map((value) => value / (1 + alpha));
  let a1 = (-2 * cos) / (1 + alpha);
  let a2 = (1 - alpha) / (1 + alpha);
  let out = new Float32Array(samples.length);
  let [x1, x2, y1, y2] = [0, 0, 0, 0];
  for (let i = 0; i < samples.length; i += 1) {
    let x = samples[i];
    let y = b0 * x + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2;
    [x2, x1, y2, y1] = [x1, x, y1, y];
    out[i] = y;
  }
  return out;
}

function loudness(samples, sampleRate) {
  let hop = (sampleRate * HOP_MS) / 1000;
  return Float64Array.from({ length: Math.floor(samples.length / hop) }, (_, frame) => {
    let from = Math.round(frame * hop);
    let to = Math.round((frame + 1) * hop);
    let sum = 0;
    for (let i = from; i < to; i += 1) sum += samples[i] * samples[i];
    return Math.sqrt(sum / (to - from));
  });
}

/** How much louder each frame is than the one before, on a scale close to hearing. */
function onsets(levels) {
  let scale = 100 / quantile(levels, 0.95);
  let rises = levels.map((level, i) => Math.max(0, Math.log1p(level * scale) - Math.log1p((levels[i - 1] ?? 0) * scale)));
  let loud = quantile(rises, 0.98);
  return rises.map((rise) => rise / loud);
}

/** How strongly the onsets gather on a steady pulse (0..1), and how late after zero its first beat falls. */
function pulse(rises, bpm) {
  let step = (2 * Math.PI * bpm * HOP_MS) / 60_000;
  let [re, im, total] = [0, 0, 0];
  rises.forEach((rise, i) => {
    re += rise * Math.cos(step * i);
    im += rise * Math.sin(step * i);
    total += rise;
  });
  let turn = Math.atan2(im, re) / (2 * Math.PI);
  return { bpm, strength: Math.hypot(re, im) / (total || 1), offsetMs: ((turn + 1) % 1) * (60_000 / bpm) };
}

function strongestPulse(rises) {
  let search = (from, to, step) => {
    let best = null;
    for (let bpm = from; bpm <= to; bpm += step) {
      let found = pulse(rises, bpm);
      if (!best || found.strength > best.strength) best = found;
    }
    return best;
  };
  // A pulse slightly off drifts out of step over the track, so a longer one needs a finer search.
  let step = 15_000 / (rises.length * HOP_MS);
  let coarse = search(...SEARCHED_BPM, step);
  return search(coarse.bpm - step, coarse.bpm + step, step / 20);
}

const strongestNear = (rises, ms) => {
  let best = 0;
  for (let i = Math.max(0, Math.round((ms - REACH_MS) / HOP_MS)); i <= (ms + REACH_MS) / HOP_MS; i += 1) {
    best = Math.max(best, rises[i] ?? 0);
  }
  return best;
};

/**
 * @typedef {{ ms: number, bar: number, low: number, mid: number, high: number, energy: number }} MusicBeat
 *   `bar` is the beat's place in its bar (0 is the downbeat); `low` and `mid` are how hard those bands hit on the
 *   beat, `high` how hard the hats hit half a beat after it; `energy` is how loud the music is around it. All 0..1.
 * @typedef {{ schemaVersion: string, bpm: number, confidence: number, beats: MusicBeat[] }} Music
 */

/**
 * @param {Float32Array} samples one channel of the track, -1..1
 * @param {number} sampleRate
 * @returns {Music} `confidence` (0..1) is how strongly the hits gather on the found tempo: a track without a steady
 *   beat stays near 0
 */
export function analyzeMusic(samples, sampleRate) {
  let bands = Object.fromEntries(MUSIC_BANDS.map((band) => [band, onsets(loudness(filtered(samples, sampleRate, FILTERS[band]), sampleRate))]));
  let found = strongestPulse(bands.low.map((rise, i) => rise + bands.mid[i] + bands.high[i]));
  let { bpm } = found;
  while (bpm >= FELT_BPM[1]) bpm /= 2;
  while (bpm < FELT_BPM[0]) bpm *= 2;
  let beatMs = 60_000 / bpm;
  let durationMs = (samples.length / sampleRate) * 1000;

  // Any half beat could start the bar: it is the one with the kick on it and the snare on the second and fourth beats.
  let half = beatMs / 2;
  let slots = BEATS_PER_BAR * 2;
  let average = (band) => Array.from({ length: slots }, (_, slot) => {
    let values = [];
    for (let ms = found.offsetMs + slot * half; ms < durationMs; ms += slots * half) values.push(strongestNear(bands[band], ms));
    return values.reduce((sum, value) => sum + value, 0) / (values.length || 1);
  });
  let [low, mid] = [average('low'), average('mid')];
  let fit = (slot) => {
    let at = (profile, beat) => profile[(slot + beat * 2) % slots];
    return at(low, 0) - at(low, 1) / 2 - at(low, 3) / 2 + at(mid, 1) + at(mid, 3) - at(mid, 0) - at(mid, 2);
  };
  let start = low.map((_, slot) => slot).reduce((best, slot) => (fit(slot) > fit(best) ? slot : best), 0);

  let downbeatMs = (found.offsetMs + start * half) % (beatMs * BEATS_PER_BAR);
  let first = -Math.floor(downbeatMs / beatMs);
  let times = [];
  for (let i = first; downbeatMs + i * beatMs < durationMs; i += 1) times.push({ i, ms: downbeatMs + i * beatMs });

  let hits = {
    low: times.map(({ ms }) => strongestNear(bands.low, ms)),
    mid: times.map(({ ms }) => strongestNear(bands.mid, ms)),
    high: times.map(({ ms }) => strongestNear(bands.high, ms + half)),
  };
  let full = Object.fromEntries(MUSIC_BANDS.map((band) => [band, quantile(hits[band], 0.9)]));
  let levels = loudness(samples, sampleRate);
  let around = times.map(({ ms }) => {
    let reach = ENERGY_REACH_BEATS * beatMs;
    let part = levels.slice(Math.max(0, Math.round((ms - reach) / HOP_MS)), Math.round((ms + reach) / HOP_MS));
    return Math.sqrt(part.reduce((sum, level) => sum + level * level, 0) / (part.length || 1));
  });
  let loud = quantile(around, 0.9);
  let rounded = (value) => Math.round(clamp(value) * 100) / 100;
  return {
    schemaVersion: MUSIC_SCHEMA_VERSION,
    bpm: Math.round(bpm * 1000) / 1000,
    confidence: rounded(found.strength),
    beats: times.map(({ i, ms }, at) => ({
      ms: Math.round(ms),
      bar: ((i % BEATS_PER_BAR) + BEATS_PER_BAR) % BEATS_PER_BAR,
      low: rounded(hits.low[at] / full.low),
      mid: rounded(hits.mid[at] / full.mid),
      high: rounded(hits.high[at] / full.high),
      energy: rounded(around[at] / loud),
    })),
  };
}

/**
 * Reads a 16-bit PCM WAV file, its channels mixed into one.
 *
 * @param {Uint8Array} bytes
 * @returns {{ samples: Float32Array, sampleRate: number }}
 */
export function readWav(bytes) {
  let view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let text = (at) => String.fromCharCode(...bytes.subarray(at, at + 4));
  if (bytes.length < 12 || text(0) !== 'RIFF' || text(8) !== 'WAVE') throw new Error('Not a WAV file');
  let format = null;
  for (let at = 12; at + 8 <= bytes.length;) {
    let name = text(at);
    let size = view.getUint32(at + 4, true);
    at += 8;
    if (name === 'fmt ') {
      format = { channels: view.getUint16(at + 2, true), sampleRate: view.getUint32(at + 4, true), bits: view.getUint16(at + 14, true) };
      if (format.bits !== 16) throw new Error(`The WAV file must be 16-bit PCM, not ${format.bits}-bit`);
    } else if (name === 'data') {
      if (!format) break;
      let { channels, sampleRate } = format;
      let frames = Math.floor(Math.min(size, bytes.length - at) / 2 / channels);
      let samples = Float32Array.from({ length: frames }, (_, frame) => {
        let sum = 0;
        for (let channel = 0; channel < channels; channel += 1) sum += view.getInt16(at + (frame * channels + channel) * 2, true);
        return sum / channels / 32768;
      });
      return { samples, sampleRate };
    }
    at += size + (size % 2);
  }
  throw new Error('The WAV file has no sound data');
}
