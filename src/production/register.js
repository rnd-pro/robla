// Finds where a generated layer sits on its parent image, by content: the scale and offset under which the largest
// share of the layer's opaque pixels has the parent's colour (sum of channel differences under 60). `match` is the
// colour match a passport records: a share of sampled opaque pixels, not a distance in pixels. `landmarkResidual`
// then measures that placement in pixels on interior edges. Pure: no I/O.

export const MATCH_LIMIT = 60;

const samples = (image, count, mask = null) => {
  let opaque = [];
  for (let i = 0; i < image.width * image.height; i += 1) {
    if (image.data[i * 4 + 3] > 240 && (!mask || mask.data[i * 4] > 127)) opaque.push(i);
  }
  let step = Math.max(1, Math.floor(opaque.length / count));
  return opaque.filter((_, n) => n % step === 0)
    .map((i) => [i % image.width, Math.floor(i / image.width), ...image.data.subarray(i * 4, i * 4 + 3)]);
};

const score = (points, parent, [scale, x, y]) => {
  let hits = 0;
  for (let [px, py, r, g, b] of points) {
    let u = Math.round(x + (px + 0.5) * scale - 0.5);
    let v = Math.round(y + (py + 0.5) * scale - 0.5);
    if (u < 0 || v < 0 || u >= parent.width || v >= parent.height) continue;
    let q = (v * parent.width + u) * 4;
    let { data } = parent;
    if (data[q + 3] > 128 && Math.abs(data[q] - r) + Math.abs(data[q + 1] - g) + Math.abs(data[q + 2] - b) < MATCH_LIMIT) {
      hits += 1;
    }
  }
  return points.length ? hits / points.length : 0;
};

/** The search steps (offset px, scale share), coarse to fine. */
const STEPS = [[24, 0.04], [8, 0.015], [3, 0.006], [1, 0.002], [0.5, 0.001]];

/**
 * @param {{ width: number, height: number, data: Uint8Array }} layer
 * @param {{ width: number, height: number, data: Uint8Array }} parent
 * @param {[number, number, number]} guess parent pixels per layer pixel, and the parent point of the layer's corner
 * @param {{ window?: { shiftPx: number, scale: number } | null }} [options] `window` keeps the search near the guess:
 *   the layer's centre moves at most `shiftPx` and its scale at most a `scale` share (a layer that is mostly painted
 *   area can pull an open search off its part)
 * @returns {{ scale: number, x: number, y: number, match: number, atGuess: number }}
 */
export function registerLayer(layer, parent, guess = [1, 0, 0], { window = null } = {}) {
  let points = samples(layer, 4000);
  let best = [...guess];
  let match = score(points, parent, best);
  let atGuess = match;
  let centre = (s, x, y) => [x + (layer.width * s) / 2, y + (layer.height * s) / 2];
  let [cx0, cy0] = centre(...guess);
  let inside = ([s, x, y]) => {
    if (!window) return true;
    let [cx, cy] = centre(s, x, y);
    return Math.abs(s / guess[0] - 1) <= window.scale + 1e-9 && Math.abs(cx - cx0) <= window.shiftPx + 1e-9 && Math.abs(cy - cy0) <= window.shiftPx + 1e-9;
  };
  let steps = window ? STEPS.filter(([shift]) => shift <= window.shiftPx / 2) : STEPS;
  for (let [shift, zoom] of steps) {
    for (let moved = true; moved;) {
      moved = false;
      let [s, x, y] = best;
      for (let ds of [-zoom, 0, zoom]) {
        for (let dx of [-shift, 0, shift]) {
          for (let dy of [-shift, 0, shift]) {
            // Zooming keeps the layer's centre in place, so scale and offset can be searched separately.
            let next = [s * (1 + ds), x + dx - (layer.width * s * ds) / 2, y + dy - (layer.height * s * ds) / 2];
            if (!inside(next)) continue;
            let value = score(points, parent, next);
            if (value > match + 0.001) {
              [match, best, moved] = [value, next, true];
            }
          }
        }
      }
    }
  }
  let [scale, x, y] = best;
  return { scale, x, y, match, atGuess };
}

/**
 * The colour match of a layer at a placement, on its solid pixels inside `mask` only (the pixels the parent shows
 * like for like), and how many such pixels there are.
 * @param {{ width: number, height: number, data: Uint8Array }} layer
 * @param {{ width: number, height: number, data: Uint8Array }} parent
 * @param {{ scale: number, x: number, y: number }} placement
 * @param {{ width: number, height: number, data: Uint8Array }} mask same size as the layer
 * @returns {{ match: number, pixels: number }}
 */
export function colourMatchIn(layer, parent, { scale, x, y }, mask) {
  let points = samples(layer, Infinity, mask);
  return {
    match: score(points, parent, [scale, x, y]),
    pixels: points.length,
  };
}

/** Luminance gradient (Sobel magnitude) at or over this is an edge point. */
export const EDGE_GRADIENT = 96;
/** Distances are capped here: a point this far from every parent edge has no counterpart. */
export const EDGE_DISTANCE_CAP = 32;

