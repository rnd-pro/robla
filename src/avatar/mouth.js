// Lip movement of a speaking character, derived from the speech clock's word times (Russian and Latin letters).
// Pure functions: no DOM.

import { AVATAR_MOODS } from './moods.js';

/** How far the mouth opens for a letter: vowels wide (open ones wider), lips closed for the bilabials, the rest a little. */
const OPENNESS = (() => {
  let table = new Map();
  let set = (letters, value) => { for (let ch of letters) table.set(ch, value); };
  set('аяaа', 0.95); set('эеe', 0.78); set('оёo', 0.7); set('уюu', 0.5); set('иыіiy', 0.4);
  set('мбпmbp', 0.04); set('вфvf', 0.1); set('wo', 0.45);
  set('рлrlйj', 0.26); set('нтдnsdtzсз', 0.2); set('кгхkgqчшщжцхch', 0.2);
  return table;
})();
const CONSONANT_OPEN = 0.16;
/** A run of consonants opens the mouth this share of its letters' openness: it is mostly shut. */
const CONSONANT_RUN_SHARE = 0.4;
const CLOSED = 0.03;
/** Between two openings inside a word the mouth stays at a small slit, never fully shut. */
const SLIT_OPEN = 0.12;
const isVowel = (ch) => 'аяэеоёуюиыaeiouy'.includes(ch);

/** English words whose "i" or "y" sounds as in "my": read by their letters they would barely open the mouth. */
const LONG_I_WORDS = new Set(['i', "i'm", "i'll", "i've", "i'd", 'hi', 'bye', 'by', 'my', 'why', 'try', 'fly', 'buy', 'guy', 'eye',
  'like', 'time', 'write', 'line', 'five', 'side', 'find', 'kind', 'mine']);

/**
 * The letters of a word as the mouth sounds them: its letters, except that the English "ai" sound (a listed word, or
 * "igh" as in "light") is one wide open vowel.
 *
 * @param {string} text
 * @returns {string[]}
 */
export function soundLetters(text) {
  let word = String(text).toLowerCase().replace(/’/gu, "'").replace(/^[^\p{L}]+|[^\p{L}]+$/gu, '');
  if (LONG_I_WORDS.has(word)) word = word.replace(/uy|eye|ye|[iy]/u, 'a').replace(/(?<=a.+)e$/u, '');
  return [...word.replace(/igh/gu, 'a')].filter((ch) => /\p{L}/u.test(ch));
}

/**
 * Mouth opening (0..1) for the moment the speech clock is on. The word is split into its letters, each with a slot of
 * the word's time (a vowel gets a longer one than a consonant), and the mouth moves between the openness of the
 * letters: wide on vowels, nearly shut on b, m, p, closed between words. It does not pulse by itself.
 *
 * @param {{ playing?: boolean, positionMs?: number, words?: Array<{ text: string, startMs: number, endMs: number }> } | null} clock
 * @param {number} [now] unused (the movement follows the clock only)
 * @returns {number}
 */
export function mouthOpenForClock(clock, now = 0) {
  void now;
  if (!clock?.playing || !Array.isArray(clock.words) || !clock.words.length) return CLOSED;
  let pos = clock.positionMs || 0;
  let word = clock.words.find((w) => pos >= w.startMs && pos < w.endMs) || null;
  if (!word) return CLOSED;
  let letters = soundLetters(word.text || '');
  if (!letters.length) return 0.2;
  // A word opens the mouth 1 to 3 times: once per run of vowels (a syllable's nucleus), the runs merged into three when
  // there are more. Consonants only shape the openness of the vowels they stand by; they do not open the mouth.
  // Inside a word the mouth never closes: it changes its position from one opening to the next (a smooth move between
  // their levels), and it closes only between two words.
  let openings = wordOpenings(letters);
  let span = Math.max(60, word.endMs - word.startMs);
  let at = Math.max(0, Math.min(0.99999, (pos - word.startMs) / span)) * letters.length;
  let centres = openings.map((o) => (o.from + o.to) / 2);
  let last = openings.length - 1;
  if (at <= centres[0]) return Math.min(1, openings[0].peak);
  if (at >= centres[last]) return Math.min(1, openings[last].peak);
  let k = 0;
  while (k < last - 1 && at >= centres[k + 1]) k += 1;
  let t = (at - centres[k]) / (centres[k + 1] - centres[k]);
  // Between two openings the mouth drops to a small slit and rises to the next one.
  let ease = (x) => 0.5 - 0.5 * Math.cos(Math.PI * Math.max(0, Math.min(1, x)));
  let value = t < 0.5
    ? openings[k].peak + (SLIT_OPEN - openings[k].peak) * ease(t * 2)
    : SLIT_OPEN + (openings[k + 1].peak - SLIT_OPEN) * ease(t * 2 - 1);
  return Math.max(SLIT_OPEN, Math.min(1, value));
}

