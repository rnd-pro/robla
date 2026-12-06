// Layers that must share one palette are repainted in one generation: `compose` puts crops of them on one sheet,
// `split` cuts the generated sheet back into images in each source's own space, so their placements still apply.
//   node avatars/tools/palette-sheet.mjs compose <sheet.json> <sheet.png>
//   node avatars/tools/palette-sheet.mjs split <sheet.json> <generated.png> <out dir>
// sheet.json: { "size": [w, h], "cells": [{ "file": "head.png", "crop": [x, y, w, h], "at": [x, y], "scale": 0.5 }] };
// files are read relative to sheet.json; cells of one file are put back into one image.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import process from 'node:process';
import { pathToFileURL } from 'node:url';

import { decodePng, encodePng } from '../../src/avatar/png.js';

export const blank = (width, height) => ({ width, height, data: new Uint8Array(width * height * 4) });

/** Draws the `from` rectangle of one image into the `to` rectangle of another, averaging premultiplied samples. */
export const blit = (source, [sx, sy, sw, sh], target, [tx, ty, tw, th]) => {
  let taps = Math.max(1, Math.ceil(Math.max(sw / tw, sh / th) * 2));
  let texel = (x, y) => {
    if (x < 0 || y < 0 || x >= source.width || y >= source.height) return [0, 0, 0, 0];
    return source.data.subarray((y * source.width + x) * 4, (y * source.width + x) * 4 + 4);
  };
  // Bilinear, premultiplied: a sheet is enlarged again on the way back.
  let sample = (u, v) => {
    let [x, y] = [Math.floor(u - 0.5), Math.floor(v - 0.5)];
    let [fx, fy] = [u - 0.5 - x, v - 0.5 - y];
    let sum = [0, 0, 0, 0];
    for (let [dx, dy] of [[0, 0], [1, 0], [0, 1], [1, 1]]) {
      let [r, g, b, a] = texel(x + dx, y + dy);
      let weight = (dx ? fx : 1 - fx) * (dy ? fy : 1 - fy) * a;
      sum = [sum[0] + r * weight, sum[1] + g * weight, sum[2] + b * weight, sum[3] + weight];
    }
    return sum[3] ? [sum[0] / sum[3], sum[1] / sum[3], sum[2] / sum[3], sum[3]] : sum;
  };
  for (let y = Math.max(0, Math.round(ty)); y < Math.min(target.height, Math.round(ty + th)); y += 1) {
    for (let x = Math.max(0, Math.round(tx)); x < Math.min(target.width, Math.round(tx + tw)); x += 1) {
      let sum = [0, 0, 0, 0];
      for (let j = 0; j < taps; j += 1) {
        for (let i = 0; i < taps; i += 1) {
          let [r, g, b, a] = sample(sx + ((x - tx + (i + 0.5) / taps) * sw) / tw, sy + ((y - ty + (j + 0.5) / taps) * sh) / th);
          sum = [sum[0] + r * a, sum[1] + g * a, sum[2] + b * a, sum[3] + a];
        }
      }
      if (!sum[3]) continue;
      let pixel = [sum[0] / sum[3], sum[1] / sum[3], sum[2] / sum[3], sum[3] / (taps * taps)];
      target.data.set(pixel.map(Math.round), (y * target.width + x) * 4);
    }
  }
};

const read = (file) => decodePng(readFileSync(file));
const readSheet = (file) => ({ ...JSON.parse(readFileSync(file, 'utf8')), root: dirname(resolve(file)) });
const placed = ({ crop, at, scale }) => [at[0], at[1], crop[2] * scale, crop[3] * scale];

export function compose({ size, cells, root }) {
  let sheet = blank(...size);
  for (let cell of cells) blit(read(resolve(root, cell.file)), cell.crop, sheet, placed(cell));
  return sheet;
}

export function split({ size, cells, root }, generated) {
  let ratio = [generated.width / size[0], generated.height / size[1]];
  let images = new Map();
  for (let cell of cells) {
    let name = basename(cell.file);
    if (!images.has(name)) {
      let { width, height } = read(resolve(root, cell.file));
      images.set(name, blank(width, height));
    }
    let [x, y, w, h] = placed(cell);
    blit(generated, [x * ratio[0], y * ratio[1], w * ratio[0], h * ratio[1]], images.get(name), cell.crop);
  }
  return [...images].map(([name, image]) => ({ name, image }));
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  let [command, file, ...rest] = process.argv.slice(2);
  if (command === 'compose') writeFileSync(rest[0], encodePng(compose(readSheet(file))));
  else {
    mkdirSync(rest[1], { recursive: true });
    for (let { name, image } of split(readSheet(file), read(rest[0]))) writeFileSync(join(rest[1], name), encodePng(image));
  }
}
