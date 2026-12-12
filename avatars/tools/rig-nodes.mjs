// Rig node builders shared by the standard upright rig (biped.mjs) and the rigs built on it: keyforms over every
// combination of a node's axes, bones and warps, and the head turn of one depth.

export const round = (value) => Math.round(value * 100) / 100;
export const smooth = (from, to, v) => {
  let t = Math.min(1, Math.max(0, (v - from) / (to - from)));
  return t * t * (3 - 2 * t);
};
export const bell = (x, y, [cx, cy], radius) => Math.exp(-(((x - cx) ** 2 + (y - cy) ** 2) / radius ** 2));

/** Every combination of the axes' keys, the first axis changing slowest, as the format stores keyforms. */
export const combinations = (axes, keysOf) => axes.reduce(
  (all, id) => all.flatMap((values) => keysOf(id).map((key) => ({ ...values, [id]: key }))),
  [{}],
);

/**
 * Node builders over a rig's parameters: `bone(id, parent, pivot, axes, pose)` with pose(values) giving { angle, x, y,
 * scaleX, scaleY }, and `warp(id, parent, rect, cols, rows, axes, offset)` with offset(x, y, values) giving [dx, dy]
 * for every grid point; keyforms at every combination of the axes' keys.
 * @param {{ id: string, min: number, max: number, keys?: number[] }[]} parameters
 */
export function nodeBuilders(parameters) {
  let keysOf = (param) => {
    let found = parameters.find((p) => p.id === param);
    return found.keys ?? [found.min, found.max];
  };
  let bone = (node, parent, pivot, axes, pose) => ({
    id: node,
    type: 'bone',
    ...(parent && { parent }),
    pivot,
    axes,
    keyforms: combinations(axes, keysOf).map((values) => {
      let { angle = 0, x = 0, y = 0, scaleX = 1, scaleY = 1 } = pose(values);
      return [angle, x, y, scaleX, scaleY].map(round);
    }),
  });
  let warp = (node, parent, rect, cols, rows, axes, offset) => ({
    id: node,
    type: 'warp',
    ...(parent && { parent }),
    rect,
    grid: { cols, rows },
    axes,
    keyforms: combinations(axes, keysOf).map((values) => {
      let points = [];
      for (let r = 0; r <= rows; r += 1) {
        for (let c = 0; c <= cols; c += 1) {
          points.push(...offset(rect[0] + (rect[2] * c) / cols, rect[1] + (rect[3] * r) / rows, values).map(round));
        }
      }
      return points;
    }),
  });
  return { keysOf, bone, warp };
}

/**
 * The head turn of one depth as a warp offset: `depth` is [slide, curve, muzzle] in `unit`s at a full turn (see
 * DEPTHS): the whole layer slides, its middle more, and the muzzle more again; a nod moves it by 0.65 of that.
 */
export const headTurnOffset = (head, unit, [slide, curve, muzzle]) => (x, y, v) => {
  let u = (x - head.center[0]) / head.half;
  let w = (y - head.center[1]) / head.half;
  let front = muzzle * bell(x, y, head.muzzle, head.muzzle[2]);
  return [
    unit * v['head.yaw'] * (slide + curve * Math.max(0, 1 - 0.8 * u * u) + front),
    -unit * v['head.pitch'] * 0.65 * (slide + curve * Math.max(0, 1 - 0.8 * w * w) + front),
  ];
};
