// Where an avatar covers its canvas in a pose, from its atlas alpha, and where the background shows through the
// figure in one pose that the figure covered at rest. The layers' triangles are rasterised at a reduced scale, each
// pixel taking the atlas alpha its uvs sample, as the renderer would draw it. Pure: no DOM.

/** A pixel the layers cover to at least this alpha hides the background; less lets it show through. */
const SOLID = 0.9;

/**
 * The pixels a pose of the rig covers, 1 where the drawn layers together reach SOLID alpha. Layers drawn below half
 * opacity, blended (added light), clipped (they stay inside another layer) or drawn by an effect are left out.
 *
 * @param {{ layers: ReadonlyArray<{ indices: Uint16Array }> }} rig from createRig
 * @param {Array<{ index: number, opacity: number, blend: string, clip: string | null, effect?: any, positions: Float32Array, uvs: Float32Array }>} outputs
 *   what `rig.evaluate` returned for the pose
 * @param {{ width: number, height: number, data: Uint8Array | Uint8ClampedArray }} atlas the full atlas, RGBA
 * @param {{ width: number, height: number, scale: number }} grid the mask size and its pixels per canvas unit
 * @returns {Uint8Array}
 */
export function coverageOf(rig, outputs, atlas, { width, height, scale }) {
  let alpha = new Float32Array(width * height);
  for (let out of outputs) {
    if (out.opacity < 0.5 || out.blend !== 'normal' || out.clip || out.effect) continue;
    let { indices } = rig.layers[out.index];
    let p = out.positions;
    let uv = out.uvs;
    for (let t = 0; t < indices.length; t += 3) {
      let a = indices[t];
      let b = indices[t + 1];
      let c = indices[t + 2];
      let ax = p[2 * a] * scale;
      let ay = p[2 * a + 1] * scale;
      let bx = p[2 * b] * scale;
      let by = p[2 * b + 1] * scale;
      let cx = p[2 * c] * scale;
      let cy = p[2 * c + 1] * scale;
      let area = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
      if (Math.abs(area) < 1e-9) continue;
      let x0 = Math.max(0, Math.floor(Math.min(ax, bx, cx)));
      let x1 = Math.min(width - 1, Math.ceil(Math.max(ax, bx, cx)));
      let y0 = Math.max(0, Math.floor(Math.min(ay, by, cy)));
      let y1 = Math.min(height - 1, Math.ceil(Math.max(ay, by, cy)));
      for (let y = y0; y <= y1; y += 1) {
        let py = y + 0.5;
        for (let x = x0; x <= x1; x += 1) {
          let px = x + 0.5;
          // Barycentric weights of the pixel centre; all of one sign inside the triangle.
          let wa = ((bx - px) * (cy - py) - (by - py) * (cx - px)) / area;
          let wb = ((cx - px) * (ay - py) - (cy - py) * (ax - px)) / area;
          let wc = 1 - wa - wb;
          if (wa < 0 || wb < 0 || wc < 0) continue;
          let u = wa * uv[2 * a] + wb * uv[2 * b] + wc * uv[2 * c];
          let v = wa * uv[2 * a + 1] + wb * uv[2 * b + 1] + wc * uv[2 * c + 1];
          let sx = Math.min(atlas.width - 1, Math.max(0, Math.floor(u * atlas.width)));
          let sy = Math.min(atlas.height - 1, Math.max(0, Math.floor(v * atlas.height)));
          let covered = alpha[y * width + x];
          alpha[y * width + x] = covered + (1 - covered) * (atlas.data[4 * (sy * atlas.width + sx) + 3] / 255);
        }
      }
    }
  }
  return Uint8Array.from(alpha, (value) => (value >= SOLID ? 1 : 0));
}

/**
 * The pixels of `mask` whose square of `radius` pixels around them is covered too: the figure without its edge.
 *
 * @param {Uint8Array} mask
 * @param {number} width
 * @param {number} height
 * @param {number} radius
 */
function inner(mask, width, height, radius) {
  let across = new Uint8Array(mask.length);
  for (let y = 0; y < height; y += 1) {
    let run = 0;
    let row = y * width;
    // The covered run ending at each pixel, then whether the window centred on it is covered.
    let runs = new Int32Array(width);
    for (let x = 0; x < width; x += 1) {
      run = mask[row + x] ? run + 1 : 0;
      runs[x] = run;
    }
    for (let x = radius; x < width - radius; x += 1) across[row + x] = runs[x + radius] > 2 * radius ? 1 : 0;
  }
  let result = new Uint8Array(mask.length);
  for (let x = 0; x < width; x += 1) {
    let run = 0;
    let runs = new Int32Array(height);
    for (let y = 0; y < height; y += 1) {
      run = across[y * width + x] ? run + 1 : 0;
      runs[y] = run;
    }
    for (let y = radius; y < height - radius; y += 1) result[y * width + x] = runs[y + radius] > 2 * radius ? 1 : 0;
  }
  return result;
}

/**
 * Where the background shows through the figure in a pose: pixels inside the rest figure (at least `inset` pixels
 * from its edge) that the pose leaves uncovered while it covers pixels on both sides of them in their row within
 * `reach` pixels. A gap opening at the outline is not a hole, nor is the space a moved part leaves between two others
 * (a raised arm in a loop of the tail); a hole wider than twice the reach is counted along its edges.
 *
 * @param {Uint8Array} rest coverage at rest
 * @param {Uint8Array} pose coverage in the pose
 * @param {{ width: number, height: number, inset: number, reach: number }} grid
 * @returns {{ count: number, box: [number, number, number, number] | null, mask: Uint8Array }} the hole pixels, their
 *   bounds and where they are
 */
export function holesIn(rest, pose, { width, height, inset, reach }) {
  let inside = inner(rest, width, height, inset);
  let mask = new Uint8Array(rest.length);
  let count = 0;
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  let left = new Int32Array(width);
  for (let y = 0; y < height; y += 1) {
    let row = y * width;
    // Farther than any reach when no covered pixel lies to the left (an Int32Array cannot hold Infinity).
    let last = -2 * width;
    for (let x = 0; x < width; x += 1) {
      if (pose[row + x]) last = x;
      left[x] = x - last;
    }
    let next = Infinity;
    for (let x = width - 1; x >= 0; x -= 1) {
      if (pose[row + x]) {
        next = x;
        continue;
      }
      if (!inside[row + x] || left[x] > reach || next - x > reach) continue;
      count += 1;
      mask[row + x] = 1;
      x0 = Math.min(x0, x);
      y0 = Math.min(y0, y);
      x1 = Math.max(x1, x);
      y1 = Math.max(y1, y);
    }
  }
  return {
    count,
    box: count ? [
      x0,
      y0,
      x1,
      y1,
    ] : null,
    mask,
  };
}
