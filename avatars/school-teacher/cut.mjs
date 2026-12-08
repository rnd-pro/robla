// School Teacher - cuts the single generated bust and its edits into rig layers. Art is never redrawn: pixels are
// copied, the white studio background becomes alpha, and edits are composited back only where they differ.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { decodePng } from '../../src/avatar/png.js';
import { blendByMask, changedRegionMask, connected, diffMask, featherMask } from '../tools/cut.mjs';
import { registerLayer } from '../tools/register.mjs';

/** Below this distance from pure white (max channel gap) a background-connected pixel is background. */
const WHITE_GAP = 22;
/** Edge pixels this close to the background lose alpha by their distance from white. */
const EDGE_REACH = 2;
const EDGE_GAP = 70;
/** The torso reaches this far above the jaw, hidden under the head, so a turned head never opens a gap. */
const NECK_OVERLAP = 60;
/** The beard's hair tips below the detected jaw line, which travel with the head. */
const BEARD_FRINGE = 10;
/** Below the fringe the clean-shaven neck fades into the bust's own neck over this many px. */
const NECK_BLEND = 12;
/** The run-on under the head fades in over this many px from its top, so a turned head uncovers no hard edge. */
const NECK_FADE = 24;
/** Torso slivers narrower than twice this (face-edge pixels below the jaw line) are dropped above `collarTop`. */
const SLIVER = 4;

export const readSource = (folder, name) => decodePng(readFileSync(join(folder, `${name}.png`)));

const gapFromWhite = (data, i) => 255 - Math.min(data[i], data[i + 1], data[i + 2]);

/**
 * The studio background as alpha: pixels connected to the top corners and the upper sides through near-white become
 * transparent, and a thin edge band fades by its distance from white (un-mixing the white it was blended with).
 */
export function removeWhiteBackground(image) {
  let { width, height } = image;
  let seeds = [];
  for (let x = 0; x < width; x += 16) seeds.push([x, 0]);
  for (let y = 0; y < height * 0.6; y += 16) seeds.push([0, y], [width - 1, y]);
  let background = connected(image, seeds, (rgba) => 255 - Math.min(rgba[0], rgba[1], rgba[2]) < WHITE_GAP);
  let data = new Uint8Array(image.data);
  for (let i of background) data[i * 4 + 3] = 0;
  let nearBackground = (x, y) => {
    for (let dy = -EDGE_REACH; dy <= EDGE_REACH; dy += 1) {
      for (let dx = -EDGE_REACH; dx <= EDGE_REACH; dx += 1) {
        let u = x + dx;
        let v = y + dy;
        if (u >= 0 && v >= 0 && u < width && v < height && background.has(v * width + u)) return true;
      }
    }
    return false;
  };
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      let p = y * width + x;
      if (background.has(p) || !nearBackground(x, y)) continue;
      let i = p * 4;
      let alpha = Math.min(1, gapFromWhite(data, i) / EDGE_GAP);
      for (let c = 0; c < 3; c += 1) data[i + c] = Math.round(255 + (data[i + c] - 255) / Math.max(alpha, 0.05));
      data[i + 3] = Math.round(255 * alpha);
    }
  }
  return { width, height, data };
}

const luma = ({ width, data }, x, y) => {
  let i = (y * width + x) * 4;
  return 0.3 * data[i] + 0.59 * data[i + 1] + 0.11 * data[i + 2];
};

/** Replaces the columns from `start` toward `end` that fall below the last reliable column by a straight bridge. */
function bridgeRises(jaw, start, end, step) {
  let reliable = start;
  for (let x = start + step; x !== end + step; x += step) {
    if (jaw[x] > jaw[reliable] + 2) continue;
    for (let gap = reliable + step; gap !== x; gap += step) {
      jaw[gap] = Math.round(jaw[reliable] + ((jaw[x] - jaw[reliable]) * (gap - reliable)) / (x - reliable));
    }
    reliable = x;
  }
  for (let gap = reliable + step; gap !== end + step; gap += step) jaw[gap] = jaw[reliable];
}

