// Moving face parts of a single-master bust (skills/robla/photoreal-human.md, "Photoreal irises and mood warps"):
// - irises apart from the eye whites, so the gaze moves them under the lids: each iris is lifted off the master as a
//   whole disc (its part under the lids completed from the part the opening shows), and the white is filled in over
//   the place it leaves on the master, so a moving iris never uncovers the old one (separateIrises paints both in code;
//   a build with generated edits of the master takes them from those, see eyeFromEdits in ./human-cut.mjs);
// - the openings the irises show through, and lowered lids from an edit that shows them (a half-closed eye);
// - warps keyed on the mood inputs, which move the face as its muscles do (brows, lids, cheeks, mouth corners).

import { combinations } from './biped.mjs';
import { featherMask, insidePolygon } from './cut.mjs';

const smooth = (from, to, v) => {
  let t = Math.min(1, Math.max(0, (v - from) / (to - from)));
  return t * t * (3 - 2 * t);
};

/** A mask of a polygon (channel 0 and alpha): each pixel's covered share, sampled `samples` x `samples` times. */
export function polygonMask({ width, height }, points, samples = 4) {
  let data = new Uint8Array(width * height * 4);
  let inside = insidePolygon(points);
  let xs = points.map(([x]) => x);
  let ys = points.map(([, y]) => y);
  for (let y = Math.max(0, Math.floor(Math.min(...ys))); y <= Math.min(height - 1, Math.ceil(Math.max(...ys))); y += 1) {
    for (let x = Math.max(0, Math.floor(Math.min(...xs))); x <= Math.min(width - 1, Math.ceil(Math.max(...xs))); x += 1) {
      let hits = 0;
      for (let sy = 0; sy < samples; sy += 1) {
        for (let sx = 0; sx < samples; sx += 1) if (inside(x + (sx + 0.5) / samples, y + (sy + 0.5) / samples)) hits += 1;
      }
      let value = Math.round((255 * hits) / samples ** 2);
      data.fill(value, (y * width + x) * 4, (y * width + x) * 4 + 3);
      data[(y * width + x) * 4 + 3] = value;
    }
  }
  return { width, height, data };
}

/**
 * The eyes' openings as a layer (white, alpha the covered share): the shape the irises show through. Each eye gives
 * `opening`, the polygon just inside its lid lines. The edge fades over `tuck` px inside the lid lines, so an iris slides
 * under the lid's margin instead of ending at a line.
 * @param {{ width: number, height: number }} size
 * @param {Array<{ opening: number[][] }>} eyes
 * @param {{ tuck?: number }} [options]
 */
export function eyeOpenings(size, eyes, { tuck = 3 } = {}) {
  let { width, height } = size;
  let opening = { width, height, data: new Uint8Array(width * height * 4) };
  for (let { opening: points } of eyes) {
    let tucked = featherMask(polygonMask(size, points), { offset: -tuck / 2, feather: tuck });
    for (let i = 0; i < tucked.data.length; i += 4) {
      if (tucked.data[i]) opening.data.set([255, 255, 255, Math.max(opening.data[i + 3], tucked.data[i])], i);
    }
  }
  return opening;
}

/**
 * The irises of a master apart from its eye whites. Each eye gives `iris` [cx, cy, r] and `opening`, the polygon just
 * inside its lid lines. Returns, all canvas-sized:
 * - `plate`: the master with each iris replaced, inside its opening, by a smooth fill from the white and the lid lines
 *   around it;
 * - `irises`: the irises as whole discs: the master where the opening shows them, the part under the lids taken from
 *   the same ring across the iris's middle row (the nearest shown angle), darkened by `shade` above the middle, where
 *   the upper lid shadows it;
 * - `opening`: the openings as a layer (white, alpha the covered share), the shape the irises show through. Its edge
 *   fades over `tuck` px inside the lid lines, so an iris slides under the lid's margin instead of ending at a line.
 * @param {{ width: number, height: number, data: Uint8Array }} image
 * @param {Array<{ iris: number[], opening: number[][] }>} eyes
 * @param {{ shade?: number, tuck?: number }} [options]
 */
