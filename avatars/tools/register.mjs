// Finds where a generated layer sits on its parent image, by content: the scale and offset under which the largest
// share of the layer's opaque pixels has the parent's colour (sum of channel differences under 60).
//   node avatars/tools/register.mjs <layer.png> <parent.png> [parentPixelsPerLayerPixel=1] [x=0] [y=0]
// The optional numbers are the first guess; the search refines them. Prints the placement in parent pixels and the
// match at the guess without refinement.
import { readFileSync } from 'node:fs';
import process from 'node:process';
import { pathToFileURL } from 'node:url';

import { decodePng } from '../../src/avatar/png.js';

const MATCH_LIMIT = 60;

const samples = (image, count) => {
  let opaque = [];
  for (let i = 0; i < image.width * image.height; i += 1) {
    if (image.data[i * 4 + 3] > 240) opaque.push(i);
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
  return hits / points.length;
};

/**
 * @param {{ width: number, height: number, data: Uint8Array }} layer
 * @param {{ width: number, height: number, data: Uint8Array }} parent
 * @param {[number, number, number]} guess parent pixels per layer pixel, and the parent point of the layer's corner
 * @returns {{ scale: number, x: number, y: number, match: number, atGuess: number }}
 */
export function registerLayer(layer, parent, guess = [1, 0, 0]) {
  let points = samples(layer, 4000);
  let best = [...guess];
  let match = score(points, parent, best);
  let atGuess = match;
  for (let [shift, zoom] of [[24, 0.04], [8, 0.015], [3, 0.006], [1, 0.002], [0.5, 0.001]]) {
    for (let moved = true; moved;) {
      moved = false;
      let [s, x, y] = best;
      for (let ds of [-zoom, 0, zoom]) {
        for (let dx of [-shift, 0, shift]) {
          for (let dy of [-shift, 0, shift]) {
            // Zooming keeps the layer's centre in place, so scale and offset can be searched separately.
            let next = [s * (1 + ds), x + dx - (layer.width * s * ds) / 2, y + dy - (layer.height * s * ds) / 2];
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

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  let [layer, parent, scale = 1, x = 0, y = 0] = process.argv.slice(2);
  let read = (file) => decodePng(readFileSync(file));
  let found = registerLayer(read(layer), read(parent), [Number(scale), Number(x), Number(y)]);
  process.stdout.write(`${JSON.stringify(found, (_, v) => (typeof v === 'number' ? Math.round(v * 1000) / 1000 : v))}\n`);
}