/**
 * The lower edge of the beard per column: scanning up from the neck, the first run of dark beard pixels. Outward from
 * the chin the jaw can only rise, so a column that falls below its inner neighbour hit a collar shadow and is bridged
 * between the reliable columns around it. Beyond the neck the line goes on rising along the jaw's own slope up to
 * `earLine`, just below the ear lobes, so the side of the face and the ears stay whole with the head.
 * @returns {Int32Array} the jaw y for every x
 */
export function findJaw(image, { chinX, neck: [neckLeft, neckRight], from, to, earLine, dark = 112 }) {
  let jaw = new Int32Array(image.width).fill(from);
  for (let x = neckLeft; x <= neckRight; x += 1) {
    for (let y = from; y > to; y -= 1) {
      let darkCount = 0;
      for (let k = 0; k < 8; k += 1) if (luma(image, x, y - k) < dark) darkCount += 1;
      if (darkCount >= 6) {
        jaw[x] = y;
        break;
      }
    }
  }
  bridgeRises(jaw, chinX, neckLeft, -1);
  bridgeRises(jaw, chinX, neckRight, 1);
  let smooth = Int32Array.from(jaw);
  for (let x = neckLeft + 6; x <= neckRight - 6; x += 1) {
    let sum = 0;
    for (let k = -6; k <= 6; k += 1) sum += jaw[x + k];
    smooth[x] = Math.round(sum / 13);
  }
  let slopeLeft = (smooth[neckLeft + 16] - smooth[neckLeft]) / 16;
  let slopeRight = (smooth[neckRight - 16] - smooth[neckRight]) / 16;
  for (let x = 0; x < neckLeft; x += 1) {
    smooth[x] = Math.round(Math.max(earLine, smooth[neckLeft] - slopeLeft * (neckLeft - x)));
  }
  for (let x = neckRight + 1; x < image.width; x += 1) {
    smooth[x] = Math.round(Math.max(earLine, smooth[neckRight] - slopeRight * (x - neckRight)));
  }
  return smooth;
}

/** Clears thin structures above `top` by an opening of the alpha (shrink, then grow back, by `SLIVER` px). */
function dropSlivers(image, top) {
  let opened = featherMask(featherMask(image, {
    offset: -SLIVER,
    feather: 1,
    channel: 3,
  }), {
    offset: SLIVER,
    feather: 1,
  });
  let data = new Uint8Array(image.data);
  for (let p = 0; p < top * image.width; p += 1) {
    if (opened.data[p * 4] < 128) data[p * 4 + 3] = 0;
  }
  return { ...image, data };
}

/** The head: the bust down to the jaw line plus the beard's hair tips, fading out over `feather` px after them. */
export function headAboveJaw(image, jaw, feather = 3) {
  let { width, height } = image;
  let data = new Uint8Array(image.data);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      let below = y - jaw[x] - BEARD_FRINGE;
      let i = (y * width + x) * 4 + 3;
      data[i] = Math.round(data[i] * Math.min(1, Math.max(0, 1 - below / feather)));
    }
  }
  return { width, height, data };
}

/**
 * The torso: the bust below the head's beard fringe. Between the neck's outlines (`neckColumns`) it runs
 * `NECK_OVERLAP` px up under the head with the skin of `under`, a clean-shaven edit of the bust, so a turned or lifted
 * head uncovers neck instead of a second beard or a hole; `under` fades into the bust over `NECK_BLEND` px below the
 * fringe. The run-on never starts above `neckTop`, where `under` would show the shaved cheek beside the jaw instead of
 * neck. Thin face-edge slivers above `collarTop` are dropped.
 */
