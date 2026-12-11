// Procedural layer effects the renderer draws in place of a layer's atlas frame. Each kind declares its parameters:
// type, bounds, default, and whether the value is baked by production (`tuning: 'baked'`) or may be tuned on a
// finished avatar (`tuning: 'runtime'`). The registry is data: the format validates against it, the renderer reads
// defaults from it, and production tools list it for discovery. Pure: no DOM.

/** @typedef {'number' | 'rgb'} EffectParamType */

/**
 * @typedef {object} EffectParam
 * @property {EffectParamType} type
 * @property {number | number[]} default
 * @property {number} [min]
 * @property {number} [max]
 * @property {'baked' | 'runtime'} tuning
 * @property {string} description
 */

/**
 * @typedef {object} EffectKind
 * @property {string} kind
 * @property {string} description
 * @property {{ geometry: 'rect', anchor: string, parentBone: 'required' | 'optional', clip: 'ignored' }} slot
 * @property {'freeze' | 'hide'} reducedMotion what the effect does when the viewer asks for reduced motion
 * @property {Record<string, EffectParam>} params
 */

/** @type {Readonly<Record<string, EffectKind>>} */
export const AVATAR_EFFECTS = Object.freeze({
  steam: Object.freeze({
    kind: 'steam',
    description: 'Rising vapour above a hot object: a noise plume anchored at the bottom centre of the layer rect, kept upright in world space, with a trail that lags behind the moving emitter.',
    slot: Object.freeze({
      geometry: 'rect',
      anchor: 'bottom-center',
      parentBone: 'required',
      clip: 'ignored',
    }),
    reducedMotion: 'freeze',
    params: Object.freeze({
      color: Object.freeze({
        type: 'rgb',
        default: Object.freeze([0.68, 0.65, 0.63]),
        min: 0,
        max: 1,
        tuning: 'baked',
        description: 'Plume colour, RGB in 0..1.',
      }),
      speed: Object.freeze({
        type: 'number',
        default: 0.42,
        min: 0.05,
        max: 2,
        tuning: 'runtime',
        description: 'Rise speed.',
      }),
      curl: Object.freeze({
        type: 'number',
        default: 1.35,
        min: 0,
        max: 3,
        tuning: 'runtime',
        description: 'How much the plume twists (domain warp strength).',
      }),
      density: Object.freeze({
        type: 'number',
        default: 0.72,
        min: 0,
        max: 1.5,
        tuning: 'runtime',
        description: 'Plume opacity and thickness.',
      }),
      seed: Object.freeze({
        type: 'number',
        default: 0,
        tuning: 'baked',
        description: 'Time offset, so two plumes on one stage do not move in step.',
      }),
    }),
  }),
});

const EFFECT_KEYS = ['kind'];
const isNumber = (value) => typeof value === 'number' && Number.isFinite(value);
const inBounds = (value, param) => (param.min === undefined || value >= param.min) && (param.max === undefined || value <= param.max);

/** Why a value does not fit a parameter, or null when it fits. */
function paramError(value, param) {
  let range = param.min === undefined ? '' : ` in ${param.min}..${param.max}`;
  if (param.type === 'rgb') {
    let valid = Array.isArray(value) && value.length === 3 && value.every((channel) => isNumber(channel) && inBounds(channel, param));
    return valid ? null : `must be [r, g, b]${range}`;
  }
  return isNumber(value) && inBounds(value, param) ? null : `must be a number${range}`;
}

/**
 * Checks a layer's `effect` against the registry.
 *
 * @param {any} effect
 * @param {string} label
 * @returns {{ errors: string[], warnings: string[] }}
 */
export function validateEffect(effect, label = 'effect') {
  let errors = [];
  let warnings = [];
  if (!effect || typeof effect !== 'object' || Array.isArray(effect)) {
    errors.push(`${label}: must be an object with a kind`);
    return { errors, warnings };
  }
  let kind = AVATAR_EFFECTS[effect.kind];
  if (!Object.hasOwn(AVATAR_EFFECTS, effect.kind)) {
    errors.push(`${label}: unknown kind "${effect.kind}", known: ${Object.keys(AVATAR_EFFECTS).join(', ')}`);
    return { errors, warnings };
  }
  for (let [key, value] of Object.entries(effect)) {
    if (EFFECT_KEYS.includes(key)) continue;
    let param = kind.params[key];
    if (!param) {
      warnings.push(`${label}: unknown ${effect.kind} parameter "${key}" is ignored`);
      continue;
    }
    let error = paramError(value, param);
    if (error) errors.push(`${label}: ${key} ${error}`);
  }
  return { errors, warnings };
}

/**
 * The parameters an effect is drawn with: its own values over the kind's defaults.
 *
 * @param {{ kind: string }} effect
 * @returns {Record<string, any>}
 */
export function effectParams(effect) {
  let kind = AVATAR_EFFECTS[effect.kind];
  let params = {};
  for (let [key, param] of Object.entries(kind?.params ?? {})) {
    params[key] = effect[key] ?? param.default;
  }
  return params;
}

/**
 * The parameters of an effect kind that may be tuned on a finished avatar, with their bounds.
 *
 * @param {string} kind
 * @returns {Record<string, EffectParam>}
 */
export function runtimeEffectParams(kind) {
  let params = AVATAR_EFFECTS[kind]?.params ?? {};
  return Object.fromEntries(Object.entries(params).filter(([, param]) => param.tuning === 'runtime'));
}
