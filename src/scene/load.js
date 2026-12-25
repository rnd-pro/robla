// Loading a scene document and its plate images for playback; an older version of the document is read as the
// current one (migrateScene).
import { avatarSha256 } from '../avatar/overrides.js';
import { migrateScene, validateScene } from './format.js';

/**
 * Loads and validates a scene document. `sha256` is the hash of its bytes (its revision; null without WebCrypto) and
 * `base` the URL its file references resolve against.
 *
 * @param {string | URL} url of scene.json
 * @returns {Promise<{ scene: import('./format.js').SceneDocument, sha256: string | null, base: URL }>}
 */
export async function loadScene(url) {
  let response = await fetch(url);
  if (!response.ok) throw new Error(`scene ${url}: HTTP ${response.status}`);
  let bytes = await response.arrayBuffer();
  let scene = migrateScene(JSON.parse(new TextDecoder().decode(bytes)));
  let { valid, errors } = validateScene(scene);
  if (!valid) throw new Error(`scene ${url}: ${errors.join('; ')}`);
  return {
    scene,
    sha256: await avatarSha256(bytes),
    base: new URL(response.url || String(url), globalThis.location?.href),
  };
}

/** @param {string} url */
export async function loadImage(url) {
  let image = new Image();
  image.crossOrigin = 'anonymous';
  image.src = url;
  await image.decode();
  return image;
}

/**
 * The pixel size an SVG plate is rasterised at: its layers' device width (see layerWidthsPx), capped by the texture
 * size and at least one pixel, keeping the proportions of the asset. Null for a raster plate.
 *
 * @param {import('./format.js').SceneImage} image
 * @param {number} widthPx
 * @param {number} maxTextureSize
 * @returns {{ width: number, height: number } | null}
 */
export function rasterSizeOf(image, widthPx, maxTextureSize) {
  if (!image.src.toLowerCase().endsWith('.svg')) return null;
  let width = Math.max(1, Math.min(maxTextureSize, Math.ceil(widthPx)));
  let height = Math.max(1, Math.min(maxTextureSize, Math.round(width * image.height / image.width)));
  return { width, height };
}

/**
 * Draws an SVG plate into a canvas of the given pixel size, so it is sharp at the size it is shown; loaded through an
 * Image, never inlined.
 *
 * @param {string} url
 * @param {{ width: number, height: number }} size
 * @returns {Promise<HTMLCanvasElement>}
 */
export async function loadSvgPlate(url, { width, height }) {
  let source = await loadImage(url);
  let canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  canvas.getContext('2d').drawImage(source, 0, 0, width, height);
  return canvas;
}

/**
 * The SVG plates whose raster is narrower than the layers need (see rasterSizeOf): asset id to the chosen image. A
 * raster that is already wide enough does not qualify, so a smaller canvas never reduces an SVG plate.
 *
 * @param {Map<string, import('./format.js').SceneImage>} choices the image each asset draws (see plateChoices)
 * @param {Map<string, number>} widths the device width each asset needs (see layerWidthsPx)
 * @param {number} maxTextureSize
 * @param {(id: string) => number} rasterWidthOf the current raster width of an asset
 * @returns {Map<string, import('./format.js').SceneImage>}
 */
export function undersizedSvgPlates(choices, widths, maxTextureSize, rasterWidthOf) {
  let short = new Map();
  for (let [id, image] of choices) {
    let size = rasterSizeOf(image, widths.get(id), maxTextureSize);
    if (size && size.width > rasterWidthOf(id)) short.set(id, image);
  }
  return short;
}