export function torsoBelowJaw(image, jaw, { under, neckColumns: [neckLeft, neckRight], neckTop = 0, collarTop }) {
  let { width, height } = image;
  let data = new Uint8Array(image.data);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      let i = (y * width + x) * 4;
      let fringe = jaw[x] + BEARD_FRINGE;
      let inNeck = x >= neckLeft && x <= neckRight;
      let top = inNeck ? Math.min(fringe, Math.max(neckTop, jaw[x] - NECK_OVERLAP)) : fringe;
      if (y < top) {
        data[i + 3] = 0;
        continue;
      }
      if (!inNeck || y >= fringe + NECK_BLEND) continue;
      let t = Math.max(0, (y - fringe) / NECK_BLEND);
      let w = 1 - t * t * (3 - 2 * t);
      for (let c = 0; c < 4; c += 1) data[i + c] = Math.round(under.data[i + c] * w + image.data[i + c] * (1 - w));
      if (y < fringe) data[i + 3] = Math.round(data[i + 3] * Math.min(1, (y - top + 1) / NECK_FADE));
    }
  }
  return dropSlivers({ width, height, data }, collarTop);
}

/** Moves an edit onto the master's pixel grid by the placement `registerLayer` finds (nearest pixel). */
export function alignTo(master, edit) {
  let { scale, x, y, match } = registerLayer(edit, master, [1, 0, 0]);
  let { width, height } = master;
  let data = new Uint8Array(width * height * 4);
  for (let v = 0; v < height; v += 1) {
    for (let u = 0; u < width; u += 1) {
      let sx = Math.round((u + 0.5 - x) / scale - 0.5);
      let sy = Math.round((v + 0.5 - y) / scale - 0.5);
      if (sx < 0 || sy < 0 || sx >= edit.width || sy >= edit.height) continue;
      data.set(edit.data.subarray((sy * edit.width + sx) * 4, (sy * edit.width + sx) * 4 + 4), (v * width + u) * 4);
    }
  }
  return {
    image: { width, height, data },
    placement: { scale, x, y, match },
  };
}

/**
 * The master with an edit composited back only where they differ inside the `near` ellipse ([cx, cy, rx, ry]),
 * feathered so the edited band meets the untouched master without a seam.
 */
export function compositeEdit(master, edit, { near, threshold = 26, grow = 6, feather = 14 }) {
  let mask = featherMask(diffMask(master, [edit], { threshold, near }), { offset: grow, feather });
  return blendByMask(master, edit, mask);
}

/** Lip colour: pinker than the skin and the beard around it (blue close to green, red well above it). */
export const isLip = (rgba) => rgba[3] > 0 && rgba[2] - rgba[1] > -16 && rgba[0] - rgba[1] > 55;

function meanLipColour(image, near) {
  let sum = [0, 0, 0];
  let count = 0;
  for (let y = near[1] - near[3]; y < near[1] + near[3]; y += 1) {
    for (let x = near[0] - near[2]; x < near[0] + near[2]; x += 1) {
      let i = (y * image.width + x) * 4;
      if (!isLip(image.data.subarray(i, i + 4)) || image.data[i] < 120) continue;
      for (let c = 0; c < 3; c += 1) sum[c] += image.data[i + c];
      count += 1;
    }
  }
  return sum.map((value) => value / Math.max(1, count));
}

/**
 * The master with a mouth edit composited over the mouth only: the lips of both images and the opening between them
 * (`changedRegionMask` seeded on the lips' centre line), grown by `grow` px and feathered over `feather` px, so the
 * beard and skin around the lips stay the master's in every frame. The edit's lip pixels are shifted to the master's
 * mean lip colour first, so the lips do not change tone between frames.
 */
export function compositeMouth(master, edit, { near, centre: [cx, cy], threshold = 24, blur = 3, grow = 3, feather = 5 }) {
  let seeds = [];
  for (let y = cy - 15; y <= cy + 15; y += 2) seeds.push([cx, y]);
  let mask = featherMask(changedRegionMask(master, edit, {
    near,
    seeds,
    threshold,
    blur,
    feature: isLip,
  }), {
    offset: grow,
    feather,
  });
  let target = meanLipColour(master, near);
  let current = meanLipColour(edit, near);
  let data = new Uint8Array(edit.data);
  for (let i = 0; i < data.length; i += 4) {
    if (!mask.data[i] || !isLip(edit.data.subarray(i, i + 4))) continue;
    for (let c = 0; c < 3; c += 1) data[i + c] = Math.max(0, Math.min(255, Math.round(data[i + c] + target[c] - current[c])));
  }
  return blendByMask(master, { ...edit, data }, mask);
}
