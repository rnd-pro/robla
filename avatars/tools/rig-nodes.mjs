// Rig node builders shared by the standard upright rig (biped.mjs) and the rigs built on it: keyforms over every
// combination of a node's axes, bones and warps, the head turn of one depth, and a rotating head with its neck's bend.

import { gridOffset } from '../../src/avatar/rig.js';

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
 * How far each group of the head stands ahead of the turn's axis in a rotating head (see headRotation), in head half
 * widths: `follow` of the head's surface, `lift` above it, and `muzzle` more at the muzzle (its bell). The axis runs
 * through the ears, so they and the back hair stand on or behind it.
 */
export const ROTATION_GROUPS = Object.freeze({
  head: {
    follow: 1,
    lift: 0,
    muzzle: 0.15,
  },
  mouth: {
    follow: 1,
    lift: 0.02,
    muzzle: 0.25,
  },
  nose: {
    follow: 1,
    lift: 0,
    muzzle: 0.38,
  },
  eyes: {
    follow: 1,
    lift: -0.02,
    muzzle: 0,
  },
  irises: {
    follow: 1,
    lift: 0,
    muzzle: 0,
  },
  brows: {
    follow: 1,
    lift: 0.03,
    muzzle: 0,
  },
  eyewear: {
    follow: 1,
    lift: 0.12,
    muzzle: 0,
  },
  hair: {
    follow: 1,
    lift: 0.06,
    muzzle: 0,
  },
  hairBack: {
    follow: 0,
    lift: -0.3,
    muzzle: 0,
  },
  // Hair on the sides of the skull, above and beside the ears.
  hairSide: {
    follow: 0,
    lift: 0,
    muzzle: 0,
  },
  ear: {
    follow: 0,
    lift: 0,
    muzzle: 0,
  },
});

/**
 * The head turn as a rigid rotation of a head proxy, instead of the slides of headTurnOffset: every point stands at a
 * depth ahead of an axis through the ears, and a turn rotates it about that axis by `yaw` degrees (a nod by `pitch`
 * degrees about the horizontal axis at the head's centre), so the middle of the face moves most, its edges, the ears
 * and the crown little, and the back hair the other way.
 *
 * The proxy's surface is `front` half widths deep at the middle of the face. Across, its depth is
 * (1 - |u / width|^sharpness)^roundness of that, u in head half widths from the centre: an ellipse by default
 * (sharpness 2, roundness 0.5, width 1). A face painted up to the ears and hair beside it needs its outline to stay
 * with them: `width` at the outline, and a higher `sharpness` with `roundness` 1 keep the eyes nearly as deep as the
 * middle while the depth falls to the axis at the outline. Above `brow` it rounds back to the skull's `top`, and from
 * the muzzle down to the `chin` it recedes by `recede`. `groups` replace ROTATION_GROUPS by name.
 *
 * @param {{ center: number[], half: number, muzzle: number[] }} head
 * @param {{ yaw: number, pitch: number, front?: number, width?: number, sharpness?: number, roundness?: number,
 *   brow: number, top: number, chin: number, recede?: number,
 *   groups?: Record<string, { follow: number, lift: number, muzzle: number }> }} rotation
 */
export function headRotation(head, rotation) {
  let { yaw, pitch, front = 1.35, width = 1, sharpness = 2, roundness = 0.5, brow, top, chin, recede = 0.1 } = rotation;
  let groups = {
    ...ROTATION_GROUPS,
    ...rotation.groups,
  };
  let [cx, cy] = head.center;
  let surface = (x, y) => {
    let u = Math.abs(x - cx) / (head.half * width);
    let across = Math.max(0, 1 - u ** sharpness) ** roundness;
    let skull = (brow - y) / (brow - top);
    // The skull rounds back as a parabola: smooth enough at the top for the warp's grid to follow.
    let down = y < brow ? Math.max(0, 1 - skull * skull) : 1 - recede * smooth(head.muzzle[1], chin, y);
    return front * across * down;
  };
  /** A point's depth in the group, in head half widths ahead of the axis. */
  let depthOf = (group, x, y) => {
    let { follow, lift, muzzle } = groups[group];
    return follow * surface(x, y) + lift + muzzle * bell(x, y, head.muzzle, head.muzzle[2]);
  };
  /** The offset of a point of the group at the inputs' `head.yaw` and `head.pitch`. */
  let offset = (group) => {
    if (!groups[group]) throw new Error(`no rotation group ${group}`);
    return (x, y, v) => {
      let turn = (yaw * v['head.yaw'] * Math.PI) / 180;
      let nod = (pitch * v['head.pitch'] * Math.PI) / 180;
      let across = x - cx;
      let depth = depthOf(group, x, y) * head.half;
      let turnedX = across * Math.cos(turn) + depth * Math.sin(turn);
      let turnedDepth = -across * Math.sin(turn) + depth * Math.cos(turn);
      let down = y - cy;
      return [
        turnedX - across,
        down * Math.cos(nod) - turnedDepth * Math.sin(nod) - down,
      ];
    };
  };
  return {
    depthOf,
    offset,
  };
}

