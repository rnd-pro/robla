import { ROBLA_ROBOT } from './characters/robla-robot.js';

// A presenter character is a look and a motion profile for the one presenter rig: every character flies, reaches with
// two arms, wears face plates, speaks with a mouth and a cloud, and does every gesture of the show. What differs is
// drawn and tuned here; how the rig moves, plans perches and drives its parts stays shared.

/**
 * @typedef {object} PresenterCharacterParts What a look draws, in the order the rig stacks and drives it.
 * @property {HTMLElement} body the root: the rig moves, turns and scales it about its centre
 * @property {HTMLElement} photo the face the lifted visor reveals: photo, waiting dial and play sign live on it
 * @property {HTMLElement} faceTicks the dial's hour marks, shown while the lesson waits
 * @property {HTMLElement} faceText the time waited
 * @property {HTMLElement} facePlay the play sign shown on pause
 * @property {HTMLElement} visor the clip the face plates slide in; it carries `data-rig-mask`
 * @property {HTMLElement} orbit the layer the word beads run round
 * @property {HTMLElement} mouth sized every frame from the spoken letter
 * @property {HTMLElement} tongue
 * @property {HTMLElement[]} ports where the left and the right arm leave the body
 */

/**
 * @typedef {object} PresenterCharacterLook
 * @property {(doc: Document, options: { avatarSrc: string, radius: number }) => PresenterCharacterParts} build
 * @property {(svg: string, lowered: boolean) => string} faceplate the markup of one face plate in the visor
 * @property {{ lowered: string, lifted: string, lowering: string, lifting: string }} visor plate transforms and
 *   transitions
 * @property {{ width: number, height: number, visor: { border: string, fill: string },
 *   bare: { border: string, fill: string } }} mouth the widest mouth as a share of the radius, and its colours behind
 *   the visor and on the bare face
 */

/**
 * @typedef {object} PresenterCharacterFaces The face plates the visor can show; a double click tries the next one.
 * @property {Record<string, { label: string, travel: number, svg: string }>} variants
 * @property {readonly string[]} order
 * @property {string} fallback the plate used when a host names none or an unknown one
 */

/**
 * @typedef {object} PresenterMotionProfile Springs in 1/s^2 and 1/s, time constants in s, distances in px at body
 *   scale 1.
 * @property {number} reach arm length the body perches at
 * @property {number} holdReach arm length while the claw holds a selection
 * @property {number} reachTauS
 * @property {{ limitDeg: number, spring: { stiffness: number, damping: number } }} roll
 * @property {number} maxSpeed
 * @property {number} aimTauS
 * @property {number} lookTauS how slowly the perch follows the claw
 * @property {number} waitPull how hard the body is reeled while the claw is still thrown
 * @property {number} plannedWaitPull the same with a planned perch
 * @property {number} landedSpeedPxS below this claw speed the claw has landed
 * @property {number} retractTauS
 * @property {{ stiffness: number, damping: number }} spring
 * @property {{ spring: { stiffness: number, damping: number }, maxSpeed: number }} drag
 * @property {{ grabDistPx: number, accel: number, timeS: number, releasePx: number, throwTauS: number,
 *   speedBoost: number }} push the free arm's push-off
 * @property {{ bob: { period: number, amplitude: number }[], drift: { period: number, amplitude: number },
 *   wobble: { period: number, amplitude: number } }} hover periods in ms, amplitudes in px (wobble in deg)
 * @property {{ tauS: number, blinkMs: number, blinkGapMs: number[] }} eyes
 * @property {number} mouthTauS
 */

/**
 * @typedef {object} PresenterCharacter
 * @property {string} id
 * @property {{ radius: number }} geometry the body's radius in px at body scale 1: drawing, perching, edge clamps,
 *   the cloud and dragging use it
 * @property {PresenterCharacterLook} look
 * @property {PresenterCharacterFaces} faces
 * @property {{ rigid: boolean, home: { x: number, y: number } }} arms the hose style and where a parked claw hangs
 *   (beside the body edge and below the centre)
 * @property {PresenterMotionProfile} motion
 */

const MOTION_NUMBERS = [
  'reach',
  'holdReach',
  'reachTauS',
  'roll.limitDeg',
  'roll.spring.stiffness',
  'roll.spring.damping',
  'maxSpeed',
  'aimTauS',
  'lookTauS',
  'waitPull',
  'plannedWaitPull',
  'landedSpeedPxS',
  'retractTauS',
  'spring.stiffness',
  'spring.damping',
  'drag.spring.stiffness',
  'drag.spring.damping',
  'drag.maxSpeed',
  'push.grabDistPx',
  'push.accel',
  'push.timeS',
  'push.releasePx',
  'push.throwTauS',
  'push.speedBoost',
  'hover.drift.period',
  'hover.drift.amplitude',
  'hover.wobble.period',
  'hover.wobble.amplitude',
  'eyes.tauS',
  'eyes.blinkMs',
  'mouthTauS',
];

