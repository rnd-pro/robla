// Validation of a `robla-scene-v1` document: its vocabulary, the shape of every part (unknown keys are refused with
// their path) and the rules between the parts. The module is pure so every scene module can read its constants.
import { SOUND_FIELDS, SOUND_SHAPES, soundErrors } from './sound-format.js';
import { EFFECT_FIELDS, EFFECT_SHAPES, effectErrors } from './effects-format.js';
import { cueErrors } from './cue-format.js';
import { ACTOR_KEY, LAYER_KEY, MOTION_FIELDS, SWING_SHAPE, TRAVEL_SHAPE } from './motion-format.js';
import { PLACE, travelOverrideErrors } from './place-format.js';
import { CAMERA_SHAPE, cameraPresetErrors } from './camera-presets.js';
import { FRAME_EDGE_SHAPE, frameEdgeErrors } from './frame-edges.js';

export const SCENE_SCHEMA = 'robla-scene-v1';
/** The versions `migrateScene` reads: v0 is v1 without `sound`. */
export const SCENE_SCHEMAS = Object.freeze([
  'robla-scene-v0',
  SCENE_SCHEMA,
]);
/** Cue kinds of v0: `mood` (setState), `gesture` (playGesture, or `wave`), `look` (lookAt), `line` (a ShowMD turn). */
export const SCENE_CUE_KINDS = Object.freeze([
  'mood',
  'gesture',
  'look',
  'line',
]);
/** Every scene has both: the portrait one is chosen when the stage is at most `maxAspect` wide per unit of height. */
export const SCENE_COMPOSITIONS = Object.freeze([
  'desktop',
  'portrait',
]);
export const SCENE_ASSET_ORIGINS = Object.freeze([
  'generated',
  'derived',
  'placeholder',
]);
export const SCENE_GAZES = Object.freeze([
  'pointer',
  'camera',
  'none',
]);
/** How much nearer than every item the camera may come (depth units), so the projection never flips. */
export const MIN_DEPTH_GAP = 0.1;
/** What reduced motion keeps of each moving part, and the default of each. */
export const REDUCED_MOTION = Object.freeze({
  camera: Object.freeze([
    'rest',
    'live',
  ]),
  layers: Object.freeze([
    'rest',
    'live',
  ]),
  fog: Object.freeze([
    'still',
    'live',
  ]),
  dust: Object.freeze([
    'off',
    'still',
    'live',
  ]),
  particles: Object.freeze([
    'off',
    'still',
    'live',
  ]),
  pointer: Object.freeze([
    'off',
    'live',
  ]),
  tilt: Object.freeze([
    'off',
    'live',
  ]),
});

const ID_RE = /^[a-z0-9-]+$/u;
const SHA256_RE = /^[0-9a-f]{64}$/u;
const SCHEME_RE = /^[a-z][a-z0-9+.-]*:/iu;

const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
const finite = (value) => typeof value === 'number' && Number.isFinite(value);

/** Field checks: each returns an error text for a bad value, or ''. */
const FIELD = {
  id: (value) => (typeof value === 'string' && ID_RE.test(value) ? '' : 'must match [a-z0-9-]+'),
  text: (value) => (typeof value === 'string' ? '' : 'must be a string'),
  flag: (value) => (typeof value === 'boolean' ? '' : 'must be true or false'),
  number: (value) => (finite(value) ? '' : 'must be a finite number'),
  positive: (value) => (finite(value) && value > 0 ? '' : 'must be a number above 0'),
  size: (value) => (Number.isInteger(value) && value > 0 ? '' : 'must be a whole number above 0'),
  share: (value) => (finite(value) && value >= 0 && value <= 1 ? '' : 'must be a number in 0..1'),
  atLeastZero: (value) => (finite(value) && value >= 0 ? '' : 'must be a number of at least 0'),
  sha256: (value) => (typeof value === 'string' && SHA256_RE.test(value) ? '' : 'must be a lowercase SHA-256 hex digest'),
  path: (value) => pathError(value),
  colour: (value) => (Array.isArray(value) && value.length === 3 && value.every((part) => FIELD.share(part) === '')
    ? ''
    : 'must be three numbers in 0..1'),
  pair: (value) => (Array.isArray(value) && value.length === 2 && value.every(finite) ? '' : 'must be two numbers'),
  band: (value) => (Array.isArray(value) && value.length === 3 && value.every((part) => FIELD.share(part) === '')
    ? ''
    : 'must be [centre, width, density] in 0..1'),
  strings: (value) => (Array.isArray(value) && value.every((part) => typeof part === 'string') ? '' : 'must be a list of strings'),
  origin: (value) => (SCENE_ASSET_ORIGINS.includes(value) ? '' : `must be one of ${SCENE_ASSET_ORIGINS.join(', ')}`),
  gaze: (value) => (SCENE_GAZES.includes(value) ? '' : `must be one of ${SCENE_GAZES.join(', ')}`),
  kind: (value) => (SCENE_CUE_KINDS.includes(value) ? '' : `must be one of ${SCENE_CUE_KINDS.join(', ')}`),
  overrides: (value) => (value === null ? '' : pathError(value)),
  cueValue: () => '',
  ...SOUND_FIELDS,
  ...EFFECT_FIELDS,
  ...MOTION_FIELDS,
};

