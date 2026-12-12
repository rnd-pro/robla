// The bottom cut of a partial-body avatar: a layer whose art ends in a straight horizontal edge (a bust, a waist-up
// figure), as if the body went on below. Such an edge is meant to stand on the bottom of the shown region, but it
// rarely meets it exactly: a cut may end a little above the region's bottom, its last rows of texels fade out,
// texture filtering softens them further and breathing lifts the body. A thin gap opens under the body. A cut is
// found from the atlas alpha once. While the region's bottom edge is near it, a cut that ends above that edge lowers
// the whole figure onto it, and on every frame the cut is stretched a little down past the edge: a fixed overlap in a
// short band above the cut, and what breathing and turning lift it by over the whole height of its layer, so a breath
// stretches the body by a fraction of a percent and never squeezes the band at its bottom. Layers that are not cuts,
// and cuts far from the bottom edge, are drawn as packed.
// Pure functions: no DOM.

/** Alpha from which a texel belongs to the edge of the art, and from which it is solid. */
const EDGE_ALPHA = 128;
const SOLID_ALPHA = 230;
/** A cut's edge lies within this many canvas units of its frame's bottom, a rounded or ragged bottom does not. */
const NEAR_UNITS = 4;
/** How far up the edge is followed: a cut keeps its width over this height, a rounded bottom widens. */
const FAR_UNITS = 16;
/** The share of the width at `FAR_UNITS` that a cut keeps at `NEAR_UNITS`. */
const FLAT_SHARE = 0.8;
/** The narrowest cut, as a share of the avatar's canvas width: narrower flat bottoms are eyes, glasses, hands. */
const MIN_WIDTH_SHARE = 0.15;
/** How far above the shown region's bottom a cut may end and still be lowered onto it, as a share of its height. */
export const CUT_REACH = 0.05;
/** How far past the shown region's bottom the solid art of a cut reaches, in device pixels. */
export const CUT_OVERLAP_PX = 2;
/** The band that holds the fixed overlap is this many times taller than it, so its art lengthens by a quarter. */
const BAND_PER_PULL = 4;

/**
 * Reads the alpha of a rectangle of the loaded atlas image, in its own pixels: one byte per texel, row by row, or
 * RGBA bytes (every fourth is alpha) when `stride` is 4.
 *
 * @typedef {(x: number, y: number, width: number, height: number) => { data: ArrayLike<number>, stride: number } | null} AlphaReader
 */

/**
 * @typedef {{
 *   frames: Set<string>,
 *   vertices: Int32Array,
 *   restY: Float64Array,
 *   bottom: number,
 *   height: number,
 *   fade: number,
 *   scratch: Float32Array,
 * }} BottomCut `frames`: the layer's frames that end in the cut; `vertices`: the vertices of the cut (its bottom
 *   row under the straight part); `restY`: every vertex's rest height; `bottom`: the cut's rest height in canvas
 *   units; `height`: the layer's rest height above the cut; `fade`: how many canvas units its art takes to fade out
 *   under its last solid row, with the texel that texture filtering blends with the empty atlas.
 */

/**
 * How a frame of a layer ends at the bottom, from the atlas alpha: the columns of its straight bottom edge and the
 * height of its fade, in texels; null when the bottom is not a straight edge.
 *
 * @param {{ data: ArrayLike<number>, stride: number }} band the bottom rows of the frame
 * @param {number} width texels per row
 * @param {number} rows rows in the band
 * @param {{ near: number, far: number, minWidth: number }} limits in texels
 * @returns {{ from: number, to: number, fade: number } | null}
 */
export function measureBottomEdge(band, width, rows, { near, far, minWidth }) {
  let { data, stride } = band;
  let alpha = (x, y) => data[stride * (y * width + x) + stride - 1];
  // For every column: how many rows above the frame's bottom its art reaches the edge and becomes solid.
  let edge = new Int32Array(width).fill(rows);
  let solid = new Int32Array(width).fill(rows);
  for (let x = 0; x < width; x += 1) {
    for (let up = 0; up < rows; up += 1) {
      let value = alpha(x, rows - 1 - up);
      if (edge[x] === rows && value >= EDGE_ALPHA) edge[x] = up;
      if (value >= SOLID_ALPHA) {
        solid[x] = up;
        break;
      }
    }
  }
  let longest = (limit) => {
    let best = {
      from: 0,
      to: 0,
    };
    let start = 0;
    for (let x = 0; x <= width; x += 1) {
      if (x < width && edge[x] <= limit) continue;
      if (x - start > best.to - best.from) best = {
        from: start,
        to: x,
      };
      start = x + 1;
    }
    return best;
  };
  let flat = longest(near);
  let wide = longest(far);
  let span = flat.to - flat.from;
  if (span < minWidth || span < FLAT_SHARE * (wide.to - wide.from)) return null;
  let fades = Array.from(solid.subarray(flat.from, flat.to)).sort((a, b) => a - b);
  return {
    ...flat,
    fade: Math.min(rows, fades[Math.floor(fades.length / 2)]),
  };
}

/** The rest mesh of a layer as the rig builds it: canvas positions and frame-relative uvs. */
function restMesh(layer) {
  if (!layer.mesh.grid) return layer.mesh.vertices;
  let { cols, rows } = layer.mesh.grid;
  let [x, y, w, h] = layer.rect;
  let vertices = [];
  for (let r = 0; r <= rows; r += 1) {
    for (let c = 0; c <= cols; c += 1) vertices.push([x + (w * c) / cols, y + (h * r) / rows, c / cols, r / rows]);
  }
  return vertices;
}

