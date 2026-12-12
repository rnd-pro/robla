// The base level of a character: mouths for every sound, so it can speak any word, and
// the base emotions. Anything more (more mouths, custom moods, custom gestures) is an optional extension. Pure: no DOM.
import { poseDifference, rigSnapshot, visibleChange } from './check.js';
import { AVATAR_MOODS, resolveGestures, resolveMoods } from './moods.js';
import { createRig } from './rig.js';

/**
 * The mouth positions speech needs: the five the engine draws (skill: "5 mouth shapes (`default`, `slight`, `a`, `ee`,
 * `oh`)"), each named after its frame, with the sounds `mouth.js` gives it and the pose that shows it. They cover the
 * six basic mouth shapes of 2D lip sync (Preston Blair, Rhubarb A-F): closed lips (M, B, P) and rest are `default`;
 * the consonants between vowels open a lip gap, `slight`; `a` is the open vowel; `ee` the wide vowels; `oh` the round
 * vowels and W (the engine draws O and U alike). `differs` names the positions each one must not draw alike.
 */
export const BASE_VISEMES = Object.freeze([
  Object.freeze({
    id: 'default',
    sounds: 'rest; lips closed: M, B, P',
    pose: Object.freeze({
      'mouth.open': 0,
      'mouth.form': 0.2,
    }),
    differs: Object.freeze([]),
  }),
  Object.freeze({
    id: 'slight',
    sounds: 'a lip gap: the consonants inside a word (T, D, N, S, Z, K, G, L, R, F, V, TH, SH, CH)',
    pose: Object.freeze({
      'mouth.open': 0.3,
      'mouth.form': 0.2,
    }),
    differs: Object.freeze(['default']),
  }),
  Object.freeze({
    id: 'a',
    sounds: 'the open vowel: A',
    pose: Object.freeze({
      'mouth.open': 1,
      'mouth.form': 0.2,
    }),
    differs: Object.freeze(['default', 'slight']),
  }),
  Object.freeze({
    id: 'ee',
    sounds: 'the wide vowels: E, I, Y',
    pose: Object.freeze({
      'mouth.open': 0.6,
      'mouth.form': 0.9,
    }),
    differs: Object.freeze(['default', 'a']),
  }),
  Object.freeze({
    id: 'oh',
    sounds: 'the round vowels: O, U, W',
    pose: Object.freeze({
      'mouth.open': 0.6,
      'mouth.form': -0.8,
    }),
    differs: Object.freeze(['default', 'a', 'ee']),
  }),
]);

/** The base emotions: the engine's states (skill: "standard moods (`idle`, `listening`, `speaking`, `happy`, `hint`, `wrong`)"). */
export const BASE_EMOTIONS = Object.freeze(Object.keys(AVATAR_MOODS));
/** States the engine draws close to idle on purpose; the others need a face of their own. */
const QUIET_EMOTIONS = Object.freeze(['idle', 'listening', 'speaking']);
const FACE_INPUTS = ['eyes.smile', 'brows.y', 'brows.angle', 'mouth.form'];

/** The viseme of each letter, as the engine shapes it: the vowel of an opening, the closed lips, or a lip gap. */
const LETTER_VISEMES = (() => {
  let table = new Map();
  let set = (letters, viseme) => {
    for (let letter of letters) table.set(letter, viseme);
  };
  set('aяа', 'a');
  set('eiyэеиыі', 'ee');
  set('ouwоёую', 'oh');
  set('mbpмбп', 'default');
  return table;
})();

/**
 * The base visemes a text makes the mouth take: every letter's, and `default` between words.
 *
 * @param {string} text
 * @returns {string[]} in the order of BASE_VISEMES
 */
export function textVisemes(text) {
  let found = new Set(['default']);
  for (let letter of String(text).toLowerCase()) {
    if (!/\p{L}/u.test(letter)) continue;
    found.add(LETTER_VISEMES.get(letter) ?? 'slight');
  }
  return BASE_VISEMES.map((viseme) => viseme.id).filter((id) => found.has(id));
}

/**
 * Which base visemes and emotions a valid `robla-avatar-v2` avatar draws. A viseme is present when its pose draws
 * differently from each position it must differ from; an emotion when its face differs from idle (the quiet states
 * are present by definition). Custom moods and gestures are listed as extensions.
 *
 * @param {any} avatar
 * @returns {{
 *   visemes: Array<{ id: string, sounds: string, status: 'present' | 'missing', reason: string }>,
 *   emotions: Array<{ id: string, status: 'present' | 'missing', reason: string }>,
 *   extensions: { moods: string[], gestures: string[] },
 *   met: boolean,
 * }}
 */
export function baseLevel(avatar) {
  let rig = createRig(avatar);
  let size = avatar.canvas.height;
  let declared = new Set(rig.parameters.map((parameter) => parameter.id));
  let drawn = new Map(BASE_VISEMES.map((viseme) => [viseme.id, rigSnapshot(rig, viseme.pose)]));
  let visemes = BASE_VISEMES.map(({ id, sounds, differs }) => {
    let alike = differs.filter((other) => !visibleChange(poseDifference(drawn.get(other), drawn.get(id)), size));
    return {
      id,
      sounds,
      status: alike.length ? 'missing' : 'present',
      reason: alike.length ? `draws the same mouth as ${alike.join(', ')}` : '',
    };
  });
  let faces = resolveMoods(avatar);
  let face = (state) => Object.fromEntries(FACE_INPUTS.filter((input) => declared.has(input)).map((input) => [input, faces[state][input]]));
  let idle = rigSnapshot(rig, face('idle'));
  let emotions = BASE_EMOTIONS.map((id) => {
    if (QUIET_EMOTIONS.includes(id)) {
      return {
        id,
        status: 'present',
        reason: '',
      };
    }
    let shown = visibleChange(poseDifference(idle, rigSnapshot(rig, face(id))), size);
    return {
      id,
      status: shown ? 'present' : 'missing',
      reason: shown ? '' : 'its face looks the same as idle',
    };
  });
  return {
    visemes,
    emotions,
    extensions: {
      moods: Object.keys(faces).filter((state) => !BASE_EMOTIONS.includes(state)),
      gestures: Object.keys(resolveGestures(avatar).custom),
    },
    met: [...visemes, ...emotions].every((entry) => entry.status === 'present'),
  };
}
