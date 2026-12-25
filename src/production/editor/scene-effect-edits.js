// The Scene workspace's edits of the effects part of `atmosphere`: particle emitters (`particles:<id>`) and the
// singletons `wind`, `lightning` and `grade`. Pure, as scene-edits.js; the presets are starting values from the
// effects contract and are not kinds.
import { freeId } from './scene-edits.js';

const EFFECT_ICONS = {
  wind: 'air',
  lightning: 'bolt',
  grade: 'contrast',
};

const ATMOSPHERE_CLEAR = [
  0.8,
  0.76,
  0.7,
];

const PARTICLE_PRESETS = {
  rain: {
    count: 400,
    length: [
      24,
      48,
    ],
    thickness: [
      1.5,
      2.5,
    ],
    speed: [
      1.2,
      1.6,
    ],
    angle: 0.12,
    opacity: 0.5,
    colour: [
      0.8,
      0.86,
      0.95,
    ],
  },
  hail: {
    count: 160,
    length: [
      8,
      14,
    ],
    thickness: [
      5,
      8,
    ],
    speed: [
      2,
      2.6,
    ],
    angle: 0.05,
    opacity: 0.7,
    colour: [
      0.9,
      0.92,
      0.96,
    ],
  },
};

const SINGLETONS = {
  wind: {
    strength: 0.5,
    direction: 0,
  },
  lightning: {
    intervalMs: [
      4000,
      9000,
    ],
    intensity: 1,
    durationMs: 180,
  },
  grade: {
    tint: [
      0.62,
      0.7,
      0.9,
    ],
    strength: 0.6,
  },
};

/**
 * Makes sure the atmosphere exists and returns it.
 *
 * @param {any} doc
 */
function atmosphereOf(doc) {
  doc.atmosphere ??= {
    clear: [...ATMOSPHERE_CLEAR],
  };
  return doc.atmosphere;
}

/**
 * Adds a particle emitter of a preset (rain or hail) under a free id, and returns its key.
 *
 * @param {any} doc
 * @param {'rain' | 'hail'} preset
 */
export function addParticles(doc, preset) {
  let atmosphere = atmosphereOf(doc);
  let particles = (atmosphere.particles ??= []);
  let id = freeId(particles.map((item) => item.id), preset);
  let used = new Set(particles.map((item) => item.seed ?? 0));
  let seed = 0;
  while (used.has(seed)) seed += 1;
  particles.push({
    id,
    kind: 'streaks',
    depth: 2.2,
    ...structuredClone(PARTICLE_PRESETS[preset]),
    ...(seed ? { seed } : {}),
  });
  return `particles:${id}`;
}

/**
 * Adds one of the singleton effects (wind, lightning or grade) when it is missing; an existing one is only
 * selected. Returns its key.
 *
 * @param {any} doc
 * @param {'wind' | 'lightning' | 'grade'} name
 */
export function addSingleton(doc, name) {
  let atmosphere = atmosphereOf(doc);
  atmosphere[name] ??= structuredClone(SINGLETONS[name]);
  return name;
}

/**
 * The item behind an effect key: the emitter with its id, or the singleton object; null when absent.
 *
 * @param {any} doc
 * @param {string} key
 */
export function effectItemOf(doc, key) {
  let atmosphere = doc.atmosphere;
  if (!atmosphere) return null;
  let [kind, id] = key.split(':');
  if (kind === 'particles') return atmosphere.particles?.find((item) => item.id === id) ?? null;
  if (kind === 'wind' || kind === 'lightning' || kind === 'grade') return atmosphere[kind] ?? null;
  return null;
}

/**
 * Removes an effect: an emitter from its list, a singleton by its key. An emptied particle list is dropped.
 *
 * @param {any} doc
 * @param {string} key
 */
export function removeEffect(doc, key) {
  let atmosphere = doc.atmosphere;
  if (!atmosphere) return;
  let [kind, id] = key.split(':');
  if (kind === 'particles') {
    atmosphere.particles = atmosphere.particles?.filter((item) => item.id !== id);
    if (!atmosphere.particles?.length) delete atmosphere.particles;
    return;
  }
  if (kind === 'wind' || kind === 'lightning' || kind === 'grade') delete atmosphere[kind];
}

const EFFECT_ADDS = {
  rain: (doc) => addParticles(doc, 'rain'),
  hail: (doc) => addParticles(doc, 'hail'),
  wind: (doc) => addSingleton(doc, 'wind'),
  lightning: (doc) => addSingleton(doc, 'lightning'),
  grade: (doc) => addSingleton(doc, 'grade'),
};

/**
 * Adds an effect by its name (rain, hail, wind, lightning or grade) and returns its key.
 *
 * @param {any} doc
 * @param {string} name
 */
export function addEffect(doc, name) {
  return EFFECT_ADDS[name](doc);
}

/**
 * The key of a singleton effect already in the document (its name), or '' when it is missing or a preset.
 *
 * @param {any} doc
 * @param {string} name
 */
export function presentSingleton(doc, name) {
  return ['wind', 'lightning', 'grade'].includes(name) && doc.atmosphere?.[name] ? name : '';
}

/**
 * The effect rows of the atmosphere group: one per emitter, with its depth, and one per singleton that exists.
 *
 * @param {any} doc
 * @param {(key: string) => any} visibility
 * @param {any} text EDITOR_TEXT.scene
 */
export function effectTreeItems(doc, visibility, text) {
  let particles = (doc.atmosphere?.particles ?? []).map((particle) => ({
    id: `particles:${particle.id}`,
    label: particle.id,
    icon: 'rainy',
    badges: [`${particle.depth}`],
    actions: [visibility(`particles:${particle.id}`)],
  }));
  let singletons = ['wind', 'lightning', 'grade'].filter((name) => doc.atmosphere?.[name]).map((name) => ({
    id: name,
    label: text.effects.names[name],
    icon: EFFECT_ICONS[name],
    actions: [visibility(name)],
  }));
  return [...particles, ...singletons];
}
