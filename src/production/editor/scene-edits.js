// The edits the Scene workspace makes to its copy of a scene document, and what its panels show of it. Pure: each
// edit changes the document it is given (the session hands it a copy) and reads nothing else. Items are named by
// keys: `scene`, `camera`, `layer:<id>`, `actor:<id>`, `fog:<id>`, `dust:<id>`, `cue:<id>`, the sound part's
// `sound:<id>` and `track:<id>` (scene-sound-edits.js), and the timed keys `key:camera:<index>` (of the composition in
// view) and `key:layer:<id>:<index>` or `key:actor:<id>:<index>`.
import { placed } from '../../scene/format.js';
import { sampleKeys } from '../../scene/timeline.js';
import { moveSoundTimed, previewSound, removeSound } from './scene-sound-edits.js';
import { effectItemOf, removeEffect } from './scene-effect-edits.js';
import { removeParameter } from './scene-parameter-edits.js';

const EFFECT_KINDS = ['particles', 'wind', 'lightning', 'grade'];

/** The timeline shows frames at this rate; the document keeps milliseconds. */
export const TIMELINE_FPS = 60;
/** Placement fields a composition's `place` may override, per kind of item. */
const PLACEMENT = {
  layer: ['x', 'y', 'width'],
  actor: ['x', 'bottom', 'height'],
};
const NEW_LAYER_DEPTH = 8;
const FOG = {
  depth: 10,
  colour: [
    0.9,
    0.88,
    0.84,
  ],
  band: [
    0.6,
    0.15,
    0.6,
  ],
};

const DUST = {
  depth: 2.2,
  count: 120,
  size: [
    2,
    6,
  ],
  colour: [
    1,
    0.95,
    0.82,
  ],
  drift: [
    0.01,
    -0.02,
  ],
};
const ATMOSPHERE_CLEAR = [
  0.8,
  0.76,
  0.7,
];

/** @param {number} ms */
export const frameOf = (ms) => Math.round((ms * TIMELINE_FPS) / 1000);
/** @param {number} frame */
export const msOf = (frame) => Math.round((frame * 1000) / TIMELINE_FPS);

/**
 * A key's kind and parts.
 *
 * @param {string} key
 */
export function parseKey(key) {
  let [kind, ...rest] = String(key).split(':');
  return {
    kind,
    id: rest[0] ?? '',
    rest,
  };
}

/**
 * An id not taken by the document's items of the same id space.
 *
 * @param {string[]} taken
 * @param {string} base
 */
export function freeId(taken, base) {
  let id = base;
  for (let count = 2; taken.includes(id); count += 1) id = `${base}-${count}`;
  return id;
}

/**
 * The document item a key names, or null.
 *
 * @param {any} doc
 * @param {string} key
 */
export function itemOf(doc, key) {
  let { kind, id } = parseKey(key);
  if (EFFECT_KINDS.includes(kind)) return effectItemOf(doc, key);
  let lists = {
    layer: doc.layers,
    actor: doc.actors,
    fog: doc.atmosphere?.fog,
    dust: doc.atmosphere?.dust,
    cue: doc.cues,
    sound: doc.sound?.sources,
    track: doc.sound?.tracks,
    parameter: doc.parameters,
  };
  return lists[kind]?.find((item) => item.id === id) ?? null;
}

/**
 * Sets a field of an item. Placement fields of a layer or actor go to the composition's `place` override when the
 * composition is not the desktop one; everything else is the item's own.
 *
 * @param {any} doc
 * @param {string} key
 * @param {string} field
 * @param {unknown} value
 * @param {'desktop' | 'portrait'} composition
 */
export function setField(doc, key, field, value, composition) {
  let { kind, id } = parseKey(key);
  if (kind === 'scene') {
    doc[field] = value;
    return;
  }
  if (kind === 'camera') {
    doc.compositions[composition].camera[field] = value;
    return;
  }
  let item = itemOf(doc, key);
  if (!item) return;
  if (composition !== 'desktop' && PLACEMENT[kind]?.includes(field)) {
    let place = (doc.compositions[composition].place ??= {});
    (place[id] ??= {})[field] = value;
    return;
  }
  if (value === undefined) delete item[field];
  else item[field] = value;
}

