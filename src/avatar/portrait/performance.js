import { CHAIN_TUNING } from '../physics.js';
import { createPortraitMotion, portraitPhysics } from '../portrait-motion.js';
import { loadPortraitModel } from './model.js';

function sampleSpeech(line, ms) {
  let t = ms / 10 - .5;
  let index = Math.floor(t);
  let current = line?.samples[index];
  if (!current) return {
    open: 0,
    form: 0,
    press: 0,
  };
  let next = line.samples[index + 1] ?? current;
  let value = (i) => current[i] + (next[i] - current[i]) * (t - index);
  return {
    open: value(0),
    form: value(1),
    press: value(2),
  };
}

/** Default square crop with the entire bust visible. */
export const bustFrame = {
  scale: 1,
  top: 0,
  bottom: 1,
};

let material = (id, label, length, stiffness, damping, wind, leverage, tilt) => ({
  id,
  label,
  length,
  gravity: CHAIN_TUNING.gravity.default,
  stiffness,
  damping,
  wind,
  leverage,
  tilt,
});

/** Material chains in the same order as the registered displacement fields. */
export const portraitParts = [
  material('bun', 'Hair · crown', 3, 320, .26, 4, -28, -55),
  material('sweep', 'Hair · roots', 2, 410, .28, 2, 20, 42),
  material('curlLeft', 'Hair · left strand', 5, 94, .12, 32, 66, 55),
  material('curlRight', 'Hair · right strand', 5, 116, .14, 29, 59, 58),
  material('collar', 'Clothing · collar', 3, 245, .24, 0, 13, 24),
];

const tuning = [
  'stiffness',
  'damping',
  'wind',
  'gravity',
];

/** @param {URLSearchParams} query */
export function portraitMaterials(query) {
  return portraitParts.map(source => {
    let part = {
      ...source,
    };
    for (let key of tuning) {
      let field = part.id + '.' + key;
      if (!query.has(field)) continue;
      let value = Number(query.get(field));
      let {
        min,
        max,
      } = CHAIN_TUNING[key];
      if (Number.isFinite(value) && value >= min && value <= max) part[key] = value;
    }
    return part;
  });
}

/**
 * @param {HTMLCanvasElement} canvas
 * @param {string} root
 * @param {AbortSignal} signal
 */
export async function loadPortraitRig(canvas, root, signal) {
  let surface = await loadPortraitModel(canvas, root, signal);
  let parts = portraitMaterials(new URLSearchParams(location.search));
  if (surface.layers.length < 4) parts = parts.filter(part => !part.id.startsWith('curl'));
  let motion = createPortraitMotion(portraitPhysics(parts));
  let draw = (now, cues, manual = null, view = 0) => {
    let {
      clock,
    } = cues;
    let line = clock && surface.lines[clock.turnId];
    let ms = line ? clock.positionMs - clock.origin + line.first : 0;
    /** @type {ReturnType<typeof sampleSpeech> & {yaw?:number, pitch?:number, roll?:number}} */
    let track = line && {
      ...sampleSpeech(line, ms),
    };
    if (line && !cues.reduced) {
      let angles = surface.direction.lines[clock.turnId];
      let at = Math.min(angles.length - 1, Math.max(0, ms * surface.direction.fps / 1000));
      let index = Math.floor(at);
      let a = angles[index];
      let b = angles[index + 1] ?? a;
      // Only an aligned line has authored head angles. Live targets still steer the gaze.
      let value = i => a[i] + (b[i] - a[i]) * (at - index);
      track.yaw = value(0);
      track.pitch = value(1);
      track.roll = value(2);
    }
    let state = motion.tick(now, cues, track, manual);
    surface.draw(state, view, cues.framing, cues.expressions);
    return state;
  };
  return {
    layers: surface.layers,
    resolution: surface.resolution,
    joint: surface.joint,
    lines: surface.lines,
    draw,
    parts,
    tune() {
      motion = createPortraitMotion(portraitPhysics(parts));
    },
    reset: () => motion.reset(),
    dispose: surface.dispose,
  };
}
