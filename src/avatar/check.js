// Acceptance of an avatar against what the engine drives: whether the rig declares every input, whether each one
// visibly changes the drawing, how many depths the head turn separates the layers into and whether each state has
// its own face. Pure: no DOM.
import { AVATAR_INPUTS } from './avatar.js';
import { OPTIONAL_PARTS } from './format.js';
import { gestureValues, resolveGestures, resolveMoods } from './moods.js';
import { createRig } from './rig.js';

/** A motion below this share of the canvas height is not seen on screen (1.5 px on a 768 px avatar). */
const VISIBLE_MOTION = 0.002;
/** Layer motions closer than this share of the canvas height read as one depth. */
const DEPTH_STEP = 0.001;
/** A head turn with fewer depths than this reads as a flat picture sliding. */
const MIN_HEAD_DEPTHS = 4;
const MIN_OPACITY_CHANGE = 0.1;
/** The engine draws these states close to idle on purpose: they are reported, never counted as problems. */
const QUIET_STATES = ['listening', 'speaking'];
/** Speech needs at least a closed, a half open and an open mouth. */
const MIN_MOUTH_SHAPES = 3;
/** Inputs that only show with another one set: the vowel shapes need an open mouth. */
const SHOWN_WITH = { 'mouth.form': { 'mouth.open': 0.6 } };
const MOUTH_OPENINGS = [0, 0.3, 0.6, 1];
const MOUTH_FORMS = [-0.35, 0.2, 0.65];
const FACE_INPUTS = ['eyes.smile', 'brows.y', 'brows.angle', 'mouth.form'];

/**
 * Stable ids of the problems `checkAvatar` reports, so tools can attach a severity or a recorded waiver to a check
 * without parsing its message.
 */
export const AVATAR_CHECKS = Object.freeze({
  'input.missing': 'An engine input is not declared, so the engine\'s motion is dropped.',
  'input.unseen': 'An input is declared but moving it changes nothing visible.',
  'head.depths': 'A head turn separates the layers into too few depths and reads flat.',
  'mood.flat': 'A state shows the same face as idle.',
  'gesture.flat': 'A custom gesture of the avatar moves nothing visible.',
  'mouth.shapes': 'Speech has fewer distinct mouth positions than it needs.',
  'physics.none': 'No physics chain: nothing swings after a movement.',
  'parallax.none': 'No inner parallax: parts move as flat cut-outs.',
});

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
    layers.push({ id, farthest, dx: median(dx), dy: median(dy) });
  }
  return { motion, swapped, layers };
}

/** The number of clearly different values among sorted motions. */
function countSteps(values, step) {
  let sorted = [...values].sort((a, b) => a - b);
  let count = 0;
  let anchor = -Infinity;
  for (let value of sorted) {
    if (value - anchor < step) continue;
    count += 1;
    anchor = value;
  }
  return count;
}

/**
 * @param {any} avatar a valid `robla-avatar-v2` avatar
 * @returns {{
 *   inputs: Array<{ id: string, status: 'ok' | 'missing' | 'unseen' | 'absent', motion: number, swapped: number }>,
 *   depths: Array<{ id: string, layers: number, depths: number }>,
 *   moods: Array<{ state: string, motion: number, swapped: number }>,
 *   gestures: Array<{ name: string, motion: number, swapped: number }>,
 *   features: { mouthShapes: number, physics: number, parallax: number, clipped: number },
 *   problems: string[],
 *   findings: Array<{ check: string, subject: string | null, message: string }>,
 * }} `findings` repeats `problems` with the id of each check (see `AVATAR_CHECKS`) and what it is about; `motion` is the farthest visible vertex as a share of the canvas height; `depths` counts the clearly different
 *   motions of the layers a head turn moves (by each layer's median vertex); `moods` compares the face of each state
 *   (the engine's and the avatar's own) with the idle face, without the arms and the head tilt; `gestures` the rest pose
 *   with each key moment of the avatar's own gestures, keeping the largest change.
 */
