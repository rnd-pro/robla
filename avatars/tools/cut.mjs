// Cuts a layer out of a drawn image: its pixels are copied unchanged, never redrawn.

/** The image with only the pixels `kept(x, y, rgba)` names; `kept` may also be a set of pixel indices. */
export function keep(image, kept) {
  let data = new Uint8Array(image.data.length);
  for (let i = 0; i < image.width * image.height; i += 1) {
    let rgba = image.data.subarray(i * 4, i * 4 + 4);
    let wanted = kept instanceof Set ? kept.has(i) : kept(i % image.width, Math.floor(i / image.width), rgba);
    if (wanted) data.set(rgba, i * 4);
  }
  return { width: image.width, height: image.height, data };
}

export const insidePolygon = (points) => (x, y) => points.reduce((inside, [ax, ay], n) => {
  let [bx, by] = points.at(n - 1);
  return (ay > y) !== (by > y) && x < ax + ((y - ay) / (by - ay)) * (bx - ax) ? !inside : inside;
}, false);

/** The pixels reached from each seed point through neighbours that `alike(rgba, seedRgba)` accepts. */
export function connected(image, seeds, alike) {
  let { width, height, data } = image;
  let found = new Set();
  for (let [sx, sy] of seeds) {
    let seed = data.subarray((sy * width + sx) * 4, (sy * width + sx) * 4 + 4);
    let queue = [sy * width + sx];
    while (queue.length) {
      let i = queue.pop();
      if (found.has(i) || !alike(data.subarray(i * 4, i * 4 + 4), seed)) continue;
      found.add(i);
      let x = i % width;
      if (x > 0) queue.push(i - 1);
      if (x < width - 1) queue.push(i + 1);
      if (i >= width) queue.push(i - width);
      if (i < width * (height - 1)) queue.push(i + width);
    }
  }
  return found;
}

/** Peels the light blend a removed background leaves on an edge that has no outline: pixels within `reach` of
 * transparency that `blend(rgba)` names. */
/**
 * Parametric perimeter-gradient filter for any grayscale mask (or RGBA alpha): computes exact chamfer distance
 * to the mask's contour, optionally erodes/dilates by `offset` px, and applies a smoothstep gradient of width
 * `feather` px that follows the exact shape of the mask. Reusable for blending, soft cutouts, physics, and parallax.
 */
export function featherMask(mask, { offset = 0, feather = 16, channel = 0 } = {}) {
  const { width, height, data } = mask;
  const n = width * height;
  const inside = new Uint8Array(n);
  for (let i = 0; i < n; i += 1) inside[i] = data[i * 4 + channel] >= 128 ? 1 : 0;
  const maxD = Math.max(1, Math.abs(offset) + feather + 2);
  const distTo = (target) => {
    const d = new Float32Array(n).fill(maxD);
    for (let y = 0; y < height; y += 1) {
      for (let x = 0; x < width; x += 1) {
        const i = y * width + x;
        if (inside[i] === target) { d[i] = 0; continue; }
        if (x) d[i] = Math.min(d[i], d[i - 1] + 1);
        if (y) d[i] = Math.min(d[i], d[i - width] + 1);
      }
    }
    for (let y = height - 1; y >= 0; y -= 1) {
      for (let x = width - 1; x >= 0; x -= 1) {
        const i = y * width + x;
        if (x < width - 1) d[i] = Math.min(d[i], d[i + 1] + 1);
        if (y < height - 1) d[i] = Math.min(d[i], d[i + width] + 1);
      }
    }
    return d;
  };
  const dOut = distTo(0);
  const dIn = distTo(1);
  const out = new Uint8Array(n * 4);
  for (let i = 0; i < n; i += 1) {
    const signed = (inside[i] ? dOut[i] : -dIn[i]) + offset;
    const t = Math.min(1, Math.max(0, (signed + feather * 0.5) / Math.max(1, feather)));
    const v = Math.round(t * t * (3 - 2 * t) * 255);
    out[i * 4] = v; out[i * 4 + 1] = v; out[i * 4 + 2] = v; out[i * 4 + 3] = 255;
  }
  return { width, height, data: out };
}

