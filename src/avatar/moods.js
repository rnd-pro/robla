// Moods and gestures of an avatar as data. The engine ships a default table; an avatar's `moods` entry changes the
// values of a default state or adds its own states, and its `gestures` entry tunes the spoken greeting and the speech
// beat of the hands and adds its own gestures (`custom`): named motions of its own inputs over time, played on demand.
// Shipped avatars without these entries look exactly as before. Pure: no DOM.

/**
 * @typedef {object} AvatarMood
 * @property {number} eyes.smile pushes the lower lids up
 * @property {number} brows.y
 * @property {number} brows.angle -1 lifts the inner ends (worried)
 * @property {number} mouth.form -1 narrow and round, 1 a wide smile (while silent)
 * @property {number} roll tilts the head
 * @property {[number, number]} arms the left and right hand on the wrist waves: positive opens a hand out to the
 *   side, negative brings it in front
 * @property {number} lean how far speech leans the mouth's corners towards the mood
 * @property {number} speakingSmile the share of the mood's smile (eyes.smile and a corner-lifting `lean`) kept while
 *   a phrase plays: 1 keeps the whole smile on every word, a lower share lets speech and smile take turns
 * @property {number} smileReturnMs how long the smile takes to come back in a pause and after the phrase
 */

/** The face of each state of the lesson runtime, and the base of a state an avatar adds. */
export const AVATAR_MOODS = Object.freeze({
  idle: Object.freeze({
    'eyes.smile': 0,
    'brows.y': 0,
    'brows.angle': 0,
    'mouth.form': 0.2,
    roll: 0,
    arms: Object.freeze([0, 0]),
    lean: 0,
    speakingSmile: 1,
    smileReturnMs: 250,
  }),
  listening: Object.freeze({
    'eyes.smile': 0.15,
    'brows.y': 0.15,
    'brows.angle': 0,
    'mouth.form': 0.3,
    roll: 0.15,
    arms: Object.freeze([-0.4, -0.4]),
    lean: 0,
    speakingSmile: 1,
    smileReturnMs: 250,
  }),
  speaking: Object.freeze({
    'eyes.smile': 0.1,
    'brows.y': 0.1,
    'brows.angle': 0,
    'mouth.form': 0.2,
    roll: 0,
    arms: Object.freeze([0.05, 0.1]),
    lean: 0,
    speakingSmile: 1,
    smileReturnMs: 250,
  }),
  happy: Object.freeze({
    'eyes.smile': 1,
    'brows.y': 0.6,
    'brows.angle': 0.2,
    'mouth.form': 0.9,
    roll: 0.1,
    arms: Object.freeze([0.28, 0.28]),
    lean: 0.15,
    speakingSmile: 1,
    smileReturnMs: 250,
  }),
  hint: Object.freeze({
    'eyes.smile': 0,
    'brows.y': 0.5,
    'brows.angle': 0.4,
    'mouth.form': -0.2,
    roll: -0.15,
    arms: Object.freeze([-0.1, 0.3]),
    lean: -0.2,
    speakingSmile: 1,
    smileReturnMs: 250,
  }),
  wrong: Object.freeze({
    'eyes.smile': 0,
    'brows.y': 0.2,
    'brows.angle': -1,
    'mouth.form': -0.4,
    roll: -0.35,
    arms: Object.freeze([-0.2, -0.2]),
    lean: -0.3,
    speakingSmile: 1,
    smileReturnMs: 250,
  }),
});

/** The bounds of every mood value; `arms` bounds each hand. */
export const MOOD_FIELDS = Object.freeze({
  'eyes.smile': Object.freeze({
    min: 0,
    max: 1,
  }),
  'brows.y': Object.freeze({
    min: -1,
    max: 1,
  }),
  'brows.angle': Object.freeze({
    min: -1,
    max: 1,
  }),
  'mouth.form': Object.freeze({
    min: -1,
    max: 1,
  }),
  roll: Object.freeze({
    min: -0.5,
    max: 0.5,
  }),
  arms: Object.freeze({
    min: -1,
    max: 1,
  }),
  lean: Object.freeze({
    min: -0.5,
    max: 0.5,
  }),
  speakingSmile: Object.freeze({
    min: 0,
    max: 1,
  }),
  smileReturnMs: Object.freeze({
    min: 0,
    max: 2000,
  }),
});

