// The scene's state at a time: camera, layer motion, fog and dust time, and each actor's mood and look. Pure, so
// scrubbing to a time gives the same picture as playing to it; gestures and lines are events of playback only.
import { REDUCED_MOTION, placed } from './format.js';
import { flashOf, gradeOf, swayOf, swayPeriodOf, windOf } from './effects.js';
import { swingRotation, travelOffset } from './motion-format.js';

/** Smoothstep easing between two keys. */
export const ease = (t) => t * t * (3 - 2 * t);

/**
 * The value of keyed fields at `timeMs`: each key is `{ atMs, ...fields }`, eased between its neighbours and held
 * before the first and after the last. A field a key leaves out takes its value from `defaults`.
 *
 * @param {Array<Record<string, any>> | undefined} keys in ascending `atMs`
 * @param {number} timeMs
 * @param {Record<string, number>} [defaults]
 * @returns {Record<string, number>}
 */
export function sampleKeys(keys, timeMs, defaults = {}) {
  if (!keys?.length) return { ...defaults };
  let fields = new Set([
    ...Object.keys(defaults),
    ...keys.flatMap((key) => Object.keys(key)),
  ]);
  fields.delete('atMs');
  let value = (key, field) => key[field] ?? defaults[field] ?? 0;
  let next = keys.findIndex((key) => key.atMs > timeMs);
  let hold = next === -1 ? keys.at(-1) : next === 0 ? keys[0] : null;
  if (hold) return Object.fromEntries([...fields].map((field) => [field, value(hold, field)]));
  let from = keys[next - 1];
  let to = keys[next];
  let t = ease((timeMs - from.atMs) / (to.atMs - from.atMs));
  return Object.fromEntries([...fields].map((field) => [field, value(from, field) + (value(to, field) - value(from, field)) * t]));
}

/**
 * What reduced motion keeps of each moving part: the document's `motion.reduced` over the defaults (camera and layers
 * at rest, fog still, no dust, no pointer sway or tilt).
 *
 * @param {import('./format.js').SceneDocument} scene
 * @returns {Record<keyof typeof REDUCED_MOTION, string>}
 */
export function reducedMotionOf(scene) {
  let defaults = /** @type {Record<keyof typeof REDUCED_MOTION, string>} */ (Object.fromEntries(Object.entries(REDUCED_MOTION).map(([part, values]) => [part, values[0]])));
  return {
    ...defaults,
    ...scene.motion?.reduced,
  };
}

/**
 * The scene time `elapsedMs` after its start: wrapped for a looping scene, held at its end otherwise.
 *
 * @param {import('./format.js').SceneDocument} scene
 * @param {number} elapsedMs
 */
export function sceneTime(scene, elapsedMs) {
  if (scene.loop) return ((elapsedMs % scene.durationMs) + scene.durationMs) % scene.durationMs;
  return Math.max(0, Math.min(scene.durationMs, elapsedMs));
}

/**
 * The cues from `fromMs` (included) to `toMs` (excluded), in time order and then document order.
 *
 * @param {import('./format.js').SceneDocument} scene
 * @param {number} fromMs
 * @param {number} toMs
 * @returns {import('./format.js').SceneCue[]}
 */
export function cuesBetween(scene, fromMs, toMs) {
  return (scene.cues ?? [])
    .map((cue, index) => ({
      cue,
      index,
    }))
    .filter(({ cue }) => cue.atMs >= fromMs && cue.atMs < toMs)
    .sort((a, b) => a.cue.atMs - b.cue.atMs || a.index - b.index)
    .map(({ cue }) => cue);
}

/**
 * Each actor's state at `timeMs`: its `mood` (the document's, then the last mood cue at or before the time) and its
 * `look` (the last look cue's point, or null to follow its gaze again).
 *
 * @param {import('./format.js').SceneDocument} scene
 * @param {number} timeMs
 * @returns {Record<string, { mood: string, look: number[] | null }>}
 */
export function actorStatesAt(scene, timeMs) {
  let states = Object.fromEntries(scene.actors.map((actor) => [actor.id, {
    mood: actor.mood ?? 'idle',
    look: null,
  }]));
  for (let cue of cuesBetween(scene, 0, timeMs + 1e-6)) {
    let state = states[cue.actor];
    if (!state) continue;
    if (cue.kind === 'mood') state.mood = /** @type {string} */ (cue.value);
    if (cue.kind === 'look') state.look = /** @type {number[] | null} */ (cue.value);
  }
  return states;
}