/**
 * The openings of a word, in letter positions: { from, to, peak }. Each run of vowels opens the mouth once; more than
 * three runs are merged into three openings; a word without a vowel opens it once a little (its consonants).
 *
 * @param {string[]} letters
 * @returns {Array<{ from: number, to: number, peak: number }>}
 */
export function wordOpenings(letters) {
  let runs = [];
  letters.forEach((ch, index) => {
    if (!isVowel(ch)) return;
    let last = runs[runs.length - 1];
    let open = OPENNESS.get(ch) ?? CONSONANT_OPEN;
    if (last && last.to === index) {
      last.to = index + 1;
      last.values.push(open);
    } else {
      runs.push({ from: index, to: index + 1, values: [open] });
    }
  });
  if (!runs.length) {
    let peak = letters.map((ch) => (OPENNESS.get(ch) ?? CONSONANT_OPEN) * CONSONANT_RUN_SHARE).reduce((x, y) => x + y, 0) / letters.length;
    return [{ from: 0, to: letters.length, peak }];
  }
  let groups = runs.length <= 3 ? runs.map((run) => [run]) : [0, 1, 2].map((g) => runs.slice(Math.floor((g * runs.length) / 3), Math.floor(((g + 1) * runs.length) / 3)));
  return groups.filter((group) => group.length).map((group) => {
    let values = group.flatMap((run) => run.values);
    return {
      from: group[0].from,
      to: group[group.length - 1].to,
      peak: values.reduce((x, y) => x + y, 0) / values.length,
    };
  });
}

/** The consonants made with the tip of the tongue: it is raised for them. */
const TONGUE_LETTERS = 'тдннлрсзцthlrnsdz';

/**
 * The tongue (0..1) for the moment the speech clock is on: raised for a tongue consonant of the word being spoken,
 * flat otherwise. Only the characters with a tongue parameter use it.
 *
 * @param {{ playing?: boolean, positionMs?: number, words?: Array<{ text: string, startMs: number, endMs: number }> } | null} clock
 * @returns {number}
 */
export function mouthTongueForClock(clock) {
  if (!clock?.playing || !Array.isArray(clock.words)) return 0;
  let pos = clock.positionMs || 0;
  let word = clock.words.find((w) => pos >= w.startMs && pos < w.endMs) || null;
  if (!word) return 0;
  let letters = soundLetters(word.text || '');
  if (!letters.length) return 0;
  let span = Math.max(60, word.endMs - word.startMs);
  let index = Math.min(letters.length - 1, Math.floor(((pos - word.startMs) / span) * letters.length));
  return TONGUE_LETTERS.includes(letters[index]) ? 0.7 : 0;
}

/** The mouth form of a spoken vowel: far past the rigs' wide (0.5) and round (-0.3) thresholds, so the eased value reaches them within a short syllable. */
const WIDE_FORM = 0.9;
const ROUND_FORM = -0.8;
const NEUTRAL_FORM = 0.25;
/** The form held while silent in an expressive state; how far it leans the corners on other sounds is the mood's `lean`. */
const STATE_FORM = Object.freeze({ happy: 0.85, hint: -0.45, wrong: -0.2 });