/**
 * Why a file reference is refused: a scene folder moves as a whole, so every path stays inside it.
 *
 * @param {unknown} value
 */
function pathError(value) {
  if (typeof value !== 'string' || !value) return 'must be a relative path';
  if (SCHEME_RE.test(value) || value.startsWith('/') || value.startsWith('\\')) return 'must be relative to scene.json';
  if (value.split(/[\\/]/u).includes('..')) return 'must stay inside the scene folder';
  return '';
}

/**
 * Object shapes: each key is `[check, required]`, where a check is a FIELD name, a nested shape, or a list of one shape
 * or FIELD name (an array of them). Keys a shape does not name are refused.
 */
const RECT = {
  x: ['number', true],
  y: ['number', true],
  width: ['positive', true],
  height: ['positive', true],
};
const IMAGE = {
  src: ['path', true],
  width: ['size', true],
  height: ['size', true],
};
const SHAPES = {
  document: {
    schemaVersion: ['text', true],
    id: ['id', true],
    title: ['text', false],
    durationMs: ['positive', true],
    loop: ['flag', false],
    assets: [['asset'], true],
    layers: [['layer'], true],
    actors: [['actor'], true],
    atmosphere: ['atmosphere', false],
    cues: [['cue'], false],
    interaction: ['interaction', false],
    compositions: ['compositions', true],
    motion: ['motion', false],
    fallback: ['fallback', false],
    sound: ['sound', false],
    parameters: [['parameter'], false],
  },
  ...SOUND_SHAPES,
  ...EFFECT_SHAPES,
  asset: {
    id: ['id', true],
    ...IMAGE,
    sha256: ['sha256', false],
    variants: [[IMAGE], false],
    origin: ['origin', true],
    recipes: ['strings', false],
    note: ['text', false],
  },
  layer: {
    id: ['id', true],
    asset: ['id', true],
    depth: ['positive', true],
    x: ['number', true],
    y: ['number', true],
    width: ['positive', true],
    parallax: ['number', false],
    frameEdges: [FRAME_EDGE_SHAPE, false],
    opacity: ['share', false],
    windSway: ['windSway', false],
    flames: [['flame'], false],
    crystal: ['crystal', false],
    travel: [TRAVEL_SHAPE, false],
    swing: [SWING_SHAPE, false],
    haze: ['flag', false],
    crossing: ['id', false],
    keys: [[LAYER_KEY], false],
    bind: ['bind', false],
  },
  actor: {
    id: ['id', true],
    avatar: ['text', true],
    src: ['path', true],
    sha256: ['sha256', false],
    overrides: ['overrides', false],
    depth: ['positive', true],
    x: ['number', true],
    bottom: ['number', true],
    height: ['positive', true],
    mood: ['text', false],
    gaze: ['gaze', false],
    keys: [[ACTOR_KEY], false],
  },
  atmosphere: {
    clear: ['colour', true],
    haze: [{
      colour: ['colour', true],
      perDepth: ['atLeastZero', true],
      max: ['share', true],
    }, false],
    fog: [[{
      id: ['id', true],
      depth: ['positive', true],
      colour: ['colour', true],
      band: ['band', true],
      drift: ['number', false],
      windSway: ['fogSway', false],
      bind: ['bind', false],
    }], false],
    particles: [['particle'], false],
    wind: ['wind', false],
    lightning: ['lightning', false],
    grade: ['grade', false],
    dust: [[{
      id: ['id', true],
      depth: ['positive', true],
      count: ['size', true],
      size: ['pair', true],
      colour: ['colour', true],
      drift: ['pair', true],
    }], false],
  },
  cue: {
    id: ['id', true],
    atMs: ['number', true],
    kind: ['kind', true],
    actor: ['id', true],
    value: ['cueValue', false],
    turn: ['text', false],
  },
  interaction: {
    idleOnly: ['flag', false],
    pointer: [{ reach: ['atLeastZero', true] }, false],
    tilt: [{
      reach: ['atLeastZero', true],
      optional: ['flag', false],
    }, false],
  },
  compositions: Object.fromEntries(SCENE_COMPOSITIONS.map((name) => [name, ['composition', true]])),
  composition: {
    stage: [{
      width: ['positive', true],
      height: ['positive', true],
    }, true],
    safe: [RECT, false],
    maxAspect: ['positive', false],
    restAtMs: ['number', false],
    camera: [CAMERA_SHAPE, true],
    place: ['place', false],
  },
  motion: {
    reduced: [Object.fromEntries(Object.keys(REDUCED_MOTION).map((part) => [part, [`reduced.${part}`, false]])), false],
  },
  fallback: {
    posters: [Object.fromEntries(SCENE_COMPOSITIONS.map((name) => [name, ['path', false]])), false],
  },
};
for (let [part, values] of Object.entries(REDUCED_MOTION)) {
  FIELD[`reduced.${part}`] = (value) => (values.includes(value) ? '' : `must be one of ${values.join(', ')}`);
}

