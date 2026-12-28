// Depth of field for the scene compositor: how blurred an item at a depth is for a focus, the blur the plate pass
// samples with (the plates' own mipmaps under a disc of taps), an offscreen target to blur hosted avatars as one
// image, the eased focus a player shows, and what a point of the stage hits, near to far, to focus on.
import { actorRect, layerRect, pivotPoint, turnPoint } from './geometry.js';

/** Largest blur radius, in stage units, whatever the distance from the focus. */
export const MAX_BLUR = 14;
/** Blur radius, in stage units, the player opens to when depth of field is turned on without an aperture. */
export const DEFAULT_APERTURE = 10;
/** Seconds the focus takes to follow a new depth or aperture (about 63% of the way). */
const FOCUS_S = 0.25;
/** Least alpha (0-255) of a plate's pixel that takes a click. */
export const PICK_ALPHA = 48;
/** Widest alpha grid kept per plate image for picking. */
const PICK_GRID = 256;

/**
 * GLSL of `blurred(sampler, uv)`: the texture under a disc of 12 taps `u_blur` drawing-buffer pixels wide, each read
 * from a coarser mip level, so the disc is filled without a separate blur pass. Taps outside the texture are clear.
 */
export const BLUR_GLSL = `
uniform float u_blur;
const vec2 TAPS[12] = vec2[12](
  vec2(1.0, 0.0), vec2(0.5, 0.866), vec2(-0.5, 0.866), vec2(-1.0, 0.0), vec2(-0.5, -0.866), vec2(0.5, -0.866),
  vec2(0.433, 0.25), vec2(0.0, 0.5), vec2(-0.433, 0.25), vec2(-0.433, -0.25), vec2(0.0, -0.5), vec2(0.433, -0.25)
);
vec4 blurred(sampler2D image, vec2 uv) {
  // Project the whole screen-space disc into texture space, including at quarter turns.
  mat2 perPixel = mat2(dFdx(uv), dFdy(uv));
  if (u_blur < 0.5) return texture(image, uv);
  float bias = max(0.0, log2(u_blur / 3.0));
  vec4 sum = vec4(0.0);
  for (int i = 0; i < 12; i++) {
    vec2 at = uv + (perPixel * TAPS[i]) * u_blur;
    float inside = step(0.0, at.x) * step(at.x, 1.0) * step(0.0, at.y) * step(at.y, 1.0);
    sum += texture(image, at, bias) * inside;
  }
  return sum / 12.0;
}`;

/**
 * @typedef {{ depth: number, aperture: number }} SceneFocus `depth` is the scene depth in focus; `aperture` the blur
 *   radius, in stage units, of an item at an infinite distance behind it.
 */

/**
 * The blur radius, in stage units, of an item at `depth` for a focus, seen by a camera dollied to `cameraZ`.
 *
 * @param {SceneFocus | null | undefined} focus
 * @param {number} depth
 * @param {number} cameraZ
 */
export function blurOf(focus, depth, cameraZ) {
  if (!focus || focus.aperture <= 0) return 0;
  let distance = depth - cameraZ;
  let focal = focus.depth - cameraZ;
  return Math.min(MAX_BLUR, (focus.aperture * Math.abs(distance - focal)) / distance);
}

/**
 * The focus a player shows, eased towards the one asked for: the depth moves in inverse depth (a shift between near
 * items takes as long as one between far ones), the aperture opens and closes. Without easing it jumps.
 *
 * @param {{ depth: number }} start
 * @param {() => number} [apertureOf] Current composition's setting, including edits and layout switches.
 */
export function createFocusEase(start, apertureOf = () => 0) {
  let shown = {
    inverse: 1 / start.depth,
    aperture: apertureOf(),
  };
  let inverse = shown.inverse;
  /** @type {number | null} */
  let override = null;
  return {
    /**
     * @param {{depth?: number, aperture?: number | null}} next Zero disables blur. Null restores the camera setting.
     */
    set(next) {
      if (next.depth !== undefined) inverse = 1 / next.depth;
      if (next.aperture !== undefined) override = next.aperture;
    },
    /**
     * Moves the shown focus on by `dt` seconds and returns it, or null while it is off.
     *
     * @param {number} dt
     * @param {boolean} [jump]
     * @param {number} [shotDepth] Authored optical focus takes effect on this frame. Keep the requested aperture.
     * @returns {SceneFocus | null}
     */
    step(dt, jump = false, shotDepth) {
      let k = jump ? 1 : 1 - Math.exp(-dt / FOCUS_S);
      if (shotDepth !== undefined) shown.inverse = 1 / shotDepth;
      else shown.inverse += (inverse - shown.inverse) * k;
      let aperture = override ?? apertureOf();
      shown.aperture += (aperture - shown.aperture) * k;
      if (aperture === 0 && shown.aperture < 0.05) shown.aperture = 0;
      return shown.aperture > 0 ? {
        depth: 1 / shown.inverse,
        aperture: shown.aperture,
      } : null;
    },
    /** The focus asked for. */
    goal: () => ({
      depth: 1 / inverse,
      aperture: override ?? apertureOf(),
    }),
  };
}

