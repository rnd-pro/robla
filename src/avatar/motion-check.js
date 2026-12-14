// The motion checks of an avatar (see check.js): the order in which its parts follow a turn (`motion.order`) and the
// background showing through the figure at the limits of its motion and in its gestures (`motion.limits`). Pure: no
// DOM.
import { coverageOf, holesIn } from './coverage.js';
import { gestureValues, resolveGestures, resolveMoods } from './moods.js';
import { limitInputs, LOOK_REACH, resolveMotion } from './motion.js';
import { createPhysics } from './physics.js';
import { poseDifference, rigSnapshot, VISIBLE_MOTION } from './pose.js';

const FRAME_MS = 1000 / 60;
/** The turn is watched this long after the look jumps: every steered input has settled by then. */
const TURN_MS = 1500;
/** A part on a physics chain that overshoots its move by more than this share before the head is half way leads. */
const LEAD_OVERSHOOT = 0.1;
/** The checks are drawn with this many pixels along the longer side of the canvas. */
const COVERAGE_SIDE = 1024;
/** A hole is counted this far inside the rest outline, and only with the figure within reach on both sides of it. */
const HOLE_INSET = 0.004;
const HOLE_REACH = 0.015;
/**
 * Holes in a pose that add up to a square this share of the canvas height on a side are visible: about 3 px on a card
 * that shows the avatar 300 px tall.
 */
const VISIBLE_HOLE = 0.01;

/**
 * The look at the edge of the engine's reach to the right, within the avatar's limits: the turn the checks watch.
 *
 * @param {Record<string, number>} limits
 */
const turnGoal = (limits) => limitInputs({
  'head.yaw': LOOK_REACH['head.yaw'],
  'head.roll': -LOOK_REACH['head.roll'],
  'body.yaw': LOOK_REACH['body.yaw'],
}, limits);

/**
 * How the parts follow a look that jumps to the edge of the engine's reach (a tour cue): the inputs ease toward it at
 * the avatar's steering, its physics chains swing, and each layer a chain moves is timed by its farthest vertex
 * against the head's turn input. A part that is half way before the head and overshoots its move leads the turn
 * instead of trailing it. When the avatar sets its own steering, the eyes come first, then the head, then the body.
 *
 * @param {any} avatar
 * @param {ReturnType<import('./rig.js').createRig>} rig
 * @returns {{
 *   headHalfMs: number | null,
 *   parts: Array<{ id: string, moves: number, halfMs: number | null, overshoot: number }>,
 *   findings: Array<{ subject: string, message: string }>,
 * }} `moves` is the part's displacement as a share of the canvas height, `overshoot` the share of it the part goes past
 */
export function motionOrder(avatar, rig) {
  let size = avatar.canvas.height;
  let declared = new Set(rig.parameters.map((parameter) => parameter.id));
  let { steering, limits } = resolveMotion(avatar);
  let goal = Object.fromEntries(Object.entries(turnGoal(limits)).filter(([input]) => declared.has(input)));
  let findings = [];

  let order = ['gaze.x', 'head.yaw', 'body.yaw'].filter((input) => declared.has(input));
  for (let n = 1; n < order.length && avatar.motion?.steering; n += 1) {
    let before = order[n - 1];
    let after = order[n];
    if (steering[after] < steering[before]) {
      findings.push({
        subject: after,
        message: `steering: ${after} (${steering[after]} s) follows faster than ${before} (${steering[before]} s); a turn goes eyes, head, body`,
      });
    }
  }

  let swung = (avatar.physics ?? []).flatMap((chain) => chain.outputs.map((output) => output.parameter));
  let still = Object.fromEntries(swung.map((id) => [id, 0]));
  let swinging = Object.fromEntries(swung.map((id) => [id, 1]));
  let chained = poseDifference(rigSnapshot(rig, { ...goal, ...still }), rigSnapshot(rig, { ...goal, ...swinging })).layers
    .filter((layer) => layer.farthest / size >= VISIBLE_MOTION).map((layer) => layer.id);
  if (!chained.length || !goal['head.yaw']) {
    return {
      headHalfMs: null,
      parts: [],
      findings,
    };
  }

  let physics = createPhysics(avatar);
  let values = Object.fromEntries(Object.keys(goal).map((input) => [input, 0]));
  let frames = [];
  for (let t = 0; t <= TURN_MS; t += FRAME_MS) {
    for (let [input, target] of Object.entries(goal)) {
      if (t > 0) values[input] += (target - values[input]) * (1 - Math.exp(-FRAME_MS / 1000 / steering[input]));
    }
    physics.step(values, t > 0 ? FRAME_MS : 0);
    let pose = rig.evaluate(values).filter((layer) => chained.includes(layer.id));
    frames.push({
      t,
      head: values['head.yaw'] / goal['head.yaw'],
      positions: new Map(pose.map((layer) => [layer.id, Float32Array.from(layer.positions)])),
    });
  }
  let halfAt = (progress) => {
    let n = progress.findIndex((share) => share >= 0.5);
    return n < 0 ? null : Math.round(frames[n].t);
  };
  let headHalfMs = halfAt(frames.map((frame) => frame.head));
  let parts = chained.map((id) => {
    let rest = frames[0].positions.get(id);
    let end = frames.at(-1).positions.get(id);
    let probe = 0;
    let far = 0;
    for (let i = 0; i < rest.length; i += 2) {
      let d = Math.hypot(end[i] - rest[i], end[i + 1] - rest[i + 1]);
      if (d > far) {
        far = d;
        probe = i;
      }
    }
    if (far / size < VISIBLE_MOTION) {
      return {
        id,
        moves: far / size,
        halfMs: null,
        overshoot: 0,
      };
    }
    let ux = (end[probe] - rest[probe]) / far;
    let uy = (end[probe + 1] - rest[probe + 1]) / far;
    let progress = frames.map((frame) => {
      let at = frame.positions.get(id);
      return ((at[probe] - rest[probe]) * ux + (at[probe + 1] - rest[probe + 1]) * uy) / far;
    });
    return {
      id,
      moves: far / size,
      halfMs: halfAt(progress),
      overshoot: Math.max(0, Math.max(...progress) - 1),
    };
  });
  for (let part of parts) {
    if (part.halfMs === null || headHalfMs === null || part.halfMs >= headHalfMs || part.overshoot <= LEAD_OVERSHOOT) continue;
    findings.push({
      subject: part.id,
      message: `${part.id}: leads the turn, half way at ${part.halfMs} ms before the head (${headHalfMs} ms) and ${Math.round(100 * part.overshoot)}% past its move`,
    });
  }
  return {
    headHalfMs,
    parts,
    findings,
  };
}

