// The effects part of a `robla-scene-v1` document: particles, wind, lightning and grade in `atmosphere`, and the
// practical lights on plates, wind sway of layers and fog, and parameters (parameter-format.js). Shapes, field rules and the
// scene-wide total, read by validate.js; pure, like sound-format.js.

import { PARAMETER_SHAPES, parameterErrors } from './parameter-format.js';

/** The most particles a scene may draw, over all its emitters. */
export const MAX_PARTICLES = 1500;

const finite = (value) => typeof value === 'number' && Number.isFinite(value);
const inRange = (value, min, max) => finite(value) && value >= min && value <= max;

/**
 * A `[min, max]` pair with 0 < min <= max <= limit.
 *
 * @param {number} limit
 * @param {string} reason
 */
function spanOf(limit, reason) {
  return (value) => (Array.isArray(value) && value.length === 2 && value.every(finite)
    && value[0] > 0 && value[0] <= value[1] && value[1] <= limit ? '' : reason);
}

/** Field checks of the effects part (each returns an error text or ''). */
export const EFFECT_FIELDS = {
  platePoint: (value) => (Array.isArray(value) && value.length === 2 && inRange(value[0], 0, 1) && inRange(value[1], 0, 1)
    ? ''
    : 'must be [u, v], each 0..1'),
  plateLength: (value) => (finite(value) && value > 0 && value <= 1 ? '' : 'must be above 0 and at most 1'),
  particleKind: (value) => (value === 'streaks' ? '' : 'must be streaks'),
  particleCount: (value) => (Number.isInteger(value) && value >= 1 && value <= 600 ? '' : 'must be 1..600'),
  lengthSpan: spanOf(200, 'must be [min, max] in 0..200'),
  thicknessSpan: spanOf(20, 'must be [min, max] in 0..20'),
  speedSpan: spanOf(3, 'must be [min, max] in 0..3'),
  angle: (value) => (inRange(value, -0.6, 0.6) ? '' : 'must be -0.6..0.6'),
  intensity: (value) => (inRange(value, 0, 1) ? '' : 'must be 0..1'),
  seed: (value) => (Number.isInteger(value) && value >= 0 && value <= 2 ** 31 ? '' : 'must be an integer in 0..2^31'),
  degrees: (value) => (inRange(value, 0, 360) ? '' : 'must be 0..360'),
  windSway: (value) => (inRange(value, 0, 60) ? '' : 'must be 0..60'),
  fogSway: (value) => (inRange(value, 0, 0.2) ? '' : 'must be 0..0.2'),
  intervalSpan: (value) => (Array.isArray(value) && value.length === 2 && value.every(finite)
    && value[0] >= 4000 && value[0] <= value[1] && value[1] <= 30000 ? '' : 'must be [min, max] in 4000..30000 ms, min first'),
  flashMs: (value) => (inRange(value, 100, 400) ? '' : 'must be 100..400'),
};

/** Object shapes of the effects part, in validate.js's `[check, required]` form. */
export const EFFECT_SHAPES = {
  flame: {
    wick: ['platePoint', true],
    height: ['plateLength', true],
    seed: ['number', false],
  },
  crystal: {
    center: ['platePoint', true],
    radius: ['plateLength', true],
    intensity: ['share', true],
    peakMs: ['atLeastZero', true],
    phase: ['degrees', false],
  },
  particle: {
    id: ['id', true],
    kind: ['particleKind', true],
    depth: ['positive', true],
    count: ['particleCount', true],
    length: ['lengthSpan', true],
    thickness: ['thicknessSpan', true],
    speed: ['speedSpan', true],
    colour: ['colour', true],
    opacity: ['share', false],
    angle: ['angle', false],
    intensity: ['intensity', false],
    seed: ['seed', false],
    bind: ['bind', false],
  },
  wind: {
    strength: ['share', false],
    direction: ['degrees', false],
    bind: ['bind', false],
  },
  lightning: {
    intervalMs: ['intervalSpan', true],
    intensity: ['intensity', false],
    durationMs: ['flashMs', false],
    seed: ['seed', false],
    bind: ['bind', false],
  },
  grade: {
    tint: ['colour', true],
    strength: ['share', false],
    bind: ['bind', false],
  },
  ...PARAMETER_SHAPES,
};

/**
 * The cross-check of the effects part for a scene whose shape is valid: the particle total over every emitter.
 *
 * @param {any} doc
 * @returns {string[]}
 */
export function effectErrors(doc) {
  let total = (doc.atmosphere?.particles ?? []).reduce((sum, particle) => sum + particle.count, 0);
  let errors = total > MAX_PARTICLES ? [`atmosphere.particles: total over ${MAX_PARTICLES}`] : [];
  return [...errors, ...parameterErrors(doc)];
}