/** The spoken greeting (a raised, waving right hand) and the small beat of the hands while the avatar speaks. */
export const AVATAR_GESTURES = Object.freeze({
  greeting: Object.freeze({
    words: Object.freeze(['hi', 'hello', 'hey', 'bye', 'goodbye', 'привет', 'здравствуй', 'здравствуйте']),
    holdMs: 1800,
    wave: 0.15,
  }),
  speechBeat: 0.07,
});

const GESTURE_BOUNDS = Object.freeze({
  holdMs: Object.freeze({
    min: 0,
    max: 10000,
  }),
  wave: Object.freeze({
    min: 0,
    max: 0.5,
  }),
  speechBeat: Object.freeze({
    min: 0,
    max: 0.5,
  }),
});

/** How long a custom gesture may last, ms. */
const CUSTOM_DURATION = Object.freeze({
  min: 100,
  max: 20000,
});

const STATE_NAME = /^[a-z][a-z0-9-]*$/u;
const isNumber = (value) => typeof value === 'number' && Number.isFinite(value);
const isObject = (value) => Boolean(value) && typeof value === 'object' && !Array.isArray(value);

/**
 * Why a value does not fit a bounded number, or null.
 *
 * @param {unknown} value
 * @param {{ min: number, max: number }} bounds
 */
export function boundsError(value, bounds) {
  return isNumber(value) && value >= bounds.min && value <= bounds.max ? null : `must be a number in ${bounds.min}..${bounds.max}`;
}

/**
 * Why a mood value does not fit, or null.
 *
 * @param {string} key
 * @param {unknown} value
 */
export function moodValueError(key, value) {
  let bounds = MOOD_FIELDS[key];
  if (!bounds) return `unknown mood value "${key}", known: ${Object.keys(MOOD_FIELDS).join(', ')}`;
  if (key !== 'arms') return boundsError(value, bounds);
  let valid = Array.isArray(value) && value.length === 2 && value.every((hand) => !boundsError(hand, bounds));
  return valid ? null : `must be [left, right] in ${bounds.min}..${bounds.max}`;
}

/**
 * Checks an avatar's `moods` entry: states named in lower case, each with known values in their bounds.
 *
 * @param {unknown} moods
 * @param {string[]} errors
 */
export function validateMoods(moods, errors) {
  if (!isObject(moods)) {
    errors.push('moods must be an object of states');
    return;
  }
  for (let [state, mood] of Object.entries(moods)) {
    if (!STATE_NAME.test(state)) errors.push(`mood "${state}": a state name is lower case letters, digits and dashes`);
    if (!isObject(mood)) {
      errors.push(`mood "${state}": must be an object of values`);
      continue;
    }
    for (let [key, value] of Object.entries(mood)) {
      let error = moodValueError(key, value);
      if (error) errors.push(`mood "${state}": ${key} ${error}`);
    }
  }
}

/**
 * Checks the avatar's own gestures: `{ [name]: { durationMs, tracks: { [input]: [[time, value], ...] } } }`, a time
 * a share of the duration from 0 to 1 in order, a value within the input's bounds.
 *
 * @param {unknown} custom
 * @param {string[]} errors
 * @param {Map<string, { min: number, max: number }>} parameters the avatar's inputs by id
 */
function validateCustomGestures(custom, errors, parameters) {
  if (!isObject(custom)) {
    errors.push('gestures: custom must be an object of gestures');
    return;
  }
  for (let [name, gesture] of Object.entries(custom)) {
    let label = `gesture "${name}"`;
    if (!STATE_NAME.test(name)) errors.push(`${label}: a gesture name is lower case letters, digits and dashes`);
    if (!isObject(gesture)) {
      errors.push(`${label}: must be an object with durationMs and tracks`);
      continue;
    }
    let error = boundsError(gesture.durationMs, CUSTOM_DURATION);
    if (error) errors.push(`${label}: durationMs ${error}`);
    if (!isObject(gesture.tracks) || !Object.keys(gesture.tracks).length) {
      errors.push(`${label}: tracks must name at least one input`);
      continue;
    }
    for (let [input, keys] of Object.entries(gesture.tracks)) {
      let bounds = parameters.get(input);
      if (!bounds) {
        errors.push(`${label}: ${input} is not an input of the avatar`);
        continue;
      }
      let valid = Array.isArray(keys) && keys.length >= 2
        && keys.every((key, i) => Array.isArray(key) && key.length === 2 && !boundsError(key[0], { min: 0, max: 1 })
          && !boundsError(key[1], bounds) && (i === 0 || key[0] > keys[i - 1][0]))
        && keys[0][0] === 0 && keys.at(-1)[0] === 1;
      if (!valid) errors.push(`${label}: ${input} needs [time, value] keys from time 0 to 1 in order, values in ${bounds.min}..${bounds.max}`);
    }
  }
}

