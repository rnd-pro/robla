// Cuts a single-master bust (a photoreal human, see skills/robla/photoreal-human.md) into rig layers. One generated bust
// is the only art source; same-image edits of it supply closed eyes, the mouths and the mood faces. Art is never
// redrawn: pixels are copied, a flat studio background becomes alpha, and an edit is composited back only where it
// differs from the master, so no seam and no drift outside the edited feature reaches the rig.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { decodePng } from '../../src/avatar/png.js';
import { blendByMask, changedRegionMask, connected, diffMask, featherMask, maskLayer } from './cut.mjs';
import { registerLayer } from './register.mjs';

export const readSource = (folder, name) => decodePng(readFileSync(join(folder, `${name}.png`)));

const gapFromWhite = (data, i) => 255 - Math.min(data[i], data[i + 1], data[i + 2]);

/** Enclosed near-white regions of at least `minArea` px, outside the `protect` ellipses ([cx, cy, rx, ry]). */
function whitePockets(image, background, near, { minArea, protect }) {
  let { width, height, data } = image;
  let seen = new Uint8Array(width * height);
  let pockets = [];
  let inside = (x, y) => protect.some(([cx, cy, rx, ry]) => ((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2 <= 1);
  for (let p = 0; p < width * height; p += 1) {
    if (seen[p] || background.has(p) || !near(data.subarray(p * 4, p * 4 + 4))) continue;
    let region = [];
    let queue = [p];
    seen[p] = 1;
    while (queue.length) {
      let i = queue.pop();
      region.push(i);
      let x = i % width;
      for (let j of [x > 0 ? i - 1 : -1, x < width - 1 ? i + 1 : -1, i - width, i + width]) {
        if (j < 0 || j >= width * height || seen[j] || !near(data.subarray(j * 4, j * 4 + 4))) continue;
        seen[j] = 1;
        queue.push(j);
      }
    }
    let [sx, sy] = region.reduce(([ax, ay], i) => [ax + (i % width), ay + Math.floor(i / width)], [0, 0]);
    if (region.length >= minArea && !inside(sx / region.length, sy / region.length)) pockets.push(...region);
  }
  return pockets;
}

/**
 * The white studio background as alpha: pixels connected to the top corners and the upper sides through near-white
 * (less than `gap` from white in every channel) become transparent, and an edge band `reach` px wide fades by its
 * distance from white over `edgeGap` levels, un-mixing the white it was blended with. `pockets` also clears the
 * background enclosed by the figure (between curls, beside a neck): near-white regions of at least `minArea` px whose
 * centre lies outside every `protect` ellipse, which keeps white parts of the figure such as eyes and teeth. Inside
 * the `seeThrough` ellipses (curly or flyaway hair, where the background shows between thin strands) every pixel
 * lighter than `edgeGap` from white is un-mixed the same way as the edge band, not only those beside the background.
 */
export function removeWhiteBackground(image, { gap = 22, reach = 2, edgeGap = 70, pockets = null, seeThrough = [] } = {}) {
  let { width, height } = image;
  let seeds = [];
  for (let x = 0; x < width; x += 16) seeds.push([x, 0]);
  for (let y = 0; y < height * 0.6; y += 16) seeds.push([0, y], [width - 1, y]);
  let nearWhite = (rgba) => 255 - Math.min(rgba[0], rgba[1], rgba[2]) < gap;
  let background = connected(image, seeds, nearWhite);
  if (pockets) {
    for (let p of whitePockets(image, background, nearWhite, { minArea: 24, protect: [], ...pockets })) background.add(p);
  }
  let data = new Uint8Array(image.data);
  for (let i of background) data[i * 4 + 3] = 0;
  let nearBackground = (x, y) => {
    for (let dy = -reach; dy <= reach; dy += 1) {
      for (let dx = -reach; dx <= reach; dx += 1) {
        let u = x + dx;
        let v = y + dy;
        if (u >= 0 && v >= 0 && u < width && v < height && background.has(v * width + u)) return true;
      }
    }
    return false;
  };
  let thin = (x, y) => seeThrough.some(([cx, cy, rx, ry]) => ((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2 <= 1);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      let p = y * width + x;
      if (background.has(p) || !(nearBackground(x, y) || (thin(x, y) && gapFromWhite(data, p * 4) < edgeGap))) continue;
      let i = p * 4;
      let alpha = Math.min(1, gapFromWhite(data, i) / edgeGap);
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
 * The jaw line per column. Between the neck's outlines (`neck`) it is the first run of pixels darker than `dark`
 * found scanning up from `from` to `to` (a beard's lower edge, or the shadow under a jaw). Outward from the chin the jaw
 * can only rise, so a column that falls below its inner neighbour hit a collar shadow and is bridged between the
 * reliable columns around it. Beyond the neck the line rises along the jaw's own slope up to `earLine`, just below the
 * ear lobes, so the side of the face and the ears stay whole with the head. `line`, when given, replaces the scan
 * between the outlines: a function of x for a jaw the scan cannot find (light skin over a lit neck).
 * @returns {Int32Array} the jaw y for every x
 */
export function findJaw(image, { chinX, neck: [neckLeft, neckRight], from, to, earLine, dark = 112, line = null }) {
  let jaw = new Int32Array(image.width).fill(from);
  for (let x = neckLeft; x <= neckRight; x += 1) {
    if (line) {
      jaw[x] = Math.round(line(x));
      continue;
    }
    for (let y = from; y > to; y -= 1) {
      let darkCount = 0;
      for (let k = 0; k < 8; k += 1) if (luma(image, x, y - k) < dark) darkCount += 1;
      if (darkCount >= 6) {
        jaw[x] = y;
        break;
      }
    }
  }
  if (!line) {
    bridgeRises(jaw, chinX, neckLeft, -1);
    bridgeRises(jaw, chinX, neckRight, 1);
  }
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

/** Clears thin structures above `top` by an opening of the alpha (shrink, then grow back, by `sliver` px). */
function dropSlivers(image, top, sliver) {
  let opened = featherMask(featherMask(image, {
    offset: -sliver,
    feather: 1,
    channel: 3,
  }), {
    offset: sliver,
    feather: 1,
  });
  let data = new Uint8Array(image.data);
  for (let p = 0; p < top * image.width; p += 1) {
    if (opened.data[p * 4] < 128) data[p * 4 + 3] = 0;
  }
  return { ...image, data };
}

/** The head: the bust down to the jaw line plus `fringe` px (a beard's hair tips), fading out over `feather` px. */
export function headAboveJaw(image, jaw, { fringe = 10, feather = 3 } = {}) {
  let { width, height } = image;
  let data = new Uint8Array(image.data);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      let below = y - jaw[x] - fringe;
      let i = (y * width + x) * 4 + 3;
      data[i] = Math.round(data[i] * Math.min(1, Math.max(0, 1 - below / feather)));
    }
  }
  return { width, height, data };
}

/**
 * The torso: the bust below the head's fringe. Between the neck's outlines (`neckColumns`) it runs `overlap` px up
 * under the head with the pixels of `under` (an edit of the bust that paints the neck hidden under the jaw, such as a
 * clean-shaven one), so a turned or lifted head uncovers neck instead of a second jaw or a hole; `under` fades into
 * the bust over `blend` px below the fringe and the run-on fades in over `fade` px from its top. The run-on never
 * starts above `neckTop`, where `under` would show the cheek beside the jaw instead of neck. `sideRunOn` lists column
 * ranges beside the neck, [fromX, toX, px], where the torso runs px up under the head with the bust's own pixels (a
 * collar or hair behind the head's hair), fading in the same way, so a turned head uncovers them instead of a hole.
 * Thin face-edge slivers (narrower than twice `sliver`) above `collarTop` are dropped.
 */
export function torsoBelowJaw(image, jaw, {
  under,
  neckColumns: [neckLeft, neckRight],
  neckTop = 0,
  collarTop,
  fringe = 10,
  overlap = 60,
  blend = 12,
  fade = 24,
  sliver = 4,
  sideRunOn = [],
}) {
  let { width, height } = image;
  let data = new Uint8Array(image.data);
  let runOn = new Int32Array(width);
  for (let [fromX, toX, px] of sideRunOn) runOn.fill(px, fromX, toX + 1);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      let i = (y * width + x) * 4;
      let edge = jaw[x] + fringe;
      let inNeck = x >= neckLeft && x <= neckRight;
      let top = inNeck ? Math.min(edge, Math.max(neckTop, jaw[x] - overlap)) : edge - runOn[x];
      if (y < top) {
        data[i + 3] = 0;
        continue;
      }
      if (!inNeck) {
        if (y < edge) data[i + 3] = Math.round(data[i + 3] * Math.min(1, (y - top + 1) / fade));
        continue;
      }
      if (y >= edge + blend) continue;
      let t = Math.max(0, (y - edge) / blend);
      let w = 1 - t * t * (3 - 2 * t);
      for (let c = 0; c < 4; c += 1) data[i + c] = Math.round(under.data[i + c] * w + image.data[i + c] * (1 - w));
      if (y < edge) data[i + 3] = Math.round(data[i + 3] * Math.min(1, (y - top + 1) / fade));
    }
  }
  return dropSlivers({ width, height, data }, collarTop, sliver);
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
 * Where an edit differs from the master inside the `near` ellipse ([cx, cy, rx, ry]), grown and feathered. `also`
 * adds the places where other edits differ (closed lids must also cover a mood's wider open eye), and `keepOut` (a
 * mask, see `browMask`) is cut out of the result afterwards.
 */
export function editMask(master, edit, { near, threshold = 26, grow = 6, feather = 14, also = [], keepOut = null }) {
  let mask = featherMask(diffMask(master, [
    edit,
    ...also,
  ], {
    threshold,
    near,
  }), {
    offset: grow,
    feather,
  });
  if (keepOut) {
    for (let i = 0; i < mask.data.length; i += 4) {
      let kept = Math.round((mask.data[i] * (255 - keepOut.data[i])) / 255);
      mask.data.fill(kept, i, i + 3);
    }
  }
  return mask;
}

/**
 * The brows of every image, as a feathered mask: dark pixels connected to a dark pixel of the `seedRows` band
 * ([top, bottom]) inside the `near` ellipse, never below the row `below` (a number, or a function of the column for a
 * brow that ends at a rim). Kept out of a lids layer, so its own brows never land under the different brows of a mood
 * face.
 */
export function browMask(images, { near, seedRows: [top, bottom], below, dark = 90, grow = 2, feather = 4 }) {
  let { width, height } = images[0];
  let inside = (x, y) => ((x - near[0]) / near[2]) ** 2 + ((y - near[1]) / near[3]) ** 2 <= 1;
  let bottomOf = typeof below === 'function' ? below : () => below;
  let out = new Uint8Array(width * height * 4);
  for (let image of images) {
    let isDark = (p) => image.data[p * 4 + 3] > 0 && luma(image, p % width, Math.floor(p / width)) < dark;
    let seen = new Uint8Array(width * height);
    let queue = [];
    for (let y = top; y <= bottom; y += 1) {
      for (let x = 0; x < width; x += 1) if (inside(x, y) && isDark(y * width + x)) queue.push(y * width + x);
    }
    while (queue.length) {
      let p = queue.pop();
      if (seen[p] || !isDark(p)) continue;
      seen[p] = 1;
      out[p * 4] = 255;
      let x = p % width;
      let y = Math.floor(p / width);
      for (let [u, v] of [[x - 1, y], [x + 1, y], [x, y - 1], [x, y + 1]]) {
        if (u >= 0 && u < width && v >= 0 && v < bottomOf(u) && inside(u, v)) queue.push(v * width + u);
      }
    }
  }
  return featherMask({
    width,
    height,
    data: out,
  }, {
    offset: grow,
    feather,
  });
}

/** The master with an edit composited back only where they differ inside the `near` ellipse. */
export function compositeEdit(master, edit, options) {
  return blendByMask(master, edit, editMask(master, edit, options));
}

/**
 * An edit as a layer of its own: only its changed feature (`editMask`), transparent elsewhere, so it can be drawn
 * over the head that shows the master there (closed lids over open eyes, a mood's brows and eyes during speech).
 * Its alpha is the master's times the mask, so the layer never reaches past the silhouette.
 */
export function editLayer(master, edit, options) {
  let mask = editMask(master, edit, options);
  let data = new Uint8Array(edit.data);
  for (let i = 3; i < data.length; i += 4) data[i] = master.data[i];
  return maskLayer({ ...edit, data }, mask);
}

/** Lip colour: pinker than the skin and the beard around it (blue close to green, red well above it). */
export const isLip = (rgba) => rgba[3] > 0 && rgba[2] - rgba[1] > -16 && rgba[0] - rgba[1] > 55;

function meanColour(image, near, feature) {
  let sum = [0, 0, 0];
  let count = 0;
  for (let y = near[1] - near[3]; y < near[1] + near[3]; y += 1) {
    for (let x = near[0] - near[2]; x < near[0] + near[2]; x += 1) {
      let i = (y * image.width + x) * 4;
      if (!feature(image.data.subarray(i, i + 4)) || image.data[i] < 120) continue;
      for (let c = 0; c < 3; c += 1) sum[c] += image.data[i + c];
      count += 1;
    }
  }
  return sum.map((value) => value / Math.max(1, count));
}

/**
 * The master with a mouth edit composited over the mouth only: the lips of both images and the opening between them
 * (`changedRegionMask` seeded on the lips' centre line), grown by `grow` px and feathered over `feather` px, so the
 * skin (or beard) around the lips stays the master's in every frame. The edit's lip pixels (`lip(rgba)`) are shifted
 * to the master's mean lip colour first, so the lips do not change tone between frames.
 */
export function compositeMouth(master, edit, { near, centre: [cx, cy], threshold = 24, blur = 3, grow = 3, feather = 5, lip = isLip }) {
  let seeds = [];
  for (let y = cy - 15; y <= cy + 15; y += 2) seeds.push([cx, y]);
  let mask = featherMask(changedRegionMask(master, edit, {
    near,
    seeds,
    threshold,
    blur,
    feature: lip,
  }), {
    offset: grow,
    feather,
  });
  let target = meanColour(master, near, lip);
  let current = meanColour(edit, near, lip);
  let data = new Uint8Array(edit.data);
  for (let i = 0; i < data.length; i += 4) {
    if (!mask.data[i] || !lip(edit.data.subarray(i, i + 4))) continue;
    for (let c = 0; c < 3; c += 1) data[i + c] = Math.max(0, Math.min(255, Math.round(data[i + c] + target[c] - current[c])));
  }
  return blendByMask(master, { ...edit, data }, mask);
}
