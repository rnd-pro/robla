// The contrast mask of a raster layer for inner parallax: how far each pixel follows the layer's motion offset. Lines
// inside the layer (hair strands, cloth folds) follow most, flat areas and the silhouette little, and the weight grows
// from the layer's root (the top of a lock, the seam of a garment). Pure functions: no DOM.

const smoothstep = (a, b, v) => {
  const t = Math.min(1, Math.max(0, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** Three passes of a separable box blur of radius `r`, close to a gaussian, in place. */
function blur(field, width, height, r) {
  const temp = new Float32Array(field.length);
  const size = 2 * r + 1;
  for (let pass = 0; pass < 3; pass += 1) {
    for (let y = 0; y < height; y += 1) {
      const row = y * width;
      let sum = 0;
      for (let x = -r; x <= r; x += 1) sum += field[row + Math.min(width - 1, Math.max(0, x))];
      for (let x = 0; x < width; x += 1) {
        temp[row + x] = sum / size;
        sum += field[row + Math.min(width - 1, x + r + 1)] - field[row + Math.max(0, x - r)];
      }
    }
    for (let x = 0; x < width; x += 1) {
      let sum = 0;
      for (let y = -r; y <= r; y += 1) sum += temp[Math.min(height - 1, Math.max(0, y)) * width + x];
      for (let y = 0; y < height; y += 1) {
        field[y * width + x] = sum / size;
        sum += temp[Math.min(height - 1, y + r + 1) * width + x] - temp[Math.max(0, y - r) * width + x];
      }
    }
  }
  return field;
}

/** Distance in pixels (chamfer, capped) from each pixel to the nearest transparent one. */
function edgeDistance(alpha, width, height, cap) {
  const d = Float32Array.from(alpha, (a) => (a < 128 ? 0 : cap));
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const i = y * width + x;
      if (x) d[i] = Math.min(d[i], d[i - 1] + 1);
      if (y) d[i] = Math.min(d[i], d[i - width] + 1);
    }
  }
  for (let y = height - 1; y >= 0; y -= 1) {
    for (let x = width - 1; x >= 0; x -= 1) {
      const i = y * width + x;
      if (x < width - 1) d[i] = Math.min(d[i], d[i + 1] + 1);
      if (y < height - 1) d[i] = Math.min(d[i], d[i + width] + 1);
    }
  }
  return d;
}

/**
 * The weight field of the region `[bx, by, bw, bh]` of the RGBA images (the frames of one layer): a Float32Array of
 * bw x bh in 0..1. Weight = local contrast (gradient magnitude, smoothed, against its 97th percentile) x line
 * coherence (structure tensor: lines count more than noise) x distance from the silhouette (0.3 at the edge, 1 from
 * 10 px in) x root, blurred so the field is smooth; the largest weight of the layer is 1. `root` [from, to, floor]
 * grows the weight down the layer from `floor` above `from` to 1 below `to` (fractions of its height).
 */
export function contrastWeights(images, imageWidth, [bx, by, bw, bh], { root = [0, 1, 0] } = {}) {
  const n = bw * bh;
  const lum = new Float32Array(n);
  const alpha = new Float32Array(n);
  for (let y = 0; y < bh; y += 1) {
    for (let x = 0; x < bw; x += 1) {
      for (const { data } of images) {
        const i = 4 * ((by + y) * imageWidth + bx + x);
        if (data[i + 3] <= alpha[y * bw + x]) continue;
        alpha[y * bw + x] = data[i + 3];
        lum[y * bw + x] = ((0.3 * data[i] + 0.59 * data[i + 1] + 0.11 * data[i + 2]) * data[i + 3]) / 255;
      }
    }
  }
  const L = (x, y) => lum[Math.min(bh - 1, Math.max(0, y)) * bw + Math.min(bw - 1, Math.max(0, x))];
  const jxx = new Float32Array(n);
  const jxy = new Float32Array(n);
  const jyy = new Float32Array(n);
  const magnitude = new Float32Array(n);
  for (let y = 0; y < bh; y += 1) {
    for (let x = 0; x < bw; x += 1) {
      const i = y * bw + x;
      if (alpha[i] < 128) continue; // the silhouette's own edge is not a line inside the layer
      const gx = L(x + 1, y - 1) + 2 * L(x + 1, y) + L(x + 1, y + 1) - L(x - 1, y - 1) - 2 * L(x - 1, y) - L(x - 1, y + 1);
      const gy = L(x - 1, y + 1) + 2 * L(x, y + 1) + L(x + 1, y + 1) - L(x - 1, y - 1) - 2 * L(x, y - 1) - L(x + 1, y - 1);
      jxx[i] = gx * gx;
      jxy[i] = gx * gy;
      jyy[i] = gy * gy;
      magnitude[i] = Math.hypot(gx, gy);
    }
  }
  blur(jxx, bw, bh, 4);
  blur(jxy, bw, bh, 4);
  blur(jyy, bw, bh, 4);
  blur(magnitude, bw, bh, 8);
  const top = Float32Array.from(magnitude).sort()[Math.floor(n * 0.97)] || 1;
  const distance = edgeDistance(alpha, bw, bh, 10);
  const [from, to, floor] = root;
  const weight = new Float32Array(n);
  for (let y = 0; y < bh; y += 1) {
    const grow = floor + (1 - floor) * smoothstep(from, to, y / bh);
    for (let x = 0; x < bw; x += 1) {
      const i = y * bw + x;
      if (alpha[i] < 128) continue;
      const trace = jxx[i] + jyy[i];
      const coherence = trace ? Math.hypot(jxx[i] - jyy[i], 2 * jxy[i]) / trace : 0;
      weight[i] = Math.min(1, magnitude[i] / top) * (0.4 + 0.6 * coherence) * (0.3 + 0.07 * distance[i]) * grow;
    }
  }
  blur(weight, bw, bh, 6); // a field that is not smooth shears the texture into noise
  let max = 0;
  for (const value of weight) max = Math.max(max, value);
  if (max) for (let i = 0; i < n; i += 1) weight[i] /= max;
  return weight;
}