/**
 * A plate image's alpha on a grid at most PICK_GRID wide, read once per image.
 *
 * @param {CanvasImageSource & { width: number, height: number }} image
 */
function alphaGrid(image) {
  let scale = Math.min(1, PICK_GRID / image.width);
  let width = Math.max(1, Math.round(image.width * scale));
  let height = Math.max(1, Math.round(image.height * scale));
  let canvas = new OffscreenCanvas(width, height);
  let context = canvas.getContext('2d', { willReadFrequently: true });
  context.drawImage(image, 0, 0, width, height);
  let pixels = context.getImageData(0, 0, width, height).data;
  let alpha = new Uint8Array(width * height);
  for (let i = 0; i < alpha.length; i += 1) alpha[i] = pixels[i * 4 + 3];
  return {
    width,
    height,
    alpha,
  };
}

/**
 * What a point of the stage hits, near to far: a plate where its image is not clear there, or an actor where its
 * avatar draws there now (`actorAt`, from the compositor's own drawing). Fog and dust take no clicks.
 *
 * @param {{
 *   scene: import('./format.js').SceneDocument,
 *   name: 'desktop' | 'portrait',
 *   state: import('./timeline.js').SceneState,
 *   fit?: ReturnType<typeof import('./geometry.js').stageFit>,
 *   items: { kind: string, id: string, depth: number, layer?: any, actor?: any }[],
 *   images: Map<string, CanvasImageSource & { width: number, height: number }>,
 *   grids: WeakMap<object, ReturnType<typeof alphaGrid>>,
 *   point: { x: number, y: number },
 *   actorAt: (item: any) => boolean,
 * }} options `items` far to near, as drawn; `point` in stage units
 * @returns {{ kind: 'plate' | 'actor', id: string, depth: number } | null}
 */
export function pickItem({ scene, name, state, fit, items, images, grids, point, actorAt }) {
  for (let item of [...items].reverse()) {
    if (item.kind === 'actor') {
      let rect = actorRect(scene, name, scene.actors.find((actor) => actor.id === item.id), item.actor.canvas, state);
      let inside = point.x >= rect.x && point.x < rect.x + rect.width && point.y >= rect.y && point.y < rect.y + rect.height;
      if (inside && actorAt(item)) return {
        kind: 'actor',
        id: item.id,
        depth: item.depth,
      };
    } else if (item.kind === 'plate' && (state.layers[item.id]?.opacity ?? 1) > 0) {
      let rect = layerRect(scene, name, item.layer, state, fit);
      let rotation = state.layers[item.id]?.rotation ?? 0;
      let local = rotation ? turnPoint(point, pivotPoint(rect, item.layer.swing?.pivot), -rotation) : point;
      let u = (local.x - rect.x) / rect.width;
      let v = (local.y - rect.y) / rect.height;
      let image = images.get(item.layer.asset);
      if (u < 0 || u >= 1 || v < 0 || v >= 1 || !image) continue;
      if (!grids.has(image)) grids.set(image, alphaGrid(image));
      let grid = grids.get(image);
      if (grid.alpha[Math.floor(v * grid.height) * grid.width + Math.floor(u * grid.width)] >= PICK_ALPHA) return {
        kind: 'plate',
        id: item.id,
        depth: item.depth,
      };
    }
  }
  return null;
}

/**
 * An offscreen colour target the size of the drawing buffer, mipmapped after each use, that the compositor draws a
 * hosted avatar into before it draws it blurred.
 *
 * @param {WebGL2RenderingContext} gl
 */
export function createLayerTarget(gl) {
  let texture = null;
  let framebuffer = null;
  let size = [
    0,
    0,
  ];
  let free = () => {
    if (texture) gl.deleteTexture(texture);
    if (framebuffer) gl.deleteFramebuffer(framebuffer);
    texture = null;
    framebuffer = null;
    size = [
      0,
      0,
    ];
  };
  return {
    /**
     * The target cleared and bound, at this size (made or remade as needed).
     *
     * @param {number} width
     * @param {number} height
     */
    begin(width, height) {
      if (size[0] !== width || size[1] !== height) {
        free();
        texture = gl.createTexture();
        gl.bindTexture(gl.TEXTURE_2D, texture);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, width, height, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        framebuffer = gl.createFramebuffer();
        gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
        gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
        size = [
          width,
          height,
        ];
      }
      gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
      gl.viewport(0, 0, width, height);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      return framebuffer;
    },
    /** Builds the target's mip levels and binds the canvas again; returns the texture to draw. */
    end() {
      gl.bindTexture(gl.TEXTURE_2D, texture);
      gl.generateMipmap(gl.TEXTURE_2D);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.viewport(0, 0, size[0], size[1]);
      return texture;
    },
    /** The target's alpha (0-255) at a drawing-buffer pixel, counted from the top left; binds the canvas again. */
    alphaAt(x, y) {
      let pixel = new Uint8Array(4);
      gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
      gl.readPixels(Math.floor(x), size[1] - 1 - Math.floor(y), 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.viewport(0, 0, size[0], size[1]);
      return pixel[3];
    },
    /** Frees the target; after a lost context its handles are gone anyway. */
    reset: free,
  };
}
