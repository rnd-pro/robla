// Small offline DSP for the scene sound library (scripts/scene-sounds.mjs): seeded noise, RBJ biquad filters with
// moving cut-offs, tones with pitch and level curves, a Schroeder room, seamless loops by crossfade, and 16-bit WAV.
// Every sound is made here from code and a seed, so the same seed always gives the same samples.
import { createRandom } from '../src/player/visual/soundscape-score.js';

export const RATE = 44100;

export { createRandom };

/** @param {number} seconds */
export const samples = (seconds) => Math.round(seconds * RATE);

/** @param {number} length @param {() => number} random */
export function whiteNoise(length, random) {
  let out = new Float32Array(length);
  for (let i = 0; i < length; i += 1) out[i] = random() * 2 - 1;
  return out;
}

/** Pink noise (Paul Kellet's filter): equal energy per octave, like wind in leaves. */
export function pinkNoise(length, random) {
  let out = new Float32Array(length);
  let [b0, b1, b2, b3, b4, b5, b6] = [0, 0, 0, 0, 0, 0, 0];
  for (let i = 0; i < length; i += 1) {
    let white = random() * 2 - 1;
    b0 = 0.99886 * b0 + white * 0.0555179;
    b1 = 0.99332 * b1 + white * 0.0750759;
    b2 = 0.969 * b2 + white * 0.153852;
    b3 = 0.8665 * b3 + white * 0.3104856;
    b4 = 0.55 * b4 + white * 0.5329522;
    b5 = -0.7616 * b5 - white * 0.016898;
    out[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.11;
    b6 = white * 0.115926;
  }
  return out;
}

/** Brown noise: a leaky walk, for a low rumble. */
export function brownNoise(length, random) {
  let out = new Float32Array(length);
  let last = 0;
  for (let i = 0; i < length; i += 1) {
    last = (last + 0.02 * (random() * 2 - 1)) / 1.02;
    out[i] = last * 3.5;
  }
  return out;
}

/**
 * An RBJ biquad over a signal. `freq` is a number or a function of the time in seconds (coefficients follow it every
 * 32 samples).
 *
 * @param {Float32Array} input
 * @param {'lowpass' | 'highpass' | 'bandpass'} type
 * @param {number | ((t: number) => number)} freq
 * @param {number} [q]
 */
export function biquad(input, type, freq, q = 0.707) {
  let out = new Float32Array(input.length);
  let [b0, b1, b2, a1, a2] = [0, 0, 0, 0, 0];
  let set = (hz) => {
    let w = (2 * Math.PI * Math.min(hz, RATE * 0.45)) / RATE;
    let cos = Math.cos(w);
    let alpha = Math.sin(w) / (2 * q);
    let a0 = 1 + alpha;
    let numerators = {
      lowpass: [(1 - cos) / 2, 1 - cos, (1 - cos) / 2],
      highpass: [(1 + cos) / 2, -1 - cos, (1 + cos) / 2],
      bandpass: [alpha, 0, -alpha],
    }[type];
    [b0, b1, b2] = numerators.map((value) => value / a0);
    a1 = (-2 * cos) / a0;
    a2 = (1 - alpha) / a0;
  };
  let moving = typeof freq === 'function';
  if (!moving) set(freq);
  let [x1, x2, y1, y2] = [0, 0, 0, 0];
  for (let i = 0; i < input.length; i += 1) {
    if (moving && i % 32 === 0) set(Math.max(20, freq(i / RATE)));
    let x = input[i];
    let y = b0 * x + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2;
    [x2, x1, y2, y1] = [x1, x, y1, y];
    out[i] = y;
  }
  return out;
}

/**
 * A tone whose pitch and level follow curves of the time in seconds, with harmonics at the given levels.
 *
 * @param {number} seconds
 * @param {(t: number) => number} freq
 * @param {(t: number) => number} level
 * @param {number[]} [harmonics] levels of the 1st, 2nd, ... harmonic
 */
export function tone(seconds, freq, level, harmonics = [1]) {
  let out = new Float32Array(samples(seconds));
  let phase = 0;
  for (let i = 0; i < out.length; i += 1) {
    let t = i / RATE;
    phase += (2 * Math.PI * freq(t)) / RATE;
    let value = 0;
    for (let h = 0; h < harmonics.length; h += 1) value += harmonics[h] * Math.sin(phase * (h + 1));
    out[i] = value * level(t);
  }
  return out;
}

/**
 * A level curve through points `[t, value]` (seconds), linear between them and held outside.
 *
 * @param {number[][]} points in time order
 */
export function curve(points) {
  return (t) => {
    if (t <= points[0][0]) return points[0][1];
    let next = points.findIndex(([at]) => at > t);
    if (next < 0) return points.at(-1)[1];
    let [t0, v0] = points[next - 1];
    let [t1, v1] = points[next];
    return v0 + ((v1 - v0) * (t - t0)) / (t1 - t0);
  };
}

/** Multiplies a signal by a curve of the time in seconds. */
export function shape(input, level) {
  let out = new Float32Array(input.length);
  for (let i = 0; i < input.length; i += 1) out[i] = input[i] * level(i / RATE);
  return out;
}

/** Adds `source` into `target` from `atSeconds`, times `gain`, cut at the end of `target`. */
export function mixInto(target, source, atSeconds = 0, gain = 1) {
  let offset = samples(atSeconds);
  for (let i = 0; i < source.length && offset + i < target.length; i += 1) target[offset + i] += source[i] * gain;
  return target;
}

/**
 * A small room (Schroeder: four damped combs and two allpasses) mixed under the dry signal; the result is longer by
 * `tail` seconds.
 *
 * @param {Float32Array} input
 * @param {{ wet?: number, decay?: number, tail?: number }} [room]
 */
export function room(input, { wet = 0.15, decay = 0.8, tail = 0.6 } = {}) {
  let length = input.length + samples(tail);
  let dry = new Float32Array(length);
  dry.set(input);
  let sum = new Float32Array(length);
  for (let ms of [29.7, 37.1, 41.1, 43.7]) {
    let delay = samples(ms / 1000);
    let feedback = 10 ** ((-3 * ms) / 1000 / decay);
    let line = new Float32Array(delay);
    let damp = 0;
    for (let i = 0; i < length; i += 1) {
      let out = line[i % delay];
      damp = out * 0.6 + damp * 0.4;
      line[i % delay] = dry[i] + damp * feedback;
      sum[i] += out * 0.25;
    }
  }
  for (let ms of [5, 1.7]) {
    let delay = samples(ms / 1000);
    let line = new Float32Array(delay);
    for (let i = 0; i < length; i += 1) {
      let buffered = line[i % delay];
      let value = sum[i] + buffered * 0.7;
      line[i % delay] = value;
      sum[i] = buffered - value * 0.7;
    }
  }
  for (let i = 0; i < length; i += 1) dry[i] += sum[i] * wet;
  return dry;
}

/**
 * A seamless loop of `seconds` from a longer signal: its last `fade` seconds crossfade (equal power) into its start,
 * so the loop's end runs straight into its beginning.
 *
 * @param {Float32Array} input at least seconds + fade long
 * @param {number} seconds
 * @param {number} fade
 */
export function loopify(input, seconds, fade) {
  let length = samples(seconds);
  let span = samples(fade);
  let out = input.slice(0, length);
  for (let i = 0; i < span; i += 1) {
    let share = i / span;
    out[i] = input[i] * Math.sin((share * Math.PI) / 2) + input[length + i] * Math.cos((share * Math.PI) / 2);
  }
  return out;
}

/** Scales channels together so their highest peak is at `peakDb` dBFS. */
export function normalize(channels, peakDb = -3) {
  let peak = Math.max(...channels.map((channel) => channel.reduce((max, value) => Math.max(max, Math.abs(value)), 0)));
  let scale = peak ? 10 ** (peakDb / 20) / peak : 1;
  return channels.map((channel) => channel.map((value) => value * scale));
}

/** A short fade at both ends, so a one-shot starts and ends at silence. */
export function edges(input, seconds = 0.004) {
  let span = samples(seconds);
  let out = input.slice();
  for (let i = 0; i < span && i < out.length; i += 1) {
    out[i] *= i / span;
    out[out.length - 1 - i] *= i / span;
  }
  return out;
}

/** The RMS level of a signal in dBFS. */
export function rmsDb(input) {
  let sum = 0;
  for (let value of input) sum += value * value;
  return 20 * Math.log10(Math.sqrt(sum / input.length) || 1e-9);
}

/**
 * 16-bit PCM WAV bytes of one or two channels.
 *
 * @param {Float32Array[]} channels
 */
export function wavBytes(channels) {
  let frames = channels[0].length;
  let data = Buffer.alloc(frames * channels.length * 2);
  for (let i = 0; i < frames; i += 1) {
    for (let c = 0; c < channels.length; c += 1) {
      data.writeInt16LE(Math.round(Math.max(-1, Math.min(1, channels[c][i])) * 32767), (i * channels.length + c) * 2);
    }
  }
  let header = Buffer.alloc(44);
  header.write('RIFF', 0, 'latin1');
  header.writeUInt32LE(36 + data.length, 4);
  header.write('WAVEfmt ', 8, 'latin1');
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(channels.length, 22);
  header.writeUInt32LE(RATE, 24);
  header.writeUInt32LE(RATE * channels.length * 2, 28);
  header.writeUInt16LE(channels.length * 2, 32);
  header.writeUInt16LE(16, 34);
  header.write('data', 36, 'latin1');
  header.writeUInt32LE(data.length, 40);
  return Buffer.concat([header, data]);
}
