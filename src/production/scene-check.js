// File checks of a scene folder (`robla-scene-v1`): what the document says against the files beside it, and the
// acceptance gates of a finished scene. Findings carry a severity: `hard` (the scene does not play as written),
// `gate` (it plays, but may not be accepted as it is) and `advisory`. The document's own rules are validateScene's.
import { existsSync, readFileSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';

import { pickAtlas } from '../avatar/avatar.js';
import { resolveGestures, resolveMoods } from '../avatar/moods.js';
import { sha256Hex } from '../hash.js';
import { actorRect, layerRect, nearestScale, plateChoices, stageFit } from '../scene/geometry.js';
import { SCENE_COMPOSITIONS, migrateScene, placed, sceneShowErrors, validateScene } from '../scene/format.js';
import { createParameters } from '../scene/parameters.js';
import { stateAt } from '../scene/timeline.js';
import { rehearseFrame } from './frame-rehearsal.js';

export const SCENE_FILE = 'scene.json';
/** Initial transfer of a composition's files at its reference viewport, in bytes (advisory until measured). */
export const SCENE_BUDGET_BYTES = Object.freeze({
  desktop: 6e6,
  portrait: 3e6,
});
/** The viewports the budget is reckoned at, in device pixels: 1440x900 at 2x, and 390x844 at 3x. */
const REFERENCE_BUFFERS = Object.freeze({
  desktop: Object.freeze([2880, 1800]),
  portrait: Object.freeze([1170, 2532]),
});
/** Largest difference of a variant's proportions from its asset's. */
const VARIANT_TOLERANCE = 0.01;
/** How often the crossing check samples the timeline. */
const CROSSING_STEP_MS = 100;

/**
 * @typedef {{
 *   id: string,
 *   severity: 'hard' | 'gate' | 'advisory',
 *   message: string,
 *   path?: string,
 * }} SceneFinding
 */

/**
 * The pixel size of an SVG document from its root element: numeric width and height, else its viewBox.
 *
 * @param {Uint8Array} bytes
 * @returns {{ width: number, height: number } | null}
 */
function svgSize(bytes) {
  let text = new TextDecoder().decode(bytes).replace(/<!--[\s\S]*?-->/g, '');
  let root = /<svg\b[^>]*>/i.exec(text);
  if (!root) return null;
  let attribute = (name) => new RegExp(`\\s${name}\\s*=\\s*["']([^"']*)["']`, 'i').exec(root[0])?.[1] ?? '';
  let length = /^\s*(\d+(?:\.\d+)?)(?:px)?\s*$/i;
  let [width, height] = length.test(attribute('width')) && length.test(attribute('height'))
    ? [parseFloat(attribute('width')), parseFloat(attribute('height'))]
    : attribute('viewBox').trim().split(/[\s,]+/).slice(2, 4).map(Number);
  let size = { width: Math.round(width), height: Math.round(height) };
  return size.width > 0 && size.height > 0 ? size : null;
}

/**
 * The pixel size of a PNG, WebP or SVG file from its header or root element; null for any other format.
 *
 * @param {Uint8Array} bytes
 * @returns {{ width: number, height: number } | null}
 */
export function imageSize(bytes) {
  if (new TextDecoder().decode(bytes.subarray(0, 512)).trimStart().startsWith('<')) return svgSize(bytes);
  let view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let text = (from, length) => String.fromCharCode(...bytes.subarray(from, from + length));
  if (bytes.length >= 24 && text(1, 3) === 'PNG') return {
    width: view.getUint32(16),
    height: view.getUint32(20),
  };
  if (bytes.length < 30 || text(0, 4) !== 'RIFF' || text(8, 4) !== 'WEBP') return null;
  let chunk = text(12, 4);
  let uint24 = (at) => bytes[at] | (bytes[at + 1] << 8) | (bytes[at + 2] << 16);
  let formats = {
    'VP8 ': () => ({
      width: view.getUint16(26, true) & 0x3fff,
      height: view.getUint16(28, true) & 0x3fff,
    }),
    VP8L: () => {
      let bits = view.getUint32(21, true);
      return {
        width: (bits & 0x3fff) + 1,
        height: ((bits >> 14) & 0x3fff) + 1,
      };
    },
    VP8X: () => ({
      width: uint24(24) + 1,
      height: uint24(27) + 1,
    }),
  };
  return formats[chunk]?.() ?? null;
}

/** Reads a file of the scene folder; null when it is missing. */
function readInside(folder, path) {
  let file = join(folder, path);
  return existsSync(file) && statSync(file).isFile() ? readFileSync(file) : null;
}

function assetFindings(folder, scene, add) {
  scene.assets.forEach((asset, index) => {
    let path = `assets[${index}]`;
    if (asset.origin === 'placeholder') add('asset.placeholder', 'gate', `asset "${asset.id}" is a placeholder`, path);
    for (let [image, where] of [[asset, path], ...(asset.variants ?? []).map((variant, k) => [variant, `${path}.variants[${k}]`])]) {
      let bytes = readInside(folder, image.src);
      if (!bytes) {
        add('asset.missing', 'hard', `${image.src} is missing`, where);
        continue;
      }
      let size = imageSize(bytes);
      if (!size) add('asset.format', 'hard', `${image.src} is not a PNG, WebP or SVG image`, where);
      else if (size.width !== image.width || size.height !== image.height) {
        add('asset.size', 'hard', `${image.src} is ${size.width}x${size.height}, the scene says ${image.width}x${image.height}`, where);
      }
      if (image !== asset && Math.abs((image.height / image.width) / (asset.height / asset.width) - 1) > VARIANT_TOLERANCE) {
        add('asset.variant', 'hard', `${image.src} does not keep the proportions of ${asset.src}`, where);
      }
      if (image !== asset) continue;
      if (!asset.sha256) add('asset.unpinned', 'gate', `asset "${asset.id}" has no sha256`, where);
      else if (sha256Hex(bytes) !== asset.sha256) add('asset.changed', 'gate', `${asset.src} changed since it was registered`, where);
    }
  });
}

/** Each sound clip's file is in the folder and is the one it was registered with. */
function soundFindings(folder, scene, add) {
  (scene.sound?.clips ?? []).forEach((clip, index) => {
    let path = `sound.clips[${index}]`;
    if (clip.origin === 'placeholder') add('sound.placeholder', 'gate', `sound clip "${clip.id}" is a placeholder`, path);
    let bytes = readInside(folder, clip.src);
    if (!bytes) add('sound.missing', 'hard', `${clip.src} is missing`, path);
    else if (!clip.sha256) add('sound.unpinned', 'gate', `sound clip "${clip.id}" has no sha256`, path);
    else if (sha256Hex(bytes) !== clip.sha256) add('sound.changed', 'gate', `${clip.src} changed since it was registered`, path);
  });
}

/** Rule 10: each actor's avatar.json is the one it was placed with; its mood and gesture cues name what it has. */
function actorFindings(folder, scene, add) {
  let avatars = new Map();
  scene.actors.forEach((actor, index) => {
    let path = `actors[${index}]`;
    let bytes = readInside(folder, actor.src);
    if (!bytes) {
      add('actor.missing', 'hard', `${actor.src} is missing`, path);
      return;
    }
    let avatar = JSON.parse(bytes.toString('utf8'));
    avatars.set(actor.id, {
      avatar,
      dir: dirname(join(folder, actor.src)),
      bytes: bytes.length,
    });
    if (avatar.id !== actor.avatar) add('actor.avatar', 'hard', `${actor.src} is avatar "${avatar.id}", not "${actor.avatar}"`, path);
    if (!actor.sha256) add('actor.unpinned', 'gate', `actor "${actor.id}" has no sha256`, path);
    else if (sha256Hex(bytes) !== actor.sha256) add('actor.changed', 'gate', `avatar of "${actor.id}" changed since it was placed`, path);
  });
  (scene.cues ?? []).forEach((cue, index) => {
    let avatar = avatars.get(cue.actor)?.avatar;
    if (!avatar) return;
    let gestures = Object.keys(resolveGestures(avatar).custom);
    if (avatar.parameters?.some((parameter) => parameter.id === 'arm.r')) gestures.push('wave');
    let known = {
      mood: Object.keys(resolveMoods(avatar)),
      gesture: gestures,
    }[cue.kind];
    if (known && !known.includes(/** @type {string} */ (cue.value))) {
      add(`cue.${cue.kind}`, 'hard', `"${cue.actor}" has no ${cue.kind} "${cue.value}"`, `cues[${index}]`);
    }
  });
  return avatars;
}

/** Rule 13: at rest, a nearer layer or the stage's bottom edge covers the middle half of each actor's bottom line. */
function bottomCutFindings(scene, avatars, uncut, add) {
  for (let name of SCENE_COMPOSITIONS) {
    let composition = scene.compositions[name];
    let state = stateAt(scene, name, composition.restAtMs ?? 0);
    for (let actor of scene.actors) {
      let canvas = avatars.get(actor.id)?.avatar.canvas;
      if (!canvas || uncut.includes(actor.id)) continue;
      let rect = actorRect(scene, name, actor, canvas, state);
      let bottom = rect.y + rect.height;
      let left = rect.x + rect.width / 4;
      let right = rect.x + (rect.width * 3) / 4;
      let covered = bottom >= composition.stage.height || scene.layers.some((layer) => {
        let at = placed(scene, name, layer);
        if (at.depth >= actor.depth || state.layers[layer.id].opacity <= 0) return false;
        let cover = layerRect(scene, name, layer, state);
        return cover.x <= left && cover.x + cover.width >= right && cover.y < bottom && cover.y + cover.height >= bottom;
      });
      if (!covered) add('actor.bottom-cut', 'gate', `the bottom line of "${actor.id}" shows at rest in the ${name} composition`, `actors[${scene.actors.indexOf(actor)}]`);
    }
  }
}

/** Rule 14: a crossing layer passes over its actor at some time, in every composition. */
function crossingFindings(scene, avatars, add) {
  scene.layers.forEach((layer, index) => {
    let actor = scene.actors.find((item) => item.id === layer.crossing);
    let canvas = actor && avatars.get(actor.id)?.avatar.canvas;
    if (!canvas) return;
    for (let name of SCENE_COMPOSITIONS) {
      let crosses = false;
      for (let t = 0; t <= scene.durationMs && !crosses; t += CROSSING_STEP_MS) {
        let state = stateAt(scene, name, t);
        let a = layerRect(scene, name, layer, state);
        let b = actorRect(scene, name, actor, canvas, state);
        crosses = a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
      }
      if (!crosses) add('layer.crossing', 'gate', `"${layer.id}" never crosses "${actor.id}" in the ${name} composition`, `layers[${index}]`);
    }
  });
}

/** Rule 15: the files a composition loads at its reference viewport, against its budget; posters present. */
function budgetFindings(folder, scene, avatars, add) {
  let size = (path) => (path ? readInside(folder, path)?.length ?? 0 : 0);
  let totals = {};
  for (let name of SCENE_COMPOSITIONS) {
    let [width, height] = REFERENCE_BUFFERS[name];
    let composition = scene.compositions[name];
    let fit = stageFit(composition.stage, width, height);
    let poster = scene.fallback?.posters?.[name];
    if (!poster || !size(poster)) add('poster.missing', 'advisory', `no poster for the ${name} composition`, `fallback.posters.${name}`);
    let bytes = size(SCENE_FILE) + size(poster);
    for (let image of plateChoices(scene, name, fit).values()) bytes += size(image.src);
    for (let actor of scene.actors) {
      let loaded = avatars.get(actor.id);
      if (!loaded) continue;
      let at = placed(scene, name, actor);
      let tall = at.height * fit.scale * nearestScale(composition, at.depth);
      let atlas = pickAtlas(loaded.avatar.atlas, { pixelsPerUnit: tall / loaded.avatar.canvas.height });
      bytes += loaded.bytes + (readInside(loaded.dir, atlas.file)?.length ?? 0);
    }
    totals[name] = bytes;
    if (bytes > SCENE_BUDGET_BYTES[name]) {
      add('budget.transfer', 'advisory', `the ${name} composition loads ${bytes} bytes, over ${SCENE_BUDGET_BYTES[name]}`, `compositions.${name}`);
    }
  }
  return totals;
}

/**
 * Checks a scene folder: scene.json against validateScene, then its files (rules 9 to 15 of the format). With `show`,
 * the tour that references the scene, its line cues are checked against the tour's cast and turns too. `uncut` lists
 * actors known to have no bottom cut (an editor that reads the atlas alpha knows); every other actor is checked as if
 * it had one.
 *
 * @param {string} folder
 * @param {{ show?: { cast: { id: string }[], turns: Map<string, { persona?: string }> } | null, uncut?: string[] }} [options]
 * @returns {{ scene: any, sha256: string | null, findings: SceneFinding[], transferBytes: Record<string, number> }}
 */
export function checkSceneFolder(folder, { show = null, uncut = [] } = {}) {
  let findings = [];
  /** @type {(id: string, severity: SceneFinding['severity'], message: string, path?: string) => void} */
  let add = (id, severity, message, path) => findings.push({
    id,
    severity,
    message,
    ...(path ? { path } : {}),
  });
  let bytes = readInside(folder, SCENE_FILE);
  if (!bytes) {
    add('scene.missing', 'hard', `${SCENE_FILE} is missing`);
    return {
      scene: null,
      sha256: null,
      findings,
      transferBytes: {},
    };
  }
  let scene = null;
  try {
    scene = migrateScene(JSON.parse(bytes.toString('utf8')));
  } catch (error) {
    add('scene.json', 'hard', `${SCENE_FILE} is not JSON: ${error.message}`);
  }
  let { valid, errors } = scene ? validateScene(scene) : {
    valid: false,
    errors: [],
  };
  for (let error of errors) add('scene.invalid', 'hard', error);
  let transferBytes = {};
  if (valid) {
    assetFindings(folder, scene, add);
    soundFindings(folder, scene, add);
    let avatars = actorFindings(folder, scene, add);
    if (show) for (let error of sceneShowErrors(scene, show)) add('cue.line', 'hard', error);
    let judged = structuredClone(scene);
    createParameters(judged).write();
    bottomCutFindings(judged, avatars, uncut, add);
    crossingFindings(judged, avatars, add);
    for (let view of rehearseFrame(judged)) {
      if (!view.gaps.length) continue;
      let at = view.gaps[0].time;
      let size = view.width + '×' + view.height;
      let misses = view.gaps.length + ' of ' + view.samples + ' poses';
      add('camera.frame', 'advisory',
        `${view.name} ${size} at ${at} ms: a corner lies outside all visible plates in ${misses}`);
    }
    transferBytes = budgetFindings(folder, scene, avatars, add);
  }
  return {
    scene,
    sha256: sha256Hex(bytes),
    findings,
    transferBytes,
  };
}
