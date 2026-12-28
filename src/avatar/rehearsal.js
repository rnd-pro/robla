// Offline deterministic inspection of the packed mesh. Keep only the worst sample per part.
// A seam is measured against a second evaluation rigidly attached to the intended moving support.
import { limitPoses } from './motion-check.js';
import { gestureValues, resolveGestures } from './moods.js';
import { createPhysics } from './physics.js';
import { rigSnapshot } from './pose.js';
import { createRig } from './rig.js';

const FRAME_MS = 1000 / 60;
const RATIOS = [
  0.25,
  0.5,
  0.75,
  1,
];

function signedArea(points, indices, i) {
  let a = indices[i] * 2;
  let b = indices[i + 1] * 2;
  let c = indices[i + 2] * 2;
  return (points[b] - points[a]) * (points[c + 1] - points[a + 1])
    - (points[b + 1] - points[a + 1]) * (points[c] - points[a]);
}

function* samples(avatar, parameters) {
  for (let { id, min, max, default: rest } of parameters) {
    for (let limit of [min, max]) {
      if (limit === rest) continue;
      for (let ratio of RATIOS) {
        let value = rest + (limit - rest) * ratio;
        yield {
          name: id + ' ' + Number(value.toFixed(3)),
          values: { [id]: value },
        };
      }
    }
  }
  let declared = new Set(parameters.map((param) => param.id));
  for (let pose of limitPoses(avatar, declared)) {
    if (Object.keys(pose.values).length) yield pose;
  }
  let gestures = Object.entries(resolveGestures(avatar).custom);
  if (avatar.physics?.length) {
    let drivers = new Set(avatar.physics.flatMap((chain) => chain.inputs.map((input) => input.parameter)));
    gestures.push(['physics', {
      durationMs: 2000,
      sample: (time) => Object.fromEntries(parameters.filter(({ id }) => drivers.has(id)).map((param) => {
        // Start and release at zero velocity so the driver does not add an artificial stop.
        let wave = Math.sin(time * Math.PI / 1000) * Math.sin(time * Math.PI / 2000);
        let limit = wave > 0 ? param.max : param.min;
        return [param.id, param.default + Math.abs(wave) * (limit - param.default)];
      })),
    }]);
  }
  for (let [key, gesture] of gestures) {
    let physics = createPhysics(avatar);
    let frames = Math.ceil(gesture.durationMs / FRAME_MS);
    for (let frame = 0; frame <= frames + 30; frame++) {
      let time = Math.min(gesture.durationMs, frame * FRAME_MS);
      let values = frame > frames ? {} : gesture.sample?.(time) ?? gestureValues(gesture, time);
      physics.step(values, frame ? FRAME_MS : 0);
      yield {
        name: key + ' ' + Math.round(frame * FRAME_MS) + ' ms',
        values,
        frame,
      };
    }
  }
}

const THRESHOLDS = [
  'minArea',
  'maxDrift',
  'minTravel',
  'maxImpulse',
  'minOpacity',
  'maxShadowDrift',
];
const PROBE_FIELDS = new Set([
  ...THRESHOLDS,
  'moving',
  'pins',
  'tips',
  'support',
  'shadow',
  'contact',
  'cast',
]);

function validateProbe(id, check, rest) {
  let invalid = (key) => {
    throw new Error('Invalid ' + key + ' on ' + id);
  };
  if (!check || typeof check !== 'object' || Array.isArray(check)) invalid('probe');
  for (let [key, value] of Object.entries(check)) {
    if (!PROBE_FIELDS.has(key)) invalid(key);
    if (THRESHOLDS.includes(key) && (!Number.isFinite(value) || value < 0)) invalid(key);
    if (key === 'moving' && typeof value !== 'boolean') invalid(key);
    if ((key === 'pins' || key === 'tips') && !Array.isArray(value)) invalid(key);
    if ((key === 'shadow' || key === 'support') && (typeof value !== 'string' || !value)) invalid(key);
  }
  if (check.minOpacity > 1 || check.shadow === id) invalid('shadow');
  if (check.contact != null || check.cast != null) {
    let valid = (part, index) => Number.isInteger(index) && index >= 0
      && 2 * index < rest.get(part)?.positions.length;
    if (!valid(id, check.contact) || !valid(check.shadow, check.cast)) invalid('shadow contact');
  }
}

function supports(avatar, probes, rest) {
  if (!probes || typeof probes !== 'object' || Array.isArray(probes)) {
    throw new Error('Provide probes by layer id');
  }
  let reference = structuredClone(avatar);
  for (let [id, check] of Object.entries(probes)) {
    let layer = reference.layers.find((entry) => entry.id === id);
    if (!layer) throw new Error('Unknown rehearsal layer ' + id);
    validateProbe(id, check, rest);
    if (check.support) {
      if (!avatar.nodes.some((node) => node.id === check.support)) {
        throw new Error('Unknown support ' + check.support);
      }
      layer.bind = [[check.support, 1]];
    }
    if (check.shadow && !rest.has(check.shadow)) throw new Error('Unknown shadow ' + check.shadow);
    for (let point of [...(check.pins ?? []), ...(check.tips ?? [])]) {
      if (!Number.isInteger(point) || point < 0 || 2 * point >= rest.get(id).positions.length) {
        throw new Error('Invalid probe on ' + id);
      }
    }
    if (check.pins?.length && !check.support) throw new Error('Seam needs a support ' + id);
  }
  return createRig(reference);
}

