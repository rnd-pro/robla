// A scene's sound as pure functions of its document and time, as timeline.js is for its picture: the one-shots a pass
// plays between two times, the loops that sound at a time and how far their window fades them, where each source is
// on the stage, and how the camera hears it (pan, gain and air). Seeded per scene, source and pass, so a seek or a
// replay hears the same birds at the same times, with the same clips, gains and pitches, as playing there did.
import { createRandom } from '../player/visual/soundscape-score.js';
import { placed } from './format.js';
import { project } from './geometry.js';
import { SOUND_DEFAULTS } from './sound-format.js';

/** How far left and right a source at the stage edge is panned (1 would be one speaker alone). */
export const PAN_WIDTH = 0.85;
/** The low-pass cut-off of a source at its range or nearer; farther, it falls toward MIN_AIR_HZ. */
const AIR_HZ = 18000;
const MIN_AIR_HZ = 1500;
/** The nearest a source counts as, in depth units, so a source at the camera does not divide by zero. */
const MIN_DISTANCE = 0.05;
/** Where on an actor a bound source sits: this share of its height above its bottom line. */
const ACTOR_SOUND_HEIGHT = 0.55;

const clamp = (value, low, high) => Math.min(high, Math.max(low, value));
const between = ([low, high], share) => low + (high - low) * share;

/**
 * A source's window on the scene's timeline, in ms.
 *
 * @param {import('./format.js').SceneDocument} scene
 * @param {import('./format.js').SceneSoundSource} source
 */
export function windowOf(scene, source) {
  return {
    fromMs: source.fromMs ?? 0,
    toMs: source.toMs ?? scene.durationMs,
  };
}

/**
 * Whether a source's window is the whole of a looping scene: it then sounds on from pass to pass, with no fade at the
 * scene's wrap.
 *
 * @param {import('./format.js').SceneDocument} scene
 * @param {import('./format.js').SceneSoundSource} source
 */
export function spansScene(scene, source) {
  let { fromMs, toMs } = windowOf(scene, source);
  return Boolean(scene.loop) && fromMs === 0 && toMs === scene.durationMs;
}

/** The plays of each source and pass, computed once per document. */
let memo = new WeakMap();

/**
 * The one-shots a source plays in one pass of the scene, in time order: a `random` source at seeded intervals of its
 * `every` within its window, an `at` source at its times, a `start` source that does not loop once at its window's
 * start. Each play has its clip, gain (the source's, varied by `vary.gain`) and playback rate (`vary.pitch`).
 *
 * @param {import('./format.js').SceneDocument} scene
 * @param {import('./format.js').SceneSoundSource} source
 * @param {number} pass the pass of a looping scene, from 0
 * @returns {{ source: string, atMs: number, clip: string, gain: number, rate: number }[]}
 */
export function playsOf(scene, source, pass) {
  let bySource = memo.get(scene) ?? new Map();
  memo.set(scene, bySource);
  let key = `${source.id}:${pass}`;
  if (bySource.has(key)) return bySource.get(key);
  let random = createRandom(`${scene.id}:${source.id}:${pass}`);
  let { fromMs, toMs } = windowOf(scene, source);
  let times = {
    start: () => (source.loop ? [] : [fromMs]),
    at: () => [...source.times].sort((a, b) => a - b),
    random: () => {
      let found = [];
      for (let atMs = fromMs + random() * source.every[0]; atMs < toMs; atMs += between(source.every, random())) found.push(atMs);
      return found;
    },
    gesture: () => [],
  }[source.trigger]();
  let last = -1;
  let plays = times.map((atMs) => {
    // Three draws per play whatever the source sets, so changing `vary` never moves the other plays.
    let [pick, gain, pitch] = [random(), random(), random()];
    let index = Math.floor(pick * source.clips.length);
    if (index === last && source.clips.length > 1) index = (index + 1) % source.clips.length;
    last = index;
    return {
      source: source.id,
      atMs: Math.round(atMs),
      clip: source.clips[index],
      gain: (source.gain ?? 1) * between(source.vary?.gain ?? [1, 1], gain),
      rate: between(source.vary?.pitch ?? [1, 1], pitch),
    };
  });
  bySource.set(key, plays);
  return plays;
}

/**
 * The one-shots of every source from `fromMs` (included) to `toMs` (excluded) of a pass, in time order.
 *
 * @param {import('./format.js').SceneDocument} scene
 * @param {number} fromMs
 * @param {number} toMs
 * @param {number} pass
 */
export function soundPlaysBetween(scene, fromMs, toMs, pass) {
  return (scene.sound?.sources ?? [])
    .flatMap((source) => playsOf(scene, source, pass))
    .filter((play) => play.atMs >= fromMs && play.atMs < toMs)
    .sort((a, b) => a.atMs - b.atMs);
}

