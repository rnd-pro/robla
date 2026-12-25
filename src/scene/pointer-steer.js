// The pointer and tilt steering of a playing scene: the camera's sway eases toward the pointer (and the device tilt),
// and each avatar looks at the pointer or, under a look cue, at the cue's point. It listens to the canvas until disposed.
import { reducedMotionOf } from './timeline.js';
import { watchTilt } from './tilt.js';

/** Seconds the camera takes to follow the pointer or the tilt (about 63% of the way). */
const SWAY_S = 0.2;

/**
 * @param {{
 *   canvas: HTMLCanvasElement,
 *   reducedMotion: boolean,
 *   looks: Map<string, number[]>,
 *   actors: () => { id: string, gaze?: string, live: any }[],
 * }} options `looks` holds the look cue of each actor; `actors` is read each frame.
 */
export function createPointerSteer({ canvas, reducedMotion, looks, actors }) {
  let pointerReach = 0;
  let tiltReach = 0;
  let tilt = null;
  let pointer = null;
  let sway = {
    x: 0,
    y: 0,
  };
  /**
   * Reads the scene's interaction reach (zero with reduced motion when the document keeps it off); the tilt sensor
   * starts with the first scene that asks for it.
   *
   * @param {import('./format.js').SceneDocument} scene
   */
  let read = (scene) => {
    let reduced = reducedMotion ? reducedMotionOf(scene) : null;
    pointerReach = reduced?.pointer === 'off' ? 0 : scene.interaction?.pointer?.reach ?? 0;
    tiltReach = reduced?.tilt === 'off' ? 0 : scene.interaction?.tilt?.reach ?? 0;
    tilt ??= tiltReach ? watchTilt() : null;
  };
  let onMove = (event) => {
    let box = canvas.getBoundingClientRect();
    pointer = {
      clientX: event.clientX,
      clientY: event.clientY,
      x: ((event.clientX - box.left) / box.width) * 2 - 1,
      y: ((event.clientY - box.top) / box.height) * 2 - 1,
    };
  };
  let onLeave = () => {
    pointer = null;
  };
  canvas.addEventListener('pointermove', onMove);
  canvas.addEventListener('pointerleave', onLeave);
  return {
    /** The camera's sway now, in stage units (added to the camera by the player). */
    sway,
    read,
    /**
     * Eases the sway toward its goal and aims each avatar; `dt` is the frame's length in seconds.
     *
     * @param {number} dt
     */
    steer(dt) {
      let tilted = tilt?.read(dt);
      let goal = {
        x: (pointer?.x ?? 0) * pointerReach + (tilted?.live ? tilted.x * tiltReach : 0),
        y: (pointer?.y ?? 0) * pointerReach + (tilted?.live ? tilted.y * tiltReach : 0),
      };
      let k = 1 - Math.exp(-dt / SWAY_S);
      sway.x += (goal.x - sway.x) * k;
      sway.y += (goal.y - sway.y) * k;
      for (let actor of actors()) {
        let look = looks.get(actor.id);
        if (look) actor.live.lookAt(look[0], look[1]);
        else if (actor.gaze === 'pointer' && pointer && pointerReach) {
          let aim = actor.live.aimAt({
            x: pointer.clientX,
            y: pointer.clientY,
          });
          actor.live.lookAt(aim ? aim.x : null, aim?.y);
        } else actor.live.lookAt(null);
      }
    },
    dispose() {
      canvas.removeEventListener('pointermove', onMove);
      canvas.removeEventListener('pointerleave', onLeave);
      tilt?.stop();
    },
  };
}
