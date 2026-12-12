// The base level of a character: the one minimum functional standard every avatar meets, whatever its style. Mouths
// for every sound, so it can speak any word, the base emotions, a blink and a breath, and a mouth that moves as its
// declared mechanics allow. Anything more (more mouths, custom moods, custom gestures) is an optional extension.
// Pure: no DOM.
import { AVATAR_MOODS, resolveGestures, resolveMoods } from './moods.js';
import { DEFAULT_MOUTH_MECHANICS, MOUTH_MECHANICS, mouthMechanics } from './mouth-mechanics.js';
import { inputChange, poseDifference, rigSnapshot, visibleChange } from './pose.js';
import { createRig } from './rig.js';

export { DEFAULT_MOUTH_MECHANICS, MOUTH_MECHANICS } from './mouth-mechanics.js';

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

/** The motion at rest every avatar shows: each engine input must be declared and visibly change the drawing. */
export const BASE_MOTION = Object.freeze([
  Object.freeze({
    id: 'blink',
    input: 'eyes.open',
  }),
  Object.freeze({
    id: 'breath',
    input: 'breath',
  }),
]);

/**
 * The base standard, criterion by criterion, and where each is checked: from the packed avatar (`avatar`), from the
 * production workspace's checks (`workspace`), or by a person looking at the assembled rig (`review`).
 */
export const BASE_STANDARD = Object.freeze([
  Object.freeze({
    id: 'speech',
    checked: 'avatar',
    text: 'Five functional speech states, each drawn visibly differently from the states it must not look like: default (rest, closed lips M B P), slight (the lip gap of consonants), a (open vowel), ee (wide vowels E I Y), oh (round vowels O U W). Together they cover every vowel and consonant; the engine drives them from the speech clock through mouth.open and mouth.form.',
  }),
  Object.freeze({
    id: 'emotions',
    checked: 'avatar',
    text: 'The six base emotions (idle, listening, speaking, happy, hint, wrong): happy, hint and wrong each show a face visibly different from idle; idle, listening and speaking stay quiet by design.',
  }),
  Object.freeze({
    id: 'blink',
    checked: 'avatar',
    text: 'eyes.open is declared and closing the eyes visibly changes the drawing.',
  }),
  Object.freeze({
    id: 'breath',
    checked: 'avatar',
    text: 'breath is declared and visibly moves the character at rest.',
  }),
  Object.freeze({
    id: 'mouth.mechanics',
    checked: 'avatar',
    text: `The mouth moves as the avatar's mouthMechanics allow (${Object.keys(MOUTH_MECHANICS).join(', ')}; ${DEFAULT_MOUTH_MECHANICS} when not declared). A realistic human declares anatomical, a mechanical robot jaw.`,
  }),
  Object.freeze({
    id: 'layer.alpha-noise',
    checked: 'workspace',
    text: 'No rig layer carries alpha noise above the generator baseline (20/255).',
  }),
  Object.freeze({
    id: 'registration.not-on-master',
    checked: 'workspace',
    text: 'The rig follows the master: no layer draws a part the master does not show; a part it lacks is listed in absent.',
  }),
  Object.freeze({
    id: 'rig.look',
    checked: 'review',
    text: 'One look at the assembled rig: baseline noise is not visible, and what the checks leave to review (a mouth drawn by frame swaps) holds.',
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
 * Where a valid `robla-avatar-v2` avatar stands against the base standard's avatar criteria. A viseme is present when
 * its pose draws differently from each position it must differ from; an emotion when its face differs from idle (the
 * quiet states are present by definition); a motion when its input is declared and visibly changes the drawing; the
 * mouth criteria follow the declared mechanics. Custom moods and gestures are listed as extensions.
 *
 * @param {any} avatar
 * @returns {{
 *   visemes: Array<{ id: string, sounds: string, status: 'present' | 'missing', reason: string }>,
 *   emotions: Array<{ id: string, status: 'present' | 'missing', reason: string }>,
 *   motion: Array<{ id: string, input: string, status: 'present' | 'missing', reason: string }>,
 *   mouth: ReturnType<typeof mouthMechanics>,
 *   extensions: { moods: string[], gestures: string[] },
 *   met: boolean,
 * }} `met`: every speech state, emotion and motion is present and no mouth criterion is missing (the ones left to
 *   review do not count)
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
  let motion = BASE_MOTION.map(({ id, input }) => {
    let reason = '';
    if (!declared.has(input)) reason = `${input} is not declared`;
    else if (!visibleChange(inputChange(rig, input), size)) reason = `${input} changes nothing visible`;
    return {
      id,
      input,
      status: reason ? 'missing' : 'present',
      reason,
    };
  });
  let mouth = mouthMechanics(avatar, rig, BASE_VISEMES);
  return {
    visemes,
    emotions,
    motion,
    mouth,
    extensions: {
      moods: Object.keys(faces).filter((state) => !BASE_EMOTIONS.includes(state)),
      gestures: Object.keys(resolveGestures(avatar).custom),
    },
    met: [...visemes, ...emotions, ...motion].every((entry) => entry.status === 'present')
      && mouth.criteria.every((criterion) => criterion.status !== 'missing'),
  };
}