export function separateIrises(image, eyes, { shade = 0.8, tuck = 3 } = {}) {
  let { width, height } = image;
  let plate = { width, height, data: new Uint8Array(image.data) };
  let irises = { width, height, data: new Uint8Array(width * height * 4) };
  let at = (x, y) => (y * width + x) * 4;
  for (let { iris: [cx, cy, r], opening: points } of eyes) {
    let shape = polygonMask(image, points);
    let shown = featherMask(shape, { offset: -1, feather: 1 });
    let reach = featherMask(shape, { offset: 1, feather: 2 });
    let isShown = (x, y) => shown.data[at(x, y)] >= 250;
    let x0 = Math.floor(cx - r - 3);
    let x1 = Math.ceil(cx + r + 3);
    let y0 = Math.floor(cy - r - 3);
    let y1 = Math.ceil(cy + r + 3);
    // The white over the iris's place: a smooth fill (Laplace) from the pixels around it, the whites beside it and the
    // lid lines above and below, so it shades as the eyeball does.
    let w = x1 - x0 + 1;
    let h = y1 - y0 + 1;
    let replace = new Float32Array(w * h);
    let fill = new Float32Array(w * h * 3);
    for (let y = y0; y <= y1; y += 1) {
      for (let x = x0; x <= x1; x += 1) {
        let k = (y - y0) * w + (x - x0);
        replace[k] = (1 - smooth(r + 1, r + 2.5, Math.hypot(x - cx, y - cy))) * (reach.data[at(x, y)] / 255);
        for (let c = 0; c < 3; c += 1) fill[k * 3 + c] = image.data[at(x, y) + c];
      }
    }
    let value = (x, y, c) => (x < x0 || x > x1 || y < y0 || y > y1 || !replace[(y - y0) * w + (x - x0)]
      ? image.data[at(x, y) + c]
      : fill[((y - y0) * w + (x - x0)) * 3 + c]);
    for (let pass = 0; pass < 1500; pass += 1) {
      for (let y = y0; y <= y1; y += 1) {
        for (let x = x0; x <= x1; x += 1) {
          let k = (y - y0) * w + (x - x0);
          if (!replace[k]) continue;
          for (let c = 0; c < 3; c += 1) fill[k * 3 + c] = (value(x - 1, y, c) + value(x + 1, y, c) + value(x, y - 1, c) + value(x, y + 1, c)) / 4;
        }
      }
    }
    for (let k = 0; k < w * h; k += 1) {
      if (!replace[k]) continue;
      let i = at(x0 + (k % w), y0 + Math.floor(k / w));
      for (let c = 0; c < 3; c += 1) plate.data[i + c] = Math.round(fill[k * 3 + c] * replace[k] + image.data[i + c] * (1 - replace[k]));
    }
    let ring = [];
    for (let y = y0; y <= y1; y += 1) {
      for (let x = x0; x <= x1; x += 1) {
        let d = Math.hypot(x - cx, y - cy);
        if (d <= r && isShown(x, y)) ring.push({ x, y, d, angle: Math.atan2(y - cy, x - cx) });
      }
    }
    for (let y = y0; y <= y1; y += 1) {
      for (let x = x0; x <= x1; x += 1) {
        let i = at(x, y);
        let d = Math.hypot(x - cx, y - cy);
        let alpha = Math.min(1, Math.max(0, r + 0.5 - d));
        if (!alpha) continue;
        let rgb;
        if (isShown(x, y)) {
          rgb = [0, 1, 2].map((c) => image.data[i + c]);
        } else {
          let mirrored = Math.atan2(cy - y, x - cx);
          let best = ring.filter((p) => Math.abs(p.d - d) <= 1).reduce((a, p) => {
            let gap = Math.abs(Math.atan2(Math.sin(p.angle - mirrored), Math.cos(p.angle - mirrored)));
            return !a || gap < a.gap ? { p, gap } : a;
          }, null)?.p ?? ring.reduce((a, p) => (Math.abs(p.d - d) < Math.abs(a.d - d) ? p : a));
          let dim = y < cy ? shade : 1;
          rgb = [0, 1, 2].map((c) => Math.round(image.data[at(best.x, best.y) + c] * dim));
        }
        irises.data.set([...rgb, Math.round(255 * alpha)], i);
      }
    }
  }
  return { plate, irises, opening: eyeOpenings(image, eyes, { tuck }) };
}

/**
 * Lowered upper lids (a half-closed eye) from an edit of the master that shows them, as a layer over the open eyes.
 * Inside each opening the lid reaches down to its edge in the edit: per column, the first pixel `skip` px or more below
 * the opening's top (a crease can lie on the open lid's line) darker than `darker` times the lid skin just above the
 * opening: the lash line, or the iris the lid rests on; without one the lid covers the column. The edges are smoothed
 * by a running median over `median` columns, and the lid keeps `lash` px of the lash line below its edge. Above the opening, `band` px of
 * the edit's lid skin cover the master's fold, fading into the face over their upper `fade` px; beside the opening
 * they reach down to the line between its corners (the lowered lid covers the open lid's lashes there), not below it.
 * The edit's pixels are taken as they are: tone them to the master first.
 * @param {{ width: number, height: number, data: Uint8Array }} edit
 * @param {Array<{ iris: number[], opening: number[][] }>} eyes
 * @param {{ band?: number, fade?: number, lash?: number, darker?: number, skip?: number, median?: number }} [options]
 */
