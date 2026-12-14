// Overrides of a finished avatar (`robla-avatar-overrides` v1): physics chain constants, inner parallax gain, runtime
// effect parameters, mood values and motion (steering and limits), each within declared bounds, pinned to the avatar they were tuned on by its id
// and the SHA-256 of its avatar.json. Applying them gives a new avatar object; the packed avatar never changes.
// Pure apart from `avatarSha256`, which uses WebCrypto (browsers and Node alike): no DOM, no Node modules.

import { AVATAR_EFFECTS, runtimeEffectParams } from './effects.js';
import { validateAvatar } from './format.js';
import { boundsError, MOOD_FIELDS, moodValueError, resolveMoods } from './moods.js';
import { LIMITED_INPUTS, MOTION_TUNING, resolveMotion, STEERED } from './motion.js';
import { CHAIN_TUNING } from './physics.js';

export const OVERRIDES_SCHEMA = 'robla-avatar-overrides';
export const OVERRIDES_VERSION = 1;

/** Inner parallax is tuned by one gain on all offsets of an entry: 1 keeps the packed motion, 0 removes it. */
export const PARALLAX_TUNING = Object.freeze({
  gain: Object.freeze({
    default: 1,
    min: 0,
    max: 2,
  }),
});

const SECTIONS = ['physics', 'parallax', 'effects', 'moods', 'motion'];
const HEADER_KEYS = ['schema', 'version', 'avatarId', 'avatarSha256', 'note'];
const isObject = (value) => Boolean(value) && typeof value === 'object' && !Array.isArray(value);

/**
 * @typedef {object} AvatarOverrides
 * @property {'robla-avatar-overrides'} schema
 * @property {1} version
 * @property {string} avatarId the `id` of the avatar they were tuned on
 * @property {string} avatarSha256 SHA-256 (hex) of that avatar.json
 * @property {string} [note]
 * @property {Record<string, Partial<Record<keyof typeof CHAIN_TUNING, number>>>} [physics] by physics entry id
 * @property {Record<string, { gain?: number }>} [parallax] by parallax entry id
 * @property {Record<string, Record<string, number>>} [effects] runtime parameters by effect layer id
 * @property {Record<string, Partial<import('./moods.js').AvatarMood>>} [moods] by state
 * @property {{ steering?: Record<string, number>, limits?: Record<string, number> }} [motion] by input
 */

/**
 * SHA-256 (hex) of an avatar.json as fetched or read, the hash overrides are pinned to. Null where WebCrypto is
 * missing (a page served over plain HTTP from another host).
 *
 * @param {ArrayBuffer | Uint8Array | string} bytes
 * @returns {Promise<string | null>}
 */