/**
 * Checks `value` against a shape or field check, adding `path: reason` to `errors`.
 *
 * @param {any} value
 * @param {any} check a FIELD name, a SHAPES name, a shape object, or `[one]` for a list
 * @param {string} path
 * @param {string[]} errors
 */
function checkValue(value, check, path, errors) {
  if (Array.isArray(check)) {
    if (!Array.isArray(value)) {
      errors.push(`${path}: must be a list`);
      return;
    }
    value.forEach((item, index) => checkValue(item, check[0], `${path}[${index}]`, errors));
    return;
  }
  if (typeof check === 'string' && FIELD[check]) {
    let reason = FIELD[check](value);
    if (reason) errors.push(`${path}: ${reason}`);
    return;
  }
  if (check === 'place') {
    checkPlace(value, path, errors);
    return;
  }
  let shape = typeof check === 'string' ? SHAPES[check] : check;
  if (!isObject(value)) {
    errors.push(`${path}: must be an object`);
    return;
  }
  for (let key of Object.keys(value)) {
    if (!Object.hasOwn(shape, key)) errors.push(`${path}.${key}: unknown key`);
  }
  for (let [key, [inner, required]] of Object.entries(shape)) {
    if (value[key] === undefined) {
      if (required) errors.push(`${path}.${key}: is required`);
      continue;
    }
    checkValue(value[key], inner, `${path}.${key}`, errors);
  }
}

/** `place`: per-item overrides of placement and keys, by layer or actor id. */
function checkPlace(value, path, errors) {
  if (!isObject(value)) {
    errors.push(`${path}: must be an object`);
    return;
  }
  for (let [id, override] of Object.entries(value)) checkValue(override, PLACE, `${path}.${id}`, errors);
}

/** The ids each kind of reference may name. */
function namespaces(doc) {
  let ids = (list) => new Set((Array.isArray(list) ? list : []).map((item) => item?.id));
  return {
    assets: ids(doc.assets),
    layers: ids(doc.layers),
    actors: ids(doc.actors),
  };
}