/**
 * The looping sources that sound at a scene time, each with its window's fade level then (0..1): it rises over
 * `fadeInMs` after the window opens and falls over `fadeOutMs` before it closes, except at the wrap of a source that
 * spans a looping scene.
 *
 * @param {import('./format.js').SceneDocument} scene
 * @param {number} timeMs
 * @returns {{ source: import('./format.js').SceneSoundSource, level: number }[]}
 */
export function loopsAt(scene, timeMs) {
  return (scene.sound?.sources ?? []).flatMap((source) => {
    if (source.trigger !== 'start' || !source.loop) return [];
    let { fromMs, toMs } = windowOf(scene, source);
    if (timeMs < fromMs || timeMs >= toMs) return [];
    if (spansScene(scene, source)) return [{
      source,
      level: 1,
    }];
    let rise = source.fadeInMs ?? SOUND_DEFAULTS.fadeInMs;
    let fall = source.fadeOutMs ?? SOUND_DEFAULTS.fadeOutMs;
    let level = Math.min(rise ? (timeMs - fromMs) / rise : 1, fall ? (toMs - timeMs) / fall : 1);
    return [{
      source,
      level: clamp(level, 0, 1),
    }];
  });
}

/**
 * Where in its clip a loop is at an elapsed time: a source that spans a looping scene runs on through the passes,
 * any other starts its clip at its window's start.
 *
 * @param {import('./format.js').SceneDocument} scene
 * @param {import('./format.js').SceneSoundSource} source
 * @param {number} elapsedMs scene time not wrapped (see createScenePlayer)
 * @param {number} clipMs
 */
export function loopOffsetMs(scene, source, elapsedMs, clipMs) {
  let into = spansScene(scene, source) ? elapsedMs : sceneTimeOf(scene, elapsedMs) - windowOf(scene, source).fromMs;
  return ((into % clipMs) + clipMs) % clipMs;
}

/** @param {import('./format.js').SceneDocument} scene @param {number} elapsedMs */
const sceneTimeOf = (scene, elapsedMs) => (scene.loop ? ((elapsedMs % scene.durationMs) + scene.durationMs) % scene.durationMs : elapsedMs);

/**
 * Where a source is on a composition's stage at rest, in stage units and depth: its `at` point (with the
 * composition's `place` override of x and y), the middle of the layer it binds, or a point on the actor it binds;
 * null for a source without a place (heard in the middle, at its own level).
 *
 * @param {import('./format.js').SceneDocument} scene
 * @param {'desktop' | 'portrait'} name
 * @param {import('./format.js').SceneSoundSource} source
 * @returns {{ x: number, y: number, depth: number } | null}
 */
export function sourcePoint(scene, name, source) {
  if (source.at) {
    let { x, y } = placed(scene, name, {
      id: source.id,
      x: source.at.x,
      y: source.at.y,
    });
    return {
      x,
      y,
      depth: source.at.depth,
    };
  }
  let actor = scene.actors.find((item) => item.id === source.bind);
  if (actor) {
    let at = placed(scene, name, actor);
    return {
      x: at.x,
      y: at.bottom - at.height * ACTOR_SOUND_HEIGHT,
      depth: at.depth,
    };
  }
  let layer = scene.layers.find((item) => item.id === source.bind);
  if (!layer) return null;
  let at = placed(scene, name, layer);
  let asset = scene.assets.find((item) => item.id === layer.asset);
  return {
    x: at.x + at.width / 2,
    y: at.y + (at.width * (asset?.height ?? 0)) / (asset?.width || 1) / 2,
    depth: at.depth,
  };
}

/**
 * How the camera hears a source at a point: its pan from where the camera shows it across the stage (beyond the
 * edge it stays at the side and fades), and, with a `range`, its gain (full within range of the camera's depth,
 * falling with distance beyond) and its air (high frequencies fade with distance).
 *
 * @param {{ x: number, y: number, depth: number } | null} point
 * @param {{ x: number, y: number, z: number, focusDepth: number }} camera
 * @param {{ width: number, height: number }} stage
 * @param {number} [range] depth units
 * @returns {{ pan: number, gain: number, airHz: number }}
 */
export function hearing(point, camera, stage, range) {
  if (!point) return {
    pan: 0,
    gain: 1,
    airHz: AIR_HZ,
  };
  let shown = project({
    ...point,
    width: 0,
    height: 0,
  }, camera, stage);
  let across = (shown.x - stage.width / 2) / (stage.width / 2);
  let offStage = Math.max(0, Math.abs(across) - 1);
  let near = range ? Math.min(1, range / Math.max(MIN_DISTANCE, point.depth - camera.z)) : 1;
  return {
    pan: clamp(across, -1, 1) * PAN_WIDTH,
    gain: near / (1 + offStage * 2),
    airHz: range ? Math.max(MIN_AIR_HZ, AIR_HZ * near ** 1.5) : AIR_HZ,
  };
}
