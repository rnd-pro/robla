// Ambient time: the clock of the motion that does not follow the scene clock (particles, wind sway, lightning). It is
// the scene's elapsed time plus an offset. While a runtime line list runs and the scene time holds, the offset grows by
// the real time not covered by the scene, so that motion goes on. A jump of the scene clock moves the offset back by
// the jump, so ambient time never jumps with it.

/** @returns {{ at: (elapsedMs: number) => number, step: (elapsedMs: number, dtMs: number, advancing: boolean) => void,
 *   jump: (from: number, to: number) => void, reset: (elapsedMs: number) => void, offset: () => number }} */
export function createAmbientClock() {
  let offset = 0;
  let last = 0;
  return {
    /** Ambient time for a scene elapsed time, in ms. */
    at: (elapsedMs) => elapsedMs + offset,
    /** One drawn frame; the offset grows only while `advancing` (a list runs, playing and not paused). */
    step(elapsedMs, dtMs, advancing) {
      if (advancing) offset += dtMs - (elapsedMs - last);
      last = elapsedMs;
    },
    /** The scene clock moved from `from` to `to`: ambient time stays where it was. */
    jump(from, to) {
      offset += from - to;
      last = to;
    },
    /** Scrubbing to a scene time: ambient time is the scene time again. */
    reset(elapsedMs) {
      offset = 0;
      last = elapsedMs;
    },
    offset: () => offset,
  };
}

/**
 * The speech clock may hold for a syllable or skip forward at a word boundary.
 * Drive an entire mechanism, including its sound, with one continuous phase.
 * Correct the rate over several frames. Only an explicit jump may change phase.
 * @returns {{reset: () => void, rate: () => number, step: (cue: number, dt: number, tracking: boolean) => number}}
 */
export function createMotionClock() {
  let shown = null;
  let rate = 1;
  function reset() {
    shown = null;
    rate = 1;
  }
  return {
    reset,
    rate: () => rate,
    /** @param {number} cue Unwrapped scene time in ms.
     * @param {number} dt Displayed frame interval in ms, zero on pause.
     * @param {boolean} tracking Whether speech is driving the clock. */
    step(cue, dt, tracking) {
      if (shown === null) {
        if (tracking) shown = cue;
        return cue;
      }
      if (dt <= 0) return shown;
      let drift = cue - (shown + dt);
      let target = Math.max(0, Math.min(1.65, 1 + drift / 400));
      rate += (target - rate) * (1 - Math.exp(-dt / 150));
      shown += dt * rate;
      if (!tracking && Math.abs(cue - shown) < 1 && Math.abs(rate - 1) < .01) {
        reset();
        return cue;
      }
      return shown;
    },
  };
}
