import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';

import { timingFromAlignedSequence } from './player/schedule.js';
import { alignNarrationWords, fitNarrationTimings } from './word-align.js';

/** The share of the script, and of one line of it, that the recognizer has to hear in the track. */
const MIN_MATCHED_TRACK = 0.8;
const MIN_MATCHED_LINE = 0.5;

const tokensOf = (text) => String(text).split(/\s+/u).filter(Boolean);

/**
 * Shares the measured words of a continuous track among the lines of a tour, in their order. Two lines part in the
 * middle of the pause between them, so the lines cover the whole track.
 * @param {Object} options
 * @param {string} options.root The catalog directory.
 * @param {{ file: string, track: string, align: string, beats: string | null }} options.show The locale's `show.md`.
 * @param {Array<{ id: string, text: string, file: string, line: number }>} options.lines
 * @param {string} options.locale
 * @returns {{ track: null | { url: string, durationMs: number, turns: Object<string, object>, beats?: object[] },
 *   errors: Array<{ file: string, line: number, message: string }> }}
 */
export function compileTrack({ root, show, lines, locale }) {
  let failed = (message) => ({ track: null, errors: [{ file: show.file, line: 1, message }] });
  let read = (path) => JSON.parse(readFileSync(resolve(dirname(join(root, show.file)), path), 'utf8'));
  let measured;
  let beats = null;
  try {
    measured = timingFromAlignedSequence(read(show.align));
    if (show.beats) beats = read(show.beats).beats;
    if (show.beats && !beats?.length) throw new Error(`${show.beats} has no beats`);
  } catch (error) {
    return failed(`the track's timing cannot be read: ${error.message}`);
  }
  let tokens = lines.flatMap((line) => tokensOf(line.text));
  let fitted = fitNarrationTimings(tokens.join(' '), measured.words, locale);
  if (fitted.matched < MIN_MATCHED_TRACK) {
    let share = Math.round(fitted.matched * 100);
    return failed(`@align does not match the script: ${share}% of its words were heard`);
  }
  let { pairs } = alignNarrationWords(tokens.map((text) => ({ text })), measured.words, locale);
  let errors = [];
  let next = 0;
  let sung = lines.map((line) => {
    let count = tokensOf(line.text).length;
    let heard = pairs.slice(next, next + count).filter((pair) => pair >= 0).length;
    if (heard < count * MIN_MATCHED_LINE) {
      errors.push({ file: line.file, line: line.line, message: `the line "${line.id}" is not heard in the track` });
    }
    let words = fitted.words.slice(next, next + count);
    next += count;
    return words;
  });
  if (errors.length) return { track: null, errors };
  let cuts = sung.map((words, index) => (index
    ? Math.round((sung[index - 1].at(-1).endMs + words[0].startMs) / 2)
    : 0));
  let turns = Object.fromEntries(lines.map((line, index) => [line.id, {
    durationMs: (cuts[index + 1] ?? measured.durationMs) - cuts[index],
    words: sung[index].map((word) => ({
      text: word.text,
      startMs: word.startMs - cuts[index],
      endMs: word.endMs - cuts[index],
    })),
  }]));
  return {
    track: {
      url: show.track,
      durationMs: measured.durationMs,
      turns,
      ...(beats && { beats }),
    },
    errors,
  };
}