/**
 * Mouth form (-1 narrow and round .. 1 wide smile). While a word is spoken its syllable shapes the mouth: wide for
 * и, е, i, e; round for о, у, o, u; neutral otherwise and between words, leaning towards the state's expression. The
 * state does not lock the shape: its own form holds only while the clock does not play.
 *
 * @param {string} stateName
 * @param {{ playing?: boolean, positionMs?: number, words?: Array<{ text: string, startMs: number, endMs: number }> } | null} clock
 * @param {number} [lean] how far the state leans the corners while speaking (an avatar's mood gives its own)
 * @returns {number}
 */
export function mouthFormForState(stateName, clock, lean = AVATAR_MOODS[stateName]?.lean ?? 0) {
  let neutral = NEUTRAL_FORM + lean;
  if (!clock?.playing || !Array.isArray(clock.words)) return STATE_FORM[stateName] ?? NEUTRAL_FORM;
  let pos = clock.positionMs || 0;
  let word = clock.words.find((w) => pos >= w.startMs && pos <= w.endMs + 120);
  // Between words the form stays neutral, so the next syllable takes its own shape without first leaving the state's.
  if (!word) return neutral;
  let letters = soundLetters(word.text || '');
  if (!letters.length) return neutral;
  let span = Math.max(60, word.endMs - word.startMs);
  let at = Math.max(0, Math.min(0.99999, (pos - word.startMs) / span)) * letters.length;
  // The nearest opening of the word holds its shape through the consonants around it.
  let distance = (opening) => Math.abs(at - (opening.from + opening.to) / 2);
  let opening = wordOpenings(letters).reduce((best, next) => (distance(next) < distance(best) ? next : best));
  let vowel = letters.slice(opening.from, opening.to).find(isVowel) ?? '';
  if (/[иыеэiey]/u.test(vowel)) return WIDE_FORM;
  if (/[оёуюou]/u.test(vowel)) return ROUND_FORM;
  return neutral;
}

/** A gap between two words at least this long is a pause: the mood's smile comes back in it. */
const SMILE_PAUSE_MS = 350;
/** Speech takes the smile back this long before a word: the eased smile (STEERED in avatar.js) has mostly gone by its first syllable. */
const SMILE_LEAD_MS = 200;

/**
 * Whether speech holds a mood's smile back at the clock's moment: from just before a word until its end, and through
 * a gap to the next word shorter than a pause.
 *
 * @param {{ playing?: boolean, positionMs?: number, words?: Array<{ text: string, startMs: number, endMs: number }> } | null} clock
 * @returns {boolean}
 */
export function speechHoldsSmile(clock) {
  if (!clock?.playing || !Array.isArray(clock.words)) return false;
  let pos = clock.positionMs || 0;
  return clock.words.some((word, index) => {
    let next = clock.words[index + 1];
    let end = next && next.startMs - word.endMs < SMILE_PAUSE_MS ? next.startMs : word.endMs;
    return pos >= word.startMs - SMILE_LEAD_MS && pos < end;
  });
}

/**
 * The share of a mood's smile that shows (0..1): the mood's `speakingSmile` while speech holds it back, coming back
 * to the whole smile over its `smileReturnMs` once speech lets it go. A mood without a lower share always smiles fully.
 *
 * @param {{ speakingSmile?: number, smileReturnMs?: number }} mood
 * @param {number} sinceMs since speech last held the smile back (Infinity when it has not)
 * @returns {number}
 */
export function smileShare({ speakingSmile = 1, smileReturnMs = 0 }, sinceMs) {
  if (speakingSmile >= 1) return 1;
  let back = smileReturnMs > 0 ? Math.min(1, Math.max(0, sinceMs) / smileReturnMs) : 1;
  return speakingSmile + (1 - speakingSmile) * back;
}
