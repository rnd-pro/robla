// Generated part layers on a master's canvas: loading them with clean alpha, placing them where
// `register.mjs` finds them on the master, and combining drawn pieces (mouths, beaks) cut from sprite sheets.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import process from 'node:process';

import { decodePng } from '../../src/avatar/png.js';
import { ALPHA_NOISE_MAX } from '../../src/production/alpha.js';
import { connected } from './cut.mjs';
import { blank, blit } from './palette-sheet.mjs';
import { registerLayer } from './register.mjs';

/**
 * Loads `master.png` and `layers/<name>.png` from `sources` and draws layers on blank canvases of `canvas` size.
 * @param {string} sources
 * @param {{ width: number, height: number }} canvas
 */
export function generatedLayers(sources, canvas) {
  // Faint alpha noise becomes transparent and near-opaque pixels opaque.
  let load = (file) => {
    let image = decodePng(readFileSync(join(sources, file)));
    for (let i = 3; i < image.data.length; i += 4) {
      if (image.data[i] <= ALPHA_NOISE_MAX) image.data[i] = 0;
      else if (image.data[i] >= 240) image.data[i] = 255;
    }
    return image;
  };
  let master = load('master.png');
  /** The `rect` [x, y, width, height] of `image` drawn on a blank canvas where `placement` (as `registerLayer` gives it) puts it. */
  let toCanvas = (image, { scale, x, y }, rect = [0, 0, image.width, image.height]) => {
    let [sx, sy, sw, sh] = rect;
    let target = blank(canvas.width, canvas.height);
    blit(image, rect, target, [x + sx * scale, y + sy * scale, sw * scale, sh * scale]);
    return target;
  };
  let placed = (name, placement) => {
    let layer = load(`layers/${name}.png`);
    let found = placement ?? registerLayer(layer, master);
    process.stdout.write(`${name}: scale ${found.scale.toFixed(4)}, offset ${found.x.toFixed(1)},${found.y.toFixed(1)}${found.match ? `, match ${found.match.toFixed(3)}` : ''}\n`);
    return {
      image: toCanvas(layer, found),
      placement: found,
    };
  };
  return {
    master,
    load,
    toCanvas,
    placed,
  };
}

/** A canvas-sized image as a `bipedRig` part. */
export const onCanvas = (image) => ({
  ...image,
  placement: {
    origin: [0, 0],
    scale: 1,
  },
});

/** The bounding box [x0, y0, x1, y1] of the opaque pixels of `image` inside `rect` [x, y, width, height]. */
export function opaqueBox(image, rect = [0, 0, image.width, image.height]) {
  let [rx, ry, rw, rh] = rect;
  let box = [Infinity, Infinity, -1, -1];
  for (let y = ry; y < ry + rh; y += 1) {
    for (let x = rx; x < rx + rw; x += 1) {
      if (image.data[(y * image.width + x) * 4 + 3] < 128) continue;
      box = [Math.min(box[0], x), Math.min(box[1], y), Math.max(box[2], x), Math.max(box[3], y)];
    }
  }
  return box;
}

/** Dust on a generated sheet: alpha islands smaller than `size` pixels become transparent. */
export function dropSpecks(image, size = 50) {
  let data = new Uint8Array(image.data);
  let seen = new Set();
  for (let p = 0; p < image.width * image.height; p += 1) {
    if (seen.has(p) || !data[p * 4 + 3]) continue;
    let island = connected(image, [[p % image.width, Math.floor(p / image.width)]], (rgba) => rgba[3] > 0);
    for (let q of island) seen.add(q);
    if (island.size < size) for (let q of island) data[q * 4 + 3] = 0;
  }
  return { ...image, data };
}

/**
 * Places drawn pieces of sprite sheets at one scale: the reference piece (the closed mouth) as wide as `anchor.width`,
 * every piece centred on `anchor.centre` with its top on `anchor.top`, so a mouth opens downward from a still upper edge.
 * Returns `place(image, rect)`, the piece inside `rect` of `image` on a canvas.
 * @param {{ image: object, rect: number[] }} reference
 * @param {{ centre: number, top: number, width: number }} anchor
 * @param {Function} toCanvas
 */
export function piecePlacer(reference, anchor, toCanvas) {
  let [x0, , x1] = opaqueBox(reference.image, reference.rect);
  let scale = anchor.width / (x1 - x0);
  return (image, rect) => {
    let [px0, py0, px1] = opaqueBox(image, rect);
    return toCanvas(image, {
      scale,
      x: anchor.centre - ((px1 - px0) * scale) / 2 - px0 * scale,
      y: anchor.top - py0 * scale,
    }, rect);
  };
}

/** `over` drawn over `under` (both straight alpha, the same size). */
export function composite(under, over) {
  let data = new Uint8Array(under.data.length);
  for (let i = 0; i < data.length; i += 4) {
    let a = over.data[i + 3] / 255;
    let b = under.data[i + 3] / 255;
    let alpha = a + b * (1 - a);
    for (let c = 0; c < 3; c += 1) {
      data[i + c] = alpha ? Math.round((over.data[i + c] * a + under.data[i + c] * b * (1 - a)) / alpha) : 0;
    }
    data[i + 3] = Math.round(alpha * 255);
  }
  return { ...under, data };
}

/** Only the columns from `from` to `to` of `image`. */
export const columns = (image, from, to) => ({
  ...image,
  data: image.data.map((value, i) => {
    let x = (i >> 2) % image.width;
    return x >= from && x < to ? value : 0;
  }),
});
