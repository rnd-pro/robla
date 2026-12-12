// Packs a raster skin onto a rig (Node only). A skin is one full-canvas RGBA image per layer frame, drawn as if
// nothing else were in front (hidden parts included), the way an image generator or a painter delivers layers. The
// packer crops each layer to its alpha, gives it a mesh that follows its silhouette, packs the frames into one atlas
// and writes the rig's layers to point at it. The rig (nodes, parameters, physics, layer order and switches) is kept.
// A layer may also come at its own resolution and place (a face redrawn from an enlarged crop): `placement.json` in
// the skin folder maps such layers to `{ origin: [x, y], scale }`, the canvas point of the image's top-left corner
// and its pixels per canvas unit. A rig layer with `parallax: { id, root? }` gets a denser mesh and the per-vertex
// weights of its contrast mask (see contrast.js), written as `parallax: { id, weights }`. A rig layer's `bind` share may
// be a gradient instead of a number, written as one weight per vertex: `{ fade: [from, to] }` is 1 above `from` and 0
// below `to`, `{ grow: [from, to] }` the reverse (fractions of the layer's height), both together a band (a limb
// segment between two joints); `{ near: [x, y, r0, r1] }` is 1
// within r0 canvas units of the point and 0 beyond r1; `'rest'` is what the layer's other gradients leave (1 - their
// sum, at least 0), so a garment can follow the torso except around the shoulders.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { contrastWeights } from './contrast.js';
import { validateAvatar } from './format.js';
import { decodePng } from './png.js';

/** File name of a layer frame in a skin folder: `<layer>.png` for the default frame, `<layer>@<frame>.png` else. */
export const skinFileName = (layerId, frame) => (frame === 'default' ? `${layerId}.png` : `${layerId}@${frame}.png`);

/**
 * Reads a skin folder into `{ [layerId]: { [frame]: image } }` for the layers and frames of `rig`; an image of a layer
 * listed in the folder's `placement.json` carries that `placement`.
 */
export function readSkin(rig, folder) {
  const present = new Set(readdirSync(folder));
  const placementFile = join(folder, 'placement.json');
  const placements = existsSync(placementFile) ? JSON.parse(readFileSync(placementFile, 'utf8')) : {};
  const skin = {};
  for (const layer of rig.layers) {
    skin[layer.id] = {};
    for (const frame of Object.keys(layer.frames ?? { default: null })) {
      const name = skinFileName(layer.id, frame);
      if (!present.has(name)) throw new Error(`skin: missing ${name}`);
      const image = decodePng(readFileSync(join(folder, name)));
      if (placements[layer.id]) image.placement = placements[layer.id];
      skin[layer.id][frame] = image;
    }
  }
  return skin;
}

/** The smallest rectangle holding every visible pixel of the images, or null when all are empty. */
function alphaBounds(images, width, height) {
  let x0 = width;
  let y0 = height;
  let x1 = -1;
  let y1 = -1;
  for (const { data } of images) {
    for (let y = 0; y < height; y += 1) {
      for (let x = 0; x < width; x += 1) {
        if (data[4 * (y * width + x) + 3] === 0) continue;
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
        if (y < y0) y0 = y;
        if (y > y1) y1 = y;
      }
    }
  }
  return x1 < 0 ? null : [x0, y0, x1 - x0 + 1, y1 - y0 + 1];
}

/**
 * A mesh that follows the silhouette: a grid over the layer's bounds keeps the cells that hold (or touch) a visible
 * pixel of any frame. Cells are small enough that a warp bends the part smoothly (about a twelfth of its longer
 * side), and the mesh skips the empty corners a rectangle would draw.
 */
