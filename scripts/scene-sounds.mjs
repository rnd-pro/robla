// Makes the scene sound library in assets/sounds/: every sound synthesized here from code and a seed (sound-synth.js),
// encoded to AAC (.m4a) with macOS afconvert, and listed with its provenance in library.json and CREDITS.md. No
// recording, sample, download or generator service is used, so the library is this repository's own work (MIT).
//
//   node scripts/scene-sounds.mjs [--work <dir>]   (--work keeps the WAV masters there; default: a temporary folder)
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  RATE, biquad, brownNoise, createRandom, curve, edges, loopify, mixInto, normalize, pinkNoise, room, samples, shape, tone,
  wavBytes, whiteNoise,
} from './sound-synth.js';
import { SOUNDS, TRACKS } from './scene-sounds-library.js';
import { addPeaks } from './scene-sound-peaks.mjs';

const OUT = fileURLToPath(new URL('../assets/sounds/', import.meta.url));
const LIBRARY_SCHEMA = 'robla-sound-library-v1';
const CREDIT = 'Synthesized from code by scripts/scene-sounds.mjs in this repository (seeded noise, filters and tones); no recordings, samples or generator services.';
const LICENSE = 'MIT, as the robla repository';
/** AAC bit rates: stereo beds and mono one-shots. */
const STEREO_BPS = 48000;
const MONO_BPS = 32000;

const TAU = Math.PI * 2;
const between = (random, low, high) => low + (high - low) * random();

/** A bird's note: a tone gliding from `from` to `to` Hz with a soft vibrato, shaped by an attack and a decay. */
function note(random, seconds, from, to, { attack = 0.008, vibrato = 0, harmonics = [1, 0.14, 0.04] } = {}) {
  let rate = between(random, 5, 9);
  return tone(seconds, (t) => from + (to - from) * (t / seconds) + vibrato * Math.sin(TAU * rate * t), curve([
    [0, 0],
    [attack, 1],
    [seconds * 0.6, 0.8],
    [seconds, 0],
  ]), harmonics);
}

/** One loop channel of the forest bed: soft pink air, leaves that swell in slow gusts, a low rumble. */
function bedChannel(random, seconds, phase) {
  let length = samples(seconds);
  let air = shape(biquad(pinkNoise(length, random), 'lowpass', 900), (t) => 0.85 + 0.15 * Math.sin((TAU * t) / 16 + phase));
  let gust = (t) => 0.15 + 0.35 * (0.5 + 0.5 * Math.sin((TAU * t) / 8 + phase * 2)) * (0.6 + 0.4 * Math.sin((TAU * t) / (16 / 3) + phase));
  let leaves = shape(biquad(whiteNoise(length, random), 'bandpass', 4500, 0.6), gust);
  let rustle = shape(biquad(whiteNoise(length, random), 'bandpass', 1500, 0.8), (t) => gust(t + 2));
  let rumble = biquad(brownNoise(length, random), 'lowpass', 120);
  let out = new Float32Array(length);
  mixInto(out, air, 0, 1);
  mixInto(out, leaves, 0, 0.5);
  mixInto(out, rustle, 0, 0.25);
  mixInto(out, rumble, 0, 0.12);
  return out;
}

/** One loop channel of the wind: a band of noise whose centre and level move in gusts, with a faint whistle. */
function windChannel(random, seconds, phase) {
  let length = samples(seconds);
  let gust = (t) => 0.3 + 0.7 * (0.5 + 0.5 * Math.sin((TAU * t) / 11 + phase)) ** 1.5;
  let body = shape(biquad(whiteNoise(length, random), 'bandpass', (t) => 380 + 260 * gust(t) + 120 * Math.sin((TAU * t * 3) / 11), 0.7), gust);
  let whistle = shape(biquad(whiteNoise(length, random), 'bandpass', (t) => 850 + 300 * gust(t), 9), (t) => gust(t) ** 2);
  return mixInto(body, whistle, 0, 0.25);
}

/** A stereo seamless loop: each channel made a little longer and crossfaded into its start. */
function stereoLoop(make, seconds, fade) {
  return (random) => normalize([0, 1.7].map((phase) => loopify(make(random, seconds + fade, phase), seconds, fade)), -6);
}