/**
 * Moves a layer or actor by a distance in stage units of its rest placement (see setField for where it goes).
 *
 * @param {any} doc
 * @param {string} key
 * @param {number} dx
 * @param {number} dy
 * @param {'desktop' | 'portrait'} composition
 */
export function moveItem(doc, key, dx, dy, composition) {
  let { kind } = parseKey(key);
  let item = itemOf(doc, key);
  if (!item || !PLACEMENT[kind]) return;
  let at = placed(doc, composition, item);
  let yField = kind === 'actor' ? 'bottom' : 'y';
  setField(doc, key, 'x', Math.round(at.x + dx), composition);
  setField(doc, key, yField, Math.round(at[yField] + dy), composition);
}

/**
 * Scales a layer (its width) or an actor (its height) by a factor.
 *
 * @param {any} doc
 * @param {string} key
 * @param {number} factor
 * @param {'desktop' | 'portrait'} composition
 */
export function scaleItem(doc, key, factor, composition) {
  let { kind } = parseKey(key);
  let item = itemOf(doc, key);
  if (!item || !PLACEMENT[kind]) return;
  let field = kind === 'actor' ? 'height' : 'width';
  setField(doc, key, field, Math.max(1, Math.round(placed(doc, composition, item)[field] * factor)), composition);
}

/**
 * Places an asset as a new layer across the composition's stage, behind what is placed; returns its key.
 *
 * @param {any} doc
 * @param {string} assetId
 * @param {'desktop' | 'portrait'} composition
 */
export function placeAsset(doc, assetId, composition) {
  let asset = doc.assets.find((item) => item.id === assetId);
  let id = freeId(doc.layers.map((layer) => layer.id), asset.id);
  let { stage } = doc.compositions[composition];
  let height = (stage.width * asset.height) / asset.width;
  let layer = {
    id,
    asset: asset.id,
    depth: Math.max(NEW_LAYER_DEPTH, ...doc.layers.map((item) => item.depth + 1)),
    x: 0,
    y: Math.round((stage.height - height) / 2),
    width: stage.width,
  };
  doc.layers.push(layer);
  if (composition !== 'desktop') {
    let desktop = doc.compositions.desktop.stage;
    Object.assign(layer, {
      y: Math.round((desktop.height - (desktop.width * asset.height) / asset.width) / 2),
      width: desktop.width,
    });
    setField(doc, `layer:${id}`, 'y', Math.round((stage.height - height) / 2), composition);
    setField(doc, `layer:${id}`, 'width', stage.width, composition);
  }
  return `layer:${id}`;
}

/**
 * Swaps a layer's depth with its nearer (-1) or farther (+1) neighbour.
 *
 * @param {any} doc
 * @param {string} layerId
 * @param {1 | -1} direction
 */
export function shiftDepth(doc, layerId, direction) {
  let sorted = [...doc.layers].sort((a, b) => b.depth - a.depth);
  let index = sorted.findIndex((layer) => layer.id === layerId);
  let other = sorted[index - direction];
  if (index < 0 || !other) return;
  [sorted[index].depth, other.depth] = [other.depth, sorted[index].depth];
}

/**
 * Adds a fog sheet (and the atmosphere it needs); returns its key.
 *
 * @param {any} doc
 */
export function addFog(doc) {
  doc.atmosphere ??= {
    clear: [...ATMOSPHERE_CLEAR],
  };
  let fog = (doc.atmosphere.fog ??= []);
  let id = freeId(fog.map((item) => item.id), 'fog');
  fog.push({
    id,
    depth: FOG.depth,
    colour: [...FOG.colour],
    band: [...FOG.band],
  });
  return `fog:${id}`;
}

/**
 * Adds a dust pass of floating motes (and the atmosphere it needs); returns its key.
 *
 * @param {any} doc
 */
