// Evaluates a `robla-avatar-v2` rig. Parameter values pick the keyform of every node (multilinear over the
// node's axes); bones, warp deformers and turn nodes form a tree that moves the vertices of each layer; layers come out in
// draw order with their opacity, blend mode and frame (alternatives, sets of layers whose opacities add up to 1,
// cross-fade without the background or a lower layer of a set showing through); inner parallax shifts a layer's rest
// vertices by their weights before the tree moves them. Pure functions: no DOM; the buffers are reused.
import { BONE_CHANNELS, parameterKeys, validateAvatar } from './format.js';

/** Finds the two keys around `value` on axis `k` and the share of the second one, clamped to the keys' range. */
function locate(keys, value, entity, k) {
  const last = keys.length - 1;
  if (last === 0) {
    entity.i0[k] = 0;
    entity.i1[k] = 0;
    entity.t[k] = 0;
    return;
  }
  const v = Math.min(keys[last], Math.max(keys[0], value));
  let j = 0;
  while (j < last - 1 && v > keys[j + 1]) j += 1;
  entity.i0[k] = j;
  entity.i1[k] = j + 1;
  entity.t[k] = (v - keys[j]) / (keys[j + 1] - keys[j]);
}

/** The arrays an entity with keyforms needs; the keyforms are stored flat, the first axis changing slowest. */
function compileKeyforms(entity, width, params, paramIndex) {
  const axes = (entity.axes ?? []).map((id) => paramIndex.get(id));
  const keysPerAxis = axes.map((index) => parameterKeys(params[index]));
  const strides = axes.map((_, k) => keysPerAxis.slice(k + 1).reduce((count, keys) => count * keys.length, 1));
  const count = keysPerAxis.reduce((total, keys) => total * keys.length, 1);
  const data = new Float64Array(count * width);
  entity.keyforms.forEach((keyform, index) => data.set(keyform, index * width));
  return {
    axes,
    keysPerAxis,
    strides,
    width,
    data,
    i0: new Int32Array(axes.length),
    i1: new Int32Array(axes.length),
    t: new Float64Array(axes.length),
    scratch: new Float64Array(width),
  };
}

/** Multilinear interpolation of the keyforms around the current parameter values, into `out`. */
function interpolateKeyforms(entity, values, out) {
  const n = entity.axes.length;
  for (let k = 0; k < n; k += 1) locate(entity.keysPerAxis[k], values[entity.axes[k]], entity, k);
  out.fill(0);
  for (let corner = 0; corner < 1 << n; corner += 1) {
    let weight = 1;
    let index = 0;
    for (let k = 0; k < n; k += 1) {
      const high = (corner >> k) & 1;
      const t = entity.t[k];
      weight *= high ? t : 1 - t;
      index += (high ? entity.i1[k] : entity.i0[k]) * entity.strides[k];
    }
    if (weight === 0) continue;
    const base = index * entity.width;
    for (let i = 0; i < entity.width; i += 1) out[i] += weight * entity.data[base + i];
  }
}

/** A bone's keyform [angle, x, y, scaleX, scaleY] as the affine matrix [a, b, c, d, e, f] around its pivot. */
function writeMatrix(node) {
  const s = node.scratch;
  const radians = (s[0] * Math.PI) / 180;
  const cos = Math.cos(radians);
  const sin = Math.sin(radians);
  const a = cos * s[3];
  const b = sin * s[3];
  const c = -sin * s[4];
  const d = cos * s[4];
  const [px, py] = node.pivot;
  const m = node.matrix;
  m[0] = a;
  m[1] = b;
  m[2] = c;
  m[3] = d;
  m[4] = px + s[1] - (a * px + c * py);
  m[5] = py + s[2] - (b * px + d * py);
}

/**
 * Turns points on an ellipsoid: a point at `u = (x - cx) / rx` sits at the angle asin(u) of a sphere whose radius
 * is scaled by `1 + depth`; yaw rotates it to asin(u) + yaw. Near parts (depth > 0) move further than the face,
 * parts behind the head (depth < -1) move the other way, and the side towards which the head turns is compressed.
 * Points outside the ellipse keep the displacement of its edge.
 */
function turnAxis(value, center, radius, depth, sin, cos, sign) {
  const u = Math.max(-1, Math.min(1, (value - center) / radius));
  return radius * (1 + depth) * (u * (cos - 1) + sign * Math.sqrt(1 - u * u) * sin);
}

