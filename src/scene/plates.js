// The plate images of a scene for a canvas. An SVG plate is drawn at the device width its layers need, and drawn again
// when a larger canvas needs more of it (undersizedSvgPlates); a raster plate loads as it is.
import { layerWidthsPx, plateChoices, stageFit } from './geometry.js';
import { loadImage, loadSvgPlate, rasterSizeOf, undersizedSvgPlates } from './load.js';

/**
 * @param {{ url: (path: string) => string, maxTextureSize: number }} options `url` resolves a plate's path; the
 *   texture size caps an SVG raster.
 */
export function createPlateCache({ url, maxTextureSize }) {
  /** Decoded plate images by URL and size, so a scene that changes keeps the ones it still shows. */
  let decoded = new Map();
  let plateOf = (image, widthPx) => {
    let href = url(image.src);
    let size = rasterSizeOf(image, widthPx, maxTextureSize);
    let key = size ? `${href}#${size.width}x${size.height}` : href;
    if (!decoded.has(key)) {
      let load = size ? loadSvgPlate(href, size) : loadImage(href);
      decoded.set(key, load);
      load.then(
        () => {
          if (size) for (let old of [...decoded.keys()]) if (old !== key && old.startsWith(`${href}#`)) decoded.delete(old);
        },
        () => {
          if (decoded.get(key) === load) decoded.delete(key);
        },
      );
    }
    return decoded.get(key);
  };
  /**
   * The plate images a version of the scene needs for a canvas of this size, by asset id.
   *
   * @param {import('./format.js').SceneDocument} doc
   * @param {string} name the composition in use
   * @param {number} width
   * @param {number} height
   */
  let platesOf = async (doc, name, width, height) => {
    let fit = stageFit(doc.compositions[name].stage, width, height);
    let widths = layerWidthsPx(doc, name, fit);
    let choices = plateChoices(doc, name, fit, maxTextureSize);
    return new Map(await Promise.all([...choices].map(async ([id, image]) => [id, await plateOf(image, widths.get(id))])));
  };
  /**
   * The SVG plates of the shown images that are too narrow for a canvas of this size, drawn again at the size needed.
   * Resolves to the new images by asset id, empty when nothing is too narrow. A failed raster keeps the old plate.
   *
   * @param {import('./format.js').SceneDocument} doc
   * @param {string} name
   * @param {number} width
   * @param {number} height
   * @param {Map<string, any>} shown the images on screen, by asset id
   * @returns {Promise<Map<string, HTMLCanvasElement>>}
   */
  let reraster = async (doc, name, width, height, shown) => {
    let fit = stageFit(doc.compositions[name].stage, width, height);
    let widths = layerWidthsPx(doc, name, fit);
    let short = undersizedSvgPlates(plateChoices(doc, name, fit, maxTextureSize), widths, maxTextureSize, (id) => shown.get(id)?.width ?? 0);
    try {
      return new Map(await Promise.all([...short].map(async ([id, image]) => [id, await plateOf(image, widths.get(id))])));
    } catch (error) {
      console.error(`scene: an SVG plate could not be drawn at ${width}x${height}; it keeps its previous size (${error.message})`);
      return new Map();
    }
  };
  return {
    platesOf,
    reraster,
  };
}
