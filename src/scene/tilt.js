// Device tilt as an input in -1..1, shared by the avatar gaze and the scene camera. On iOS the reader allows it with
// their first tap (the permission prompt needs a gesture); elsewhere it is read at once. The resting tilt is learned
// over a few seconds, so only a change of tilt moves anything. Browser only once started; Node-safe at import.

/** Degrees of device tilt that reach the end of the range. */
const TILT_RANGE = 25;
/** Seconds over which the resting tilt of the device is learned. */
const TILT_REST_S = 4;

const clamp = (value) => Math.max(-1, Math.min(1, value));

/**
 * Starts reading the device's tilt. `read(dt)` eases towards the latest reading over `dt` seconds and returns it: `x`
 * and `y` in -1..1 (`y` at most 0.6), and `live` once a reading came while `allowed()` was true.
 *
 * @param {{ allowed?: () => boolean }} [options] `allowed` is asked at each reading (for example: not with reduced motion)
 * @returns {{ read: (dt: number) => { x: number, y: number, live: boolean }, stop: () => void }}
 */
export function watchTilt({ allowed = () => true } = {}) {
  let tilt = {
    x: 0,
    y: 0,
    goalX: 0,
    goalY: 0,
    live: false,
    restG: null,
    restB: null,
    at: 0,
  };
  let stopped = false;
  let onTilt = (event) => {
    if (event.gamma == null || event.beta == null) return;
    let now = performance.now();
    let dt = tilt.at ? Math.min(0.2, (now - tilt.at) / 1000) : 0;
    tilt.at = now;
    tilt.restG ??= event.gamma;
    tilt.restB ??= event.beta;
    tilt.restG += (event.gamma - tilt.restG) * Math.min(1, dt / TILT_REST_S);
    tilt.restB += (event.beta - tilt.restB) * Math.min(1, dt / TILT_REST_S);
    tilt.goalX = -clamp((event.gamma - tilt.restG) / TILT_RANGE);
    tilt.goalY = clamp((event.beta - tilt.restB) / TILT_RANGE) * 0.6;
    tilt.live = allowed();
  };
  let askTilt = () => {
    globalThis.DeviceOrientationEvent.requestPermission().then((answer) => {
      if (answer === 'granted' && !stopped) addEventListener('deviceorientation', onTilt);
    }).catch(() => {});
  };
  if (globalThis.DeviceOrientationEvent?.requestPermission) addEventListener('pointerdown', askTilt, { once: true });
  else if (globalThis.DeviceOrientationEvent) addEventListener('deviceorientation', onTilt);

  return {
    read(dt) {
      tilt.x += (tilt.goalX - tilt.x) * Math.min(1, dt * 6);
      tilt.y += (tilt.goalY - tilt.y) * Math.min(1, dt * 6);
      return {
        x: tilt.x,
        y: tilt.y,
        live: tilt.live,
      };
    },
    stop() {
      stopped = true;
      removeEventListener('pointerdown', askTilt);
      removeEventListener('deviceorientation', onTilt);
    },
  };
}