const valueAt = (source, path) => path.split('.').reduce((value, key) => value?.[key], source);

/**
 * The reasons a character definition cannot drive the rig; empty when it can.
 *
 * @param {any} character
 * @returns {string[]}
 */
export function presenterCharacterProblems(character) {
  let problems = [];
  let need = (ok, problem) => { if (!ok) problems.push(problem); };
  need(typeof character?.id === 'string' && character.id.length > 0, 'id: a non-empty string');
  need(valueAt(character, 'geometry.radius') > 0, 'geometry.radius: a positive number');
  need(typeof character?.look?.build === 'function', 'look.build: a function that draws the parts');
  need(typeof character?.look?.faceplate === 'function', 'look.faceplate: a function that draws a face plate');
  for (let key of ['lowered', 'lifted', 'lowering', 'lifting']) {
    need(typeof valueAt(character, `look.visor.${key}`) === 'string', `look.visor.${key}: a CSS value`);
  }
  for (let key of ['width', 'height']) need(valueAt(character, `look.mouth.${key}`) > 0, `look.mouth.${key}: a positive share`);
  for (let key of ['visor.border', 'visor.fill', 'bare.border', 'bare.fill']) {
    need(typeof valueAt(character, `look.mouth.${key}`) === 'string', `look.mouth.${key}: a CSS colour`);
  }
  let faces = character?.faces;
  let names = Object.keys(faces?.variants ?? {});
  need(names.length > 0, 'faces.variants: at least one face plate');
  need(Array.isArray(faces?.order) && faces.order.length === names.length && faces.order.every((name) => names.includes(name)),
    'faces.order: every face plate once');
  need(names.includes(faces?.fallback), 'faces.fallback: one of the face plates');
  for (let name of names) {
    let face = faces.variants[name];
    need(typeof face?.svg === 'string' && /data-eye="l"/.test(face.svg) && /data-eye="r"/.test(face.svg),
      `faces.variants.${name}.svg: SVG with a left and a right [data-eye]`);
    need(Number.isFinite(face?.travel), `faces.variants.${name}.travel: a number`);
  }
  need(typeof valueAt(character, 'arms.rigid') === 'boolean', 'arms.rigid: a boolean');
  for (let key of ['x', 'y']) need(Number.isFinite(valueAt(character, `arms.home.${key}`)), `arms.home.${key}: a number`);
  for (let path of MOTION_NUMBERS) need(Number.isFinite(valueAt(character?.motion, path)), `motion.${path}: a number`);
  let bob = valueAt(character, 'motion.hover.bob');
  need(Array.isArray(bob) && bob.every((wave) => Number.isFinite(wave?.period) && Number.isFinite(wave?.amplitude)),
    'motion.hover.bob: a list of { period, amplitude }');
  let gap = valueAt(character, 'motion.eyes.blinkGapMs');
  need(Array.isArray(gap) && gap.length === 2 && gap.every(Number.isFinite), 'motion.eyes.blinkGapMs: [shortest, longest]');
  return problems;
}

/** The characters the presenter can be, by id; the Robla Robot is the default. */
export const PRESENTER_CHARACTERS = Object.freeze({
  [ROBLA_ROBOT.id]: ROBLA_ROBOT,
});
export const DEFAULT_PRESENTER_CHARACTER = ROBLA_ROBOT.id;

/**
 * The character a rig draws. A known id or nothing gives that character or the default (an unknown id falls back to
 * the default, as an unknown face plate does); a definition object is checked and refused when it is incomplete.
 *
 * @param {string | PresenterCharacter | null | undefined} character
 * @returns {PresenterCharacter}
 */
export function resolvePresenterCharacter(character) {
  if (character === null || character === undefined || typeof character === 'string') {
    let id = Object.hasOwn(PRESENTER_CHARACTERS, character ?? '') ? character : DEFAULT_PRESENTER_CHARACTER;
    return PRESENTER_CHARACTERS[id];
  }
  let problems = presenterCharacterProblems(character);
  if (problems.length) throw new TypeError(`Presenter character "${character?.id ?? '?'}" is incomplete: ${problems.join('; ')}`);
  return character;
}