/**
 * Builds a binary mask of pixels that differ between `base` and any image in `variants` by at least `threshold`
 * (optionally restricted to an ellipse `near: [cx, cy, rx, ry]` so unrelated background/fur drift is ignored).
 * Feed directly into `featherMask(mask, { offset, feather })` for instant parametric contour blending.
 */
export function diffMask(base, variants, { threshold = 28, near = null } = {}) {
  const { width, height } = base;
  const out = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const i = (y * width + x) * 4;
      out[i + 3] = 255;
      if (near) {
        const dx = (x - near[0]) / near[2];
        const dy = (y - near[1]) / near[3];
        if (dx * dx + dy * dy > 1) continue;
      }
      let maxDiff = 0;
      for (const v of variants) {
        const d = Math.max(
          Math.abs(base.data[i] - v.data[i]),
          Math.abs(base.data[i + 1] - v.data[i + 1]),
          Math.abs(base.data[i + 2] - v.data[i + 2]),
          Math.abs(base.data[i + 3] - v.data[i + 3]),
        );
        if (d > maxDiff) maxDiff = d;
      }
      if (maxDiff >= threshold) {
        out[i] = 255; out[i + 1] = 255; out[i + 2] = 255;
      }
    }
  }
  return { width, height, data: out };
}

/** The mean of each RGB channel over a (2 * radius + 1) square, inside `box` [x, y, width, height] only. */
function boxBlur({ width, data }, [bx, by, bw, bh], radius) {
  let sums = new Float64Array((bw + 1) * (bh + 1) * 3);
  for (let y = 0; y < bh; y += 1) {
    for (let x = 0; x < bw; x += 1) {
      let i = ((by + y) * width + bx + x) * 4;
      for (let c = 0; c < 3; c += 1) {
        let at = ((y + 1) * (bw + 1) + x + 1) * 3 + c;
        sums[at] = data[i + c] + sums[at - 3] + sums[at - (bw + 1) * 3] - sums[at - (bw + 2) * 3];
      }
    }
  }
  let out = new Float32Array(bw * bh * 3);
  for (let y = 0; y < bh; y += 1) {
    for (let x = 0; x < bw; x += 1) {
      let x0 = Math.max(0, x - radius);
      let y0 = Math.max(0, y - radius);
      let x1 = Math.min(bw, x + radius + 1);
      let y1 = Math.min(bh, y + radius + 1);
      let area = (x1 - x0) * (y1 - y0);
      for (let c = 0; c < 3; c += 1) {
        let sum = sums[(y1 * (bw + 1) + x1) * 3 + c] - sums[(y0 * (bw + 1) + x1) * 3 + c]
          - sums[(y1 * (bw + 1) + x0) * 3 + c] + sums[(y0 * (bw + 1) + x0) * 3 + c];
        out[(y * bw + x) * 3 + c] = sum / area;
      }
    }
  }
  return out;
}

/**
 * The region where a same-image edit really changed a feature (a mouth opening, closed lids), as a binary mask: pixels
 * whose blurred colour differs by at least `threshold` inside the `near` ellipse [cx, cy, rx, ry], kept only where
 * connected to `seeds`, with holes closed by `close` px. Blurring by `blur` px first ignores the redrawn hair and skin
 * texture an image model leaves around the edited feature, so the edit is composited only over the feature itself.
 * `feature(rgba)` may name the feature's own pixels (such as lip colour): those of either image join the region, so it
 * covers the whole feature in both, not only where its blurred colour changed.
 */
