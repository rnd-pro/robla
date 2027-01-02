import { mouthFormForState, mouthOpenForClock, mouthTongueForClock } from './mouth.js';

let unit = (x) => Math.max(0, Math.min(1, x));
let axis = (x) => Math.max(-1, Math.min(1, x));

// Restore vowel range while spreading the transition over ±96 ms.
// The 17 triangular weights sum to 81. Lead the live lip response by 24 ms.
// Select the active word first so a previous vowel's hold cannot mask the next onset.
export function speechPose(clock) {
  let open = 0, pucker = 0, smile = 0, tongue = 0;
  if (clock?.playing && Array.isArray(clock.words)) {
    for (let i = -8; i <= 8; i++) {
      let positionMs = (clock.positionMs ?? 0) + 24 + i * 12;
      let word = clock.words.find((w) => positionMs >= w.startMs && positionMs < w.endMs);
      if (!word) continue;
      let sample = { playing: true, words: [word], positionMs };
      let weight = (9 - Math.abs(i)) / 81;
      let form = mouthFormForState('speaking', sample, 0) - .25;
      open += weight * unit(mouthOpenForClock(sample) - .03);
      pucker += weight * unit(-form * .93);
      smile += weight * unit(form * .74);
      tongue += weight * unit(mouthTongueForClock(sample));
    }
  }
  return {
    jawOpen: open * .59, mouthPucker: pucker, tongueOut: tongue * .16,
    mouthSmileLeft: smile, mouthSmileRight: smile,
    mouthUpperUpLeft: open * .34, mouthUpperUpRight: open * .34,
  };
}

function lid(ms) {
  let x = unit(Math.min(ms / 76, (232 - ms) / 138));
  return x * x * (3 - 2 * x);
}

function nodPitch(elapsedMs) {
  let t = unit(elapsedMs / 960);
  return .036 * (4 * t * (1 - t)) ** 3;
}

/** One instance per performer. Sample once per display frame with monotonic milliseconds. */
export function createFaceMotion() {
  let previous, blinkAt, cycle = 0;
  let values = new Map();
  return function sample(now, {
    clock = null, mood = 'idle', turn = 0, tilt = 0, gazeX = turn, gazeY = tilt,
    gestureAt = -Infinity, reduced = false,
  } = {}) {
    let dt = Math.max(0, Math.min(80, now - (previous ?? now)));
    previous = now;
    // Exact first-order response for a held target, independent of refresh rate.
    function follow(name, target, ms) {
      let value = target + ((values.get(name) ?? target) - target) * Math.exp(-dt / ms);
      values.set(name, value);
      return value;
    }

    let pose = speechPose(clock);
    for (let key of Object.keys(pose)) {
      pose[key] = follow(key, pose[key], key === 'jawOpen' ? 32 : 25);
    }
    let t = reduced ? 0 : now / 1000;
    let nod = reduced ? 0 : nodPitch(now - gestureAt);
    let yaw = follow('yaw', .27 * axis(turn), 75) + .025 * Math.sin(t * 1.4);
    let pitch = follow('pitch', .13 * axis(tilt), 75) + .015 * Math.sin(t * 1.9);
    let horizontal = follow('x', .58 * axis(gazeX) + .019 * Math.sin(t * 3.7), 43);
    let vertical = follow('y', .36 * axis(gazeY) + .012 * Math.sin(t * 2.3), 53);
    let smile = follow('smile', mood === 'happy' ? .32 : mood === 'listening' ? .09 : .17, 145);
    let brow = follow('brow', mood === 'hint' ? .44 : .12, 112);
    blinkAt ??= now + 3180;
    if (now > blinkAt + 250) blinkAt = now + 3500 + 930 * Math.sin(++cycle * 2.4);
    let blink = reduced ? 0 : now - blinkAt;
    return {
      ...pose,
      yaw,
      pitch: pitch + nod,
      roll: .025 * Math.sin(t * 1.2),
      jawLag: follow('chin', pose.jawOpen, 56) - pose.jawOpen,
      turnLag: follow('cheeks', yaw, 82) - yaw,
      mouthSmileLeft: unit(pose.mouthSmileLeft + smile),
      mouthSmileRight: unit(pose.mouthSmileRight + smile),
      browInnerUp: unit(brow + .055 * Math.sin(t * 2) + .13 * pose.jawOpen),
      eyeBlinkLeft: lid(blink), eyeBlinkRight: lid(blink - 8),
      eyeLookOutLeft: unit(horizontal), eyeLookInLeft: unit(-horizontal),
      eyeLookOutRight: unit(-horizontal), eyeLookInRight: unit(horizontal),
      eyeLookUpLeft: unit(-vertical), eyeLookUpRight: unit(-vertical),
      eyeLookDownLeft: unit(vertical), eyeLookDownRight: unit(vertical),
    };
  };
}
