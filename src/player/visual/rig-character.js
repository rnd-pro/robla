import { LUMEN_JELLYFISH } from './characters/lumen-jellyfish.js';
import { ORIGAMI_CRANE } from './characters/origami-crane.js';
import { ROBLA_ROBOT } from './characters/robla-robot.js';
import { SCOUT_ROBLA_ROBOT } from './characters/scout-robla-robot.js';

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
 * @property {Record<string, any>} [own] parts only the look's own `frame` drives (fans, lights)
 */

/**
 * @typedef {object} PresenterLookFrame What the look's own parts may follow in a frame.
 * @property {number} time
 * @property {number} dt in s
 * @property {number} speed the body's flight speed in px/s
 * @property {boolean} talking
 * @property {boolean} still reduced motion, or the body is not on stage: the look's parts hold still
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
 * @property {string} [bead] the inline style of a word bead, hidden (`opacity:0`) until the rig shows it; the rig
 *   sets its size, place and opacity
 * @property {(parts: PresenterCharacterParts, now: PresenterLookFrame) => void} [frame] drives the look's own moving
 *   parts once a frame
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
 * @typedef {{ left: number, right: number, top: number, bottom: number }} PresenterExtent
 */

/**
 * @typedef {object} PresenterCharacterGeometry Where the body is, in px at body scale 1 about its centre (y grows
 *   downward). Only the radius is required: a round body of that radius is assumed for the rest.
 * @property {number} radius the size the look draws at (its body box is twice the radius wide and high)
 * @property {number} [collision] the circle the body perches by: gaps to the claw, the player and the selection frame
 * @property {PresenterExtent} [extent] how far the drawing reaches from the centre at any roll, at most
 *   `MAX_PRESENTER_EXTENT_PX` a side: the edge clamps keep it on screen and the speech cloud keeps off it
 * @property {{ x: number, y: number }} [eye] where the eyes look from
 * @property {{ x: number, y: number }} [speech] where the speech cloud's puffs leave the body
 */

/**
 * @typedef {object} PresenterCharacterArms
 * @property {boolean} rigid the hose style: telescopic (true) or a sagging cable
 * @property {{ x: number, y: number }} home where a parked claw hangs, beside the body edge and below the centre
 * @property {{ paths: (closure: number) => string[], markup: string }} [claw] the end effector: the markup of its
 *   fingers (`[data-claw-finger]`, one per path) and hinge, drawn for the left arm with its tip at (0,0), and the
 *   finger paths for a closure from 0 (open) to 1 (closed); the two-finger claw when absent
 * @property {number} [hoseWidth] the hose's stroke width in px at body scale 1
 * @property {number[]} [hoseDash] the hose's stripes, [dash, gap] in px at body scale 1 (a gap of 0 draws it solid)
 * @property {string} [hoseStyle] CSS declarations for the arm: `--robla-ink` draws the hose and the claw, `--robla-paper`
 *   their outline
 */

/**
 * @typedef {object} PresenterCharacter
 * @property {string} id
 * @property {PresenterCharacterGeometry} geometry
 * @property {PresenterCharacterLook} look
 * @property {PresenterCharacterFaces} faces
 * @property {PresenterCharacterArms} arms
 * @property {PresenterMotionProfile} motion
 */

/** The most a character may draw past its centre, at body scale 1: 1.5 times the Robla Robot's 30 px radius. */
export const MAX_PRESENTER_EXTENT_PX = 45;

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
const EXTENT_SIDES = [
  'left',
  'right',
  'top',
  'bottom',
];
const isPoint = (point) => Number.isFinite(point?.x) && Number.isFinite(point?.y);

/**
 * @typedef {object} PresenterPlacement A character's geometry with every field filled in.
 * @property {number} radius
 * @property {number} collision
 * @property {PresenterExtent} extent
 * @property {{ x: number, y: number }} eye
 * @property {{ x: number, y: number }} speech
 */

/**
 * The geometry a rig places a character by, with what a character leaves out taken from a round body of its radius.
 *
 * @param {PresenterCharacter} character
 * @returns {PresenterPlacement}
 */
export function presenterCharacterPlacement({ geometry }) {
  let {
    radius,
    collision = radius,
    extent,
    eye,
    speech,
  } = geometry;
  let centre = () => ({
    x: 0,
    y: 0,
  });
  return {
    radius,
    collision,
    extent: extent ? { ...extent } : Object.fromEntries(EXTENT_SIDES.map((side) => [side, radius])),
    eye: eye ? { ...eye } : centre(),
    speech: speech ? { ...speech } : centre(),
  };
}

function geometryProblems(character, need) {
  let geometry = character?.geometry;
  if (!(geometry?.radius > 0)) return;
  if (geometry.collision !== undefined) need(geometry.collision > 0, 'geometry.collision: a positive number');
  let { extent } = presenterCharacterPlacement(character);
  need(EXTENT_SIDES.every((side) => extent[side] > 0 && extent[side] <= MAX_PRESENTER_EXTENT_PX),
    `geometry.extent: left, right, top and bottom, each positive and at most ${MAX_PRESENTER_EXTENT_PX}`);
  for (let key of ['eye', 'speech']) {
    if (geometry[key] !== undefined) need(isPoint(geometry[key]), `geometry.${key}: { x, y }`);
  }
}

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
  geometryProblems(character, need);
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
  let claw = valueAt(character, 'arms.claw');
  if (claw !== undefined) {
    need(typeof claw?.paths === 'function' && typeof claw?.markup === 'string'
      && (claw.markup.match(/data-claw-finger/g) ?? []).length === claw.paths(0).length,
    'arms.claw: { paths, markup } with one [data-claw-finger] per path');
  }
  let hoseWidth = valueAt(character, 'arms.hoseWidth');
  if (hoseWidth !== undefined) need(hoseWidth > 0, 'arms.hoseWidth: a positive number');
  let hoseDash = valueAt(character, 'arms.hoseDash');
  if (hoseDash !== undefined) {
    need(Array.isArray(hoseDash) && hoseDash.length === 2 && hoseDash[0] > 0 && hoseDash[1] >= 0,
      'arms.hoseDash: [dash, gap], a positive dash and a gap of 0 or more');
  }
  let hoseStyle = valueAt(character, 'arms.hoseStyle');
  if (hoseStyle !== undefined) need(typeof hoseStyle === 'string', 'arms.hoseStyle: CSS text');
  let {
    bead,
    frame,
  } = character?.look ?? {};
  if (bead !== undefined) need(typeof bead === 'string', 'look.bead: CSS text');
  if (frame !== undefined) need(typeof frame === 'function', 'look.frame: a function');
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
  [SCOUT_ROBLA_ROBOT.id]: SCOUT_ROBLA_ROBOT,
  [LUMEN_JELLYFISH.id]: LUMEN_JELLYFISH,
  [ORIGAMI_CRANE.id]: ORIGAMI_CRANE,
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
