import { createPhysics } from './physics.js';
import { createFaceMotion } from './face-motion.js';
import { soundLetters } from './mouth.js';

let clamp = (x, min = 0, max = 1) => Math.min(max, Math.max(min, x));

// Use the tour's word clock when no audio-aligned track is available. Anticipate
// the next vowel, but never average a plosive contact away with its neighbours.
let spokenShape = (clock, pose) => {
  let rest = {
    open: 0,
    form: 0,
    press: 0,
  };
  if (!clock?.playing) return rest;
  let time = clock.positionMs + 24;
  let word = clock.words.find(w => w.startMs <= time && time < w.endMs);
  if (!word) return rest;
  let letters = soundLetters(word.text);
  let span = Math.max(1, word.endMs - word.startMs);
  let step = span / Math.max(1, letters.length);
  let at = time - word.startMs;
  let press = 0;
  let round = 0;
  let wide = 0;
  let open = 0;
  for (let [
    index,
    letter,
  ] of letters.entries()) {
    let offset = (index + .5) * step - at;
    let peak = Math.max(43, step * .6);
    let weight = Math.exp(-.5 * (offset / peak) ** 2);
    if (/[пбмmpb]/u.test(letter)) {
      press = Math.max(press, clamp(2 - Math.abs(offset) / peak));
    } else if (/[оуёюouwóú]/u.test(letter)) {
      round = Math.max(round, weight);
      open = Math.max(open, .51 * weight);
    } else if (/[иеыийieíé]/u.test(letter)) {
      wide = Math.max(wide, weight);
      open = Math.max(open, .35 * weight);
    } else if (/[аяaá]/u.test(letter)) {
      open = Math.max(open, .8 * weight);
    }
  }
  return {
    open: clamp(.45 * pose.jawOpen / .59 + .67 * open) * (1 - press),
    form: clamp(.6 * wide - .86 * round, -1) * (1 - press),
    press,
  };
};

let parameter = id => ({
  id,
  min: -512,
  max: 512,
  default: 0,
});

/** @param {Array<{id:string, length:number, stiffness:number, damping:number, gravity:number,
 * wind:number, leverage:number, tilt:number}>} materials
 */
export function portraitPhysics(materials) {
  let parameters = [
    parameter('yaw'),
    parameter('roll'),
    parameter('pitch'),
    parameter('breath'),
  ];
  let physics = materials.map(part => {
    let {
      id,
      length,
      stiffness,
      damping,
      gravity,
      wind,
      leverage,
      tilt,
    } = part;
    let inputs = [
      {
        parameter: 'yaw',
        type: 'x',
        weight: leverage,
      },
      {
        parameter: 'pitch',
        type: 'y',
        weight: leverage * .7,
      },
      {
        parameter: 'roll',
        type: 'angle',
        weight: tilt,
      },
      {
        parameter: 'breath',
        type: 'y',
        weight: -2,
      },
    ];
    let outputs = Array.from({
      length: 3,
    }, (_, segment) => {
      let key = id + segment;
      parameters.push(parameter(key));
      return {
        parameter: key,
        type: 'x',
        segment,
        scale: 1,
      };
    });
    return {
      id,
      inputs,
      outputs,
      chain: {
        segments: outputs.length,
        length,
        gravity,
        stiffness,
        damping,
        wind,
      },
    };
  });
  let nodes = physics.map(entry => ({
    id: entry.id,
    axes: entry.outputs.map(output => output.parameter),
  }));
  let layers = nodes.map(node => ({
    id: node.id,
    parent: node.id,
  }));
  return {
    parameters,
    nodes,
    layers,
    physics,
  };
}

// The listener follows live targets, while a recorded line can start or end
// facing elsewhere. Ease from the last displayed pose to the moving target.
// Sample the current word throughout. Ease the jaw at the boundary with idle.
let approach = (from, to, ms, duration) => {
  let t = clamp(ms / duration);
  return from + (to - from) * t * t * (3 - 2 * t);
};

