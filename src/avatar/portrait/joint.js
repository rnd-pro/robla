// The registered camera places the outer eye corners about 113 units apart.
// Sample the skin under the jaw, avoiding the shoulders outside that span.
const SIZE = 256;
const HALF = SIZE / 2;
const SPAN = 32;
const OUTER = 40;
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
  for (let x = HALF - OUTER; x <= HALF + OUTER; x++) {
    let edge = -1;
    for (let offset = 0; offset < SIZE; offset++) {
      let y = bottom ? SIZE - 1 - offset : offset;
      if (pixels[(y * SIZE + x) * 4 + 3] > 190) {
        edge = y * STEP;
        break;
      }
    }
    if (edge < 0 && Math.abs(x - HALF) <= SPAN) {
      throw Error('Missing neck or jaw. Review the registered layers.');
    }
    profile.push(edge);
  }
  return profile;
}

/**
 * @param {number[]} neck
 * @param {number[]} jaw
 */
export function fitNeck(neck, jaw) {
  let centre = Math.floor(neck.length / 2);
  let overlaps = neck.map((top, i) => jaw[i] - top);
  let offsets = overlaps.slice(centre - SPAN, centre + SPAN + 1).sort((a, b) => a - b);
  // Reject isolated edge noise. A shortfall outside the support of this
  // joint needs a regenerated neck, not an increasingly stretched collar.
  let overlap = offsets[Math.floor(.08 * offsets.length)];
  let lift = Math.max(0, MARGIN - overlap);
  if (lift > MAX_FIT) throw Error('Insufficient overlap. Regenerate the neck beneath the jaw.');
  // A wide neck can end beyond the central band. Stop at the drop onto
  // the shoulder. Only extend support where the tapered fit would expose skin.
  let wing = direction => {
    if (!lift) return 0;
    let last = centre + direction * SPAN;
    for (let step = SPAN + 1; step <= centre; step++) {
      let next = centre + direction * step;
      if (neck[next] < 0 || jaw[next] < 0 || neck[next] - neck[last] > MARGIN) break;
      last = next;
    }
    let radius = Math.abs(last - centre) * STEP;
    // Match the resting support smoothstep in surfaceVertex.
    let t = Math.max(0, Math.min(1, (radius - 62) / 24));
    let tapered = lift * (1 - t * t * (3 - 2 * t));
    return overlaps[last] + tapered < MARGIN / 2 ? neck[last] : 0;
  };
  return {
    left: wing(-1),
    right: wing(1),
    overlap,
    lift,
    anchor: Math.max(...jaw),
  };
}