/**
 * The poses at the limits of the avatar's motion: a look to each side and up and down at the edge of the engine's
 * reach, the head tilted by its moods, within the avatar's limits; its greeting and the key moments of its own
 * gestures.
 *
 * @param {any} avatar
 * @param {Set<string>} declared the rig's inputs
 * @returns {Array<{ name: string, values: Record<string, number> }>}
 */
export function limitPoses(avatar, declared) {
  let { limits } = resolveMotion(avatar);
  let rolls = Object.values(resolveMoods(avatar)).map((mood) => mood.roll);
  let look = (x, y) => limitInputs({
    'head.yaw': LOOK_REACH['head.yaw'] * x,
    'head.pitch': -LOOK_REACH['head.pitch'] * y,
    'head.roll': -LOOK_REACH['head.roll'] * x,
    'body.yaw': LOOK_REACH['body.yaw'] * x,
  }, limits);
  let tilt = (roll) => limitInputs({
    'head.roll': roll,
  }, limits);
  let poses = [
    {
      name: 'look right',
      values: look(1, 0),
    },
    {
      name: 'look left',
      values: look(-1, 0),
    },
    {
      name: 'look up',
      values: look(0, -1),
    },
    {
      name: 'look down',
      values: look(0, 1),
    },
    {
      name: 'mood tilt right',
      values: tilt(Math.max(...rolls)),
    },
    {
      name: 'mood tilt left',
      values: tilt(Math.min(...rolls)),
    },
  ];
  let gestures = resolveGestures(avatar);
  if (declared.has('arm.r')) {
    poses.push({
      name: 'greeting',
      values: {
        'arm.r': 1,
        'arm.r.wave': gestures.greeting.wave,
      },
    });
  }
  for (let [name, gesture] of Object.entries(gestures.custom)) {
    let moments = [...new Set(Object.values(gesture.tracks).flatMap((keys) => keys.map(([time]) => time)))];
    for (let time of moments.filter((moment) => moment > 0 && moment < 1)) {
      poses.push({
        name: `gesture ${name} at ${time}`,
        values: limitInputs(gestureValues(gesture, time * gesture.durationMs), limits),
      });
    }
  }
  return poses.map(({ name, values }) => ({
    name,
    values: Object.fromEntries(Object.entries(values).filter(([input]) => declared.has(input))),
  }));
}

/**
 * Where the background shows through the figure at the limits of its motion and in its gestures (see limitPoses),
 * drawn from its atlas: the holes of each pose in square canvas units, and the bounds they lie in.
 *
 * @param {any} avatar
 * @param {ReturnType<import('./rig.js').createRig>} rig
 * @param {{ width: number, height: number, data: Uint8Array | Uint8ClampedArray }} atlas the full atlas, RGBA
 * @returns {{
 *   poses: Array<{ name: string, holes: number, box: number[] | null }>,
 *   findings: Array<{ subject: string, message: string }>,
 * }}
 */
export function motionLimits(avatar, rig, atlas) {
  let { width: canvasWidth, height: canvasHeight } = avatar.canvas;
  let scale = Math.min(1, COVERAGE_SIDE / Math.max(canvasWidth, canvasHeight));
  let grid = {
    width: Math.ceil(canvasWidth * scale),
    height: Math.ceil(canvasHeight * scale),
    scale,
    inset: Math.max(1, Math.round(HOLE_INSET * canvasHeight * scale)),
    reach: Math.max(2, Math.round(HOLE_REACH * canvasHeight * scale)),
  };
  let declared = new Set(rig.parameters.map((parameter) => parameter.id));
  let rest = coverageOf(rig, rig.evaluate({}), atlas, grid);
  let visible = (VISIBLE_HOLE * canvasHeight) ** 2;
  let findings = [];
  let poses = limitPoses(avatar, declared).map(({ name, values }) => {
    let { count, box } = holesIn(rest, coverageOf(rig, rig.evaluate(values), atlas, grid), grid);
    let holes = Math.round(count / (scale * scale));
    let bounds = box && box.map((value, n) => Math.round((value + (n < 2 ? 0 : 1)) / scale));
    if (holes >= visible) {
      findings.push({
        subject: name,
        message: `${name}: the background shows through the figure, ${holes} square units within [${bounds.join(', ')}]`,
      });
    }
    return {
      name,
      holes,
      box: bounds,
    };
  });
  return {
    poses,
    findings,
  };
}
