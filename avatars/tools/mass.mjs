// Experimental: soft-tissue motion from a generated mass mobility map (grayscale, the character's canvas: white is
// soft mobile mass, black is rigid). One warp over the whole character moves every layer by the same field, so layers
// stay aligned: soft spots lag behind a turn or a nod and wobble to rest, and they swell outwards with a breath.

const CELL = 40;
/** Canvas units: how far fully soft mass wobbles sideways and vertically, and how far its rim swells with a breath. */
const MOTION = { x: 11, y: 9, swell: 14 };
const SOFTEN = 14;
const SWELL_SOFTEN = 45;

const blurred = (values, width, height, radius) => {
  let pass = (from, length, lines, at) => {
    let to = new Float32Array(from.length);
    for (let line = 0; line < lines; line += 1) {
      let sum = 0;
      for (let i = -radius; i <= radius; i += 1) sum += from[at(line, Math.min(length - 1, Math.max(0, i)))];
      for (let i = 0; i < length; i += 1) {
        to[at(line, i)] = sum / (2 * radius + 1);
        sum += from[at(line, Math.min(length - 1, i + radius + 1))] - from[at(line, Math.max(0, i - radius))];
      }
    }
    return to;
  };
  let across = pass(values, width, height, (y, x) => y * width + x);
  return pass(across, height, width, (x, y) => y * width + x);
};

/**
 * @param {any} rig a rig of `bipedRig`, changed in place
 * @param {{ width: number, height: number, data: Uint8Array }} map the mobility map, in canvas units per pixel
 */
export function addMass(rig, map, { bypassNodes = ['turn.eyewear'], motion = MOTION } = {}) {
  let { width, height } = map;
  let values = Float32Array.from({ length: width * height }, (_, i) => map.data[i * 4] / 255);
  let soft = blurred(values, width, height, SOFTEN);
  let wide = blurred(values, width, height, SWELL_SOFTEN);
  let rigidGate = blurred(values, width, height, 4);
  let at = (field, x, y) => field[
    Math.min(height - 1, Math.max(0, Math.round(y))) * width + Math.min(width - 1, Math.max(0, Math.round(x)))
  ];
  let torso = rig.nodes.find((node) => node.id === 'torso');
  let [left, top, w, h] = torso.rect;
  let cols = Math.ceil(w / CELL);
  let rows = Math.ceil(h / CELL);
  let keyforms = [];
  for (let x of [-1, 0, 1]) {
    for (let y of [-1, 0, 1]) {
      for (let breath of [0, 1]) {
        let points = [];
        for (let r = 0; r <= rows; r += 1) {
          for (let c = 0; c <= cols; c += 1) {
            let px = left + (w * c) / cols;
            let py = top + (h * r) / rows;
            let gate = at(rigidGate, px, py);
            let weight = at(soft, px, py) * gate;
            // Outwards from the soft mass: against the slope of the map.
            let outX = (at(wide, px - CELL, py) - at(wide, px + CELL, py)) * gate;
            let outY = (at(wide, px, py - CELL) - at(wide, px, py + CELL)) * gate;
            points.push(
              Math.round((weight * motion.x * x + outX * motion.swell * breath) * 100) / 100,
              Math.round((weight * motion.y * y + outY * motion.swell * breath) * 100) / 100,
            );
          }
        }
        keyforms.push(points);
      }
    }
  }
  rig.parameters.push(
    { id: 'mass.x', min: -1, max: 1, default: 0, keys: [-1, 0, 1] },
    { id: 'mass.y', min: -1, max: 1, default: 0, keys: [-1, 0, 1] },
  );
  rig.nodes.unshift({
    id: 'mass', type: 'warp', rect: torso.rect, grid: { cols, rows }, axes: ['mass.x', 'mass.y', 'breath'], keyforms,
  });
  let neck = rig.nodes.find((node) => node.id === 'neck');
  let bypassed = bypassNodes.map((id) => rig.nodes.find((node) => node.id === id)).filter(Boolean);
  if (bypassed.length) {
    let torsoRigid = { ...torso, id: 'torso.rigid' };
    delete torsoRigid.parent;
    rig.nodes.push(torsoRigid);
    if (neck) rig.nodes.push({ ...neck, id: 'neck.rigid', parent: 'torso.rigid' });
    for (let node of bypassed) {
      node.parent = node.parent === 'torso' ? 'torso.rigid' : 'neck.rigid';
    }
  }
  torso.parent = 'mass';
  let spring = (id, direction, gravity, inputs) => ({
    id,
    inputs: inputs.map(([parameter, type, weight]) => ({ parameter, type, weight })),
    chain: { segments: 1, length: 60, direction, gravity, stiffness: 140, damping: 0.09 },
    outputs: [{ parameter: id, type: 'angle', segment: 0, scale: 0.09 }],
  });
  rig.physics.push(
    spring('mass.x', 0, 900, [['body.yaw', 'x', 45], ['head.yaw', 'x', 25], ['head.roll', 'x', 15]]),
    spring('mass.y', 90, 0, [['head.pitch', 'y', 25], ['breath', 'y', -12], ['body.yaw', 'y', 10]]),
  );
}