/** Ids are unique among assets, and among everything on the stage (layers, actors, fog, dust, cues). */
function duplicateErrors(doc) {
  let errors = [];
  let seen = (list, label, taken) => {
    (Array.isArray(list) ? list : []).forEach((item, index) => {
      if (typeof item?.id !== 'string') return;
      if (taken.has(item.id)) errors.push(`${label}[${index}].id: "${item.id}" is already used by ${taken.get(item.id)}`);
      else taken.set(item.id, `${label}[${index}]`);
    });
  };
  seen(doc.assets, 'assets', new Map());
  let stage = new Map();
  seen(doc.layers, 'layers', stage);
  seen(doc.actors, 'actors', stage);
  seen(doc.atmosphere?.fog, 'atmosphere.fog', stage);
  seen(doc.atmosphere?.dust, 'atmosphere.dust', stage);
  seen(doc.atmosphere?.particles, 'atmosphere.particles', stage);
  seen(doc.cues, 'cues', stage);
  seen(doc.sound?.sources, 'sound.sources', stage);
  return errors;
}

function referenceErrors(doc) {
  let errors = [];
  let { assets, layers, actors } = namespaces(doc);
  let sources = new Set((doc.sound?.sources ?? []).map((source) => source.id));
  doc.layers.forEach((layer, index) => {
    if (!assets.has(layer.asset)) errors.push(`layers[${index}].asset: no asset "${layer.asset}"`);
    if (layer.crossing !== undefined && !actors.has(layer.crossing)) {
      errors.push(`layers[${index}].crossing: no actor "${layer.crossing}"`);
    }
  });
  (doc.cues ?? []).forEach((cue, index) => {
    if (!actors.has(cue.actor)) errors.push(`cues[${index}].actor: no actor "${cue.actor}"`);
  });
  for (let name of SCENE_COMPOSITIONS) {
    for (let [id, override] of Object.entries(doc.compositions[name].place ?? {})) {
      if (!layers.has(id) && !actors.has(id) && !sources.has(id)) errors.push(`compositions.${name}.place.${id}: no layer, actor or sound source "${id}"`);
      if (actors.has(id) && override.keys?.some((key) => key.rotation !== undefined || key.scaleY !== undefined || key.opacity !== undefined)) {
        errors.push(`compositions.${name}.place.${id}.keys: actors take only atMs, dx and dy`);
      }
      errors.push(...travelOverrideErrors(doc, name, id, override));
      let extra = sources.has(id) ? Object.keys(override).filter((key) => key !== 'x' && key !== 'y') : [];
      if (extra.length) errors.push(`compositions.${name}.place.${id}: a sound source places x and y only, not ${extra.join(', ')}`);
    }
  }
  return errors;
}

/** Keys and cues lie within the timeline, keys in order. */
function timingErrors(doc) {
  let errors = [];
  let within = (atMs, path) => {
    if (atMs < 0 || atMs > doc.durationMs) errors.push(`${path}.atMs: must be within 0..${doc.durationMs}`);
  };
  let ordered = (keys, path) => {
    keys?.forEach((key, index) => {
      within(key.atMs, `${path}[${index}]`);
      if (index > 0 && key.atMs <= keys[index - 1].atMs) errors.push(`${path}[${index}].atMs: keys must be in ascending atMs`);
    });
  };
  doc.actors.forEach((actor, index) => ordered(actor.keys, `actors[${index}].keys`));
  doc.layers.forEach((layer, index) => {
    ordered(layer.keys, `layers[${index}].keys`);
    if (layer.crystal?.peakMs > doc.durationMs) errors.push(`layers[${index}].crystal.peakMs: exceeds scene duration`);
  });
  (doc.cues ?? []).forEach((cue, index) => within(cue.atMs, `cues[${index}]`));
  for (let name of SCENE_COMPOSITIONS) {
    let composition = doc.compositions[name];
    ordered(composition.camera.keys, `compositions.${name}.camera.keys`);
    if (!composition.camera.keys.length) errors.push(`compositions.${name}.camera.keys: needs at least one key`);
    let rest = composition.restAtMs ?? 0;
    if (rest < 0 || rest > doc.durationMs) errors.push(`compositions.${name}.restAtMs: must be within 0..${doc.durationMs}`);
    for (let [id, override] of Object.entries(composition.place ?? {})) ordered(override.keys, `compositions.${name}.place.${id}.keys`);
  }
  return errors;
}