/**
 * Checks an avatar's `gestures` entry.
 *
 * @param {unknown} gestures
 * @param {string[]} errors
 * @param {Map<string, { min: number, max: number }>} [parameters] the avatar's inputs by id, for its own gestures
 */
export function validateGestures(gestures, errors, parameters = new Map()) {
  if (!isObject(gestures)) {
    errors.push('gestures must be an object');
    return;
  }
  let { greeting, speechBeat, custom } = /** @type {any} */ (gestures);
  if (custom !== undefined) validateCustomGestures(custom, errors, parameters);
  if (speechBeat !== undefined) {
    let error = boundsError(speechBeat, GESTURE_BOUNDS.speechBeat);
    if (error) errors.push(`gestures: speechBeat ${error}`);
  }
  if (greeting === undefined) return;
  if (!isObject(greeting)) {
    errors.push('gestures: greeting must be an object');
    return;
  }
  if (greeting.words !== undefined && !(Array.isArray(greeting.words) && greeting.words.every((word) => typeof word === 'string' && word))) {
    errors.push('gestures: greeting.words must be a list of words');
  }
  for (let key of ['holdMs', 'wave']) {
    let error = greeting[key] === undefined ? null : boundsError(greeting[key], GESTURE_BOUNDS[key]);
    if (error) errors.push(`gestures: greeting.${key} ${error}`);
  }
}

/**
 * The moods an avatar shows: the default table with the avatar's values over it; a state the avatar adds starts
 * from `idle`.
 *
 * @param {{ moods?: Record<string, Partial<AvatarMood>> }} avatar
 * @returns {Record<string, AvatarMood>}
 */
export function resolveMoods(avatar) {
  let moods = { ...AVATAR_MOODS };
  for (let [state, mood] of Object.entries(avatar?.moods ?? {})) {
    moods[state] = {
      ...(AVATAR_MOODS[state] ?? AVATAR_MOODS.idle),
      ...mood,
    };
  }
  return moods;
}

/**
 * @typedef {{ durationMs: number, tracks: Record<string, Array<[number, number]>> }} CustomGesture
 */

/**
 * The gestures an avatar makes: the defaults with the avatar's values over them, and its own gestures.
 *
 * @param {{ gestures?: any }} avatar
 * @returns {{
 *   greeting: { words: readonly string[], holdMs: number, wave: number },
 *   speechBeat: number,
 *   custom: Record<string, CustomGesture>,
 * }}
 */
export function resolveGestures(avatar) {
  let own = avatar?.gestures ?? {};
  return {
    greeting: {
      ...AVATAR_GESTURES.greeting,
      ...own.greeting,
    },
    speechBeat: own.speechBeat ?? AVATAR_GESTURES.speechBeat,
    custom: own.custom ?? {},
  };
}

/**
 * The inputs of a custom gesture at a moment: each track eased between its keys.
 *
 * @param {CustomGesture} gesture
 * @param {number} elapsedMs since the gesture started
 * @returns {Record<string, number>}
 */
export function gestureValues(gesture, elapsedMs) {
  let t = Math.min(1, Math.max(0, elapsedMs / gesture.durationMs));
  return Object.fromEntries(Object.entries(gesture.tracks).map(([input, keys]) => {
    let next = keys.findIndex(([time]) => time >= t);
    if (next <= 0) return [input, keys[Math.max(0, next)][1]];
    let [t0, v0] = keys[next - 1];
    let [t1, v1] = keys[next];
    let share = (t - t0) / (t1 - t0);
    return [input, v0 + (v1 - v0) * share * share * (3 - 2 * share)];
  }));
}
