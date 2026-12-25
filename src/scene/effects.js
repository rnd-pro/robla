// The effects of a scene at a time: wind and the sway it gives layers and fog, particle motion and count, lightning
// flashes and the colour grade. Pure functions of the document and the time, so scrubbing matches playing.
/** The period of the wind sway, in ms, for a scene that is not a loop; a loop takes a whole number of periods. */
export const SWAY_PERIOD_MS = 7000;
/** Peak white of a lightning flash, as the alpha of the additive pass. */
export const FLASH_PEAK = 0.35;
const TAU = 2 * Math.PI;
const DEFAULT_FLASH_MS = 180;
const MAX_PARTICLE_ANGLE = 0.6;

/**
 * The scene's wind: its strength, its direction in radians, and the push it gives along the stage (`strength` times
 * the cosine of the direction; 0 without wind).
 *
 * @param {import('./format.js').SceneDocument} scene
 * @returns {{ strength: number, direction: number, push: number }}
 */
export function windOf(scene) {
  let strength = scene.atmosphere?.wind?.strength ?? 0;
  let direction = ((scene.atmosphere?.wind?.direction ?? 0) * Math.PI) / 180;
  return {
    strength,
    direction,
    push: strength * Math.cos(direction),
  };
}

/**
 * The period of the sway: 7000 ms, or for a loop the whole number of such periods nearest to the loop length (at least
 * one), so the sway is continuous across the seam.
 *
 * @param {import('./format.js').SceneDocument} scene
 */
export function swayPeriodOf(scene) {
  if (!scene.loop) return SWAY_PERIOD_MS;
  return scene.durationMs / Math.max(1, Math.round(scene.durationMs / SWAY_PERIOD_MS));
}

/**
 * A stable phase in radians for an id (FNV-1a over its code points), so each layer and fog sways out of step.
 *
 * @param {string} id
 */
export function phaseOf(id) {
  let hash = 2166136261;
  for (let char of id) {
    hash ^= char.codePointAt(0);
    hash = Math.imul(hash, 16777619);
  }
  return ((hash >>> 0) / 4294967296) * TAU;
}

/**
 * The sway of an item at a time: `amount × push × sin(2π·t/period + phase(id))`. `amount` is in the item's own units
 * (stage units for a layer, fog noise units for fog).
 *
 * @param {{ push: number }} wind
 * @param {number} period
 * @param {string} id
 * @param {number} amount
 * @param {number} timeMs
 */
export function swayOf(wind, period, id, amount, timeMs) {
  return amount * wind.push * Math.sin((TAU * timeMs) / period + phaseOf(id));
}

/**
 * A particle's streak angle under the wind, in radians: its angle plus 0.3 of the push, clamped to ±0.6.
 *
 * @param {import('./format.js').SceneParticles} particle
 * @param {{ push: number }} wind
 */
export function angleOf(particle, wind) {
  let angle = (particle.angle ?? 0) + 0.3 * wind.push;
  return Math.min(MAX_PARTICLE_ANGLE, Math.max(-MAX_PARTICLE_ANGLE, angle));
}

/**
 * How many of an emitter's particles are drawn: `floor(count × intensity)`, intensity 1 by default.
 *
 * @param {import('./format.js').SceneParticles} particle
 */
export function drawnCountOf(particle) {
  return Math.floor(particle.count * (particle.intensity ?? 1));
}

/**
 * The hash of a seed and a strike index in [0, 1): a 32-bit integer mixer (murmur3 finalizer).
 *
 * @param {number} seed
 * @param {number} index
 */
function unitOf(seed, index) {
  let hash = (seed ^ Math.imul(index + 1, 0x9e3779b1)) >>> 0;
  hash = Math.imul(hash ^ (hash >>> 16), 0x85ebca6b);
  hash = Math.imul(hash ^ (hash >>> 13), 0xc2b2ae35);
  hash ^= hash >>> 16;
  return (hash >>> 0) / 4294967296;
}

/** The lightning cache: the strike list of each lightning object, kept while its numbers stay the same. */
const strikeCache = new WeakMap();

/**
 * The strikes of one pass of the scene, in time order: `{ atMs, flashes }`. Strike 0 starts at the first interval;
 * each later strike comes one interval after the one before. A strike that would not end before the pass does is
 * left out. A strike flashes when its hash for the flash seed is below the intensity.
 *
 * @param {import('./format.js').SceneDocument} scene
 * @returns {Array<{ atMs: number, flashes: boolean }>}
 */
export function strikesOf(scene) {
  let lightning = scene.atmosphere?.lightning;
  if (!lightning) return [];
  let [min, max] = lightning.intervalMs;
  let seed = lightning.seed ?? 0;
  let intensity = lightning.intensity ?? 0;
  let durationMs = lightning.durationMs ?? DEFAULT_FLASH_MS;
  let key = [min, max, seed, intensity, durationMs, scene.durationMs].join('|');
  let cached = strikeCache.get(lightning);
  if (cached?.key === key) return cached.strikes;
  let intervalOf = (index) => min + (max - min) * unitOf(seed, index);
  let strikes = [];
  for (let index = 0, atMs = intervalOf(0); atMs + durationMs <= scene.durationMs; index += 1) {
    strikes.push({
      atMs,
      flashes: unitOf(seed ^ 0x9e37, index) < intensity,
    });
    atMs += intervalOf(index);
  }
  strikeCache.set(lightning, {
    key,
    strikes,
  });
  return strikes;
}

/**
 * The white of the lightning at a time, 0 between flashes: `0.35 × (1 − (t − S)/durationMs)²` during the flash of a
 * strike starting at S.
 *
 * @param {import('./format.js').SceneDocument} scene
 * @param {number} timeMs
 */
export function flashOf(scene, timeMs) {
  let durationMs = scene.atmosphere?.lightning?.durationMs ?? DEFAULT_FLASH_MS;
  let strike = strikesOf(scene).find((item) => item.flashes && timeMs >= item.atMs && timeMs < item.atMs + durationMs);
  if (!strike) return 0;
  let fade = 1 - (timeMs - strike.atMs) / durationMs;
  return FLASH_PEAK * fade * fade;
}

/**
 * The grade of the scene, or null when it has none or its strength is 0.
 *
 * @param {import('./format.js').SceneDocument} scene
 */
export function gradeOf(scene) {
  let grade = scene.atmosphere?.grade;
  if (!grade || !grade.strength) return null;
  return {
    tint: grade.tint,
    strength: grade.strength,
  };
}