const distance = (a, b, i) => Math.hypot(a[2 * i] - b[2 * i], a[2 * i + 1] - b[2 * i + 1]);

const separation = (a, b, i, j) => Math.hypot(a[2 * i] - b[2 * j], a[2 * i + 1] - b[2 * j + 1]);

function record(row, key, value, sample) {
  if (row[key] == null || (key === 'area' ? value < row[key] : value > row[key])) {
    row[key] = value;
    row.poses[key] = {
      name: sample.name,
      values: { ...sample.values },
    };
  }
}

function measureMesh(row, sample, layer, original, indices, prior) {
  let points = layer.positions;
  let minimum = Infinity;
  let flips = 0;
  for (let i = 0; i < indices.length; i += 3) {
    let area = signedArea(original, indices, i);
    if (Math.abs(area) < 1e-9) continue;
    let ratio = signedArea(points, indices, i) / area;
    minimum = Math.min(minimum, ratio);
    if (ratio < 0) flips++;
  }
  if (Number.isFinite(minimum)) record(row, 'area', minimum, sample);
  record(row, 'flips', flips, sample);
  let travel = 0;
  let impulse = 0;
  for (let i = 0; i < points.length; i += 2) {
    travel = Math.max(travel, distance(points, original, i / 2));
    if (sample.frame >= 2) {
      let dx = points[i] - 2 * prior.last[i] + prior.before[i];
      let dy = points[i + 1] - 2 * prior.last[i + 1] + prior.before[i + 1];
      impulse = Math.max(impulse, Math.hypot(dx, dy));
    }
  }
  if (sample.frame != null) {
    if (sample.frame >= 2) record(row, 'impulse', impulse, sample);
    prior.before.set(prior.last);
    prior.last.set(points);
  }
  record(row, 'travel', travel, sample);
}

/** Measurements use canvas pixels and signed area relative to rest. Unconfigured checks remain absent. */
export function rehearseAvatar(avatar, probes = {}) {
  let rig = createRig(avatar);
  let rest = rigSnapshot(rig, {});
  let support = supports(avatar, probes, rest);
  let history = new Map();
  let rows = new Map();
  for (let [id, { positions }] of rest) {
    history.set(id, {
      before: new Float32Array(positions.length),
      last: new Float32Array(positions.length),
    });
    rows.set(id, {
      id,
      poses: {},
      findings: [],
    });
  }
  let count = 0;
  for (let sample of samples(avatar, rig.parameters)) {
    count++;
    let pose = rig.evaluate(sample.values);
    let anchored = new Map(support.evaluate(sample.values).map((layer) => [layer.id, layer.positions]));
    for (let layer of pose) {
      let { id, positions } = layer;
      let row = rows.get(id);
      let original = rest.get(id).positions;
      measureMesh(row, sample, layer, original, rig.layers[layer.index].indices, history.get(id));
      let check = probes[id];
      if (!check) continue;
      let anchor = check.support ? anchored.get(id) : original;
      for (let i of check.pins ?? []) record(row, 'seam', distance(positions, anchor, i), sample);
      for (let i of check.tips ?? []) record(row, 'tip', distance(positions, anchor, i), sample);
      if (check.shadow && layer.opacity > 0.5) {
        let shadow = pose.find((other) => other.id === check.shadow);
        record(row, 'shadowLoss', shadow.opacity < (check.minOpacity ?? 0.01) ? 1 : 0, sample);
        if (check.contact != null && check.cast != null) {
          let reference = separation(original, rest.get(check.shadow).positions, check.contact, check.cast);
          let gap = separation(positions, shadow.positions, check.contact, check.cast);
          record(row, 'shadowDrift', Math.abs(gap - reference), sample);
        }
      }
    }
  }
  for (let row of rows.values()) {
    let check = probes[row.id] ?? {};
    if (row.flips) row.findings.push('inversion');
    if (row.area < (check.minArea ?? 0.2)) row.findings.push('compression');
    if (row.seam > (check.maxDrift ?? 1)) row.findings.push('seam');
    if (row.tip < (check.minTravel ?? 1) || (check.moving && row.travel < 1)) row.findings.push('still');
    if (row.impulse > (check.maxImpulse ?? avatar.canvas.height * 0.01)) row.findings.push('jump');
    if (row.shadowLoss || row.shadowDrift > (check.maxShadowDrift ?? 2)) row.findings.push('shadow');
  }
  return {
    samples: count,
    layers: [...rows.values()],
  };
}