/**
 * Finds the layers of an avatar whose frames end in a straight bottom cut (see the top of this file).
 *
 * @param {any} avatar a valid `avatar.json`
 * @param {{ width: number, height: number }} image the loaded atlas image (it may be one of the atlas variants)
 * @param {AlphaReader} readAlpha
 * @returns {Map<string, BottomCut>} by layer id
 */
export function findBottomCuts(avatar, image, readAlpha) {
  let cuts = new Map();
  let ratio = image.width / avatar.atlas.width;
  for (let layer of avatar.layers) {
    if (layer.effect) continue;
    let vertices = restMesh(layer);
    let xs = vertices.map((vertex) => vertex[0]);
    let left = Math.min(...xs);
    let layerWidth = Math.max(...xs) - left;
    let bottomRow = vertices.flatMap((vertex, index) => (vertex[3] >= 1 - 1e-6 ? [index] : []));
    if (!bottomRow.length || !(layerWidth > 0)) continue;
    let frames = new Set();
    let spans = [];
    let fade = 0;
    for (let [name, [fx, fy, fw, fh]] of Object.entries(layer.frames)) {
      let x = Math.round(fx * ratio);
      let width = Math.max(1, Math.round(fw * ratio));
      let texels = width / layerWidth;
      let rows = Math.min(Math.round(fh * ratio), Math.ceil(FAR_UNITS * texels) + 2);
      let band = readAlpha(x, Math.round((fy + fh) * ratio) - rows, width, rows);
      if (!band || rows < 1) continue;
      let cut = measureBottomEdge(band, width, rows, {
        near: Math.max(1, Math.round(NEAR_UNITS * texels)),
        far: Math.max(2, Math.round(FAR_UNITS * texels)),
        minWidth: MIN_WIDTH_SHARE * avatar.canvas.width * texels,
      });
      if (!cut) continue;
      frames.add(name);
      spans.push([left + cut.from / texels, left + cut.to / texels]);
      // A texel more: filtering blends the frame's last texel with the empty atlas below it.
      fade = Math.max(fade, (cut.fade + 1) / texels);
    }
    if (!frames.size) continue;
    let from = Math.min(...spans.map((span) => span[0]));
    let to = Math.max(...spans.map((span) => span[1]));
    let under = bottomRow.filter((index) => vertices[index][0] >= from - 1e-6 && vertices[index][0] <= to + 1e-6);
    if (!under.length) continue;
    let bottom = Math.max(...under.map((index) => vertices[index][1]));
    cuts.set(layer.id, {
      frames,
      vertices: Int32Array.from(under),
      restY: Float64Array.from(vertices, (vertex) => vertex[1]),
      bottom,
      height: bottom - Math.min(...vertices.map((vertex) => vertex[1])),
      fade,
      scratch: new Float32Array(2 * vertices.length),
    });
  }
  return cuts;
}

/**
 * How far the figure is lowered, in canvas units, so that its lowest cut stands on the shown region's bottom edge:
 * by the distance from the cut up to that edge, when the cut ends above it by at most `CUT_REACH` of the region's
 * height; otherwise 0.
 *
 * @param {Map<string, { bottom: number }>} cuts the bottom cuts, or their rest heights
 * @param {{ edge: number, height: number }} region the shown region's bottom and height, in canvas units
 */
export function bottomCutDrop(cuts, { edge, height }) {
  let lowest = -Infinity;
  for (let cut of cuts.values()) lowest = Math.max(lowest, cut.bottom);
  return lowest < edge && lowest >= edge - CUT_REACH * height ? edge - lowest : 0;
}

/**
 * The positions of a cut layer for this frame, stretched down so the solid art of the cut reaches `overlap` canvas
 * units past `edge` (the bottom of the shown region, less the figure's drop); the layer's own positions when the cut
 * already does, or when it ends more than `CUT_REACH` of the region's height above that edge. The pull the cut needs
 * at rest is spread over a band `BAND_PER_PULL` times its height, the same on every frame; what the pose adds to it
 * (a breath, a turn) over the layer's whole height, as a body that breathes stands on its hips.
 *
 * @param {BottomCut} cut
 * @param {Float32Array} positions the layer's evaluated positions, in canvas units
 * @param {{ edge: number, height: number, overlap: number }} region the shown region's bottom and height, and the
 *   overlap, in canvas units
 * @returns {Float32Array}
 */
export function pinBottomCut(cut, positions, { edge, height, overlap }) {
  if (cut.bottom < edge - CUT_REACH * height) return positions;
  let target = edge + overlap + 2 * cut.fade;
  let pull = 0;
  for (let index of cut.vertices) pull = Math.max(pull, target - positions[2 * index + 1]);
  if (pull <= 0) return positions;
  pull = Math.min(pull, CUT_REACH * height + overlap + 2 * cut.fade);
  let rest = Math.min(pull, Math.max(0, target - cut.bottom));
  let band = BAND_PER_PULL * rest;
  let posed = pull - rest;
  let out = cut.scratch;
  out.set(positions);
  for (let i = 0; i < cut.restY.length; i += 1) {
    let above = Math.max(0, cut.bottom - cut.restY[i]);
    let shift = posed * Math.max(0, 1 - above / cut.height);
    if (above < band) shift += rest * (1 - above / band);
    out[2 * i + 1] += shift;
  }
  return out;
}
