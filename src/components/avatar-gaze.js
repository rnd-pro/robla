/** Seconds the head's spring takes to follow the pointer. */
const SPRING_S = 0.2;
/** Degrees of device tilt that turn the head all the way. */
const TILT_RANGE = 25;
/** Seconds over which the resting tilt of the device is learned, so only a change of tilt turns the head. */
const TILT_REST_S = 4;

const clamp = (value) => Math.max(-1, Math.min(1, value));

/**
 * Turns an avatar towards the pointer (the head on a spring, the eyes straight at it) and, at rest on a device with
 * an orientation sensor, along the device's tilt. Returns a function that stops it.
 * @param {{
 *   canvas: HTMLCanvasElement,
 *   adapter: { lookAt: (x: number | null, y?: number, gaze?: number[]) => void },
 *   face: () => number,
 *   held: () => boolean,
 * }} options `face` is the height of the eyes as a share of the canvas height; while `held` is true the gaze is left
 *   to someone else (a cue gesture).
 */
export function followGaze({ canvas, adapter, face, held }) {
  let reduceMotion = matchMedia('(prefers-reduced-motion: reduce)');
  let pointer = null;
  let look = {
    x: 0,
    y: 0,
    vx: 0,
    vy: 0,
  };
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
  let frame = 0;
  let last = null;
  let stopped = false;

  let onMove = (event) => {
    pointer = {
      x: event.clientX,
      y: event.clientY,
    };
  };
  let onLeave = () => {
    pointer = null;
  };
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
    tilt.live = !reduceMotion.matches;
  };
  let askTilt = () => {
    globalThis.DeviceOrientationEvent.requestPermission().then((answer) => {
      if (answer === 'granted' && !stopped) addEventListener('deviceorientation', onTilt);
    }).catch(() => {});
  };

  addEventListener('pointermove', onMove);
  document.documentElement.addEventListener('pointerleave', onLeave);
  if (globalThis.DeviceOrientationEvent?.requestPermission) addEventListener('pointerdown', askTilt, { once: true });
  else if (globalThis.DeviceOrientationEvent) addEventListener('deviceorientation', onTilt);

  let spring = 1 / SPRING_S;
  let step = (now) => {
    let dt = last === null ? 0 : Math.min(0.05, (now - last) / 1000);
    last = now;
    frame = requestAnimationFrame(step);
    if (held()) return;
    let box = canvas.getBoundingClientRect();
    let seen = pointer && box.width && box.height ? {
      x: clamp((pointer.x - (box.left + box.width / 2)) / (box.width * 0.8)),
      y: clamp((pointer.y - (box.top + box.height * face())) / (box.height * 0.6)),
    } : {
      x: 0,
      y: 0,
    };
    for (let axis of ['x', 'y']) {
      let velocity = `v${axis}`;
      look[velocity] += (spring * spring * (seen[axis] - look[axis]) - 2 * spring * look[velocity]) * dt;
      look[axis] += look[velocity] * dt;
    }
    tilt.x += (tilt.goalX - tilt.x) * Math.min(1, dt * 6);
    tilt.y += (tilt.goalY - tilt.y) * Math.min(1, dt * 6);
    let settled = !pointer && Math.hypot(look.x, look.y) < 0.02;
    if (settled && tilt.live) adapter.lookAt(tilt.x, tilt.y);
    else if (settled) adapter.lookAt(null);
    else adapter.lookAt(look.x, look.y, [seen.x, seen.y]);
  };
  frame = requestAnimationFrame(step);

  return () => {
    stopped = true;
    cancelAnimationFrame(frame);
    removeEventListener('pointermove', onMove);
    document.documentElement.removeEventListener('pointerleave', onLeave);
    removeEventListener('pointerdown', askTilt);
    removeEventListener('deviceorientation', onTilt);
  };
}