function silhouetteMesh(images, imageWidth, [bx, by, bw, bh], { origin: [ox, oy], scale }, cellSize) {
  const cell = cellSize ?? Math.max(8, Math.min(48, Math.round(Math.max(bw, bh) / 12)));
  const cols = Math.ceil(bw / cell);
  const rows = Math.ceil(bh / cell);
  const margin = 2;
  const occupied = (c, r) => {
    const x0 = Math.max(0, c * cell - margin);
    const y0 = Math.max(0, r * cell - margin);
    const x1 = Math.min(bw, (c + 1) * cell + margin);
    const y1 = Math.min(bh, (r + 1) * cell + margin);
    for (const { data } of images) {
      for (let y = y0; y < y1; y += 1) {
        for (let x = x0; x < x1; x += 1) {
          if (data[4 * ((by + y) * imageWidth + bx + x) + 3] !== 0) return true;
        }
      }
    }
    return false;
  };
  const vertices = [];
  const indexOf = new Map();
  const corner = (c, r) => {
    const key = r * (cols + 1) + c;
    if (!indexOf.has(key)) {
      const px = Math.min(c * cell, bw);
      const py = Math.min(r * cell, bh);
      const round = (value) => Math.round(value * 1e4) / 1e4;
      indexOf.set(key, vertices.length);
      vertices.push([round(ox + (bx + px) / scale), round(oy + (by + py) / scale), round(px / bw), round(py / bh)]);
    }
    return indexOf.get(key);
  };
  const triangles = [];
  for (let r = 0; r < rows; r += 1) {
    for (let c = 0; c < cols; c += 1) {
      if (!occupied(c, r)) continue;
      const a = corner(c, r);
      const b = corner(c + 1, r);
      const d = corner(c, r + 1);
      const e = corner(c + 1, r + 1);
      triangles.push([a, b, e], [a, e, d]);
    }
  }
  return { vertices, triangles };
}

const smoothstep = (a, b, v) => { const t = Math.min(1, Math.max(0, (v - a) / (b - a))); return t * t * (3 - 2 * t); };
const round3 = (w) => Math.round(w * 1e3) / 1e3;

/** A bind gradient's weight at a vertex `[x, y, u, v]`: `{ fade }`, `{ grow }` down the layer, `{ near }` a point, or `{ past }` a joint plane `[px, py, dx, dy, width]`. */
function bindWeight({ fade, grow, near, past }, [x, y, , v]) {
  if (near) return 1 - smoothstep(near[2], near[3], Math.hypot(x - near[0], y - near[1]));
  if (past) {
    const [px, py, dx, dy, width = 40] = past;
    const len = Math.hypot(dx, dy) || 1;
    const d = ((x - px) * dx + (y - py) * dy) / len;
    return smoothstep(-width * 0.5, width * 0.5, d);
  }
  return (grow ? smoothstep(grow[0], grow[1], v) : 1) * (fade ? 1 - smoothstep(fade[0], fade[1], v) : 1);
}

/** A rig layer's bind with its gradients written as per-vertex weights (numbers stay; `'rest'` takes what is left). */
function bindShares(bind, vertices) {
  const remaining = new Float64Array(vertices.length).fill(1);
  return bind.map(([id, weight]) => {
    if (weight === 'rest') return [id, Array.from(remaining, (r) => round3(Math.max(0, r)))];
    if (typeof weight !== 'object') return [id, weight];
    const out = vertices.map((vertex, i) => {
      const w = Math.min(remaining[i], bindWeight(weight, vertex));
      remaining[i] = Math.max(0, remaining[i] - w);
      return round3(w);
    });
    return [id, out];
  });
}

/** An inner parallax layer's cell: dense enough (a 48th of its longer side, at least 6 px) to bend its lines. */
const parallaxCell = ([, , bw, bh]) => Math.max(6, Math.round(Math.max(bw, bh) / 48));

/** The weight of every mesh vertex, sampled from either the layer's contrast field or an explicit depth map, rounded to 3 decimals. */
function parallaxWeights(images, imageWidth, bounds, vertices, parallax) {
  const { root, source = 'contrast', map, invert = false } = parallax;
  if (source === 'depth' && map) {
    const [from, to, floor] = root ?? [0, 1, 0];
    const [ox, oy] = map.placement?.origin ?? [0, 0];
    const s = map.placement?.scale ?? 1;
    return vertices.map(([x, y, , v]) => {
      const mx = Math.min(map.width - 1, Math.max(0, Math.round((x - ox) * s)));
      const my = Math.min(map.height - 1, Math.max(0, Math.round((y - oy) * s)));
      let w = map.data[(my * map.width + mx) * 4] / 255;
      if (invert) w = 1 - w;
      const grow = from === to ? 1 : floor + (1 - floor) * smoothstep(from, to, v);
      return round3(Math.min(1, Math.max(0, w * grow)));
    });
  }
  const [, , bw, bh] = bounds;
  const field = contrastWeights(images, imageWidth, bounds, { root });
  return vertices.map(([, , u, v]) => Math.round(field[Math.min(bh - 1, Math.round(v * bh)) * bw + Math.min(bw - 1, Math.round(u * bw))] * 1e3) / 1e3);
}

/**
 * Shelf packing, tallest first: returns the [x, y] of every item and the atlas height. Every item starts at a multiple
 * of `align` texels across and down (1: anywhere).
 */