export function changedRegionMask(base, edit, { near, seeds, threshold = 24, blur = 3, close = 4, feature = null }) {
  let { width, height } = base;
  let box = [
    Math.max(0, Math.floor(near[0] - near[2])),
    Math.max(0, Math.floor(near[1] - near[3])),
  ];
  box.push(Math.min(width, Math.ceil(near[0] + near[2])) - box[0], Math.min(height, Math.ceil(near[1] + near[3])) - box[1]);
  let a = boxBlur(base, box, blur);
  let b = boxBlur(edit, box, blur);
  let changed = {
    width,
    height,
    data: new Uint8Array(width * height * 4),
  };
  for (let y = 0; y < box[3]; y += 1) {
    for (let x = 0; x < box[2]; x += 1) {
      let dx = (box[0] + x - near[0]) / near[2];
      let dy = (box[1] + y - near[1]) / near[3];
      if (dx * dx + dy * dy > 1) continue;
      let k = (y * box[2] + x) * 3;
      let d = Math.max(Math.abs(a[k] - b[k]), Math.abs(a[k + 1] - b[k + 1]), Math.abs(a[k + 2] - b[k + 2]));
      let i = ((box[1] + y) * width + box[0] + x) * 4;
      let own = feature && (feature(base.data.subarray(i, i + 4)) || feature(edit.data.subarray(i, i + 4)));
      if (d >= threshold || own) changed.data[i] = 255;
    }
  }
  let region = connected(changed, seeds, (rgba) => rgba[0] > 0);
  let mask = {
    width,
    height,
    data: new Uint8Array(width * height * 4),
  };
  for (let i of region) mask.data[i * 4] = 255;
  if (!close) return mask;
  let grown = featherMask(mask, {
    offset: close,
    feather: 1,
  });
  let inverse = {
    width,
    height,
    data: grown.data.map((value, i) => (i % 4 === 0 ? 255 - value : 0)),
  };
  let shrunk = featherMask(inverse, {
    offset: close,
    feather: 1,
  });
  return {
    width,
    height,
    data: shrunk.data.map((value, i) => (i % 4 === 0 ? (255 - value >= 128 ? 255 : 0) : 0)),
  };
}

/**
 * Parametric outer-perimeter band mask (e.g. hair/fur tips from an RGBA layer's alpha channel):
 * returns 255 at the outer contour of `image` and smoothly fades to 0 at `band` pixels inward.
 * Ideal for driving secondary tip physics (`addMass`) or edge parallax without hand-painting.
 */
export function perimeterMask(image, { band = 42, bleed = 0, channel = 3 } = {}) {
  const inner = featherMask(image, { offset: -band * 0.5, feather: band, channel });
  const outer = bleed > 0 ? featherMask(image, { offset: bleed * 0.5, feather: bleed, channel }) : null;
  const { width, height, data } = image;
  const out = new Uint8Array(width * height * 4);
  for (let i = 0; i < width * height; i += 1) {
    const inv = 255 - inner.data[i * 4];
    const v = outer
      ? Math.round((outer.data[i * 4] * inv) / 255)
      : (data[i * 4 + channel] >= 128 ? inv : 0);
    out[i * 4] = v; out[i * 4 + 1] = v; out[i * 4 + 2] = v; out[i * 4 + 3] = 255;
  }
  return { width, height, data: out };
}

/** Multiplies an RGBA image's alpha by a grayscale mask (0..255), producing a soft contour-feathered layer. */
export function maskLayer(image, mask) {
  const data = new Uint8Array(image.data);
  for (let i = 0; i < data.length; i += 4) {
    data[i + 3] = Math.round((data[i + 3] * mask.data[i]) / 255);
  }
  return { width: image.width, height: image.height, data };
}

export function blendByMask(base, variant, mask) {
  const { width, height } = base;
  const data = new Uint8Array(base.data);
  for (let i = 0; i < data.length; i += 4) {
    const w = mask.data[i] / 255;
    if (w <= 0) continue;
    if (w >= 1) {
      data[i] = variant.data[i];
      data[i + 1] = variant.data[i + 1];
      data[i + 2] = variant.data[i + 2];
      data[i + 3] = variant.data[i + 3];
    } else {
      for (let c = 0; c < 4; c += 1) {
        data[i + c] = Math.round(base.data[i + c] * (1 - w) + variant.data[i + c] * w);
      }
    }
  }
  return { width, height, data };
}

export function lockHeadBase(base, variant, { cx, cy, rx, ry, feather = 32 }) {
  const { width, height } = base;
  const data = new Uint8Array(base.data);
  const inner = Math.max(0, 1 - feather / Math.max(1, Math.min(rx, ry)));
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const dist = Math.hypot((x - cx) / rx, (y - cy) / ry);
      if (dist >= 1) continue;
      const t = dist <= inner ? 1 : 1 - (dist - inner) / (1 - inner);
      const w = t * t * (3 - 2 * t);
      const i = (y * width + x) * 4;
      for (let c = 0; c < 4; c += 1) {
        data[i + c] = Math.round(base.data[i + c] * (1 - w) + variant.data[i + c] * w);
      }
    }
  }
  return { width, height, data };
}

