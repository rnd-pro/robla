// The phrases the editor plays to check a character's speech: its own recorded lines, else the base phrases, the
// robot's recorded tour lines. Both use the tour recordings' format: an `index.json` with the `voice`, the `model`
// and a `turns` map of line id to its `audio` clip and its `align`ed word times (or its `text` without them, timed by
// estimate). Reusing recorded lines costs nothing; a new line needs the workflow's voice route.

import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { textVisemes } from '../avatar/base-level.js';
import { timeNarrationText, timingFromAlignedSequence } from '../player/schedule.js';

const ROBLA_ROOT = fileURLToPath(new URL('../../', import.meta.url));
/** The base phrases: the robot's recorded lines of the dialog tour (voice Puck, google/gemini-2.5-pro-tts), aligned. */
export const BASE_VOICE_DIR = 'examples/dialog-tour/audio/robot1';
/** A character's own recorded lines, in its folder. */
export const CHARACTER_VOICE_DIR = 'voice';

/**
 * @typedef {object} Phrase
 * @property {string} id
 * @property {string} text
 * @property {'character' | 'base'} source
 * @property {{ root: 'character' | 'robla', path: string }} audio where the clip is served from
 * @property {number} durationMs
 * @property {Array<{ text: string, startMs: number, endMs: number }>} words
 * @property {boolean} estimated the word times are an estimate (no alignment), to be stretched over the clip
 * @property {string[]} visemes the base visemes the line makes the mouth take
 */

/**
 * The lines of one recordings folder.
 *
 * @param {string} folder
 * @param {'character' | 'base'} source
 * @param {'character' | 'robla'} root
 * @param {string} prefix the folder's path under its root
 * @returns {{ voice: string, model: string, phrases: Phrase[] } | null}
 */
function readRecordings(folder, source, root, prefix) {
  let file = join(folder, 'index.json');
  if (!existsSync(file)) return null;
  let index = JSON.parse(readFileSync(file, 'utf8'));
  let phrases = Object.entries(index.turns ?? {}).map(([id, turn]) => {
    let sequence = turn.align ? JSON.parse(readFileSync(join(folder, turn.align), 'utf8')) : null;
    let text = turn.text ?? sequence?.turns?.map((entry) => entry.transcript).join(' ') ?? '';
    let timing = sequence ? timingFromAlignedSequence(sequence) : timeNarrationText(text);
    return {
      id,
      text,
      source,
      audio: {
        root,
        path: `${prefix}/${turn.audio}`,
      },
      durationMs: timing.durationMs,
      words: timing.words.map(({ text: word, startMs, endMs }) => ({
        text: word,
        startMs,
        endMs,
      })),
      estimated: !sequence,
      visemes: textVisemes(text),
    };
  });
  return {
    voice: index.voice ?? '',
    model: index.model ?? '',
    phrases,
  };
}

/**
 * The phrases to play for a character folder: its own lines in `voice/index.json`, else the base phrases.
 *
 * @param {string} folder
 */
export function listPhrases(folder) {
  let own = readRecordings(join(folder, CHARACTER_VOICE_DIR), 'character', 'character', CHARACTER_VOICE_DIR);
  if (own?.phrases.length) return own;
  return readRecordings(join(ROBLA_ROOT, BASE_VOICE_DIR), 'base', 'robla', BASE_VOICE_DIR) ?? {
    voice: '',
    model: '',
    phrases: [],
  };
}
