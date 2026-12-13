// Prepares the Clay Forest spike's local assets, which stay out of Git: placeholder plates drawn by this script (flat
// shapes with alpha at the resolution a real plate would have; every one is marked `placeholder` in the scene) and a
// copy of the Clay Crow's packed avatar.
//   CROW_OUT=<folder with avatar.json and its atlases> node examples/scene-spike/prepare.mjs
// CROW_OUT defaults to tmp/avatar-clay-crow/out, where avatars/clay-crow/build.mjs writes the crow.
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

import { encodePng } from '../../src/avatar/png.js';

const HERE = fileURLToPath(new URL('./', import.meta.url));
const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const CROW_OUT = process.env.CROW_OUT ?? join(ROOT, 'tmp/avatar-clay-crow/out');

/** A seeded random, so the placeholders are the same on every run. */
function seeded(seed) {
  let state = seed;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 2 ** 32;
  };
}

/** An RGBA image with premultiplication left to the renderer, and the fills the plates are drawn with. */
function image(width, height) {
  let data = new Uint8Array(width * height * 4);
  let put = (x, y, [r, g, b, a = 255]) => {
    if (x < 0 || y < 0 || x >= width || y >= height) return;
    let i = (y * width + x) * 4;
    data.set([
      r,
      g,
      b,
      a,
    ], i);
  };
  return {
    width,
    height,
    data,
    put,
    /**
     * @param {number[][]} points polygon corners `[x, y]`
     * @param {number[]} colour
     */
    polygon(points, colour) {
      let top = Math.max(0, Math.floor(Math.min(...points.map(([, y]) => y))));
      let bottom = Math.min(height - 1, Math.ceil(Math.max(...points.map(([, y]) => y))));
      for (let y = top; y <= bottom; y += 1) {
        let crossings = [];
        points.forEach(([x0, y0], k) => {
          let [x1, y1] = points[(k + 1) % points.length];
          if ((y0 <= y && y1 > y) || (y1 <= y && y0 > y)) crossings.push(x0 + ((y - y0) / (y1 - y0)) * (x1 - x0));
        });
        crossings.sort((a, b) => a - b);
        for (let k = 0; k + 1 < crossings.length; k += 2) {
          for (let x = Math.ceil(crossings[k]); x < crossings[k + 1]; x += 1) put(x, y, colour);
        }
      }
    },
    /**
     * @param {number} cx
     * @param {number} cy
     * @param {number} rx
     * @param {number} ry
     * @param {number[]} colour
     */
    ellipse(cx, cy, rx, ry, colour) {
      for (let y = Math.floor(cy - ry); y <= cy + ry; y += 1) {
        let half = rx * Math.sqrt(Math.max(0, 1 - ((y - cy) / ry) ** 2));
        for (let x = Math.ceil(cx - half); x < cx + half; x += 1) put(x, y, colour);
      }
    },
  };
}

const mix = (a, b, t) => a.map((value, k) => Math.round(value + (b[k] - value) * t));

function sky() {
  let plate = image(2048, 1152);
  for (let y = 0; y < plate.height; y += 1) {
    let colour = mix([214, 176, 140], [246, 222, 182], y / plate.height);
    for (let x = 0; x < plate.width; x += 1) plate.put(x, y, colour);
  }
  plate.ellipse(1340, 520, 120, 120, [255, 236, 190]);
  return plate;
}

/** A row of conifers along a wavy ground line, darker and bluer the farther the row. */
function conifers({ width, height, count, colour, seed, minHeight, maxHeight }) {
  let plate = image(width, height);
  let random = seeded(seed);
  for (let k = 0; k < count; k += 1) {
    let x = (k + random() * 0.8) * (width / count);
    let treeHeight = minHeight + random() * (maxHeight - minHeight);
    let base = height - 40 - random() * 60;
    let halfWidth = treeHeight * (0.18 + random() * 0.08);
    plate.polygon([
      [x, base - treeHeight],
      [x + halfWidth, base],
      [x - halfWidth, base],
    ], colour);
  }
  plate.polygon([
    [0, height - 90],
    [width, height - 70],
    [width, height],
    [0, height],
  ], colour);
  return plate;
}

function midTrees() {
  let plate = image(3072, 1500);
  let random = seeded(11);
  for (let k = 0; k < 7; k += 1) {
    let x = 180 + k * 430 + random() * 120;
    let trunk = 40 + random() * 30;
    plate.polygon([
      [x - trunk, 1500],
      [x - trunk * 0.7, 520],
      [x + trunk * 0.7, 520],
      [x + trunk, 1500],
    ], [86, 64, 52]);
    for (let blob = 0; blob < 4; blob += 1) {
      plate.ellipse(x + (random() - 0.5) * 260, 420 + random() * 220, 150 + random() * 90, 120 + random() * 70, [74, 104, 70]);
    }
  }
  return plate;
}

function ground() {
  let plate = image(3072, 900);
  let edge = (x) => 300 + Math.sin(x / 310) * 60 + Math.sin(x / 97) * 18;
  for (let x = 0; x < plate.width; x += 1) {
    for (let y = Math.floor(edge(x)); y < plate.height; y += 1) plate.put(x, y, mix([92, 118, 66], [58, 74, 44], (y - 300) / 600));
  }
  let random = seeded(5);
  for (let k = 0; k < 26; k += 1) plate.ellipse(random() * 3072, 380 + random() * 420, 40 + random() * 70, 22 + random() * 30, [196, 120, 84]);
  return plate;
}

/** Fern fronds and grass blades: the plate that crosses the lens in front of the crow. */
function foreground() {
  let plate = image(2400, 1000);
  let random = seeded(23);
  for (let k = 0; k < 90; k += 1) {
    let x = random() * 2400;
    let length = 380 + random() * 520;
    let lean = (random() - 0.5) * 360;
    let width = 18 + random() * 26;
    plate.polygon([
      [x - width, 1000],
      [x + lean, 1000 - length],
      [x + width, 1000],
    ], mix([46, 70, 38], [70, 98, 52], random()));
  }
  return plate;
}

const PLATES = {
  'placeholder-sky.png': sky,
  'placeholder-far-trees.png': () => conifers({
    width: 3072,
    height: 1300,
    count: 34,
    colour: [132, 146, 150],
    seed: 3,
    minHeight: 380,
    maxHeight: 760,
  }),
  'placeholder-mid-trees.png': midTrees,
  'placeholder-ground.png': ground,
  'placeholder-foreground.png': foreground,
};

mkdirSync(join(HERE, 'layers'), { recursive: true });
for (let [file, draw] of Object.entries(PLATES)) {
  let target = join(HERE, 'layers', file);
  if (existsSync(target)) continue;
  writeFileSync(target, encodePng(draw()));
  console.log(`drew ${file}`);
}

const crowDir = join(HERE, 'avatars/clay-crow-01');
mkdirSync(crowDir, { recursive: true });
let crow = JSON.parse(readFileSync(join(CROW_OUT, 'avatar.json'), 'utf8'));
for (let file of [crow.atlas.file, ...(crow.atlas.variants ?? []).map((variant) => variant.file), 'avatar.json']) {
  copyFileSync(join(CROW_OUT, file), join(crowDir, file));
}
console.log(`copied ${crow.id} from ${CROW_OUT}`);
