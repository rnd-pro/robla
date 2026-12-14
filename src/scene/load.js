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
