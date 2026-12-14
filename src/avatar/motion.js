// How an avatar moves, as data: how fast each input the engine steers follows its target, and how far the engine may
// turn the head and body. The engine ships the defaults (`STEERED`, the reach of a look in `LOOK_REACH`); an avatar's
// `motion` entry sets its own steering and limits within `MOTION_TUNING`, and an avatar without it moves as before.
// Pure: no DOM.

/** Parameters the avatar steers on its own, and how fast each follows its target (seconds to close ~63%). */
export const STEERED = Object.freeze({
  'head.yaw': 0.16,
  'head.pitch': 0.16,
  'head.roll': 0.22,
  'body.yaw': 0.12,
  'gaze.x': 0.04,
  'gaze.y': 0.04,
  'eyes.smile': 0.12,
  'brows.y': 0.15,
  'brows.angle': 0.15,
  'mouth.open': 0.038,
  'mouth.form': 0.07,
  'arm.r': 0.2,
  'arm.l.wave': 0.18,
  'arm.r.wave': 0.18,
});

/**
 * How far a look at the edge of its reach (`lookAt` x or y at ±1) turns the head and body; a look to the side also
 * tilts the head a little against it. A mood's `roll` and the idle drift come on top.
 */
export const LOOK_REACH = Object.freeze({
  'head.yaw': 0.85,
  'head.pitch': 0.75,
  'head.roll': 0.12,
  'body.yaw': 0.35,
});

/** The inputs a `motion.limits` entry may cap: the head and body the engine turns. */
export const LIMITED_INPUTS = Object.freeze(Object.keys(LOOK_REACH));

/** Bounds of an avatar's `motion`: steering in seconds per steered input, a limit as the largest |value| of an input. */
export const MOTION_TUNING = Object.freeze({
  steering: Object.freeze({
    min: 0.01,
    max: 1,
  }),
  limits: Object.freeze({
    min: 0,
    max: 1,
  }),
});

const isObject = (value) => Boolean(value) && typeof value === 'object' && !Array.isArray(value);
const within = (value, { min, max }) => typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max;

/** What each group of `motion` may set, by input. */
const MOTION_INPUTS = Object.freeze({
  steering: Object.keys(STEERED),
  limits: LIMITED_INPUTS,
});

/**
 * Checks an avatar's `motion` entry: `{ steering?: { [input]: seconds }, limits?: { [input]: largest |value| } }`.
 *
 * @param {unknown} motion
 * @param {string[]} errors
 */
export function validateMotion(motion, errors) {
  if (!isObject(motion)) {
    errors.push('motion must be an object with steering and limits');
    return;
  }
  for (let [group, entries] of Object.entries(motion)) {
    let inputs = MOTION_INPUTS[group];
    if (!inputs) {
      errors.push(`motion: unknown group "${group}", known: ${Object.keys(MOTION_INPUTS).join(', ')}`);
      continue;
    }
    if (!isObject(entries)) {
      errors.push(`motion: ${group} must be an object by input`);
      continue;
    }
    let bounds = MOTION_TUNING[group];
    for (let [input, value] of Object.entries(entries)) {
      if (!inputs.includes(input)) errors.push(`motion: ${group} of "${input}" is not tunable, tunable: ${inputs.join(', ')}`);
      else if (!within(value, bounds)) errors.push(`motion: ${group} of ${input} must be a number in ${bounds.min}..${bounds.max}`);
    }
  }
}

/**
 * How an avatar moves: the engine's steering with the avatar's over it, and its limits (an input it does not limit
 * is not in `limits`).
 *
 * @param {{ motion?: { steering?: Record<string, number>, limits?: Record<string, number> } }} avatar
 * @returns {{ steering: Record<string, number>, limits: Record<string, number> }}
 */
export function resolveMotion(avatar) {
  return {
    steering: {
      ...STEERED,
      ...avatar?.motion?.steering,
    },
    limits: {
      ...avatar?.motion?.limits,
    },
  };
}

/**
 * Holds the limited inputs of some values within their limits, in place.
 *
 * @param {Record<string, number>} values
 * @param {Record<string, number>} limits
 * @returns {Record<string, number>} the same values
 */
export function limitInputs(values, limits) {
  for (let [input, limit] of Object.entries(limits)) {
    if (input in values) values[input] = Math.max(-limit, Math.min(limit, values[input]));
  }
  return values;
}