export function loweredLids(edit, eyes, { band = 14, fade = 6, lash = 2, darker = 0.7, skip = 2, median = 9 } = {}) {
  let { width, height } = edit;
  let data = new Uint8Array(width * height * 4);
  let at = (x, y) => (y * width + x) * 4;
  let lum = (x, y) => 0.3 * edit.data[at(x, y)] + 0.59 * edit.data[at(x, y) + 1] + 0.11 * edit.data[at(x, y) + 2];
  for (let { opening } of eyes) {
    let shape = polygonMask(edit, opening);
    let [outer, inner] = [...opening].sort(([a], [b]) => a - b).filter((_, n, all) => n === 0 || n === all.length - 1);
    let cornerLine = lineAt([outer, inner]);
    let skin = featherMask(shape, { offset: band - fade / 2, feather: fade });
    let xs = opening.map(([x]) => x);
    let ys = opening.map(([, y]) => y);
    let [x0, x1, y0, y1] = [Math.floor(Math.min(...xs)), Math.ceil(Math.max(...xs)), Math.floor(Math.min(...ys)), Math.ceil(Math.max(...ys))];
    let found = [];
    for (let x = x0; x <= x1; x += 1) {
      let rows = [];
      for (let y = y0; y <= y1; y += 1) if (shape.data[at(x, y)] >= 128) rows.push(y);
      if (rows.length < 2) continue;
      let [top, bottom] = [rows[0], rows.at(-1)];
      let lid = (lum(x, top - 4) + lum(x, top - 5) + lum(x, top - 6)) / 3;
      let edge = top + skip;
      while (edge <= bottom && lum(x, edge) > darker * lid) edge += 1;
      found.push([x, edge]);
    }
    let half = Math.floor(median / 2);
    let edges = new Map(found.map(([x], n) => {
      let near = found.slice(Math.max(0, n - half), n + half + 1).map(([, edge]) => edge).sort((a, b) => a - b);
      return [x, near[Math.floor(near.length / 2)]];
    }));
    for (let y = y0 - band - 1; y <= y1; y += 1) {
      for (let x = x0 - band - 1; x <= x1 + band + 1; x += 1) {
        let i = at(x, y);
        let inside = shape.data[i] / 255;
        let lidCover = edges.has(x) ? Math.min(1, Math.max(0, edges.get(x) + lash + 0.5 - y)) : 0;
        let above = (skin.data[i] / 255) * (1 - smooth(cornerLine(x) - 2, cornerLine(x) + 2, y));
        let alpha = Math.round(edit.data[i + 3] * (inside * lidCover + (1 - inside) * above));
        if (alpha <= data[i + 3]) continue;
        data.set(edit.data.subarray(i, i + 3), i);
        data[i + 3] = alpha;
      }
    }
  }
  return { width, height, data };
}

/**
 * A warp over `rect` (a grid of `cols` x `rows` cells) keyed on `axes`: at every combination of the axes' keys (the
 * first axis changing slowest, as the format stores keyforms) each grid point moves by `offset(x, y, values)`.
 * @param {string} id
 * @param {{ parent: string, rect: number[], cols: number, rows: number, axes: string[], keysOf: (id: string) => number[], offset: (x: number, y: number, values: Record<string, number>) => number[] }} options
 */
export function faceWarp(id, { parent, rect, cols, rows, axes, keysOf, offset }) {
  let round = (value) => Math.round(value * 100) / 100;
  return {
    id,
    type: 'warp',
    parent,
    rect,
    grid: {
      cols,
      rows,
    },
    axes,
    keyforms: combinations(axes, keysOf).map((values) => {
      let points = [];
      for (let r = 0; r <= rows; r += 1) {
        for (let c = 0; c <= cols; c += 1) points.push(...offset(rect[0] + (rect[2] * c) / cols, rect[1] + (rect[3] * r) / rows, values).map(round));
      }
      return points;
    }),
  };
}

/**
 * A weight that is 1 well inside `rect` and falls to 0 at its edges over `margin` px: a warp built with it leaves the
 * points at its border still, so nothing outside it tears.
 * @param {number[]} rect
 * @param {number} margin
 */
export const insideWeight = ([x, y, w, h], margin) => (px, py) => smooth(x, x + margin, px) * (1 - smooth(x + w - margin, x + w, px))
  * smooth(y, y + margin, py) * (1 - smooth(y + h - margin, y + h, py));

/**
 * The height of a polyline of [x, y] points at `x` (linear between them, the end heights beyond them).
 * @param {number[][]} points sorted by x
 */
export const lineAt = (points) => (x) => {
  let next = points.findIndex(([px]) => px >= x);
  if (next === 0) return points[0][1];
  if (next < 0) return points.at(-1)[1];
  let [[x0, y0], [x1, y1]] = [points[next - 1], points[next]];
  return y0 + ((y1 - y0) * (x - x0)) / (x1 - x0);
};

export { smooth };