export async function avatarSha256(bytes) {
  let subtle = globalThis.crypto?.subtle;
  if (!subtle) return null;
  let data = typeof bytes === 'string' ? new TextEncoder().encode(bytes) : bytes;
  let digest = await subtle.digest('SHA-256', data);
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

/**
 * Checks bounded number entries of one section against a table of bounds.
 *
 * @param {unknown} entries
 * @param {Map<string, Record<string, { min: number, max: number }>>} targets what each id may tune
 * @param {string} section
 * @param {string[]} errors
 */
function checkSection(entries, targets, section, errors) {
  if (!isObject(entries)) {
    errors.push(`${section} must be an object by id`);
    return;
  }
  for (let [id, values] of Object.entries(entries)) {
    let tunable = targets.get(id);
    if (!tunable) {
      errors.push(`${section} "${id}": the avatar has no such entry`);
      continue;
    }
    if (!isObject(values)) {
      errors.push(`${section} "${id}": must be an object of values`);
      continue;
    }
    for (let [key, value] of Object.entries(values)) {
      let bounds = tunable[key];
      let error = bounds ? boundsError(value, bounds) : `is not tunable here, tunable: ${Object.keys(tunable).join(', ') || 'none'}`;
      if (error) errors.push(`${section} "${id}": ${key} ${error}`);
    }
  }
}

/** The effect layers of an avatar with the parameters each may tune. */
function effectTargets(avatar) {
  return new Map(avatar.layers.filter((layer) => layer.effect && AVATAR_EFFECTS[layer.effect.kind])
    .map((layer) => [layer.id, runtimeEffectParams(layer.effect.kind)]));
}

/**
 * The motion an avatar may tune, by group: the steering of every steered input its rig declares, and the limit of
 * every limited one.
 *
 * @param {any} avatar
 * @returns {Map<string, Record<string, { min: number, max: number }>>}
 */
function motionTargets(avatar) {
  let declared = new Set(avatar.parameters.map((parameter) => parameter.id));
  let tunable = (inputs, bounds) => Object.fromEntries(inputs.filter((input) => declared.has(input)).map((input) => [input, bounds]));
  return new Map([
    ['steering', tunable(Object.keys(STEERED), MOTION_TUNING.steering)],
    ['limits', tunable(LIMITED_INPUTS, MOTION_TUNING.limits)],
  ]);
}

/**
 * Checks overrides against an avatar and its hash: the header, ids the avatar has, tunable keys, values within
 * bounds. Every reason is reported, so a person sees all of them at once.
 *
 * @param {any} avatar the packed avatar the overrides are for
 * @param {any} overrides
 * @param {{ sha256: string | null }} pin SHA-256 of the avatar.json the avatar was read from
 * @returns {{ valid: boolean, errors: string[] }}
 */
export function validateOverrides(avatar, overrides, { sha256 }) {
  let errors = [];
  let result = () => ({
    valid: errors.length === 0,
    errors,
  });
  if (!isObject(overrides)) {
    errors.push('overrides must be an object');
    return result();
  }
  if (overrides.schema !== OVERRIDES_SCHEMA || overrides.version !== OVERRIDES_VERSION) {
    errors.push(`overrides need schema "${OVERRIDES_SCHEMA}" and version ${OVERRIDES_VERSION}`);
  }
  for (let key of Object.keys(overrides)) {
    if (!HEADER_KEYS.includes(key) && !SECTIONS.includes(key)) errors.push(`overrides: unknown key "${key}"`);
  }
  if (overrides.avatarId !== avatar.id) errors.push(`overrides are for avatar "${overrides.avatarId}", this avatar is "${avatar.id}"`);
  if (!sha256) errors.push('the avatar hash is unknown, so the overrides cannot be checked against it');
  else if (overrides.avatarSha256 !== sha256) {
    errors.push(`avatar hash mismatch: the overrides were tuned on ${String(overrides.avatarSha256).slice(0, 12)}, this avatar.json is ${sha256.slice(0, 12)}; tune it again`);
  }
  if (overrides.physics !== undefined) {
    checkSection(overrides.physics, new Map((avatar.physics ?? []).map((entry) => [entry.id, CHAIN_TUNING])), 'physics', errors);
  }
  if (overrides.parallax !== undefined) {
    checkSection(overrides.parallax, new Map((avatar.parallax ?? []).map((entry) => [entry.id, PARALLAX_TUNING])), 'parallax', errors);
  }
  if (overrides.effects !== undefined) checkSection(overrides.effects, effectTargets(avatar), 'effects', errors);
  if (overrides.motion !== undefined) checkSection(overrides.motion, motionTargets(avatar), 'motion', errors);
  if (overrides.moods !== undefined) {
    if (!isObject(overrides.moods)) errors.push('moods must be an object by state');
    else {
      let states = resolveMoods(avatar);
      for (let [state, mood] of Object.entries(overrides.moods)) {
        if (!states[state]) {
          errors.push(`moods "${state}": the avatar has no such state`);
          continue;
        }
        for (let [key, value] of Object.entries(isObject(mood) ? mood : {})) {
          let error = moodValueError(key, value);
          if (error) errors.push(`moods "${state}": ${key} ${error}`);
        }
      }
    }
  }
  return result();
}

/**
 * The avatar with overrides applied, or the reasons they were refused. Refused overrides change nothing; `null`
 * overrides give back the packed avatar.
 *
 * @param {any} avatar
 * @param {AvatarOverrides | null} overrides
 * @param {{ sha256: string | null }} pin
 * @returns {{ valid: boolean, errors: string[], avatar: any }} `avatar` is null when refused
 */
export function applyOverrides(avatar, overrides, pin) {
  if (overrides == null) {
    return {
      valid: true,
      errors: [],
      avatar,
    };
  }
  let checked = validateOverrides(avatar, overrides, pin);
  if (!checked.valid) {
    return {
      ...checked,
      avatar: null,
    };
  }
  let physics = overrides.physics ?? {};
  let parallax = overrides.parallax ?? {};
  let effects = overrides.effects ?? {};
  let merged = {
    ...avatar,
    physics: avatar.physics?.map((entry) => (physics[entry.id] ? {
      ...entry,
      chain: {
        ...entry.chain,
        ...physics[entry.id],
      },
    } : entry)),
    parallax: avatar.parallax?.map((entry) => {
      let gain = parallax[entry.id]?.gain ?? PARALLAX_TUNING.gain.default;
      return gain === 1 ? entry : {
        ...entry,
        keyforms: entry.keyforms.map((offset) => offset.map((value) => value * gain)),
      };
    }),
    layers: avatar.layers.map((layer) => (effects[layer.id] ? {
      ...layer,
      effect: {
        ...layer.effect,
        ...effects[layer.id],
      },
    } : layer)),
  };
  if (avatar.physics === undefined) delete merged.physics;
  if (avatar.parallax === undefined) delete merged.parallax;
  if (overrides.motion) {
    merged.motion = Object.fromEntries(['steering', 'limits'].map((group) => [group, {
      ...avatar.motion?.[group],
      ...overrides.motion[group],
    }]).filter(([, values]) => Object.keys(values).length));
  }
  if (overrides.moods) {
    let moods = { ...avatar.moods };
    for (let [state, mood] of Object.entries(overrides.moods)) {
      moods[state] = {
        ...moods[state],
        ...mood,
      };
    }
    merged.moods = moods;
  }
  let format = validateAvatar(merged);
  if (!format.valid) {
    return {
      valid: false,
      errors: format.errors,
      avatar: null,
    };
  }
  return {
    valid: true,
    errors: [],
    avatar: merged,
  };
}

/**
 * A slider step of about a thousandth of a range, rounded to 1, 2 or 5 times a power of ten.
 *
 * @param {number} min
 * @param {number} max
 */
function stepOf(min, max) {
  let raw = (max - min) / 1000;
  let power = 10 ** Math.floor(Math.log10(raw));
  let nice = [1, 2, 5, 10].find((factor) => factor * power >= raw) ?? 10;
  return nice * power;
}

/**
 * @param {any} layer
 */
function frameArea(layer) {
  let [, , width, height] = layer.frames?.default ?? Object.values(layer.frames ?? {})[0] ?? layer.rect ?? [0, 0, 0, 0];
  return width * height;
}

/**
 * The largest of some layers, by the area of their default frame.
 *
 * @param {any[]} layers
 * @returns {string | null}
 */
function largestLayer(layers) {
  let drawn = layers.filter((layer) => !layer.effect);
  return (drawn.length ? drawn : layers).reduce((best, layer) => (best && frameArea(best) >= frameArea(layer) ? best : layer), null)?.id ?? null;
}

/**
 * The layer that shows what a physics chain moves: of the layers under the nodes its outputs drive, those hung
 * directly on (or bound to) such a node first, the largest of them.
 *
 * @param {any} avatar
 * @param {any} entry a physics entry
 */
function chainLayer(avatar, entry) {
  let driven = new Set((entry.outputs ?? []).map((output) => output.parameter));
  let moved = new Set(avatar.nodes.filter((node) => (node.axes ?? []).some((axis) => driven.has(axis))).map((node) => node.id));
  let direct = avatar.layers.filter((layer) => moved.has(layer.parent) || (layer.bind ?? []).some(([node]) => moved.has(node)));
  if (direct.length) return largestLayer(direct);
  let parentOf = new Map(avatar.nodes.map((node) => [node.id, node.parent]));
  let under = (id) => {
    for (let at = id; at; at = parentOf.get(at)) if (moved.has(at)) return true;
    return false;
  };
  return largestLayer(avatar.layers.filter((layer) => under(layer.parent)));
}

/**
 * @typedef {object} TunableField
 * @property {string} path `<section>/<group>/<key>`, with `/<hand>` for a mood's arms
 * @property {string} key
 * @property {number} min
 * @property {number} max
 * @property {number} step
 * @property {number} base the packed value
 * @property {number} value the value with the overrides
 */

/**
 * What an avatar lets a person tune, by section and group, with bounds and the values before and after the
 * overrides: the model of an inspector. `layer` names the layer that shows a group (the largest one a physics chain
 * moves or a parallax entry shifts, an effect's own layer; none for a mood), for a picture of it beside the group.
 *
 * @param {any} avatar the packed avatar
 * @param {AvatarOverrides | null} [overrides] checked overrides, or none
 * @returns {Record<'physics' | 'parallax' | 'effects' | 'moods' | 'motion', Array<{ group: string, layer: string | null, fields: TunableField[] }>>}
 */
export function describeOverrides(avatar, overrides = null) {
  let field = (section, group, key, bounds, base, tuned, hand) => ({
    path: [section, group, key, hand].filter((part) => part !== undefined).join('/'),
    key: hand === undefined ? key : `${key}.${hand === 0 ? 'l' : 'r'}`,
    min: bounds.min,
    max: bounds.max,
    step: stepOf(bounds.min, bounds.max),
    base,
    value: tuned ?? base,
  });
  let moods = resolveMoods(avatar);
  let motion = resolveMotion(avatar);
  return {
    physics: (avatar.physics ?? []).map((entry) => ({
      group: entry.id,
      layer: chainLayer(avatar, entry),
      fields: Object.entries(CHAIN_TUNING).map(([key, bounds]) => field('physics', entry.id, key, bounds,
        entry.chain[key] ?? bounds.default, overrides?.physics?.[entry.id]?.[key])),
    })),
    parallax: (avatar.parallax ?? []).map((entry) => ({
      group: entry.id,
      layer: largestLayer(avatar.layers.filter((layer) => layer.parallax?.id === entry.id)),
      fields: [field('parallax', entry.id, 'gain', PARALLAX_TUNING.gain, PARALLAX_TUNING.gain.default, overrides?.parallax?.[entry.id]?.gain)],
    })),
    effects: [...effectTargets(avatar)].map(([layerId, params]) => {
      let effect = avatar.layers.find((layer) => layer.id === layerId).effect;
      return {
        group: layerId,
        layer: layerId,
        fields: Object.entries(params).map(([key, param]) => field('effects', layerId, key, /** @type {any} */ (param),
          effect[key] ?? param.default, overrides?.effects?.[layerId]?.[key])),
      };
    }),
    moods: Object.entries(moods).map(([state, mood]) => ({
      group: state,
      layer: null,
      fields: Object.keys(MOOD_FIELDS).flatMap((key) => (key === 'arms'
        ? [0, 1].map((hand) => field('moods', state, key, MOOD_FIELDS.arms, mood.arms[hand], overrides?.moods?.[state]?.arms?.[hand], hand))
        : [field('moods', state, key, MOOD_FIELDS[key], mood[key], overrides?.moods?.[state]?.[key])])),
    })),
    // An input without a limit of its own may reach its whole range: its limit is the bound's maximum.
    motion: [...motionTargets(avatar)].map(([group, inputs]) => ({
      group,
      layer: null,
      fields: Object.entries(inputs).map(([input, bounds]) => field('motion', group, input, bounds,
        group === 'steering' ? motion.steering[input] : motion.limits[input] ?? bounds.max, overrides?.motion?.[group]?.[input])),
    })).filter((entry) => entry.fields.length),
  };
}

/**
 * Overrides with one field set (a path from `describeOverrides`). A value equal to the packed one is left out, so
 * the file holds only what a person changed.
 *
 * @param {any} avatar the packed avatar
 * @param {AvatarOverrides} overrides
 * @param {string} path
 * @param {number} value
 * @returns {AvatarOverrides}
 */
export function setOverride(avatar, overrides, path, value) {
  let [section, group, key, hand] = path.split('/');
  let next = structuredClone(overrides);
  let entries = next[section] ?? {};
  let values = entries[group] ?? {};
  if (hand === undefined) values[key] = value;
  else {
    let arms = values.arms ?? [...resolveMoods(avatar)[group].arms];
    arms[Number(hand)] = value;
    values.arms = arms;
  }
  let fields = describeOverrides(avatar)[section].find((entry) => entry.group === group)?.fields ?? [];
  let base = (fieldKey) => fields.find((entry) => entry.path === `${section}/${group}/${fieldKey}`)?.base;
  for (let fieldKey of Object.keys(values)) {
    let same = fieldKey === 'arms'
      ? values.arms.every((handValue, index) => handValue === base(`arms/${index}`))
      : values[fieldKey] === base(fieldKey);
    if (same) delete values[fieldKey];
  }
  if (Object.keys(values).length) entries[group] = values;
  else delete entries[group];
  if (Object.keys(entries).length) next[section] = entries;
  else delete next[section];
  return next;
}

/**
 * Empty overrides pinned to an avatar.
 *
 * @param {any} avatar
 * @param {string} sha256
 * @returns {AvatarOverrides}
 */
export function createOverrides(avatar, sha256) {
  return {
    schema: OVERRIDES_SCHEMA,
    version: OVERRIDES_VERSION,
    avatarId: avatar.id,
    avatarSha256: sha256,
  };
}