/** The nearest z any composition's camera comes to. */
const nearestOf = (doc) => Math.max(...SCENE_COMPOSITIONS.flatMap((name) => {
  let { keys, presets = [] } = doc.compositions[name].camera;
  return [...keys, ...presets].map((key) => key.z);
}));

/** Every item stays farther than the nearest the camera comes, so the projection never divides by zero or flips. */
function depthErrors(doc) {
  let errors = [];
  let nearest = nearestOf(doc);
  if (!Number.isFinite(nearest)) return errors;
  let items = [
    ...doc.layers.map((item, index) => [item, `layers[${index}]`]),
    ...doc.actors.map((item, index) => [item, `actors[${index}]`]),
    ...(doc.atmosphere?.fog ?? []).map((item, index) => [item, `atmosphere.fog[${index}]`]),
    ...(doc.atmosphere?.dust ?? []).map((item, index) => [item, `atmosphere.dust[${index}]`]),
    ...(doc.atmosphere?.particles ?? []).map((item, index) => [item, `atmosphere.particles[${index}]`]),
  ];
  for (let [item, path] of items) {
    if (item.depth < nearest + MIN_DEPTH_GAP) {
      errors.push(`${path}.depth: must be at least ${MIN_DEPTH_GAP} beyond the nearest camera z (${nearest})`);
    }
  }
  return errors;
}

function compositionErrors(doc) {
  let errors = [];
  for (let name of SCENE_COMPOSITIONS) {
    let { stage, safe, maxAspect } = doc.compositions[name];
    errors.push(...cameraPresetErrors(doc.compositions[name].camera.presets, `compositions.${name}.camera.presets`));
    if (maxAspect !== undefined && name !== 'portrait') errors.push(`compositions.${name}.maxAspect: only the portrait composition has one`);
    if (safe && (safe.x < 0 || safe.y < 0 || safe.x + safe.width > stage.width || safe.y + safe.height > stage.height)) {
      errors.push(`compositions.${name}.safe: must lie inside the stage`);
    }
  }
  return errors;
}

/**
 * An older version's document as the current one; v1 only adds the optional `sound` part. Any other document is
 * returned as it is (validateScene says what is wrong with it).
 *
 * @param {any} doc
 */
export function migrateScene(doc) {
  if (!isObject(doc) || doc.schemaVersion !== SCENE_SCHEMAS[0]) return doc;
  return {
    ...doc,
    schemaVersion: SCENE_SCHEMA,
  };
}

/**
 * Validates a `robla-scene-v1` document (migrateScene reads older ones): its shape (unknown keys are refused with their
 * path), unique ids, references between its parts, timing, depth, compositions, cues and sound. Files are not read.
 *
 * @param {unknown} doc
 * @returns {{ valid: boolean, errors: string[] }}
 */
export function validateScene(doc) {
  let errors = [];
  if (!isObject(doc)) return {
    valid: false,
    errors: ['scene: must be an object'],
  };
  let scene = /** @type {any} */ (doc);
  if (scene.schemaVersion !== SCENE_SCHEMA) errors.push(`schemaVersion: must be "${SCENE_SCHEMA}"${SCENE_SCHEMAS.includes(scene.schemaVersion) ? ' (migrateScene reads this version)' : ''}`);
  checkValue(scene, 'document', 'scene', errors);
  errors = errors.map((error) => error.replace(/^scene\./u, ''));
  // The cross-checks read the parts the shape check has passed.
  if (!errors.length) {
    errors.push(
      ...duplicateErrors(scene),
      ...referenceErrors(scene),
      ...frameEdgeErrors(scene),
      ...timingErrors(scene),
      ...depthErrors(scene),
      ...compositionErrors(scene),
      ...cueErrors(scene),
      ...effectErrors(scene),
      ...soundErrors(scene, nearestOf(scene), MIN_DEPTH_GAP),
    );
  }
  return {
    valid: errors.length === 0,
    errors,
  };
}