/** @param {ReturnType<typeof portraitPhysics>} rig */
export function createPortraitMotion(rig) {
  let physics = createPhysics(rig);
  let face = createFaceMotion();
  let last;
  let elapsed = 0;
  let jaw = 0;
  let previous;
  let source, position, transition;
  let channels = rig.layers.map(layer => layer.id);
  let tick = (now, options, aligned, manual = null) => {
    let {
      clock,
      reduced,
      paused,
      gestureAt,
    } = options;
    if (paused && previous) {
      // A live target can move while the listener is frozen. Reacquire it
      // from the held pose on resume. A recorded line keeps its own clock.
      if (source === null) source = undefined;
      last = now;
      return previous;
    }
    let dt = clamp(now - (last ?? now), 0, 64);
    last = now;
    elapsed += dt;
    let gesture = elapsed - (now - (gestureAt ?? -Infinity));
    let pose = face(elapsed, {
      ...options,
      gestureAt: gesture,
    });
    let lips = aligned ?? spokenShape(clock, pose);
    let {
      open,
      form,
      press,
    } = lips;
    let t = elapsed * .001;
    let breath = reduced ? 0 : .73 * Math.sin(1.48 * t) + .21 * Math.sin(2.94 * t - .72);
    let accent = reduced ? 0 : Math.exp(-(((elapsed - gesture - 245) / 215) ** 2));
    let head = {
      yaw: clamp(lips.yaw ?? pose.yaw, -.24, .24) * clamp(options.yawScale ?? 1),
      pitch: clamp(lips.pitch ?? pose.pitch, -.14, .14),
      roll: lips.roll ?? pose.roll,
      x: clamp(pose.eyeLookOutLeft - pose.eyeLookInLeft + (lips.yaw ?? 0) * .9, -1),
      y: pose.eyeLookUpLeft - pose.eyeLookDownLeft,
      blink: pose.eyeBlinkLeft,
      right: pose.eyeBlinkRight,
      brow: clamp(pose.browInnerUp + accent * .32 + open * .09),
      smile: options.mood === 'happy' ? .32 : .065,
      open,
      form,
      press,
      breath: manual ? 0 : breath,
      ...manual,
    };
    if (manual) head.right = head.blink;
    let track = lips.yaw == null ? null : clock?.turnId ?? true;
    let time = clock?.positionMs;
    let seek = track != null && position != null && time != null &&
      (time < position - 32 || time - position > dt + 150);
    if (manual || reduced) {
      transition = undefined;
    } else if (previous && (track !== source || seek)) {
      let angle = Math.hypot(head.yaw - previous.yaw, head.pitch - previous.pitch, head.roll - previous.roll);
      transition = {
        from: previous,
        start: elapsed,
        fromIdle: source === null,
        duration: clamp(120 + angle * 1400, track === null ? 400 : 140, 640),
      };
    }
    source = track;
    position = time;
    if (transition) {
      let {
        from,
        start,
        duration,
      } = transition;
      let ms = elapsed - start;
      for (let key of [
        'yaw',
        'pitch',
        'roll',
      ]) head[key] = approach(from[key], head[key], ms, duration);
      for (let key of [
        'x',
        'y',
      ]) head[key] = approach(from[key], head[key], ms, Math.min(160, duration));
      if (track === null && !clock?.playing) {
        for (let key of [
          'open',
          'form',
          'press',
        ]) head[key] = approach(from[key], head[key], ms, 110);
      } else if (transition.fromIdle && track !== null) {
        // A mid-vowel resume may open wide. Never delay a lip closure.
        head.open = Math.min(head.open, approach(from.open, head.open, ms, 55));
      }
      if (ms >= duration) transition = undefined;
    }
    head.channels = channels;
    head.open = clamp(head.open * (1 - head.press));
    head.form = clamp(head.form + head.smile * head.open, -1, 1) * (1 - head.press);
    jaw += (head.open - jaw) * (1 - Math.exp(-dt / 62));
    head.lag = reduced ? 0 : jaw - head.open;
    head.asymmetry = reduced || manual ? 0 : .42 * Math.sin(1.69 * t) + .55 * accent;
    if (reduced) physics.reset();
    previous = physics.step(head, reduced ? 0 : dt);
    return previous;
  };
  return {
    tick,
    reset() {
      face = createFaceMotion();
      physics.reset();
      last = undefined;
      previous = undefined;
      source = undefined;
      position = undefined;
      transition = undefined;
      elapsed = 0;
      jaw = 0;
    },
  };
}