export function defringe(image, reach, blend) {
  let { width, data } = image;
  let bare = (x, y) => data[(y * width + x) * 4 + 3] < 8;
  return keep(image, (x, y, rgba) => {
    if (!blend(rgba)) return true;
    for (let dy = -reach; dy <= reach; dy += 1) {
      for (let dx = -reach; dx <= reach; dx += 1) {
        if (x + dx >= 0 && y + dy >= 0 && x + dx < width && y + dy < image.height && bare(x + dx, y + dy)) return false;
      }
    }
    return true;
  });
}

/**
 * A generated piece with the pixels its parent image shows of it (the MERGE rule): inside the piece, a pixel comes from
 * `parent` where both agree in colour, compared blurred over `radius` px so felt, fur or paper fibres do not count, and
 * no disagreeing pixel (another part over the piece in the parent, or the piece's own edge) lies within `margin` px;
 * over the next 2 px the two blend. Elsewhere, under what covered the piece, the generated pixels stay. Both images lie
 * on one canvas, the piece registered on the parent. Returns the image and `shown`, the share taken from the parent.
 */
export function mergeVisible(piece, parent, { tolerance = 40, radius = 3, margin = 3 } = {}) {
  let { width, height } = piece;
  let count = width * height;
  let box = [0, 0, width, height];
  let ours = boxBlur(piece, box, radius);
  let theirs = boxBlur(parent, box, radius);
  let reach = margin + 2;
  let distance = new Float32Array(count).fill(reach);
  for (let i = 0; i < count; i += 1) {
    let apart = Math.hypot(ours[i * 3] - theirs[i * 3], ours[i * 3 + 1] - theirs[i * 3 + 1], ours[i * 3 + 2] - theirs[i * 3 + 2]);
    if (piece.data[i * 4 + 3] < 250 || parent.data[i * 4 + 3] < 250 || apart > tolerance) distance[i] = 0;
  }
  for (let i = 0; i < count; i += 1) {
    let x = i % width;
    if (x) distance[i] = Math.min(distance[i], distance[i - 1] + 1);
    if (i >= width) distance[i] = Math.min(distance[i], distance[i - width] + 1);
  }
  for (let i = count - 1; i >= 0; i -= 1) {
    let x = i % width;
    if (x < width - 1) distance[i] = Math.min(distance[i], distance[i + 1] + 1);
    if (i < count - width) distance[i] = Math.min(distance[i], distance[i + width] + 1);
  }
  let data = new Uint8Array(piece.data);
  let taken = 0;
  let inside = 0;
  for (let i = 0; i < count; i += 1) {
    if (piece.data[i * 4 + 3] < 128) continue;
    inside += 1;
    let weight = Math.min(1, Math.max(0, (distance[i] - margin) / 2));
    if (!weight) continue;
    taken += weight;
    for (let c = 0; c < 3; c += 1) data[i * 4 + c] = Math.round(piece.data[i * 4 + c] * (1 - weight) + parent.data[i * 4 + c] * weight);
  }
  return {
    image: { width, height, data },
    shown: inside ? taken / inside : 0,
  };
}

/**
 * A piece of one colour as pixel indices: the pixels reached from `seeds` through neighbours that `alike(rgba)` accepts,
 * with the holes the piece's texture leaves (smaller than `maxHole` pixels) filled. A ring keeps its larger opening.
 */
export function solidRegion(image, seeds, alike, maxHole = 400) {
  let { width, height } = image;
  let found = connected(image, seeds, (rgba) => rgba[3] >= 128 && alike(rgba));
  let outside = new Set();
  for (let start = 0; start < width * height; start += 1) {
    if (found.has(start) || outside.has(start)) continue;
    let hole = [];
    let queue = [start];
    let open = false;
    while (queue.length) {
      let i = queue.pop();
      if (found.has(i) || outside.has(i)) continue;
      outside.add(i);
      hole.push(i);
      let x = i % width;
      if (x === 0 || x === width - 1 || i < width || i >= width * (height - 1)) open = true;
      if (x > 0) queue.push(i - 1);
      if (x < width - 1) queue.push(i + 1);
      if (i >= width) queue.push(i - width);
      if (i < width * (height - 1)) queue.push(i + width);
    }
    if (!open && hole.length < maxHole) for (let i of hole) found.add(i);
  }
  return found;
}
