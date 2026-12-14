import { watchTilt } from '../scene/tilt.js';

/** Seconds the head's spring takes to follow the pointer. */
const SPRING_S = 0.2;

/**
 * Turns an avatar towards the pointer (the head on a spring, the eyes straight at it) and, at rest on a device with
 * an orientation sensor, along the device's tilt. Returns a function that stops it.
 * @param {{
 *   adapter: { lookAt: (x: number | null, y?: number, gaze?: number[]) => void },
 *   aim: (point: { x: number, y: number }) => { x: number, y: number },
 *   held: () => boolean,
 * }} options `aim` gives the `lookAt` coordinates of a point of the viewport; while `held` is true the gaze is left
 *   to someone else (a cue gesture).
 */
export function followGaze({ adapter, aim, held }) {
  let reduceMotion = matchMedia('(prefers-reduced-motion: reduce)');
  let pointer = null;
  let look = {
    x: 0,
    y: 0,
    vx: 0,
    vy: 0,
  };
  let frame = 0;
  let last = null;

  let onMove = (event) => {
    pointer = {
      x: event.clientX,
      y: event.clientY,
    };
  };
  let onLeave = () => {
    pointer = null;
  };
  let tilt = watchTilt({ allowed: () => !reduceMotion.matches });

  addEventListener('pointermove', onMove);
  document.documentElement.addEventListener('pointerleave', onLeave);

  let spring = 1 / SPRING_S;
  let step = (now) => {
    let dt = last === null ? 0 : Math.min(0.05, (now - last) / 1000);
    last = now;
    frame = requestAnimationFrame(step);
    if (held()) return;
    let seen = pointer ? aim(pointer) : {
      x: 0,
      y: 0,
    };
    for (let axis of ['x', 'y']) {
      let velocity = `v${axis}`;
      look[velocity] += (spring * spring * (seen[axis] - look[axis]) - 2 * spring * look[velocity]) * dt;
      look[axis] += look[velocity] * dt;
    }
    let tilted = tilt.read(dt);
    let settled = !pointer && Math.hypot(look.x, look.y) < 0.02;
    if (settled && tilted.live) adapter.lookAt(tilted.x, tilted.y);
    else if (settled) adapter.lookAt(null);
    else adapter.lookAt(look.x, look.y, [seen.x, seen.y]);
  };
  frame = requestAnimationFrame(step);

  return () => {
    cancelAnimationFrame(frame);
    tilt.stop();
    removeEventListener('pointermove', onMove);
    document.documentElement.removeEventListener('pointerleave', onLeave);
  };
}