/** A fast warble: short notes wandering in pitch, rising and falling in level. */
function warbler(random) {
  let count = Math.round(between(random, 8, 14));
  let out = new Float32Array(samples(2.2));
  let at = 0.02;
  let centre = between(random, 3200, 4400);
  for (let i = 0; i < count; i += 1) {
    let seconds = between(random, 0.045, 0.11);
    centre = Math.min(5200, Math.max(2600, centre + between(random, -500, 500)));
    let sweep = between(random, -600, 600);
    let level = Math.sin((Math.PI * (i + 1)) / (count + 1)) * between(random, 0.6, 1);
    mixInto(out, note(random, seconds, centre - sweep / 2, centre + sweep / 2, {
      vibrato: 60,
    }), at, level);
    at += seconds + between(random, 0.015, 0.05);
  }
  return [edges(room(out.slice(0, samples(at + 0.05)), {
    wet: 0.18,
  }))];
}

/** A clear whistle of two or three gliding notes, the last one lower. */
function whistle(random) {
  let count = random() < 0.5 ? 2 : 3;
  let out = new Float32Array(samples(1.6));
  let at = 0.02;
  let high = between(random, 3000, 3600);
  for (let i = 0; i < count; i += 1) {
    let seconds = between(random, 0.22, 0.38);
    let from = i === count - 1 ? high * 0.74 : high;
    mixInto(out, note(random, seconds, from, from * 0.94, {
      attack: 0.04,
      vibrato: 30,
      harmonics: [
        1,
        0.06,
      ],
    }), at, 0.9);
    at += seconds + between(random, 0.08, 0.14);
  }
  return [edges(room(out.slice(0, samples(at)), {
    wet: 0.2,
    decay: 1,
  }))];
}

/** A trill: fast repeated falling chirps, louder in the middle. */
function trill(random) {
  let count = Math.round(between(random, 18, 30));
  let rate = between(random, 16, 22);
  let base = between(random, 4200, 5000);
  let out = new Float32Array(samples(count / rate + 0.1));
  for (let i = 0; i < count; i += 1) {
    let level = Math.sin((Math.PI * (i + 0.5)) / count) ** 0.7;
    mixInto(out, note(random, 0.03, base + 900, base - 300, {
      attack: 0.003,
    }), i / rate, level);
  }
  return [edges(room(out, {
    wet: 0.16,
  }))];
}

/** A far dove: three low hoots with a little breath, the middle one longest. */
function dove(random) {
  let out = new Float32Array(samples(2.2));
  let at = 0.05;
  let hoots = [
    0.3,
    0.45,
    0.32,
  ];
  for (let [i, seconds] of hoots.entries()) {
    let pitch = between(random, 500, 540) * (i === 1 ? 1.06 : 1);
    let hoot = note(random, seconds, pitch, pitch * 0.92, {
      attack: 0.06,
      harmonics: [
        1,
        0.2,
        0.05,
      ],
    });
    let breath = shape(biquad(whiteNoise(hoot.length, random), 'bandpass', pitch * 2, 2), curve([
      [0, 0],
      [0.05, 0.08],
      [seconds, 0],
    ]));
    mixInto(out, hoot, at, 0.9);
    mixInto(out, breath, at, 1);
    at += seconds + 0.12;
  }
  return [edges(room(biquad(out.slice(0, samples(at)), 'lowpass', 1500), {
    wet: 0.25,
    decay: 1.2,
  }))];
}

/** Ferns brushed: many tiny bursts of bright noise over a soft hiss, swelling and fading. */
function rustle(random) {
  let seconds = between(random, 1, 1.5);
  let envelope = curve([
    [0, 0],
    [seconds * 0.25, 1],
    [seconds * 0.6, 0.7],
    [seconds, 0],
  ]);
  let out = shape(biquad(whiteNoise(samples(seconds), random), 'highpass', 2500), (t) => envelope(t) * 0.25);
  let grains = Math.round(between(random, 90, 160));
  for (let i = 0; i < grains; i += 1) {
    let at = random() * seconds;
    let length = between(random, 0.003, 0.018);
    let grain = shape(biquad(whiteNoise(samples(length), random), 'bandpass', between(random, 2000, 7000), 1.2), curve([
      [0, 1],
      [length, 0],
    ]));
    mixInto(out, grain, at, envelope(at) * random() ** 2 * 2.2);
  }
  return [edges(room(out, {
    wet: 0.08,
    tail: 0.3,
  }))];
}

/** A wing stroke: a whoosh rising in pitch with the flutter of feathers and a soft thump. */
function wing(random, { seconds = between(random, 0.32, 0.4), from = 450, to = 1300, attack = 0.035, flutter = between(random, 34, 42) } = {}) {
  let envelope = curve([
    [0, 0],
    [attack, 1],
    [attack + 0.12, 0.35],
    [seconds, 0],
  ]);
  let whoosh = shape(biquad(whiteNoise(samples(seconds), random), 'bandpass', (t) => from + (to - from) * (t / seconds), 0.9), (t) => envelope(t) * (1 - 0.4 * (0.5 + 0.5 * Math.sin(TAU * flutter * t))));
  let thump = tone(0.05, (t) => 110 - 800 * t, curve([
    [0, 0],
    [0.005, 1],
    [0.05, 0],
  ]));
  return [edges(room(mixInto(whoosh, thump, attack * 0.5, 0.15), {
    wet: 0.06,
    tail: 0.2,
  }))];
}

