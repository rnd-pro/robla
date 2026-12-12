// An avatar's coordinates in the viewport, read through the renderer's own placement (see placeAvatar in layout.js),
// so they follow the view, the element's size, the drawing buffer's rounding and a partial-body figure lowered onto
// the bottom edge exactly as the drawing does. Read on demand: a layout read per call, no timers.
import { avatarEyes } from './layout.js';

/**
 * How far from its eyes a point is when the avatar looks all the way to it, as shares of its canvas width and height:
 * `lookAt` takes the offset of a point from the eyes in these units.
 */
export const GAZE_REACH = Object.freeze({
  x: 0.8,
  y: 0.6,
});

/** Height of the eyes as a share of the element, for an avatar whose rig gives no eyes. */
export const DEFAULT_FACE = 0.35;

const within = (value) => Math.max(-1, Math.min(1, value));

/**
 * @param {{
 *   canvas: HTMLCanvasElement,
 *   avatar: any,
 *   rig: ReturnType<typeof import('./rig.js').createRig>,
 *   renderer: { placement: () => { scale: number, x: number, y: number } },
 * }} options the canvas the renderer draws on, and the avatar it draws
 */
export function createAvatarCoordinates({ canvas, avatar, rig, renderer }) {
  let eyePoint = avatarEyes(avatar, rig);

  /**
   * The renderer's placement in the canvas element's CSS pixels: a canvas unit `u` is at `x + u * scale.x` (and the
   * same for y) in the viewport; null while the element has no size.
   */
  let onScreen = () => {
    let box = canvas.getBoundingClientRect?.();
    if (!box?.width || !box?.height || !canvas.width || !canvas.height) return null;
    let place = renderer.placement();
    let kx = box.width / canvas.width;
    let ky = box.height / canvas.height;
    return {
      box,
      scale: {
        x: place.scale * kx,
        y: place.scale * ky,
      },
      x: box.left + place.x * kx,
      y: box.top + place.y * ky,
    };
  };

  /**
   * A point of the avatar's canvas (in its units) in the viewport, where it is drawn now; null without a size.
   *
   * @param {number[]} point `[x, y]`
   * @returns {{ x: number, y: number } | null}
   */
  let toClient = ([x, y]) => {
    let at = onScreen();
    return at && {
      x: at.x + x * at.scale.x,
      y: at.y + y * at.scale.y,
    };
  };

  return {
    toClient,
    /**
     * The point between its eyes in the viewport (see avatarEyes), where it is drawn now; null without them.
     *
     * @returns {{ x: number, y: number } | null}
     */
    eyes: () => eyePoint && toClient(eyePoint),
    /**
     * The `lookAt` coordinates of a viewport point: its offset from the eyes in `GAZE_REACH` units of the avatar's
     * canvas. Without eyes in the rig, from the middle of the element at `face` of its height, in units of its size.
     * Null while the element has no size.
     *
     * @param {{ x: number, y: number }} point
     * @param {number} [face]
     * @returns {{ x: number, y: number } | null}
     */
    aimAt({ x, y }, face = DEFAULT_FACE) {
      let at = onScreen();
      if (!at) return null;
      let { box } = at;
      let eyes = eyePoint ? toClient(eyePoint) : {
        x: box.left + box.width / 2,
        y: box.top + box.height * face,
      };
      let reach = eyePoint ? {
        x: GAZE_REACH.x * avatar.canvas.width * at.scale.x,
        y: GAZE_REACH.y * avatar.canvas.height * at.scale.y,
      } : {
        x: GAZE_REACH.x * box.width,
        y: GAZE_REACH.y * box.height,
      };
      return {
        x: within((x - eyes.x) / reach.x),
        y: within((y - eyes.y) / reach.y),
      };
    },
  };
}
