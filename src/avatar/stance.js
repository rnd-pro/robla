// How an avatar's head moves within its canvas: where its eyes are at rest and how far up and to the sides its head
// reaches over everything the engine can do to it, for `standAvatar` (layout.js). Measured from the rig alone (an
// atlas frame is trimmed to its art, so a layer's mesh is the extent of its art). Pure: no DOM.
import { avatarEyes } from './layout.js';
import { gestureValues, resolveGestures } from './moods.js';
import { createRig } from './rig.js';

/** The parameters that carry the head and the body under it. */
const CARRIERS = ['head.yaw', 'head.pitch', 'head.roll', 'body.yaw'];
/** How far a vertex must move with `head.pitch` for its layer to belong to the head, in canvas units. */
const MOVED_UNITS = 0.5;
/**
 * The share of the furthest move under `head.pitch` a layer must reach to belong to the head: a rig may carry the
 * body a little with the head (its arms and clothes then move a fraction of what the face does).
 */
const HEAD_SHARE = 0.4;
/** Steps along each gesture at which its values are sampled. */
const GESTURE_STEPS = 20;

/**
 * Bounds of the given layers' positions, merged into `bounds`.
 *
 * @param {ReturnType<ReturnType<typeof createRig>['evaluate']>} outputs
 * @param {Set<string>} ids
 * @param {{ left: number, top: number, right: number }} bounds
 */
function extend(outputs, ids, bounds) {
  for (let out of outputs) {
    if (!ids.has(out.id)) continue;
    for (let i = 0; i < out.positions.length; i += 2) {
      bounds.left = Math.min(bounds.left, out.positions[i]);
      bounds.right = Math.max(bounds.right, out.positions[i]);
      bounds.top = Math.min(bounds.top, out.positions[i + 1]);
    }
  }
}

/**
 * The layers of the head: those `head.pitch` moves furthest (the face, its features, hair, hats and anything worn on
 * the head), effect layers left out.
 *
 * @param {any} avatar
 * @param {ReturnType<typeof createRig>} rig
 */
function headLayers(avatar, rig) {
  let rest = new Map(rig.evaluate({}).map((out) => [out.id, Float32Array.from(out.positions)]));
  let pitch = rig.parameters.find((parameter) => parameter.id === 'head.pitch');
  let effects = new Set(avatar.layers.filter((layer) => layer.effect).map((layer) => layer.id));
  let moves = new Map();
  for (let value of pitch ? [pitch.min, pitch.max] : []) {
    for (let out of rig.evaluate({
      'head.pitch': value,
    })) {
      if (effects.has(out.id)) continue;
      let base = rest.get(out.id);
      let move = out.positions.reduce((most, position, i) => Math.max(most, Math.abs(position - base[i])), 0);
      moves.set(out.id, Math.max(moves.get(out.id) ?? 0, move));
    }
  }
  let furthest = Math.max(0, ...moves.values());
  let least = Math.max(MOVED_UNITS, furthest * HEAD_SHARE);
  return new Set([...moves].filter(([, move]) => move > least).map(([id]) => id));
}

/**
 * The values the head is sampled at: every combination of the carriers at their minimum, default and maximum, with
 * every physics output at its minimum, then at its maximum (a swung strand reaches furthest with the head turned),
 * breathing in; and each of the avatar's own gestures along its length.
 *
 * @param {any} avatar
 * @param {ReturnType<typeof createRig>} rig
 * @returns {Array<Record<string, number>>}
 */
function motionSamples(avatar, rig) {
  let parameters = new Map(rig.parameters.map((parameter) => [parameter.id, parameter]));
  let carriers = CARRIERS.filter((id) => parameters.has(id));
  let outputs = [...new Set((avatar.physics ?? []).flatMap((entry) => entry.outputs.map((output) => output.parameter)))]
    .filter((id) => parameters.has(id));
  let ends = (values, id) => ['min', 'default', 'max'].map((end) => ({
    ...values,
    [id]: parameters.get(id)[end],
  }));
  // Breathing in lifts the body and the head with it.
  let breath = parameters.has('breath') ? {
    breath: parameters.get('breath').max,
  } : {};
  let corners = carriers.reduce((samples, id) => samples.flatMap((values) => ends(values, id)), [breath]);
  let samples = ['min', 'max'].flatMap((end) => corners.map((values) => ({
    ...values,
    ...Object.fromEntries(outputs.map((id) => [id, parameters.get(id)[end]])),
  })));
  for (let gesture of Object.values(resolveGestures(avatar).custom)) {
    for (let step = 0; step <= GESTURE_STEPS; step += 1) {
      samples.push(gestureValues(gesture, (gesture.durationMs * step) / GESTURE_STEPS));
    }
  }
  return samples;
}

/**
 * Where an avatar's eyes are at rest (see `avatarEyes`) and how far its head reaches up and to the sides over all the
 * motion the engine can give it: the head turned, nodded and tilted to the ends of its rig's ranges, the body turned,
 * breathing, its hair and other physics swung out, and its own gestures. In canvas units, rounded outwards; null
 * without eyes (a page then keeps its own framing), and `reach` null when no layer moves with `head.pitch`. A page
 * keeps it with the avatar, so a still can be placed before the avatar loads.
 *
 * @param {any} avatar a valid `avatar.json`
 * @returns {{ eyes: [number, number], reach: { top: number, left: number, right: number } | null } | null}
 */
export function measureStance(avatar) {
  let rig = createRig(avatar);
  let eyes = avatarEyes(avatar, rig);
  if (!eyes) return null;
  let head = headLayers(avatar, rig);
  let bounds = {
    left: Infinity,
    top: Infinity,
    right: -Infinity,
  };
  for (let values of motionSamples(avatar, rig)) extend(rig.evaluate(values), head, bounds);
  return {
    eyes: [Math.round(eyes[0]), Math.round(eyes[1])],
    // No layer moves with `head.pitch`: the reach is unknown, and `standAvatar` counts the whole region as the head.
    reach: bounds.right >= bounds.left ? {
      top: Math.floor(bounds.top),
      left: Math.floor(bounds.left),
      right: Math.ceil(bounds.right),
    } : null,
  };
}
