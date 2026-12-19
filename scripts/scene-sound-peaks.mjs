// Writes each library file's waveform outline (`peaks`, see src/scene/sound-peaks.js) into assets/sounds/library.json,
// read from the encoded file itself: macOS `afconvert` decodes it to a WAV in a work folder; the file is not changed.
//   node scripts/scene-sound-peaks.mjs [--work <dir>]
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

import { clipPeaks } from '../src/scene/sound-peaks.js';

const LIBRARY_DIR = fileURLToPath(new URL('../assets/sounds/', import.meta.url));

/**
 * The samples of a 16-bit PCM WAV, per channel, whatever other chunks it has.
 *
 * @param {Buffer} bytes
 */
function wavSamples(bytes) {
  let channels = 0;
  let sampleRate = 0;
  for (let at = 12; at + 8 <= bytes.length;) {
    let id = bytes.toString('latin1', at, at + 4);
    let size = bytes.readUInt32LE(at + 4);
    if (id === 'fmt ') {
      channels = bytes.readUInt16LE(at + 10);
      sampleRate = bytes.readUInt32LE(at + 12);
    }
    if (id === 'data') {
      let frames = Math.floor(size / (2 * channels));
      let samples = Array.from({ length: channels }, () => new Float32Array(frames));
      for (let frame = 0; frame < frames; frame += 1) {
        for (let channel = 0; channel < channels; channel += 1) samples[channel][frame] = bytes.readInt16LE(at + 8 + (frame * channels + channel) * 2) / 32768;
      }
      return {
        samples,
        sampleRate,
      };
    }
    at += 8 + size + (size % 2);
  }
  throw new Error('no data chunk');
}

/**
 * Adds `peaks` to each file of a library from its encoded file in `dir`.
 *
 * @param {any} library
 * @param {string} dir
 * @param {string} work
 */
export function addPeaks(library, dir, work) {
  for (let file of library.files) {
    let encoded = readFileSync(join(dir, file.file));
    if (createHash('sha256').update(encoded).digest('hex') !== file.sha256) throw new Error(`${file.file} is not the file the library lists`);
    let wav = join(work, `${file.id}.decoded.wav`);
    execFileSync('afconvert', ['-f', 'WAVE', '-d', `LEI16@${file.sampleRate}`, join(dir, file.file), wav]);
    let { samples, sampleRate } = wavSamples(readFileSync(wav));
    file.peaks = clipPeaks(samples, sampleRate);
  }
  return library;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  let args = process.argv.slice(2);
  let work = args.includes('--work') ? args[args.indexOf('--work') + 1] : mkdtempSync(join(tmpdir(), 'robla-peaks-'));
  mkdirSync(work, { recursive: true });
  let path = join(LIBRARY_DIR, 'library.json');
  let library = addPeaks(JSON.parse(readFileSync(path, 'utf8')), LIBRARY_DIR, work);
  writeFileSync(path, `${JSON.stringify(library, null, 2)}\n`);
  if (!args.includes('--work')) rmSync(work, { recursive: true, force: true });
  process.stdout.write(`peaks of ${library.files.length} files in ${path}\n`);
}
