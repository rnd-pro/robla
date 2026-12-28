import { compositionFor, DEFAULT_PORTRAIT_ASPECT } from '../../scene/format.js';
import { createParameters } from '../../scene/parameters.js';
import { createPlateCache } from '../../scene/plates.js';
import { FRAME_VIEWS, rehearseFrame } from '../frame-rehearsal.js';

/**
 * The document the stage shows: the parameters at their defaults, with the kept preview values, written into a copy.
 * The stage eases toward these values; the outline and the hit test read the goals, which need no layout read.
 *
 * @param {any} doc
 * @param {Record<string, number>} values the kept preview values, by parameter id
 */
export function shownOf(doc, values) {
  let copy = structuredClone(doc);
  let defaults = Object.fromEntries((copy.parameters ?? []).map(({ id, default: value }) => [id, value]));
  let parameters = createParameters(copy);
  parameters.set({
    ...defaults,
    ...values,
  }, true);
  parameters.write();
  return copy;
}

/**
 * The player picks its camera by viewport aspect. Both cameras may share a landscape world.
 * @param {import('../../scene/format.js').SceneDocument} doc
 * @param {string} composition
 * @param {number[] | null} screen
 */
export function previewSize(doc, composition, screen) {
  let { width, height } = doc.compositions[composition].stage;
  for (let size of [screen, [width, height], ...FRAME_VIEWS]) {
    if (size && compositionFor(doc, size[0], size[1]) === composition) return size;
  }
  let limit = doc.compositions.portrait.maxAspect ?? DEFAULT_PORTRAIT_ASPECT;
  return [limit * (composition === 'portrait' ? 0.9 : 1.1), 1];
}

function maskOf(image, canvas, context) {
  let { width, height } = image;
  canvas.width = width;
  canvas.height = height;
  context.drawImage(image, 0, 0);
  let pixels = context.getImageData(0, 0, width, height).data;
  let alpha = new Uint8Array(width * height);
  for (let i = 0; i < alpha.length; i++) alpha[i] = pixels[i * 4 + 3];
  return {
    width,
    height,
    alpha,
  };
}

/**
 * Reuse the runtime's asset choices and decode each alpha plane once per rehearsal.
 * @param {import('../../scene/format.js').SceneDocument} doc
 * @param {string} filesUrl
 * @param {number} maxTextureSize
 */
export async function rehearseEdges(doc, filesUrl, maxTextureSize) {
  let cache = createPlateCache({
    url: (path) => {
      let url = new URL(path, filesUrl);
      if (!url.href.startsWith(filesUrl)) throw new Error('Expected a local scene plate');
      return url.href;
    },
    maxTextureSize,
  });
  let canvas = document.createElement('canvas');
  let context = canvas.getContext('2d', { willReadFrequently: true });
  if (!context) throw new Error('Cannot read scene transparency');
  let decoded = new WeakMap();
  let results = [];
  for (let [width, height] of FRAME_VIEWS) {
    let name = compositionFor(doc, width, height);
    let images = await cache.platesOf(doc, name, width, height);
    let masks = new Map();
    for (let [id, image] of images) {
      if (!decoded.has(image)) decoded.set(image, maskOf(image, canvas, context));
      masks.set(id, decoded.get(image));
    }
    let [report] = rehearseFrame(doc, [[width, height]], masks);
    results.push(report);
    await new Promise((resolve) => requestAnimationFrame(resolve));
  }
  return results;
}