const luminance = ({ width, height, data }) => {
  let lum = new Float32Array(width * height);
  for (let i = 0; i < lum.length; i += 1) lum[i] = 0.299 * data[i * 4] + 0.587 * data[i * 4 + 1] + 0.114 * data[i * 4 + 2];
  return lum;
};

/**
 * Edge points: strong luminance gradients where the whole 3x3 neighbourhood is solid, so a cut-out border is not an
 * edge (the parent has no edge there).
 */
function edgePoints(image) {
  let { width, height, data } = image;
  let lum = luminance(image);
  let solid = (x, y) => data[(y * width + x) * 4 + 3] > 240;
  let points = [];
  for (let y = 1; y < height - 1; y += 1) {
    for (let x = 1; x < width - 1; x += 1) {
      let inside = true;
      for (let dy = -1; dy <= 1 && inside; dy += 1) {
        for (let dx = -1; dx <= 1 && inside; dx += 1) inside = solid(x + dx, y + dy);
      }
      if (!inside) continue;
      let at = (u, v) => lum[v * width + u];
      let gx = at(x + 1, y - 1) + 2 * at(x + 1, y) + at(x + 1, y + 1) - at(x - 1, y - 1) - 2 * at(x - 1, y) - at(x - 1, y + 1);
      let gy = at(x - 1, y + 1) + 2 * at(x, y + 1) + at(x + 1, y + 1) - at(x - 1, y - 1) - 2 * at(x, y - 1) - at(x + 1, y - 1);
      if (Math.hypot(gx, gy) >= EDGE_GRADIENT) points.push([x, y]);
    }
  }
  return points;
}

const distanceFields = new WeakMap();

/** Distance in pixels (times 3) from every pixel to the nearest edge point (3-4 chamfer, capped); cached per image. */
function edgeDistances(image) {
  if (!distanceFields.has(image)) distanceFields.set(image, chamfer(image));
  return distanceFields.get(image);
}

function chamfer(image) {
  let { width, height } = image;
  let cap = EDGE_DISTANCE_CAP * 3;
  let field = new Float32Array(width * height).fill(cap);
  for (let [x, y] of edgePoints(image)) field[y * width + x] = 0;
  let relax = (i, j, cost) => {
    if (field[j] + cost < field[i]) field[i] = field[j] + cost;
  };
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      let i = y * width + x;
      if (x > 0) relax(i, i - 1, 3);
      if (y > 0) {
        relax(i, i - width, 3);
        if (x > 0) relax(i, i - width - 1, 4);
        if (x < width - 1) relax(i, i - width + 1, 4);
      }
    }
  }
  for (let y = height - 1; y >= 0; y -= 1) {
    for (let x = width - 1; x >= 0; x -= 1) {
      let i = y * width + x;
      if (x < width - 1) relax(i, i + 1, 3);
      if (y < height - 1) {
        relax(i, i + width, 3);
        if (x < width - 1) relax(i, i + width + 1, 4);
        if (x > 0) relax(i, i + width - 1, 4);
      }
    }
  }
  return field;
}

/**
 * The landmark residual of a registered layer: its interior edge points (eyes, outlines, folds) are the landmarks;
 * each is placed on the parent with the registration and measured to the parent's nearest edge. The median is the
 * residual in pixels; `inliers` is the share within 2 px. Edges the parent hides (an inpainted base layer) only move
 * the tail, which is why the median, not the mean, is the residual.
 *
 * @param {{ width: number, height: number, data: Uint8Array }} layer
 * @param {{ width: number, height: number, data: Uint8Array }} parent
 * @param {{ scale: number, x: number, y: number }} placement
 * @returns {{ residualPx: number | null, p90Px: number | null, inliers: number | null, points: number }}
 */
export function landmarkResidual(layer, parent, { scale, x, y }) {
  let points = edgePoints(layer);
  if (points.length < 20) {
    return {
      residualPx: null,
      p90Px: null,
      inliers: null,
      points: points.length,
    };
  }
  let field = edgeDistances(parent);
  let step = Math.max(1, Math.floor(points.length / 4000));
  let distances = [];
  for (let n = 0; n < points.length; n += step) {
    let [px, py] = points[n];
    let u = Math.round(x + (px + 0.5) * scale - 0.5);
    let v = Math.round(y + (py + 0.5) * scale - 0.5);
    let inside = u >= 0 && v >= 0 && u < parent.width && v < parent.height;
    distances.push(inside ? field[v * parent.width + u] / 3 : EDGE_DISTANCE_CAP);
  }
  distances.sort((a, b) => a - b);
  let at = (q) => Math.round(distances[Math.min(distances.length - 1, Math.floor(q * distances.length))] * 100) / 100;
  return {
    residualPx: at(0.5),
    p90Px: at(0.9),
    inliers: Math.round((distances.filter((d) => d <= 2).length / distances.length) * 1000) / 1000,
    points: points.length,
  };
}