/**
 * The neck's bend between a rotating head and the body (see headRotation), as a warp offset: the neck is a column
 * `half` canvas units wide on each side of `x`, its front `depth` head half widths ahead of its axis; at `top` (the jaw)
 * it turns and nods with the head by `turn` of the head's angles and takes the head's roll about `pivot`, and the bend
 * fades evenly down to `base` (the collar), where the body holds it. Past 1.8 of its half width to each side nothing
 * moves.
 *
 * @param {{ yaw: number, pitch: number }} rotation the head's angles, degrees at a full input
 * @param {{ x: number, half: number, top: number, base: number, depth?: number, turn?: number }} neck
 * @param {{ half: number, pivot: number[] }} head
 * @param {number} rollDegrees the head's roll at a full `head.roll`
 */
export const neckBendOffset = (rotation, neck, head, rollDegrees) => (x, y, v) => {
  let { half, top, base, depth = 0.35, turn = 1 } = neck;
  let along = 1 - smooth(1, 1.8, Math.abs(x - neck.x) / half);
  let bend = Math.min(1, Math.max(0, (base - y) / (base - top))) * along;
  if (bend === 0) return [0, 0];
  let u = Math.min(1, Math.abs(x - neck.x) / half);
  let front = depth * Math.sqrt(1 - u * u) * head.half;
  let yawAngle = (turn * rotation.yaw * v['head.yaw'] * Math.PI) / 180;
  let nodAngle = (turn * rotation.pitch * v['head.pitch'] * Math.PI) / 180;
  let rollAngle = (rollDegrees * v['head.roll'] * Math.PI) / 180;
  let across = x - neck.x;
  // The jaw's point above this one, turned about the pivot as the head rolls (clockwise on screen).
  let [px, py] = head.pivot;
  let rollX = (x - px) * Math.cos(rollAngle) - (top - py) * Math.sin(rollAngle) - (x - px);
  let rollY = (x - px) * Math.sin(rollAngle) + (top - py) * Math.cos(rollAngle) - (top - py);
  return [
    bend * (across * (Math.cos(yawAngle) - 1) + front * Math.sin(yawAngle) + rollX),
    bend * (-front * Math.sin(nodAngle) + rollY),
  ];
};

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

/**
 * A warp moved onto another rectangle with the same grid: its offsets sampled there from its own grid (as the engine
 * blends them), so a warp may end where its motion ends; points outside the rectangle stay where they are.
 */
export function warpOnRect(node, rect) {
  let { cols, rows } = node.grid;
  let [rx, ry, rw, rh] = node.rect;
  let sample = (offsets, x, y, o) => {
    let u = Math.min(cols, Math.max(0, ((x - rx) / rw) * cols));
    let v = Math.min(rows, Math.max(0, ((y - ry) / rh) * rows));
    let c = Math.min(cols - 1, Math.floor(u));
    let r = Math.min(rows - 1, Math.floor(v));
    return gridOffset(offsets, cols, rows, c, r, u - c, v - r, o);
  };
  let keyforms = node.keyforms.map((offsets) => {
    let moved = [];
    for (let r = 0; r <= rows; r += 1) {
      for (let c = 0; c <= cols; c += 1) {
        let x = rect[0] + (rect[2] * c) / cols;
        let y = rect[1] + (rect[3] * r) / rows;
        moved.push(round(sample(offsets, x, y, 0)), round(sample(offsets, x, y, 1)));
      }
    }
    return moved;
  });
  return {
    ...node,
    rect,
    keyforms,
  };
}
