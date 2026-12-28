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
 *   lens?: () => { pick: (x: number, y: number) => { depth: number } | null, setFocus: (focus: { depth: number }) => void },
 *   restDepth?: () => number,
 * }} options `looks` holds the look cue of each actor; `actors` is read each frame.
 */
export function createPointerSteer({ canvas, reducedMotion, looks, actors, lens, restDepth }) {
  let pointerReach = 0;
  let tiltReach = 0;
  let tilt = null;
  let pointer = null;
  let idleOnly = false;
  let directed = false;
  let autoFocus = false;
  let farDepth = Infinity;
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
    idleOnly = scene.interaction?.idleOnly ?? false;
    let reduced = reducedMotion ? reducedMotionOf(scene) : null;
    pointerReach = reduced?.pointer === 'off' ? 0 : scene.interaction?.pointer?.reach ?? 0;
    tiltReach = reduced?.tilt === 'off' ? 0 : scene.interaction?.tilt?.reach ?? 0;
    tilt ??= tiltReach ? watchTilt() : null;
  };
  let onMove = (event) => {
    if (directed || (event.type === 'pointerdown' && !autoFocus && !idleOnly)) return;
    let box = canvas.getBoundingClientRect();
    if (!box.width || !box.height) return;
    pointer = {
      clientX: event.clientX,
      clientY: event.clientY,
      x: ((event.clientX - box.left) / box.width) * 2 - 1,
      y: ((event.clientY - box.top) / box.height) * 2 - 1,
    };
    if (autoFocus && lens && restDepth) {
      let view = lens();
      let hit = view.pick(event.clientX, event.clientY);
      view.setFocus({
        depth: hit && hit.depth <= farDepth ? hit.depth : restDepth(),
      });
    }
  };
  let onLeave = (event) => {
    if ((autoFocus || idleOnly) && event?.type === 'pointerleave' && event.pointerType === 'touch') return;
    pointer = null;
    if (autoFocus && !directed && lens && restDepth) lens().setFocus({ depth: restDepth() });
  };
  canvas.addEventListener('pointerdown', onMove);
  canvas.addEventListener('pointermove', onMove);
  canvas.addEventListener('pointerleave', onLeave);
  canvas.addEventListener('pointercancel', onLeave);
  canvas.ownerDocument?.defaultView?.addEventListener('blur', onLeave);
  return {
    /** The camera's sway now, in stage units (added to the camera by the player). */
    sway,
    read,
    /**
     * Follow a picked surface on hover or tap. Empty space and distant scenery restore the authored focus.
     * @param {boolean} enabled
     * @param {number} [limit] Depth of the last foreground or midground item eligible for focus.
     */
    setAutoFocus(enabled, limit = Infinity) {
      autoFocus = enabled;
      farDepth = limit;
    },
    /**
     * Eases the sway toward its goal and aims each avatar; `dt` is the frame's length in seconds.
     *
     * @param {number} dt
     * @param {boolean} [inShow] Includes a pause within the show.
     */
    steer(dt, inShow = false) {
      directed = idleOnly && inShow;
      // Release the visitor's last offset with the same damping as a pointer leave.
      if (directed) pointer = null;
      let tilted = directed ? null : tilt?.read(dt);
      let goal = {
        x: (pointer?.x ?? 0) * pointerReach + (tilted?.live ? tilted.x * tiltReach : 0),
        y: (pointer?.y ?? 0) * pointerReach + (tilted?.live ? tilted.y * tiltReach : 0),
      };
      let k = 1 - Math.exp(-dt / SWAY_S);
      sway.x += (goal.x - sway.x) * k;
      sway.y += (goal.y - sway.y) * k;
      for (let actor of actors()) {
        let look = idleOnly && !inShow ? null : looks.get(actor.id);
        if (look) actor.live.lookAt(look[0], look[1]);
        else if (actor.gaze === 'pointer' && pointer && pointerReach) {
          let aim = actor.live.aimAt({
            x: pointer.clientX,
            y: pointer.clientY,
          });
          // On a cropped stage the head has a long reach. Let the eyes lead within the visible area.
          if (idleOnly && aim) actor.live.lookAt(aim.x, aim.y, [aim.x * 2, aim.y * 1.3]);
          else actor.live.lookAt(aim ? aim.x : null, aim?.y);
        } else actor.live.lookAt(null);
      }
    },
    dispose() {
      canvas.removeEventListener('pointerdown', onMove);
      canvas.removeEventListener('pointermove', onMove);
      canvas.removeEventListener('pointerleave', onLeave);
      canvas.removeEventListener('pointercancel', onLeave);
      canvas.ownerDocument?.defaultView?.removeEventListener('blur', onLeave);
      tilt?.stop();
    },
  };
}
