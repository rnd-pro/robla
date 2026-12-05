// Life of an avatar at rest: breathing, blinking and a slow drift of the head, as a function of time.
// Pure: no DOM, no timers.

const BREATH_MS = 3800;
const BLINK_CLOSE_MS = 70;
const BLINK_HOLD_MS = 40;
const BLINK_OPEN_MS = 130;
const BLINK_GAP_MIN_MS = 2200;
const BLINK_GAP_SPREAD_MS = 3600;

/**
 * @param {{ random?: () => number }} [options]
 * @returns {{ at: (timeMs: number) => { breath: number, 'eyes.open': number, drift: { yaw: number, pitch: number, roll: number } } }}
 *   `at` expects rising time; `breath` is 0..1, `eyes.open` is 1 and dips to 0 during a blink, `drift` is a slow,
 *   non-repeating sway of the head within about ±0.075.
 */
export function createIdleDriver({ random = Math.random } = {}) {
  let gap = () => BLINK_GAP_MIN_MS + random() * BLINK_GAP_SPREAD_MS;
  let blinkAt = null;
  const seed = random() * Math.PI * 2;
  return {
    at(timeMs) {
      if (blinkAt === null) blinkAt = timeMs + gap();
      let t = timeMs - blinkAt;
      let open = 1;
      if (t >= BLINK_CLOSE_MS + BLINK_HOLD_MS + BLINK_OPEN_MS) blinkAt = timeMs + gap();
      else if (t >= BLINK_CLOSE_MS + BLINK_HOLD_MS) open = (t - BLINK_CLOSE_MS - BLINK_HOLD_MS) / BLINK_OPEN_MS;
      else if (t >= BLINK_CLOSE_MS) open = 0;
      else if (t >= 0) open = 1 - t / BLINK_CLOSE_MS;
      const s = timeMs / 1000;
      const drift = {
        yaw: 0.05 * Math.sin(s * 0.31 + seed) + 0.025 * Math.sin(s * 0.83 + 2 * seed),
        pitch: 0.035 * Math.sin(s * 0.27 + 3 * seed) + 0.02 * Math.sin(s * 0.71 + seed),
        roll: 0.035 * Math.sin(s * 0.23 + 5 * seed) + 0.02 * Math.sin(s * 0.67 + 4 * seed),
      };
      return { breath: 0.5 - 0.5 * Math.cos((timeMs / BREATH_MS) * Math.PI * 2), 'eyes.open': open, drift };
    },
  };
}