/** Catmull-Rom between p1 and p2. */
const spline = (p0, p1, p2, p3, t) => 0.5 * (2 * p1 + (p2 - p0) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t * t
  + (3 * (p1 - p2) + p3 - p0) * t * t * t);

/**
 * The offset (component `o`) of a warp grid at cell (c, r) and fractions (fu, fv), by a Catmull-Rom spline in both
 * directions: a bent lock follows a smooth curve instead of a broken line. Beyond the grid edge the points are
 * extended linearly, so a grid of one cell blends linearly.
 */
export function gridOffset(offsets, cols, rows, c, r, fu, fv, o) {
  const at = (cc, rr) => {
    const ce = Math.max(0, Math.min(cols, cc));
    const re = Math.max(0, Math.min(rows, rr));
    let value = offsets[2 * (re * (cols + 1) + ce) + o];
    // A point beyond the edge mirrors its neighbour across the edge point (linear extension).
    if (cc !== ce) value = 2 * value - offsets[2 * (re * (cols + 1) + (cc < 0 ? 1 : cols - 1)) + o];
    if (rr !== re) {
      const inner = offsets[2 * ((rr < 0 ? 1 : rows - 1) * (cols + 1) + ce) + o];
      const edge = offsets[2 * (re * (cols + 1) + ce) + o];
      value += edge - inner;
    }
    return value;
  };
  const row = (rr) => spline(at(c - 1, rr), at(c, rr), at(c + 1, rr), at(c + 2, rr), fu);
  return spline(row(r - 1), row(r), row(r + 1), row(r + 2), fv);
}

/**
 * Moves points given in the node's own (rest) space into its parent's space. A bone applies its matrix; a warp
 * displaces the points inside its rectangle by a smooth (Catmull-Rom) blend of its grid offsets; a turn node rotates
 * them on an ellipsoid by yaw and pitch.
 */
function applyNode(node, xs, ys) {
  const count = xs.length;
  if (node.type === 'turn') {
    const [cx, cy] = node.center;
    const [rx, ry] = node.radius;
    const t = node.turn;
    if (t[0] === 0 && t[2] === 0) return;
    for (let i = 0; i < count; i += 1) {
      const x = xs[i];
      const y = ys[i];
      if (t[0] !== 0) xs[i] = x + turnAxis(x, cx, rx, node.depth, t[0], t[1], 1);
      if (t[2] !== 0) ys[i] = y + turnAxis(y, cy, ry, node.depth, t[2], t[3], -1);
    }
    return;
  }
  if (node.type === 'bone') {
    const m = node.matrix;
    for (let i = 0; i < count; i += 1) {
      const x = xs[i];
      const y = ys[i];
      xs[i] = m[0] * x + m[2] * y + m[4];
      ys[i] = m[1] * x + m[3] * y + m[5];
    }
    return;
  }
  const [rx, ry, rw, rh] = node.rect;
  const { cols, rows } = node;
  const offsets = node.scratch;
  for (let i = 0; i < count; i += 1) {
    const x = xs[i];
    const y = ys[i];
    if (x < rx || x > rx + rw || y < ry || y > ry + rh) continue;
    const u = Math.min(cols, ((x - rx) / rw) * cols);
    const v = Math.min(rows, ((y - ry) / rh) * rows);
    const c = Math.min(cols - 1, Math.floor(u));
    const r = Math.min(rows - 1, Math.floor(v));
    const fu = u - c;
    const fv = v - r;
    xs[i] = x + gridOffset(offsets, cols, rows, c, r, fu, fv, 0);
    ys[i] = y + gridOffset(offsets, cols, rows, c, r, fu, fv, 1);
  }
}

/** The rest mesh of a layer in canvas space, its frame-relative uvs and its triangles. */
function compileMesh(layer) {
  if (layer.mesh.grid) {
    const { cols, rows } = layer.mesh.grid;
    const [x, y, w, h] = layer.rect;
    const count = (cols + 1) * (rows + 1);
    const restX = new Float64Array(count);
    const restY = new Float64Array(count);
    const unitU = new Float64Array(count);
    const unitV = new Float64Array(count);
    for (let r = 0; r <= rows; r += 1) {
      for (let c = 0; c <= cols; c += 1) {
        const i = r * (cols + 1) + c;
        restX[i] = x + (w * c) / cols;
        restY[i] = y + (h * r) / rows;
        unitU[i] = c / cols;
        unitV[i] = r / rows;
      }
    }
    const indices = [];
    for (let r = 0; r < rows; r += 1) {
      for (let c = 0; c < cols; c += 1) {
        const a = r * (cols + 1) + c;
        const b = a + cols + 1;
        indices.push(a, a + 1, b, a + 1, b + 1, b);
      }
    }
    return { restX, restY, unitU, unitV, indices: Uint16Array.from(indices) };
  }
  const { vertices, triangles } = layer.mesh;
  return {
    restX: Float64Array.from(vertices, (v) => v[0]),
    restY: Float64Array.from(vertices, (v) => v[1]),
    unitU: Float64Array.from(vertices, (v) => v[2]),
    unitV: Float64Array.from(vertices, (v) => v[3]),
    indices: Uint16Array.from(triangles.flat()),
  };
}