export function checkAvatar(avatar) {
  let rig = createRig(avatar);
  let declared = new Map(rig.parameters.map((parameter) => [parameter.id, parameter]));
  let size = avatar.canvas.height;
  let problems = [];
  let findings = [];
  let report = (check, subject, message) => {
    problems.push(message);
    findings.push({ check, subject, message });
  };
  let seen = (change) => visibleChange(change, size);
  let swing = (id) => {
    let { min, max, default: rest } = declared.get(id);
    let context = SHOWN_WITH[id] ?? {};
    let base = rigSnapshot(rig, context);
    let changes = [min, max].filter((value) => value !== rest)
      .map((value) => poseDifference(base, rigSnapshot(rig, { ...context, [id]: value })));
    return changes.sort((a, b) => b.motion + b.swapped.length - a.motion - a.swapped.length)[0];
  };

  // Inputs of a part the character does not have are not expected: one it still declares shows that part's role in
  // another way (a brow-less face shows the brows' angle of a mood with its mouth).
  let absent = new Set((avatar.absent ?? []).flatMap((part) => OPTIONAL_PARTS[part] ?? []));
  let inputs = AVATAR_INPUTS.map((id) => {
    if (absent.has(id) && !declared.has(id)) return { id, status: 'absent', motion: 0, swapped: 0 };
    if (absent.has(id) && !seen(swing(id))) return { id, status: 'absent', motion: 0, swapped: 0 };
    if (!declared.has(id)) {
      report('input.missing', id, `${id}: not declared, the engine's motion is dropped`);
      return { id, status: 'missing', motion: 0, swapped: 0 };
    }
    let change = swing(id);
    let status = seen(change) ? 'ok' : 'unseen';
    if (status === 'unseen') report('input.unseen', id, `${id}: declared but nothing visible changes`);
    return { id, status, motion: change.motion / size, swapped: change.swapped.length };
  });

  let depths = ['head.yaw', 'head.pitch'].filter((id) => declared.has(id)).map((id) => {
    let { min, max } = declared.get(id);
    let change = poseDifference(rigSnapshot(rig, { [id]: min }), rigSnapshot(rig, { [id]: max }));
    let moving = change.layers.filter((layer) => layer.farthest / size >= VISIBLE_MOTION);
    let axis = id === 'head.yaw' ? 'dx' : 'dy';
    let count = countSteps(moving.map((layer) => layer[axis]), size * DEPTH_STEP);
    if (count < MIN_HEAD_DEPTHS) {
      report('head.depths', id, `${id}: the turn moves layers at ${count} depth(s), under ${MIN_HEAD_DEPTHS} it reads flat`);
    }
    return { id, layers: moving.length, depths: count };
  });

  let faces = resolveMoods(avatar);
  let face = (state) => Object.fromEntries(FACE_INPUTS.filter((id) => declared.has(id))
    .map((id) => [id, faces[state][id]]));
  let idle = rigSnapshot(rig, face('idle'));
  let moods = Object.keys(faces).filter((state) => state !== 'idle').map((state) => {
    let change = poseDifference(idle, rigSnapshot(rig, face(state)));
    if (!seen(change) && !QUIET_STATES.includes(state)) report('mood.flat', state, `state ${state}: the face looks the same as idle`);
    return { state, motion: change.motion / size, swapped: change.swapped.length };
  });

  let rest = rigSnapshot(rig, {});
  let gestures = Object.entries(resolveGestures(avatar).custom).map(([name, gesture]) => {
    let moments = [...new Set(Object.values(gesture.tracks).flatMap((keys) => keys.map(([time]) => time)))];
    let change = moments.map((time) => poseDifference(rest, rigSnapshot(rig, gestureValues(gesture, time * gesture.durationMs))))
      .sort((a, b) => b.motion + b.swapped.length - a.motion - a.swapped.length)[0];
    if (!seen(change)) report('gesture.flat', name, `gesture ${name}: nothing visible moves`);
    return { name, motion: change.motion / size, swapped: change.swapped.length };
  });

  let shapes = new Set(MOUTH_OPENINGS.flatMap((open) => MOUTH_FORMS.map((form) => {
    let drawn = rig.evaluate({ 'mouth.open': open, 'mouth.form': form });
    return drawn.filter((layer) => layer.opacity >= 0.5).map((layer) => `${layer.id}@${layer.frame}`).sort().join();
  }))).size;
  if (shapes < MIN_MOUTH_SHAPES) report('mouth.shapes', 'mouth', `mouth: ${shapes} drawn position(s), speech needs ${MIN_MOUTH_SHAPES}`);

  let features = {
    mouthShapes: shapes,
    physics: avatar.physics?.length ?? 0,
    parallax: avatar.layers.filter((layer) => layer.parallax).length,
    clipped: avatar.layers.filter((layer) => layer.clip).length,
  };
  if (!features.physics) report('physics.none', null, 'no physics chain: nothing swings after a movement');
  if (!features.parallax) report('parallax.none', null, 'no inner parallax: parts move as flat cut-outs');

  return { inputs, depths, moods, gestures, features, problems, findings };
}
