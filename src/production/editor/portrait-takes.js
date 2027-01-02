import { EXPRESSIONS, portraitTargets, reviewMotion } from '../portrait-rehearsal.js';

/** Fixed-time samples of actual rendered poses, independent of the display refresh rate.
 * @param {{ draw: Function, reset: Function }} rig
 * @param {Function} observe
 * @param {AbortSignal} signal
 */
export async function samplePortraitTakes(rig, observe, signal) {
  let trace = [];
  for (let {
    expression,
    weight,
  } of portraitTargets()) {
    let group = EXPRESSIONS.indexOf(expression);
    let take = expression + '-' + weight;
    let cues = {
      expressions: [
        group,
        weight,
        0,
        0,
      ],
    };
    rig.reset();
    for (let frame = 0; frame <= 32; frame++) {
      signal.throwIfAborted();
      let ms = frame * 40;
      let wave = Math.sin(frame * Math.PI / 16);
      let manual = {
        open: .8 * wave ** 2,
        blink: Math.max(0, 1 - Math.abs(frame - 24) / 4),
        form: -.6 * wave,
        press: 0,
        smile: 0,
        brow: 0,
        x: 0,
        y: 0,
        yaw: .24 * wave,
        pitch: .14 * wave,
        roll: .08 * wave,
      };
      let {
        yaw,
        pitch,
        roll,
        open,
        blink,
      } = rig.draw(ms, cues, manual);
      let sample = {
        take,
        expression,
        weight,
        ms,
        yaw,
        pitch,
        roll,
        open,
        blink,
      };
      trace.push(sample);
      if (frame % 4 === 0) {
        await observe(sample, frame, () => rig.draw(ms, cues, manual, 4));
      }
    }
  }
  return {
    trace,
    ...reviewMotion(trace),
  };
}