function compileLayer(layer, ctx) {
  const mesh = compileMesh(layer);
  const count = mesh.restX.length;
  // Per-vertex shares: a whole-layer weight applies to every vertex; at each vertex the shares are normalised to 1.
  const shares = (layer.bind ?? [[layer.parent, 1]]).map(([id, weight]) => [id, Array.isArray(weight) ? Float64Array.from(weight) : new Float64Array(count).fill(weight)]);
  const totals = new Float64Array(count);
  for (const [, weights] of shares) for (let i = 0; i < count; i += 1) totals[i] += weights[i];
  for (const [, weights] of shares) for (let i = 0; i < count; i += 1) weights[i] /= totals[i];
  const out = {
    id: layer.id,
    index: ctx.layerCount,
    order: layer.order,
    frame: 'default',
    opacity: 1,
    blend: layer.blend ?? 'normal',
    clip: layer.clip ?? null,
    effect: layer.effect ?? null,
    positions: new Float32Array(2 * count),
    uvs: new Float32Array(2 * count),
  };
  return {
    ...mesh,
    id: layer.id,
    vertexCount: count,
    frames: layer.frames,
    bindings: shares.map(([id, weights]) => ({ node: ctx.nodeIndex.get(id), weights })),
    frameSwitch: layer.frameSwitch
      ? { index: ctx.paramIndex.get(layer.frameSwitch.parameter), steps: [...layer.frameSwitch.steps].sort((a, b) => a[0] - b[0]) }
      : null,
    order: layer.order,
    orderSwitch: layer.orderSwitch
      ? { index: ctx.paramIndex.get(layer.orderSwitch.parameter), steps: [...layer.orderSwitch.steps].sort((a, b) => a[0] - b[0]) }
      : null,
    opacity: layer.opacity ? compileKeyforms(layer.opacity, 1, ctx.params, ctx.paramIndex) : null,
    parallax: layer.parallax ? { index: ctx.parallaxIndex.get(layer.parallax.id), weights: Float64Array.from(layer.parallax.weights) } : null,
    baseX: layer.parallax ? new Float64Array(count) : mesh.restX,
    baseY: layer.parallax ? new Float64Array(count) : mesh.restY,
    xs: new Float64Array(count),
    ys: new Float64Array(count),
    accX: new Float64Array(count),
    accY: new Float64Array(count),
    frame: null,
    out,
  };
}

/** Below this share a layer of a cross-fade is not drawn: rounding never lifts a hidden alternative to full opacity. */
const HIDDEN_SHARE = 1e-6;

/** Draw order: by `order`, then by place in `layers`. */
const drawOrder = (a, b) => a.order - b.order || a.index - b.index;

/**
 * Alternatives: sets of layers that fade over the same inputs with one blend, whose opacities add up to 1 at every
 * keyform (a head per mouth shape; an open eye, its whites, pupils and rim, against the closed lids). The layers of a
 * set share one opacity keyform and show together, whatever their clips. Interpolation keeps the sum between keyforms.
 */
function alternativeGroups(layers) {
  let byInputs = new Map();
  for (let layer of layers) {
    let { opacity, out } = layer;
    if (!opacity?.axes.length || out.effect) continue;
    let key = `${opacity.axes.join(',')}|${out.blend}`;
    if (!byInputs.has(key)) byInputs.set(key, new Map());
    let sets = byInputs.get(key);
    let fade = opacity.data.join(',');
    if (!sets.has(fade)) sets.set(fade, { data: opacity.data, outs: [] });
    sets.get(fade).outs.push(out);
  }
  let splitsOne = (sets) => sets[0].data.every((_, i) => Math.abs(sets.reduce((total, set) => total + set.data[i], 0) - 1) <= 1e-6);
  return [...byInputs.values()]
    .map((sets) => [...sets.values()])
    .filter((sets) => sets.length > 1 && splitsOne(sets))
    .map((sets) => sets.map((set) => set.outs));
}

