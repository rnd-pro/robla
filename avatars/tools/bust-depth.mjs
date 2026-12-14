// Depth layers for a single-master bust (skills/robla/photoreal-human.md, "Photoreal depth layers"): parts of the one
// master cut into layers of their own (hair levels, ears, eyes, nose, the neck, the clothes), each moved by the head
// turn at its own depth. Nothing is redrawn and nothing is filled by guesswork where it can be avoided:
// - a layer in front of another one that keeps the master's pixels under it is a decal: its depth warp fades to no
//   motion at its own edge, so the part slides over the face while its edge stays where the master has it (eyes, nose,
//   the front hair);
// - a layer that ends at the silhouette moves whole, and the layer behind it reaches under it by more than the largest
//   shift between them (ears, the rear hair, the neck under the jaw);
// - a neck hidden under the jaw is skin carried outward row by row inside its own outline, from a hidden-area plate
//   (a clean-shaven edit under a beard) where that shows skin.
// Masks are grayscale images (channel 0, 0..255) on the canvas, as `featherMask` makes them.

import { featherMask } from './cut.mjs';

const smooth = (from, to, v) => {
  let t = Math.min(1, Math.max(0, (v - from) / (to - from)));
  return t * t * (3 - 2 * t);
};

/** A hard mask of the canvas pixels `inside(x, y)` names. */
export function regionMask({ width, height }, inside) {
  let data = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) if (inside(x, y)) data.fill(255, (y * width + x) * 4, (y * width + x) * 4 + 3);
  }
  return { width, height, data };
}

/** A hard mask grown (positive) or shrunk by `by` px, then feathered over `feather` px. */
export const soften = (mask, by = 0, feather = 6) => featherMask(mask, {
  offset: by,
  feather,
});

/** The image's alpha times the mask: the part as a layer, transparent elsewhere. */
export function cutLayer(image, mask) {
  let data = new Uint8Array(image.data);
  for (let i = 3; i < data.length; i += 4) data[i] = Math.round((data[i] * mask.data[i - 3]) / 255);
  return { width: image.width, height: image.height, data };
}

/**
 * Skin carried into the parts of `region` (a mask) that are not skin: inside the region every pixel `isSkin` does not
 * accept takes the mean of the `span` nearest accepted pixels of its row inside the region, from `source`, and the
 * carried pixels are then smoothed down the columns over `blur` px each way, so no row stands out as a stripe. A neck
 * hidden under a jaw or a collar is filled this way: its shading runs on outward, never a copied feature.
 */
export function carrySkin(source, region, isSkin, { span = 6, blur = 4 } = {}) {
  let { width, height } = source;
  let data = new Uint8Array(source.data);
  let carried = new Uint8Array(width * height);
  let rgba = (x, y) => source.data.subarray((y * width + x) * 4, (y * width + x) * 4 + 4);
  for (let y = 0; y < height; y += 1) {
    let skin = [];
    for (let x = 0; x < width; x += 1) if (region.data[(y * width + x) * 4] && isSkin(rgba(x, y))) skin.push(x);
    if (!skin.length) continue;
    let k = 0;
    for (let x = 0; x < width; x += 1) {
      let i = (y * width + x) * 4;
      if (!region.data[i] || isSkin(rgba(x, y))) continue;
      while (k < skin.length - 1 && Math.abs(skin[k + 1] - x) <= Math.abs(skin[k] - x)) k += 1;
      let from = skin[k] < x ? Math.max(0, k - span + 1) : k;
      let picked = skin.slice(from, Math.min(skin.length, from + span));
      for (let c = 0; c < 3; c += 1) data[i + c] = Math.round(picked.reduce((sum, sx) => sum + rgba(sx, y)[c], 0) / picked.length);
      data[i + 3] = 255;
      carried[y * width + x] = 1;
    }
  }
  let smoothed = new Uint8Array(data);
  for (let p = 0; p < width * height; p += 1) {
    if (!carried[p]) continue;
    let sum = [0, 0, 0];
    let count = 0;
    for (let dy = -blur; dy <= blur; dy += 1) {
      let q = p + dy * width;
      if (q < 0 || q >= width * height || !carried[q]) continue;
      for (let c = 0; c < 3; c += 1) sum[c] += data[q * 4 + c];
      count += 1;
    }
    for (let c = 0; c < 3; c += 1) smoothed[p * 4 + c] = Math.round(sum[c] / count);
  }
  return { width, height, data: smoothed };
}

/**
 * A warp that moves what it carries by a head turn at its own depth: at a full turn a point moves by `yaw` canvas units
 * across and by `pitch` up or down (signed: negative is up for a positive `head.pitch`), times `weight(x, y)` (0..1,
 * default 1: the whole layer moves as one). Its parent is the head turn, so the depth is relative to the face. An
 * `offset(x, y, inputs)` ([dx, dy] at the `head.yaw` and `head.pitch` inputs) replaces `yaw` and `pitch`, for depths
 * that differ from point to point (a rotating head, see headRotation in rig-nodes.mjs).
 * @param {string} id
 * @param {{ parent: string, rect: number[], grid?: number, yaw?: number, pitch?: number, weight?: (x: number, y: number) => number,
 *   offset?: (x: number, y: number, inputs: Record<string, number>) => number[] }} options
 */
export function depthWarp(id, { parent, rect, grid = 8, yaw = 0, pitch = 0, weight = () => 1, offset = null }) {
  let keys = [-1, 0, 1];
  let keyforms = [];
  for (let h of keys) {
    for (let p of keys) {
      let points = [];
      for (let r = 0; r <= grid; r += 1) {
        for (let c = 0; c <= grid; c += 1) {
          let x = rect[0] + (rect[2] * c) / grid;
          let y = rect[1] + (rect[3] * r) / grid;
          let w = weight(x, y);
          let [dx, dy] = offset ? offset(x, y, {
            'head.yaw': h,
            'head.pitch': p,
          }) : [yaw * h, pitch * p];
          points.push(Math.round(w * dx * 100) / 100, Math.round(w * dy * 100) / 100);
        }
      }
      keyforms.push(points);
    }
  }
  return {
    id,
    type: 'warp',
    parent,
    rect,
    grid: {
      cols: grid,
      rows: grid,
    },
    axes: ['head.yaw', 'head.pitch'],
    keyforms,
  };
}

/**
 * A decal's weight: 1 inside the ellipse [cx, cy, rx, ry] scaled by `core`, falling smoothly to 0 at the ellipse.
 * @param {number[]} ellipse
 * @param {number} [core]
 */
export const ellipseWeight = ([cx, cy, rx, ry], core = 0.4) => (x, y) => 1 - smooth(core, 1, Math.hypot((x - cx) / rx, (y - cy) / ry));