export function addDust(doc) {
  doc.atmosphere ??= {
    clear: [...ATMOSPHERE_CLEAR],
  };
  let dust = (doc.atmosphere.dust ??= []);
  let id = freeId(dust.map((item) => item.id), 'dust');
  dust.push(structuredClone({
    id,
    ...DUST,
  }));
  return `dust:${id}`;
}

/**
 * Removes an item, with what refers to it: a layer's place overrides, an actor's cues and place overrides, a camera
 * key, a layer key or an actor key.
 *
 * @param {any} doc
 * @param {string} key
 * @param {'desktop' | 'portrait'} composition
 */
export function removeItem(doc, key, composition) {
  let { kind, id, rest } = parseKey(key);
  if (EFFECT_KINDS.includes(kind)) {
    removeEffect(doc, key);
    return;
  }
  let without = (list) => list?.filter((item) => item.id !== id);
  let dropPlace = () => Object.values(doc.compositions).forEach((entry) => delete entry.place?.[id]);
  let kinds = {
    layer: () => {
      doc.layers = without(doc.layers);
      dropPlace();
    },
    actor: () => {
      doc.actors = without(doc.actors);
      doc.cues = doc.cues?.filter((cue) => cue.actor !== id);
      doc.layers.forEach((layer) => (layer.crossing === id ? delete layer.crossing : null));
      dropPlace();
    },
    fog: () => {
      doc.atmosphere.fog = without(doc.atmosphere.fog);
    },
    dust: () => {
      doc.atmosphere.dust = without(doc.atmosphere.dust);
    },
    cue: () => {
      doc.cues = without(doc.cues);
    },
    sound: () => removeSound(doc, 'sound', id),
    track: () => removeSound(doc, 'track', id),
    parameter: () => removeParameter(doc, id),
    key: () => {
      let keys = keysOf(doc, id === 'camera' ? id : rest[1], composition);
      let index = Number(rest.at(-1));
      if (keys && (id !== 'camera' || keys.length > 1)) keys.splice(index, 1);
    },
  };
  kinds[kind]?.();
}

/** The keyed fields of the camera, layers and actors, with their values where no key gives one. */
const KEYED = {
  camera: {
    x: 0,
    y: 0,
    z: 0,
  },
  actor: {
    dx: 0,
    dy: 0,
  },
  layer: {
    rotation: 0,
    scaleY: 1,
    dx: 0,
    dy: 0,
    opacity: 1,
  },
};

/**
 * The keys of the camera of a composition (`target` "camera") or of a layer or actor (its id).
 *
 * @param {any} doc
 * @param {string} target
 * @param {'desktop' | 'portrait'} composition
 * @returns {any[] | null}
 */
export function keysOf(doc, target, composition) {
  if (target === 'camera') return doc.compositions[composition].camera.keys;
  let override = doc.compositions[composition].place?.[target];
  return override?.keys ?? doc.layers.find((layer) => layer.id === target)?.keys
    ?? doc.actors.find((actor) => actor.id === target)?.keys ?? null;
}

/**
 * The keyed values of the camera, layer or actor at a time, and the index of its key at that timeline frame (-1 for none).
 *
 * @param {any} doc
 * @param {string} target "camera" or a layer or actor id
 * @param {'desktop' | 'portrait'} composition
 * @param {number} atMs
 */
export function keyAt(doc, target, composition, atMs) {
  let kind = doc.actors.some((actor) => actor.id === target) ? 'actor' : 'layer';
  let defaults = KEYED[target === 'camera' ? 'camera' : kind];
  let keys = keysOf(doc, target, composition) ?? [];
  let index = keys.findIndex((key) => frameOf(key.atMs) === frameOf(atMs));
  let sampled = sampleKeys(keys, target === 'camera' && index >= 0 ? keys[index].atMs : atMs, defaults);
  let round = (value) => Math.round(value * 100) / 100;
  return {
    values: Object.fromEntries(Object.keys(defaults).map((field) => [field, round(sampled[field])])),
    index,
  };
}

