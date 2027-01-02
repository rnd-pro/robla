// The registered camera places the outer eye corners about 113 units apart.
// Sample the skin under the jaw, avoiding the shoulders outside that span.
const SIZE = 256;
const HALF = SIZE / 2;
const SPAN = 32;
const STEP = 512 / SIZE;
const MARGIN = 8;
const MAX_FIT = 22;

/** Measure the neck opening on the generated layers. No artwork is altered.
 * @param {ImageBitmap} bitmap
 * @param {boolean} bottom
 */
export function edgeProfile(bitmap, bottom) {
  let canvas = document.createElement('canvas');
  canvas.width = canvas.height = SIZE;
  let context = canvas.getContext('2d');
  context.drawImage(bitmap, 0, 0, SIZE, SIZE);
  let pixels = context.getImageData(0, 0, SIZE, SIZE).data;
  let profile = [];
  for (let x = HALF - SPAN; x <= HALF + SPAN; x++) {
    let edge = -1;
    for (let offset = 0; offset < SIZE; offset++) {
      let y = bottom ? SIZE - 1 - offset : offset;
      if (pixels[(y * SIZE + x) * 4 + 3] > 190) {
        edge = y * STEP;
        break;
      }
    }
    if (edge >= 0) profile.push(edge);
  }
  if (profile.length !== SPAN * 2 + 1) throw Error('Missing neck or jaw. Review the registered layers.');
  return profile;
}

/**
 * @param {number[]} neck
 * @param {number[]} jaw
 */
export function fitNeck(neck, jaw) {
  let offsets = neck.map((top, i) => jaw[i] - top).sort((a, b) => a - b);
  // Reject isolated edge noise. A shortfall outside the support of this
  // joint needs a regenerated neck, not an increasingly stretched collar.
  let overlap = offsets[Math.floor(.08 * offsets.length)];
  let lift = Math.max(0, MARGIN - overlap);
  if (lift > MAX_FIT) throw Error('Insufficient overlap. Regenerate the neck beneath the jaw.');
  return {
    overlap,
    lift,
    anchor: Math.max(...jaw),
  };
}
