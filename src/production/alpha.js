// The alpha noise of generated images. Faint alpha up to the generator's baseline is in nearly every image and the
// build tools clean it; faint specks over the baseline are a defect of a layer the rig draws (`layer.alpha-noise`).

/**
 * The image generator's baseline noise: faint alpha up to this value (20/255) is in nearly every generated image. It is
 * no defect and needs no regeneration or waiver; the build tools clean it to zero (alpha <= 20 -> 0) and a person looks
 * once at the assembled rig. Noise above it, or noise visible in the rig, is a defect (`layer.alpha-noise`).
 */
export const ALPHA_NOISE_MAX = 20;
/** Alpha at or over this counts as solid. */
export const ALPHA_SOLID = 240;
/** Islands of alpha over the baseline smaller than this (pixels) are specks, as `dropSpecks` of the build tools. */
export const SPECK_PIXELS = 50;
/** A speck with a pixel at or over this alpha is drawn content (a glint, a dot), not noise. */
export const SPECK_CONTENT_ALPHA = 128;

const cleanedImages = new WeakMap();

/** A copy with the alpha the build tools load (generatedLayers): noise to 0, near-opaque to 255; cached per image. */
export function cleaned(image) {
  if (!cleanedImages.has(image)) cleanedImages.set(image, cleanCopy(image));
  return cleanedImages.get(image);
}

function cleanCopy(image) {
  let data = Uint8Array.from(image.data);
  for (let i = 3; i < data.length; i += 4) {
    if (data[i] <= ALPHA_NOISE_MAX) data[i] = 0;
    else if (data[i] >= ALPHA_SOLID) data[i] = 255;
  }
  return {
    width: image.width,
    height: image.height,
    data,
  };
}

/**
 * The alpha noise of a generated image as it comes from the generator: `faint` pixels of the baseline (alpha 1..20,
 * anywhere), `specks` pixels of faint specks over it (islands of alpha over 20, 8-connected, under `SPECK_PIXELS`
 * pixels, none of them at `SPECK_CONTENT_ALPHA` or over), and `max`, the highest alpha of either. Soft edges, hair
 * wisps and shadows belong to larger islands and are not noise.
 *
 * @param {{ width: number, height: number, data: Uint8Array }} image
 * @returns {{ faint: number, specks: number, max: number }}
 */
export function alphaNoise({ width, height, data }) {
  let pixels = width * height;
  let alphaAt = (p) => data[p * 4 + 3];
  let faint = 0;
  let max = 0;
  for (let p = 0; p < pixels; p += 1) {
    let alpha = alphaAt(p);
    if (alpha > 0 && alpha <= ALPHA_NOISE_MAX) {
      faint += 1;
      max = Math.max(max, alpha);
    }
  }
  let seen = new Uint8Array(pixels);
  let stack = new Int32Array(pixels);
  let specks = 0;
  for (let start = 0; start < pixels; start += 1) {
    if (seen[start] || alphaAt(start) <= ALPHA_NOISE_MAX) continue;
    seen[start] = 1;
    stack[0] = start;
    let top = 1;
    let size = 0;
    let peak = 0;
    while (top) {
      let p = stack[--top];
      size += 1;
      peak = Math.max(peak, alphaAt(p));
      let x = p % width;
      let y = (p - x) / width;
      for (let ny = Math.max(0, y - 1); ny <= Math.min(height - 1, y + 1); ny += 1) {
        for (let nx = Math.max(0, x - 1); nx <= Math.min(width - 1, x + 1); nx += 1) {
          let q = ny * width + nx;
          if (seen[q] || alphaAt(q) <= ALPHA_NOISE_MAX) continue;
          seen[q] = 1;
          stack[top++] = q;
        }
      }
    }
    if (size >= SPECK_PIXELS || peak >= SPECK_CONTENT_ALPHA) continue;
    specks += size;
    max = Math.max(max, peak);
  }
  return {
    faint,
    specks,
    max,
  };
}

/**
 * The recorded measures name the baseline they were taken on, so a passport from another baseline is measured again.
 *
 * @param {{ faint: number, specks: number, max: number }} noise from `alphaNoise`
 */
export const noiseMeasures = (noise) => ({
  noise: noise.faint + noise.specks,
  noiseSpecks: noise.specks,
  noiseMax: noise.max,
  noiseBaseline: ALPHA_NOISE_MAX,
});

/**
 * The noise finding of a passport from its recorded measures: noise over the generator's baseline is a defect of a
 * layer the rig draws; the baseline itself is not.
 *
 * @param {any} passport
 * @param {boolean} layer
 * @returns {{ check: string, subject: string, message: string }[]}
 */
export function noiseFindings({ file, alpha }, layer) {
  if (!layer || !(alpha?.noiseMax > ALPHA_NOISE_MAX)) return [];
  return [
    {
      check: 'layer.alpha-noise',
      subject: file,
      message: `${file}: ${alpha.noiseSpecks} pixels of faint specks up to alpha ${alpha.noiseMax}/255, over the generator's baseline of ${ALPHA_NOISE_MAX}/255; clean them or regenerate`,
    },
  ];
}
