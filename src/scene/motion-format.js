// The travel of a layer: an offset that moves its plate between two authored stage offsets, by a static `at` or by a
// parameter bound to `at`. Shapes and the offset rule, read by validate.js, parameter-format.js and timeline.js; pure.

/** Actor motion is limited to translation. */
export const ACTOR_KEY = {
  atMs: ['number', true],
  dx: ['number', false],
  dy: ['number', false],
};

/** Plates can also stretch, rotate about the swing pivot and fade. */
export const LAYER_KEY = {
  ...ACTOR_KEY,
  scaleY: ['positive', false],
  rotation: ['number', false],
  opacity: ['share', false],
};

/** Shape of `layers[].travel` in validate.js's `[check, required]` form. */
export const TRAVEL_SHAPE = {
  from: ['pair', true],
  to: ['pair', true],
  at: ['share', false],
  bind: ['bind', false],
};

/** Shape of the `travel` override in `compositions.<name>.place.<layer>`: only the two offsets may be replaced. */
export const PLACE_TRAVEL_SHAPE = {
  from: ['pair', false],
  to: ['pair', false],
};

/**
 * The stage offset `[dx, dy]` of a layer's travel at its `at` (clamped to 0..1): `from + (to − from) × at`.
 *
 * @param {{ from: number[], to: number[], at?: number }} travel the layer's travel
 * @param {{ from?: number[], to?: number[] }} [override] the composition's replacement of `from` or `to`
 * @returns {number[]}
 */
export function travelOffset(travel, override = {}) {
  let from = override.from ?? travel.from;
  let to = override.to ?? travel.to;
  let at = Math.min(1, Math.max(0, travel.at ?? 0));
  return [from[0] + (to[0] - from[0]) * at, from[1] + (to[1] - from[1]) * at];
}

const finite = (value) => typeof value === 'number' && Number.isFinite(value);

/** Field checks of the swing (each returns an error text or ''). */
export const MOTION_FIELDS = {
  swingAngle: (value) => (finite(value) && value >= 0 && value <= 0.35 ? '' : 'must be 0..0.35 radians'),
  pivotShare: (value) => (Array.isArray(value) && value.length === 2
    && value.every((part) => finite(part) && part >= -4 && part <= 5) ? '' : 'must be [u, v], each -4..5'),
};

/**
 * Shape of `layers[].swing`: a bounded angle around a pivot given in shares of the plate (default top middle). Values
 * outside 0..1 put the pivot off the plate, e.g. above it for scenery hung on a rope.
 */
export const SWING_SHAPE = {
  angle: ['swingAngle', true],
  pivot: ['pivotShare', false],
};

/**
 * A layer's swing rotation in radians at a sway value (see effects.js swayOf). Clockwise on screen, as CSS rotate with
 * y down, so content below the pivot moves the way windSway moves dx: the sway is negated.
 *
 * @param {number} sway
 */
export function swingRotation(sway) {
  return -sway;
}