function shelfPack(items, width, padding, align = 1) {
  const snap = (value) => Math.ceil(value / align) * align;
  const order = items.map((_, i) => i).sort((a, b) => items[b].h - items[a].h);
  const placed = new Array(items.length);
  let x = snap(padding);
  let y = snap(padding);
  let rowHeight = 0;
  for (const i of order) {
    const { w, h } = items[i];
    if (x + w + padding > width && x > snap(padding)) {
      x = snap(padding);
      y = snap(y + rowHeight + padding);
      rowHeight = 0;
    }
    placed[i] = [x, y];
    x = snap(x + w + padding);
    rowHeight = Math.max(rowHeight, h);
  }
  return { placed, height: y + rowHeight + padding };
}

/**
 * Packs `skin` (see readSkin) onto `rig`. The images are the rig's canvas times `scale` in pixels, unless an image
 * carries its own `placement` ({ origin, scale }, the same for every frame of its layer); the atlas is in the images'
 * pixels, the meshes in canvas units. Returns `{ avatar, atlas }`, atlas being RGBA `{ width, height,
 * data }` for encodePng. Throws when a frame is missing, an image has the wrong size or the result is invalid.
 * `align` (texels, default 1) starts every frame at a multiple of it: frames that swap for one another (a head per
 * mouth shape) then sample alike at every mip level and in atlas copies scaled by a matching factor.
 */
export function packAvatar({ rig, skin, scale = 1, padding = 8, align = 1, atlasWidth = 2048, atlasFile = 'atlas.png', cellSize }) {
  const width = Math.round(rig.canvas.width * scale);
  const height = Math.round(rig.canvas.height * scale);
  const items = [];
  const layers = rig.layers.map((layer) => {
    const frames = Object.keys(layer.frames ?? { default: null });
    const first = skin[layer.id]?.[frames[0]];
    const placement = first?.placement ?? { origin: [0, 0], scale };
    const [w0, h0] = first?.placement ? [first.width, first.height] : [width, height];
    const images = frames.map((frame) => {
      const image = skin[layer.id]?.[frame];
      if (!image) throw new Error(`skin: layer "${layer.id}" has no frame "${frame}"`);
      if (image.width !== w0 || image.height !== h0) {
        throw new Error(`skin: ${layer.id} ${frame} is ${image.width}x${image.height}, expected ${w0}x${h0}`);
      }
      return image;
    });
    const bounds = alphaBounds(images, w0, h0);
    if (!bounds) throw new Error(`skin: layer "${layer.id}" is empty`);
    const [, , w, h] = bounds;
    const start = items.length;
    frames.forEach((frame, i) => items.push({ image: images[i], bounds, w, h }));
    const { rect, ...rest } = layer;
    const mesh = silhouetteMesh(images, w0, bounds, placement, layer.parallax ? parallaxCell(bounds) : cellSize);
    if (layer.bind) rest.bind = bindShares(layer.bind, mesh.vertices);
    if (layer.parallax) rest.parallax = { id: layer.parallax.id, weights: parallaxWeights(images, w0, bounds, mesh.vertices, layer.parallax) };
    return { entry: { ...rest, mesh }, frames, first: start };
  });

  const packWidth = Math.max(atlasWidth, ...items.map((item) => item.w + 2 * padding));
  const { placed, height: packHeight } = shelfPack(items, packWidth, padding, align);
  const atlasHeight = Math.ceil(packHeight / 4) * 4;
  const data = new Uint8Array(packWidth * atlasHeight * 4);
  items.forEach(({ image, bounds: [bx, by, w, h] }, i) => {
    const [ax, ay] = placed[i];
    for (let y = 0; y < h; y += 1) {
      const from = 4 * ((by + y) * image.width + bx);
      data.set(image.data.subarray(from, from + 4 * w), 4 * ((ay + y) * packWidth + ax));
    }
  });

  const avatar = {
    ...rig,
    atlas: { file: atlasFile, width: packWidth, height: atlasHeight },
    layers: layers.map(({ entry, frames, first }) => ({
      ...entry,
      frames: Object.fromEntries(frames.map((frame, i) => [frame, [...placed[first + i], items[first + i].w, items[first + i].h]])),
    })),
  };
  const { errors } = validateAvatar(avatar);
  if (errors.length) throw new Error(`packed avatar is invalid:\n${errors.join('\n')}`);
  return { avatar, atlas: { width: packWidth, height: atlasHeight, data } };
}