/**
 * @typedef {{
 *   timeMs: number,
 *   camera: { x: number, y: number, z: number, focusDepth: number },
 *   layers: Record<string, { dx: number, dy: number, opacity: number, rotation?: number, scaleY?: number }>,
 *   actorOffsets: Record<string, { dx: number, dy: number }>,
 *   actors: Record<string, { mood: string, look: number[] | null }>,
 *   fogSeconds: number,
 *   dustSeconds: number | null,
 *   wind: { strength: number, direction: number, push: number },
 *   fogSway: Record<string, number>,
 *   particleSeconds: number | null,
 *   lightning: number,
 *   grade: { tint: number[], strength: number } | null,
 *   focus?: import('./focus.js').SceneFocus | null,
 * }} SceneState `focus` is set by a player with depth of field on (see createScenePlayer's `setFocus`).
 */

/**
 * The picture of a composition at `timeMs`. With reduced motion the parts that `motion.reduced` keeps at rest show
 * the composition's `restAtMs` (see reducedMotionOf); actors still take the states their cues set.
 *
 * @param {import('./format.js').SceneDocument} scene
 * @param {'desktop' | 'portrait'} name
 * @param {number} timeMs
 * `ambientMs` (default `timeMs`) is the ambient time (see ambient.js): it drives the particles, the wind sway of layers
 * and fog, and the lightning (wrapped to the scene's duration); the camera, layer keys, actor states and fog drift keep
 * `timeMs`.
 *
 * @param {{ reducedMotion?: boolean, ambientMs?: number }} [options]
 * @returns {SceneState}
 */
export function stateAt(scene, name, timeMs, { reducedMotion = false, ambientMs = timeMs } = {}) {
  let composition = scene.compositions[name];
  let rest = composition.restAtMs ?? 0;
  let reduced = reducedMotion ? reducedMotionOf(scene) : null;
  let at = (part, still) => (reduced && reduced[part] === still ? rest : timeMs);
  let ambientAt = (part, still) => (reduced && reduced[part] === still ? rest : ambientMs);
  let flashAt = ambientMs >= 0 && ambientMs <= scene.durationMs ? ambientMs : ((ambientMs % scene.durationMs) + scene.durationMs) % scene.durationMs;
  let key = sampleKeys(composition.camera.keys, at('camera', 'rest'), {
    x: 0,
    y: 0,
    z: 0,
  });
  let wind = windOf(scene);
  let period = swayPeriodOf(scene);
  let layers = Object.fromEntries(scene.layers.map((layer) => {
    let { keys, opacity = 1 } = placed(scene, name, layer);
    let moved = sampleKeys(keys, at('layers', 'rest'), {
      dx: 0,
      dy: 0,
      opacity: 1,
      scaleY: 1,
    });
    let sway = layer.windSway ? swayOf(wind, period, layer.id, layer.windSway, ambientAt('layers', 'rest')) : 0;
    let [travelX, travelY] = layer.travel ? travelOffset(layer.travel, composition.place?.[layer.id]?.travel) : [0, 0];
    let state = {
      dx: (layer.windSway ? moved.dx + sway : moved.dx) + travelX,
      dy: moved.dy + travelY,
      opacity: opacity * moved.opacity,
    };
    if (moved.scaleY !== 1) state.scaleY = moved.scaleY;
    if (layer.swing || moved.rotation !== undefined) {
      let angle = layer.swing && reduced?.layers !== 'rest'
        ? swingRotation(swayOf(wind, period, layer.id, layer.swing.angle, ambientAt('layers', 'rest')))
        : 0;
      state.rotation = (moved.rotation ?? 0) + angle;
    }
    return [layer.id, state];
  }));
  let fogSway = Object.fromEntries((scene.atmosphere?.fog ?? []).map((fog) => [fog.id, fog.windSway
    ? swayOf(wind, period, fog.id, fog.windSway, ambientAt('fog', 'still'))
    : 0]));
  let dust = reduced?.dust === 'off' ? null : at('dust', 'still');
  let particles = reduced?.particles === 'off' ? null : ambientAt('particles', 'still');
  return {
    timeMs,
    camera: {
      x: key.x,
      y: key.y,
      z: key.z,
      focusDepth: composition.camera.focusDepth,
    },
    layers,
    actors: actorStatesAt(scene, timeMs),
    actorOffsets: Object.fromEntries(scene.actors.map((actor) => {
      let { keys } = placed(scene, name, actor);
      return [actor.id, sampleKeys(keys, at('layers', 'rest'), { dx: 0, dy: 0 })];
    })),
    fogSeconds: at('fog', 'still') / 1000,
    dustSeconds: dust === null ? null : dust / 1000,
    wind,
    fogSway,
    particleSeconds: particles === null ? null : particles / 1000,
    lightning: reducedMotion ? 0 : flashOf(scene, flashAt),
    grade: gradeOf(scene),
  };
}
