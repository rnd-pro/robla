// How two poses of a rig differ on screen, and the thresholds that make a difference visible. Shared by the avatar
// checks, the base level and the mouth mechanics. Pure: no DOM.

/** A motion below this share of the canvas height is not seen on screen (1.5 px on a 768 px avatar). */
export const VISIBLE_MOTION = 0.002;
/** A layer that fades by less than this has not visibly changed. */
export const MIN_OPACITY_CHANGE = 0.1;
/** Inputs that only show with another one set: the vowel shapes need an open mouth. */
const SHOWN_WITH = {
  'mouth.form': {
    'mouth.open': 0.6,
  },
};

/**
 * Whether a `difference` shows on screen: a vertex moves visibly or a layer swaps or fades.
 *
 * @param {{ motion: number, swapped: string[] }} change
 * @param {number} size the canvas height
 */
export const visibleChange = (change, size) => change.motion / size >= VISIBLE_MOTION || change.swapped.length > 0;

const median = (list) => [...list].sort((a, b) => a - b)[list.length >> 1];

/** Copies what `evaluate` returns, which it reuses between calls. */
export const rigSnapshot = (rig, values) => new Map(rig.evaluate(values).map((layer) => [layer.id, {
  positions: Float32Array.from(layer.positions),
  opacity: layer.opacity,
  frame: layer.frame,
  order: layer.order,
}]));

/** How the drawing differs between two poses: the farthest visible vertex and the layers that swap or fade. */
export function poseDifference(from, to) {
  let motion = 0;
  let swapped = [];
  let layers = [];
  for (let [id, a] of from) {
    let b = to.get(id);
    if (Math.max(a.opacity, b.opacity) < MIN_OPACITY_CHANGE) continue;
    if (a.frame !== b.frame || a.order !== b.order || Math.abs(a.opacity - b.opacity) >= MIN_OPACITY_CHANGE) swapped.push(id);
    let dx = [];
    let dy = [];
    let farthest = 0;
    for (let i = 0; i < a.positions.length; i += 2) {
      dx.push(b.positions[i] - a.positions[i]);
      dy.push(b.positions[i + 1] - a.positions[i + 1]);
      farthest = Math.max(farthest, Math.hypot(dx.at(-1), dy.at(-1)));
    }
    motion = Math.max(motion, farthest);
    layers.push({
      id,
      farthest,
      dx: median(dx),
      dy: median(dy),
    });
  }
  return {
    motion,
    swapped,
    layers,
  };
}

/**
 * The vertices that move visibly between two poses: where each one was and how far it went.
 *
 * @param {Map<string, any>} from a `rigSnapshot`
 * @param {Map<string, any>} to a `rigSnapshot` of the same rig
 * @param {number} size the canvas height
 * @returns {Array<{ layer: string, x: number, y: number, dx: number, dy: number }>}
 */
export function movedVertices(from, to, size) {
  let moved = [];
  for (let [layer, a] of from) {
    let b = to.get(layer);
    if (Math.max(a.opacity, b.opacity) < MIN_OPACITY_CHANGE) continue;
    for (let i = 0; i < a.positions.length; i += 2) {
      let dx = b.positions[i] - a.positions[i];
      let dy = b.positions[i + 1] - a.positions[i + 1];
      if (Math.hypot(dx, dy) / size < VISIBLE_MOTION) continue;
      moved.push({
        layer,
        x: a.positions[i],
        y: a.positions[i + 1],
        dx,
        dy,
      });
    }
  }
  return moved;
}

/**
 * The largest change one input makes from its rest, moved to each end of its range (with the inputs it needs set).
 *
 * @param {any} rig from `createRig`
 * @param {string} id a declared input
 */
export function inputChange(rig, id) {
  let { min, max, default: rest } = rig.parameters.find((parameter) => parameter.id === id);
  let context = SHOWN_WITH[id] ?? {};
  let base = rigSnapshot(rig, context);
  let changes = [min, max].filter((value) => value !== rest)
    .map((value) => poseDifference(base, rigSnapshot(rig, {
      ...context,
      [id]: value,
    })));
  return changes.sort((a, b) => b.motion + b.swapped.length - a.motion - a.swapped.length)[0] ?? {
    motion: 0,
    swapped: [],
    layers: [],
  };
}