/**
 * Turns the opacities of alternatives into a cross-fade. Drawn each at its own share, two alternatives half-way
 * through a change cover only 0.75 (0.5 over 0.5) and the page shows through them: a flash of the background over the
 * whole part; the layers of one set, each half transparent, show the lower ones through the upper (the whites through
 * the pupils). Drawn bottom up, each set at its share of the sets drawn so far, the lowest shown one is drawn whole and
 * the result is the same mix with nothing showing through.
 */
function crossFade(group) {
  for (let set of group) set.sort(drawOrder);
  group.sort((a, b) => drawOrder(a[0], b[0]));
  let drawn = 0;
  for (let set of group) {
    let share = set[0].opacity > HIDDEN_SHARE ? set[0].opacity : 0;
    drawn += share;
    for (let out of set) out.opacity = share ? share / drawn : 0;
  }
}

function writeUvs(layer, name, ctx) {
  const [fx, fy, fw, fh] = layer.frames[name];
  for (let i = 0; i < layer.vertexCount; i += 1) {
    layer.out.uvs[2 * i] = (fx + fw * layer.unitU[i]) / ctx.atlasWidth;
    layer.out.uvs[2 * i + 1] = (fy + fh * layer.unitV[i]) / ctx.atlasHeight;
  }
}

/**
 * @param {any} avatar parsed `avatar.json` (v2); throws when it is not valid
 * @returns {{
 *   parameters: ReadonlyArray<{ id: string, min: number, max: number, default: number }>,
 *   layers: ReadonlyArray<{ id: string, vertexCount: number, indices: Uint16Array, blend: string, clip: string | null }>,
 *   evaluate: (values?: Record<string, number>) => Array<{ id: string, index: number, order: number, frame: string,
 *     opacity: number, blend: string, clip: string | null, positions: Float32Array, uvs: Float32Array }>,
 * }} `evaluate` returns the same objects on every call, in the current draw order (an `orderSwitch` can move a layer;
 *   `index` is the layer's place in `layers`). Positions are canvas pixels, uvs are 0..1
 *   of the atlas. Missing parameters take their defaults; values outside a range are clamped.
 */