/**
 * Sets a keyed value of the camera, layer or actor at a time, adding a key there (with the values as they are) when there
 * is none.
 *
 * @param {any} doc
 * @param {string} target "camera" or a layer or actor id
 * @param {'desktop' | 'portrait'} composition
 * @param {number} atMs
 * @param {string} [field]
 * @param {number | boolean} [value]
 */
export function setKeyAt(doc, target, composition, atMs, field, value) {
  let now = keyAt(doc, target, composition, atMs);
  let keys = keysOf(doc, target, composition);
  if (!keys) {
    let item = [...doc.layers, ...doc.actors].find((entry) => entry.id === target);
    if (!item) return;
    keys = (item.keys = []);
  }
  let key = keys[now.index];
  if (!key) {
    key = {
      atMs: Math.round(atMs),
      ...now.values,
    };
    keys.push(key);
    keys.sort((a, b) => a.atMs - b.atMs);
  }
  if (field && value === undefined) delete key[field];
  else if (field) key[field] = value;
}

/**
 * Adds a cue for an actor at a time, a mood cue with the first state that is not its start mood; returns its key.
 *
 * @param {any} doc
 * @param {string} actorId
 * @param {number} atMs
 * @param {string[]} states the actor's avatar states
 */
export function addCue(doc, actorId, atMs, states) {
  let cues = (doc.cues ??= []);
  let actor = doc.actors.find((item) => item.id === actorId);
  let id = freeId(cues.map((cue) => cue.id), `${actorId}-cue`);
  cues.push({
    id,
    atMs: Math.round(atMs),
    kind: 'mood',
    actor: actorId,
    value: states.find((state) => state !== (actor?.mood ?? 'idle')) ?? 'idle',
  });
  cues.sort((a, b) => a.atMs - b.atMs);
  return `cue:${id}`;
}

/**
 * Moves a timed thing (a cue, a camera key or a layer key, by its timeline clip id) by a time, kept on the timeline;
 * keys stay in time order.
 *
 * @param {any} doc
 * @param {string} key
 * @param {number} deltaMs
 * @param {'desktop' | 'portrait'} composition
 */
export function moveTimed(doc, key, deltaMs, composition) {
  let { kind, id, rest } = parseKey(key);
  let clamp = (ms) => Math.min(doc.durationMs, Math.max(0, Math.round(ms)));
  if (kind === 'sound') {
    moveSoundTimed(doc, key, deltaMs);
    return;
  }
  if (kind === 'cue') {
    let cue = itemOf(doc, key);
    if (cue) cue.atMs = clamp(cue.atMs + deltaMs);
    doc.cues.sort((a, b) => a.atMs - b.atMs);
    return;
  }
  if (kind !== 'key') return;
  let keys = keysOf(doc, id === 'camera' ? id : rest[1], composition);
  let moved = keys?.[Number(rest.at(-1))];
  if (!moved) return;
  moved.atMs = clamp(moved.atMs + deltaMs);
  keys.sort((a, b) => a.atMs - b.atMs);
}

/**
 * The document the stage previews: hidden items left out (a hidden sound track muted) and the pointer and tilt sway
 * off, so that the stage holds still while a person places things on it.
 *
 * @param {any} doc
 * @param {Set<string>} hidden keys of hidden items
 */
export function previewOf(doc, hidden) {
  let preview = structuredClone(doc);
  delete preview.interaction;
  preview.layers = preview.layers.map((layer) => (hidden.has(`layer:${layer.id}`) ? {
    ...layer,
    opacity: 0,
  } : layer));
  if (preview.atmosphere) {
    preview.atmosphere.fog = preview.atmosphere.fog?.filter((fog) => !hidden.has(`fog:${fog.id}`));
    preview.atmosphere.dust = preview.atmosphere.dust?.filter((dust) => !hidden.has(`dust:${dust.id}`));
    preview.atmosphere.particles = preview.atmosphere.particles?.filter((item) => !hidden.has(`particles:${item.id}`));
    for (let name of ['wind', 'lightning', 'grade']) {
      if (hidden.has(name)) delete preview.atmosphere[name];
    }
  }
  return previewSound(preview, hidden);
}
