// Cuts for a layered human (human-rig.mjs, skills/robla/photoreal-human.md "Layered human"): the parts a photo master
// shows, separated by geometry measured on the master and by same-frame edits that paint what each part hides.
// Visible pixels always come from the master; an edit only fills what the master does not show. Masks are grayscale
// images on the canvas (channel 0, 0..255), as `featherMask` makes them.

import { insidePolygon } from './cut.mjs';
import { cutLayer, regionMask, soften } from './bust-depth.mjs';

export { cutLayer, regionMask, soften };

const clamp = (v, lo = 0, hi = 255) => Math.min(hi, Math.max(lo, v));

export const polygonMask = (size, points) => regionMask(size, insidePolygon(points));

export const ellipseMask = (size, [cx, cy, rx, ry]) => regionMask(size, (x, y) => ((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2 <= 1);

/**
 * Masks combined pixel by pixel: `combine(a, b, ...)` gets each mask's value as 0..1 and returns 0..1.
 * @param {(...values: number[]) => number} combine
 */
export function maskMath(combine, ...masks) {
  let { width, height } = masks[0];
  let data = new Uint8Array(width * height * 4);
  for (let i = 0; i < data.length; i += 4) {
    data.fill(Math.round(255 * clamp(combine(...masks.map((mask) => mask.data[i] / 255)), 0, 1)), i, i + 3);
    data[i + 3] = 255;
  }
  return { width, height, data };
}

/** The mask of an image's alpha (at least `min`). */
export const alphaMask = (image, min = 8) => regionMask(image, (x, y) => image.data[(y * image.width + x) * 4 + 3] >= min);

/** `over` drawn on `under` where the mask is set (straight alpha, mask as its coverage). */
export function blendIn(under, over, mask) {
  let data = new Uint8Array(under.data);
  for (let i = 0; i < data.length; i += 4) {
    let m = mask.data[i] / 255;
    if (!m) continue;
    let a0 = (under.data[i + 3] / 255) * (1 - m);
    let a1 = (over.data[i + 3] / 255) * m;
    let a = a0 + a1;
    for (let c = 0; c < 3; c += 1) data[i + c] = a ? Math.round((under.data[i + c] * a0 + over.data[i + c] * a1) / a) : 0;
    data[i + 3] = Math.round(255 * a);
  }
  return { width: under.width, height: under.height, data };
}

/**
 * An edit made on a crop of the canvas, put back on the canvas: `rect` [x, y, width, height] is the crop on the canvas
 * that the edit's whole image shows (bilinear, so a crop enlarged for the edit comes back to its size); outside it the
 * result is transparent.
 */
export function placeEdit(canvas, edit, [rx, ry, rw, rh]) {
  let { width, height } = canvas;
  let data = new Uint8Array(width * height * 4);
  let sx = edit.width / rw;
  let sy = edit.height / rh;
  for (let y = Math.max(0, Math.ceil(ry)); y < Math.min(height, Math.floor(ry + rh)); y += 1) {
    for (let x = Math.max(0, Math.ceil(rx)); x < Math.min(width, Math.floor(rx + rw)); x += 1) {
      let u = Math.min(edit.width - 1.001, Math.max(0, (x - rx + 0.5) * sx - 0.5));
      let v = Math.min(edit.height - 1.001, Math.max(0, (y - ry + 0.5) * sy - 0.5));
      let u0 = Math.floor(u);
      let v0 = Math.floor(v);
      let fu = u - u0;
      let fv = v - v0;
      let i = (y * width + x) * 4;
      for (let c = 0; c < 4; c += 1) {
        let at = (uu, vv) => edit.data[(vv * edit.width + uu) * 4 + c];
        data[i + c] = Math.round((at(u0, v0) * (1 - fu) + at(u0 + 1, v0) * fu) * (1 - fv) + (at(u0, v0 + 1) * (1 - fu) + at(u0 + 1, v0 + 1) * fu) * fv);
      }
    }
  }
  return { width, height, data };
}

/** Where two images differ by at least `threshold` in any colour channel (both solid), as a hard mask. */
export const differs = (a, b, threshold = 40) => regionMask(a, (x, y) => {
  let i = (y * a.width + x) * 4;
  return a.data[i + 3] > 128 && b.data[i + 3] > 128
    && Math.max(Math.abs(a.data[i] - b.data[i]), Math.abs(a.data[i + 1] - b.data[i + 1]), Math.abs(a.data[i + 2] - b.data[i + 2])) >= threshold;
});

/**
 * The eye's opening as drawn on the master, with the eyeball split from the lids: `opening` is the polygon of the
 * visible white and iris (outer corner, upper lid, inner corner, lower lid), `iris` [cx, cy, r] the iris circle.
 * Returns `whites` (the opening with the iris painted out: each row of the white carried across the iris from both
 * sides), `iris` (the visible iris completed to a full disc by mirroring its lower half upward, under the lid) without
 * its highlights, and `glints` (the highlights, pixels whose smallest channel is over `glint`).
 */
export function eyeParts(image, { opening, iris: [cx, cy, r], glint = 185, soft = 1.5 }) {
  let { width, height } = image;
  let open = soften(polygonMask(image, opening), 0.5, soft);
  let whites = new Uint8Array(width * height * 4);
  let irisData = new Uint8Array(width * height * 4);
  let glints = new Uint8Array(width * height * 4);
  let inOpening = (x, y) => open.data[(y * width + x) * 4] > 127;
  let inIris = (x, y, extra = 0) => (x - cx) ** 2 + (y - cy) ** 2 <= (r + extra) ** 2;
  let [x0, x1] = [Math.floor(cx - r - 40), Math.ceil(cx + r + 40)];
  let painted = [];
  for (let y = Math.floor(cy - r - 30); y <= cy + r + 30; y += 1) {
    // The white beside the iris on this row: the nearest opening pixels outside the iris on each side.
    let side = (from, step) => {
      for (let x = from; x >= x0 && x <= x1; x += step) if (inOpening(x, y) && !inIris(x, y, 2)) return x;
      return null;
    };
    let left = side(Math.floor(cx - r), -1);
    let right = side(Math.ceil(cx + r), 1);
    for (let x = x0; x <= x1; x += 1) {
      let i = (y * width + x) * 4;
      let m = open.data[i];
      if (!m) continue;
      let px = image.data.subarray(i, i + 4);
      if (inIris(x, y, 2) && (left !== null || right !== null)) {
        painted.push(y * width + x);
        let a = left ?? right;
        let b = right ?? left;
        let t = b === a ? 0 : (x - a) / (b - a);
        let ia = (y * width + a) * 4;
        let ib = (y * width + b) * 4;
        for (let c = 0; c < 3; c += 1) whites[i + c] = Math.round(image.data[ia + c] * (1 - t) + image.data[ib + c] * t);
      } else {
        whites.set(px.subarray(0, 3), i);
      }
      whites[i + 3] = Math.round((px[3] * m) / 255);
    }
  }
  smoothFill(whites, width, painted);
  // The iris: what the opening shows, the hidden top mirrored from below the centre line.
  for (let y = Math.floor(cy - r - 1); y <= cy + r + 1; y += 1) {
    for (let x = Math.floor(cx - r - 1); x <= cx + r + 1; x += 1) {
      let d = Math.hypot(x - cx, y - cy);
      if (d > r + 1) continue;
      let i = (y * width + x) * 4;
      let shown = inOpening(x, y);
      let sy = shown ? y : Math.round(2 * cy - y);
      let source = sy >= 0 && sy < height && inOpening(x, sy) ? (sy * width + x) * 4 : null;
      if (source === null) {
        // Neither shown nor mirrored: the mean ring colour at this radius on the shown side.
        source = (Math.min(height - 1, Math.round(cy + Math.abs(y - cy))) * width + x) * 4;
      }
      let rgba = image.data.subarray(source, source + 4);
      let edge = clamp((r + 1 - d) * 255, 0, 255);
      if (Math.min(rgba[0], rgba[1], rgba[2]) > glint && shown) {
        glints.set([rgba[0], rgba[1], rgba[2], edge], i);
        continue;
      }
      irisData.set([rgba[0], rgba[1], rgba[2], edge], i);
    }
  }
  fillHoles(irisData, width, [cx, cy, r]);
  return {
    whites: { width, height, data: whites },
    iris: { width, height, data: irisData },
    glints: { width, height, data: glints },
  };
}

/**
 * The eye's opening split into eyeball parts from two same-frame edits: `bare` shows the eye
 * with the iris and pupil replaced by bare white, `full` with the whole iris showing (lids opened wider). `opening` is
 * the polygon of the visible white and iris, `iris` [cx, cy, r] the disc the iris layer carries, `cover` (a mask) where
 * the white is the bare edit's (the iris with its dark rim, grown); elsewhere the opening keeps the source's white.
 * The iris is the source's where the opening shows it (blended in from 2 to 6 px inside the lid line, so the lid line
 * and the wet line of the lower lid stay out of it) and the full edit's under the lids, toned to the iris the source
 * shows next to it: under the upper lid it takes the lid's shade, so a look down shows the iris's top as dark as the
 * source shows it, not a lit band. Highlights of the source (pixels whose smallest channel is over `glint`, with a
 * fringe that fades out by its darkness) are the `glints`; under them, and where the full edit has its own
 * highlights, and where a cool light streak (a reflection running on from the white) crosses its rim, the iris takes
 * the colour of its neighbours (fillHoles, the only pixels code fills). The disc ends half a pixel past `r`; near its
 * rim a pixel whose luminance nears `rimLight` (the white's) fades out.
 * The bare edit's own catchlights on the white (the glints layer carries them) are filled from the white around them.
 * Returns `whites` (the opening's alpha, as eyeParts), `iris` and `glints`.
 */
export function eyeFromEdits(source, { bare, full, opening, iris: [cx, cy, r], cover, glint = 185, rimLight = 135, soft = 1.5 }) {
  let { width, height } = source;
  let inside = polygonMask(source, opening);
  let open = soften(inside, 0.5, soft);
  let lightest = (data, i) => Math.min(data[i], data[i + 1], data[i + 2]);
  let white = blendIn(source, bare, cover);
  let whites = new Uint8Array(width * height * 4);
  for (let i = 0; i < whites.length; i += 4) {
    if (!open.data[i]) continue;
    whites.set(white.data.subarray(i, i + 3), i);
    whites[i + 3] = Math.round((source.data[i + 3] * open.data[i]) / 255);
  }
  // The bare edit keeps the catchlights on the white where the iris was: the glints layer carries them, so on the white
  // they are filled from the white around them (pixels over 25 lighter than the white's local mean, grown 1 px).
  let local = blurLayer(white, 5);
  let reflected = soften(regionMask(source, (x, y) => {
    let i = (y * width + x) * 4;
    return cover.data[i] > 0 && lightest(white.data, i) - lightest(local.data, i) > 25;
  }), 1, 0);
  let painted = [];
  for (let p = 0; p < width * height; p += 1) if (reflected.data[p * 4] > 127 && cover.data[p * 4] > 0 && whites[p * 4 + 3]) painted.push(p);
  smoothFill(whites, width, painted);
  let shown = soften(inside, -4, 4);
  let disc = ellipseMask(source, [cx, cy, r, r]);
  // A highlight with its fringe: the light pixels within 2 px of pixels whose smallest channel is over `glint`.
  let highlights = (image) => {
    let core = soften(regionMask(image, (x, y) => lightest(image.data, (y * width + x) * 4) > glint), 2, 0);
    return (x, y) => {
      let i = (y * width + x) * 4;
      return core.data[i] > 127 && lightest(image.data, i) > glint - 70;
    };
  };
  let sourceGlint = highlights(source);
  let fullGlint = highlights(full);
  let iris = maskMath((d, s) => d * s, disc, regionMask(source, (x, y) => !sourceGlint(x, y)));
  let toned = matchTone(full, source, maskMath((i, s) => (s > 0.99 ? i : 0), iris, shown), 8);
  let irisData = new Uint8Array(width * height * 4);
  let glints = new Uint8Array(width * height * 4);
  for (let y = Math.floor(cy - r - 1); y <= cy + r + 1; y += 1) {
    for (let x = Math.floor(cx - r - 1); x <= cx + r + 1; x += 1) {
      let d = Math.hypot(x - cx, y - cy);
      if (d > r + 1) continue;
      let i = (y * width + x) * 4;
      let edge = clamp((r + 0.5 - d) * 255, 0, 255);
      let m = shown.data[i] / 255;
      if (open.data[i] > 127 && sourceGlint(x, y)) {
        let light = clamp((lightest(source.data, i) - glint + 70) / 70, 0, 1);
        glints.set([...source.data.subarray(i, i + 3), Math.round(edge * light)], i);
        continue;
      }
      if (m < 1 && d < r - 1 && fullGlint(x, y)) continue;
      let colour = [0, 1, 2].map((c) => Math.round(source.data[i + c] * m + toned.data[i + c] * (1 - m)));
      // A cool light streak at the rim is a reflection running on from the white, not iris: it would trail along.
      let [red, green, blue] = colour;
      if (d > r - 5 && 0.3 * red + 0.59 * green + 0.11 * blue > 70 && blue >= red - 3) continue;
      irisData.set([...colour, 255], i);
    }
  }
  fillHoles(irisData, width, [cx, cy, r]);
  // The disc's rim: half a pixel past the fitted edge it ends, and within 3 px of it a pixel as light as the white
  // around the iris is the white, not iris (it would trail a light fringe or line where the iris moves).
  for (let y = Math.floor(cy - r - 1); y <= cy + r + 1; y += 1) {
    for (let x = Math.floor(cx - r - 1); x <= cx + r + 1; x += 1) {
      let i = (y * width + x) * 4;
      if (!irisData[i + 3]) continue;
      let d = Math.hypot(x - cx, y - cy);
      let [red, green, blue] = irisData.subarray(i, i + 3);
      let light = d > r - 3 ? clamp((rimLight - (0.3 * red + 0.59 * green + 0.11 * blue)) / 40, 0, 1) : 1;
      irisData[i + 3] = Math.round(255 * clamp(r + 0.5 - d, 0, 1) * light);
    }
  }
  return {
    whites: { width, height, data: whites },
    iris: { width, height, data: irisData },
    glints: { width, height, data: glints },
  };
}

/**
 * The painted pixels relaxed toward the mean of their neighbours (the white around them held): a row-wise fill
 * leaves streaks where the lids shade the white unevenly; this smooths them into the white's own gradient.
 */
function smoothFill(data, width, painted, passes = 60) {
  let set = new Set(painted);
  for (let pass = 0; pass < passes; pass += 1) {
    for (let p of painted) {
      let sum = [0, 0, 0];
      let n = 0;
      for (let q of [p - 1, p + 1, p - width, p + width]) {
        if (!data[q * 4 + 3] && !set.has(q)) continue;
        for (let c = 0; c < 3; c += 1) sum[c] += data[q * 4 + c];
        n += 1;
      }
      if (n) for (let c = 0; c < 3; c += 1) data[p * 4 + c] = Math.round(sum[c] / n);
    }
  }
}

/** Pixels of the disc left empty (taken by highlights) take the mean of their solid neighbours, outward in. */
function fillHoles(data, width, [cx, cy, r]) {
  for (let pass = 0; pass < 12; pass += 1) {
    let filled = 0;
    for (let y = Math.floor(cy - r); y <= cy + r; y += 1) {
      for (let x = Math.floor(cx - r); x <= cx + r; x += 1) {
        let i = (y * width + x) * 4;
        if (data[i + 3] || Math.hypot(x - cx, y - cy) > r) continue;
        let sum = [0, 0, 0];
        let n = 0;
        for (let [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1], [2, 0], [-2, 0], [0, 2], [0, -2]]) {
          let j = ((y + dy) * width + x + dx) * 4;
          if (data[j + 3] < 200) continue;
          for (let c = 0; c < 3; c += 1) sum[c] += data[j + c];
          n += 1;
        }
        if (n < 2) continue;
        data.set([...sum.map((s) => Math.round(s / n)), 255], i);
        filled += 1;
      }
    }
    if (!filled) break;
  }
}

/**
 * A translucent lens from a photo with it (`withLens`) and an edit without it (`without`), inside `region` (a mask):
 * each pixel is solved as `tint` laid over what is behind it at some opacity, the least-squares opacity over the three
 * channels; `max` caps it, so the eye behind always shows.
 */
export function lensLayer(withLens, without, region, { tint, max = 0.85 }) {
  let { width, height } = withLens;
  let data = new Uint8Array(width * height * 4);
  for (let i = 0; i < data.length; i += 4) {
    let m = region.data[i] / 255;
    if (!m) continue;
    let num = 0;
    let den = 0;
    for (let c = 0; c < 3; c += 1) {
      let d = tint[c] - without.data[i + c];
      num += (withLens.data[i + c] - without.data[i + c]) * d;
      den += d * d;
    }
    let a = den ? clamp(num / den, 0, max) : 0;
    data.set([...tint, Math.round(255 * a * m)], i);
  }
  return { width, height, data };
}

/**
 * The layer box-blurred over `radius` px (two passes, close to a Gaussian), colour weighted by alpha: a smooth glass
 * that keeps its tint and sheen but none of the detail behind it.
 */
export function blurLayer(image, radius) {
  let { width, height } = image;
  let n = width * height;
  let planes = [0, 1, 2, 3].map((c) => Float32Array.from({ length: n }, (_, p) => (c === 3 ? image.data[p * 4 + 3] : (image.data[p * 4 + c] * image.data[p * 4 + 3]) / 255)));
  let pass = (plane, along, across, step, span) => {
    let out = new Float32Array(n);
    for (let a = 0; a < across; a += 1) {
      let at = (k) => plane[a * span + Math.min(along - 1, Math.max(0, k)) * step];
      let sum = 0;
      for (let k = -radius; k <= radius; k += 1) sum += at(k);
      for (let k = 0; k < along; k += 1) {
        out[a * span + k * step] = sum / (2 * radius + 1);
        sum += at(k + radius + 1) - at(k - radius);
      }
    }
    return out;
  };
  planes = planes.map((plane) => {
    for (let k = 0; k < 2; k += 1) plane = pass(pass(plane, width, height, 1, width), height, width, width, 1);
    return plane;
  });
  let data = new Uint8Array(n * 4);
  for (let p = 0; p < n; p += 1) {
    let a = planes[3][p];
    if (a < 0.5) continue;
    for (let c = 0; c < 3; c += 1) data[p * 4 + c] = clamp(Math.round((planes[c][p] * 255) / a));
    data[p * 4 + 3] = Math.round(a);
  }
  return { width, height, data };
}

/**
 * An edit's tone matched to the master: the local colour difference to `reference`, measured where `valid` (a mask)
 * holds and both are opaque, averaged over `radius` and carried into the parts the edit paints alone (a scalp under
 * the hair takes the forehead's light and tint). Where no valid pixel is near, the edit stays as it is.
 */
export function matchTone(image, reference, valid, radius = 48) {
  let { width, height } = image;
  let offset = new Uint8Array(width * height * 4);
  for (let i = 0; i < offset.length; i += 4) {
    if (valid.data[i] < 128 || image.data[i + 3] < 250 || reference.data[i + 3] < 250) continue;
    for (let c = 0; c < 3; c += 1) offset[i + c] = clamp(Math.round(128 + (reference.data[i + c] - image.data[i + c]) / 2));
    offset[i + 3] = 255;
  }
  let spread = blurLayer({
    width,
    height,
    data: offset,
  }, radius);
  let data = Uint8Array.from(image.data);
  for (let i = 0; i < data.length; i += 4) {
    let reach = Math.min(1, spread.data[i + 3] / 64);
    if (!reach) continue;
    for (let c = 0; c < 3; c += 1) data[i + c] = clamp(Math.round(data[i + c] + reach * 2 * (spread.data[i + c] - 128)));
  }
  return { width, height, data };
}

/**
 * A part laid over what an edit shows without it (eyewear glass and frame, brow hairs, a glow), un-mixed: inside
 * `region` (a mask) each pixel gets the least opacity at which some colour over `without` gives `withPart`, and that
 * colour. Differences up to `floor` per channel are an edit's drift, not the part, and count as none.
 */
export function unmixLayer(withPart, without, region, { floor = 10 } = {}) {
  let { width, height } = withPart;
  let data = new Uint8Array(width * height * 4);
  for (let i = 0; i < data.length; i += 4) {
    let m = region.data[i] / 255;
    if (!m) continue;
    let a = 0;
    for (let c = 0; c < 3; c += 1) {
      let d = withPart.data[i + c] - without.data[i + c];
      let shown = Math.max(0, Math.abs(d) - floor);
      let room = d > 0 ? 255 - without.data[i + c] : without.data[i + c];
      if (shown) a = Math.max(a, room > 0 ? shown / room : 1);
    }
    a = Math.min(1, a);
    if (!a) continue;
    for (let c = 0; c < 3; c += 1) data[i + c] = clamp(Math.round(without.data[i + c] + (withPart.data[i + c] - without.data[i + c]) / a));
    data[i + 3] = Math.round(255 * a * m * (withPart.data[i + 3] / 255));
  }
  return { width, height, data };
}

/**
 * Coloured strands of hair as separate masks: pixels `isStrand(rgba)` accepts inside `region`, joined by a dilation of
 * `join` px, split into connected parts of at least `minArea` px, largest first, at most `count` of them. Each mask is
 * the strand's own pixels (not the dilation), grown by `grow` and feathered by `feather` px.
 */
export function strandMasks(image, region, isStrand, { join = 3, minArea = 400, count = 8, grow = 2, feather = 3 }) {
  let { width, height, data } = image;
  let hit = new Uint8Array(width * height);
  for (let p = 0; p < hit.length; p += 1) if (region.data[p * 4] > 127 && data[p * 4 + 3] > 64 && isStrand(data.subarray(p * 4, p * 4 + 4))) hit[p] = 1;
  let near = soften(regionMask(image, (x, y) => hit[y * width + x] === 1), join, 0);
  let label = new Int32Array(width * height);
  let parts = [];
  for (let p = 0; p < hit.length; p += 1) {
    if (label[p] || near.data[p * 4] < 128) continue;
    let id = parts.length + 1;
    let queue = [p];
    let pixels = [];
    label[p] = id;
    while (queue.length) {
      let q = queue.pop();
      if (hit[q]) pixels.push(q);
      let x = q % width;
      for (let n of [x > 0 ? q - 1 : -1, x < width - 1 ? q + 1 : -1, q - width, q + width]) {
        if (n < 0 || n >= hit.length || label[n] || near.data[n * 4] < 128) continue;
        label[n] = id;
        queue.push(n);
      }
    }
    parts.push(pixels);
  }
  return parts.filter((pixels) => pixels.length >= minArea)
    .sort((a, b) => b.length - a.length)
    .slice(0, count)
    .map((pixels) => {
      let set = new Set(pixels);
      return soften(regionMask(image, (x, y) => set.has(y * width + x)), grow, feather);
    });
}

/**
 * Skin carried up under a jaw: inside `region` (a mask), every row above `from(x)` repeats the pixel `gap` rows below
 * `from(x)` of its column, smoothed across `blur` columns, so a neck reaches up under the chin without the chin's
 * shadow. Returns a copy of `image` with the carried rows.
 */
export function carryUp(image, region, from, { gap = 6, blur = 4 } = {}) {
  let { width, height } = image;
  let data = new Uint8Array(image.data);
  for (let x = 0; x < width; x += 1) {
    let top = from(x);
    if (top === null) continue;
    let sum = [0, 0, 0, 0];
    let n = 0;
    for (let dx = -blur; dx <= blur; dx += 1) {
      let u = x + dx;
      if (u < 0 || u >= width) continue;
      let j = ((Math.round(top) + gap) * width + u) * 4;
      if (image.data[j + 3] < 200) continue;
      for (let c = 0; c < 4; c += 1) sum[c] += image.data[j + c];
      n += 1;
    }
    if (!n) continue;
    let rgba = sum.map((s) => Math.round(s / n));
    for (let y = 0; y < Math.min(height, Math.round(top) + gap); y += 1) {
      let i = (y * width + x) * 4;
      if (region.data[i] > 127) data.set(rgba, i);
    }
  }
  return { width, height, data };
}