export function createRig(avatar) {
  const check = validateAvatar(avatar);
  if (!check.valid) throw new Error(`Invalid avatar: ${check.errors.join('; ')}`);
  const params = avatar.parameters.map((p) => ({ id: p.id, min: p.min, max: p.max, default: p.default, keys: parameterKeys(p) }));
  const paramIndex = new Map(params.map((p, i) => [p.id, i]));
  const paramValues = new Float64Array(params.length);
  const nodeIndex = new Map(avatar.nodes.map((node, i) => [node.id, i]));
  const parallaxIndex = new Map((avatar.parallax ?? []).map((entry, i) => [entry.id, i]));
  const ctx = { params, paramIndex, nodeIndex, parallaxIndex, atlasWidth: avatar.atlas.width, atlasHeight: avatar.atlas.height };
  const parallax = (avatar.parallax ?? []).map((entry) => compileKeyforms(entry, 2, params, paramIndex));

  const nodes = avatar.nodes.map((node) => {
    if (node.type === 'turn') {
      return {
        type: 'turn',
        parent: nodeIndex.get(node.parent) ?? -1,
        center: node.center,
        radius: node.radius,
        depth: node.depth ?? 0,
        yaw: node.yaw == null ? -1 : paramIndex.get(node.yaw),
        pitch: node.pitch == null ? -1 : paramIndex.get(node.pitch),
        angle: node.angle.map((degrees) => (degrees * Math.PI) / 180),
        turn: new Float64Array(4), // sin yaw, cos yaw, sin pitch, cos pitch
        chain: [],
      };
    }
    const width = node.type === 'bone' ? BONE_CHANNELS.length : 2 * (node.grid.cols + 1) * (node.grid.rows + 1);
    return {
      ...compileKeyforms(node, width, params, paramIndex),
      type: node.type,
      parent: nodeIndex.get(node.parent) ?? -1,
      pivot: node.pivot ?? [0, 0],
      rect: node.rect,
      cols: node.grid?.cols ?? 0,
      rows: node.grid?.rows ?? 0,
      matrix: new Float64Array(6),
      chain: [],
    };
  });
  // A child deforms points in its parent's rest space, so a chain runs from the node up to the root.
  nodes.forEach((node, index) => {
    const chain = [];
    for (let i = index; i >= 0; i = nodes[i].parent) chain.push(i);
    node.chain = chain;
  });
  const layers = [...avatar.layers].sort((a, b) => a.order - b.order).map((layer, index) => {
    ctx.layerCount = index;
    return compileLayer(layer, ctx);
  });
  const outputs = layers.map((layer) => layer.out);
  const alternatives = alternativeGroups(layers);
  const reorders = layers.some((layer) => layer.orderSwitch);

  function evaluate(values = {}) {
    for (let i = 0; i < params.length; i += 1) {
      const p = params[i];
      const value = Number.isFinite(values[p.id]) ? values[p.id] : p.default;
      paramValues[i] = Math.min(p.max, Math.max(p.min, value));
    }
    for (const node of nodes) {
      if (node.type === 'turn') {
        // A turn parameter's value is multiplied by the node's angle (degrees per unit of the parameter).
        const yaw = node.yaw < 0 ? 0 : paramValues[node.yaw] * node.angle[0];
        const pitch = node.pitch < 0 ? 0 : paramValues[node.pitch] * node.angle[1];
        node.turn[0] = Math.sin(yaw);
        node.turn[1] = Math.cos(yaw);
        node.turn[2] = Math.sin(pitch);
        node.turn[3] = Math.cos(pitch);
        continue;
      }
      interpolateKeyforms(node, paramValues, node.scratch);
      if (node.type === 'bone') writeMatrix(node);
    }
    for (const entry of parallax) interpolateKeyforms(entry, paramValues, entry.scratch);
    for (const layer of layers) {
      const { out } = layer;
      if (layer.opacity) {
        interpolateKeyforms(layer.opacity, paramValues, layer.opacity.scratch);
        out.opacity = Math.min(1, Math.max(0, layer.opacity.scratch[0]));
      }
      let name = 'default';
      if (layer.frameSwitch) {
        const value = paramValues[layer.frameSwitch.index];
        for (const [threshold, frame] of layer.frameSwitch.steps) {
          if (value >= threshold) name = frame;
        }
      }
      if (name !== layer.frame) {
        layer.frame = name;
        writeUvs(layer, name, ctx);
      }
      out.frame = name;
      if (layer.orderSwitch) {
        // Like a frame switch: the last step at or below the value wins; below the first step the layer keeps `order`.
        const value = paramValues[layer.orderSwitch.index];
        let order = layer.order;
        for (const [threshold, next] of layer.orderSwitch.steps) {
          if (value >= threshold) order = next;
        }
        out.order = order;
      }
      // Inner parallax: every rest vertex moves by its own weight times the offset its entry holds now.
      if (layer.parallax) {
        const [dx, dy] = parallax[layer.parallax.index].scratch;
        const { weights } = layer.parallax;
        for (let i = 0; i < layer.vertexCount; i += 1) {
          layer.baseX[i] = layer.restX[i] + weights[i] * dx;
          layer.baseY[i] = layer.restY[i] + weights[i] * dy;
        }
      }
      // Skinning: every bound node moves the rest mesh through its chain; the results are blended by each vertex's weights.
      layer.accX.fill(0);
      layer.accY.fill(0);
      for (const { node, weights } of layer.bindings) {
        layer.xs.set(layer.baseX);
        layer.ys.set(layer.baseY);
        for (const index of nodes[node].chain) applyNode(nodes[index], layer.xs, layer.ys);
        for (let i = 0; i < layer.vertexCount; i += 1) {
          layer.accX[i] += weights[i] * layer.xs[i];
          layer.accY[i] += weights[i] * layer.ys[i];
        }
      }
      for (let i = 0; i < layer.vertexCount; i += 1) {
        out.positions[2 * i] = layer.accX[i];
        out.positions[2 * i + 1] = layer.accY[i];
      }
    }
    for (let group of alternatives) crossFade(group);
    if (reorders) outputs.sort(drawOrder);
    return outputs;
  }

  return {
    parameters: params.map(({ id, min, max, default: value }) => ({ id, min, max, default: value })),
    layers: layers.map(({ id, vertexCount, indices, blend, clip }) => ({ id, vertexCount, indices, blend, clip })),
    evaluate,
  };
}