/** A wing unfolding: a longer, slower whoosh, rising further. */
const wingRaise = (random) => wing(random, {
  seconds: 0.55,
  from: 300,
  to: 1800,
  attack: 0.12,
  flutter: 30,
});

/** The files of the library: what makes each (its seed is its id), and whether it loops. */
const FILES = [
  {
    id: 'forest-bed',
    make: stereoLoop(bedChannel, 16, 2),
    kind: 'loop',
  },
  {
    id: 'wind',
    make: stereoLoop(windChannel, 11, 2),
    kind: 'loop',
  },
  {
    id: 'warbler-1',
    make: warbler,
  },
  {
    id: 'warbler-2',
    make: warbler,
  },
  {
    id: 'warbler-3',
    make: warbler,
  },
  {
    id: 'whistle-1',
    make: whistle,
  },
  {
    id: 'whistle-2',
    make: whistle,
  },
  {
    id: 'trill-1',
    make: trill,
  },
  {
    id: 'trill-2',
    make: trill,
  },
  {
    id: 'dove-1',
    make: dove,
  },
  {
    id: 'fern-rustle-1',
    make: rustle,
  },
  {
    id: 'fern-rustle-2',
    make: rustle,
  },
  {
    id: 'fern-rustle-3',
    make: rustle,
  },
  {
    id: 'wing-raise',
    make: wingRaise,
  },
  {
    id: 'wing-flap-1',
    make: wing,
  },
  {
    id: 'wing-flap-2',
    make: wing,
  },
];

const args = process.argv.slice(2);
const work = args.includes('--work') ? args[args.indexOf('--work') + 1] : mkdtempSync(join(tmpdir(), 'robla-sounds-'));
mkdirSync(work, { recursive: true });
mkdirSync(OUT, { recursive: true });

let files = FILES.map(({ id, make, kind = 'one-shot' }) => {
  let seed = `robla-sound:${id}`;
  let channels = make(createRandom(seed));
  if (kind === 'one-shot') channels = normalize(channels, -3);
  let wav = join(work, `${id}.wav`);
  writeFileSync(wav, wavBytes(channels));
  let file = `${id}.m4a`;
  execFileSync('afconvert', ['-f', 'm4af', '-d', 'aac', '-b', String(channels.length > 1 ? STEREO_BPS : MONO_BPS), wav, join(OUT, file)]);
  let bytes = readFileSync(join(OUT, file));
  return {
    id,
    file,
    kind,
    durationMs: Math.round((channels[0].length / RATE) * 1000),
    channels: channels.length,
    sampleRate: RATE,
    bytes: bytes.length,
    sha256: createHash('sha256').update(bytes).digest('hex'),
    origin: 'synthesized',
    recipe: `scripts/scene-sounds.mjs: ${make.name || 'stereoLoop'}`,
    seed,
    credit: CREDIT,
    license: LICENSE,
  };
});

let library = addPeaks({
  schemaVersion: LIBRARY_SCHEMA,
  files,
  tracks: TRACKS,
  sounds: SOUNDS,
}, OUT, work);
writeFileSync(join(OUT, 'library.json'), `${JSON.stringify(library, null, 2)}\n`);
writeFileSync(join(OUT, 'CREDITS.md'), [
  '# Scene sound library: credits and rights',
  '',
  `Every file here is made by \`node scripts/scene-sounds.mjs\` from code and a seed. ${CREDIT} License: ${LICENSE}.`,
  'Encoded to AAC with macOS `afconvert`. The same list with sizes and hashes is in library.json.',
  '',
  ...files.map((file) => `- ${file.file}: ${file.kind}, ${file.channels === 2 ? 'stereo' : 'mono'}, ${(file.durationMs / 1000).toFixed(2)} s, ${file.bytes} bytes, sha256 ${file.sha256}; recipe ${file.recipe}, seed \`${file.seed}\`; origin ${file.origin}; ${file.license}.`),
  '',
].join('\n'));
if (!args.includes('--work')) rmSync(work, { recursive: true, force: true });
process.stdout.write(`${files.length} files, ${files.reduce((sum, file) => sum + file.bytes, 0)} bytes in ${OUT}\n`);
