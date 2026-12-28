// Scene geometry: where the camera puts an item on the stage, how the stage covers a drawing buffer, and which plate
// image a composition needs. Pure: shared by the compositor, the player and the file checks.
import { pickPlate, placed } from './format.js';
import { fitFrameEdges } from './frame-edges.js';

/**
 * Where an item placed at rest at the stage rectangle `rect` and `depth` is drawn for the camera: scaled around the
 * stage centre by the dolly (k = depth / (depth - z)) and shifted by the pan, which is given in stage units at the
 * focus depth, times the item's `parallax`.
 *
 * @param {{ x: number, y: number, width: number, height: number, depth: number, parallax?: number }} rect
 * @param {{ x: number, y: number, z: number, focusDepth: number }} camera
 * @param {{ width: number, height: number }} stage
 */
export function project({ x, y, width, height, depth, parallax = 1 }, camera, stage) {
  let k = depth / (depth - camera.z);
  let shift = (camera.focusDepth / (depth - camera.z)) * parallax;
  let cx = stage.width / 2;
  let cy = stage.height / 2;
  return {
    x: cx + (x - cx) * k - camera.x * shift,
    y: cy + (y - cy) * k - camera.y * shift,
    width: width * k,
    height: height * k,
  };
}

/**
 * How a stage covers a drawing buffer, centred: buffer pixels per stage unit and the stage's top left in pixels.
 *
 * @param {{ width: number, height: number }} stage
 * @param {number} width
 * @param {number} height
 */
export function stageFit(stage, width, height) {
  let scale = Math.max(width / stage.width, height / stage.height);
  return {
    scale,
    x: (width - stage.width * scale) / 2,
    y: (height - stage.height * scale) / 2,
  };
}

/**
 * A layer's rectangle on the stage for a state (see stateAt), in stage units.
 *
 * @param {import('./format.js').SceneDocument} scene
 * @param {'desktop' | 'portrait'} name
 * @param {import('./format.js').SceneLayer} layer
 * @param {import('./timeline.js').SceneState} state
 * @param {{ scale: number, x?: number, y?: number }} [fit] Defaults to the full stage.
 */
export function layerRect(scene, name, layer, state, fit = { scale: 1 }) {
  let at = fitFrameEdges(scene, name, placed(scene, name, layer), fit);
  let asset = scene.assets.find((item) => item.id === layer.asset);
  let moved = state.layers[layer.id] ?? {
    dx: 0,
    dy: 0,
  };
  return project({
    x: at.x + moved.dx,
    y: at.y + moved.dy,
    width: at.width,
    height: (at.width * asset.height * (moved.scaleY ?? 1)) / asset.width,
    depth: at.depth,
    parallax: at.parallax,
  }, state.camera, scene.compositions[name].stage);
}

/**
 * An actor's rectangle on the stage for a state, in stage units: its avatar canvas scaled to the actor's `height`,
 * centred on `x` and standing on `bottom`.
 *
 * @param {import('./format.js').SceneDocument} scene
 * @param {'desktop' | 'portrait'} name
 * @param {import('./format.js').SceneActor} actor
 * @param {{ width: number, height: number }} canvas the avatar's canvas size
 * @param {import('./timeline.js').SceneState} state
 */
export function actorRect(scene, name, actor, canvas, state) {
  let at = placed(scene, name, actor);
  let offset = state.actorOffsets?.[actor.id];
  let width = (at.height * canvas.width) / canvas.height;
  return project({
    x: at.x + (offset?.dx ?? 0) - width / 2,
    y: at.bottom + (offset?.dy ?? 0) - at.height,
    width,
    height: at.height,
    depth: at.depth,
  }, state.camera, scene.compositions[name].stage);
}

/**
 * The largest dolly scale of an item at `depth` along a composition's camera path.
 *
 * @param {import('./format.js').SceneComposition} composition
 * @param {number} depth
 */
export function nearestScale(composition, depth) {
  return Math.max(...composition.camera.keys.map((key) => depth / (depth - key.z)));
}

/**
 * The width in device pixels each asset's widest layer takes at the camera's nearest point, for a composition drawn at
 * `fit` (see stageFit).
 *
 * @param {import('./format.js').SceneDocument} scene
 * @param {'desktop' | 'portrait'} name
 * @param {{ scale: number }} fit
 * @returns {Map<string, number>} by asset id
 */
export function layerWidthsPx(scene, name, fit) {
  let composition = scene.compositions[name];
  let widths = new Map();
  for (let layer of scene.layers) {
    let at = fitFrameEdges(scene, name, placed(scene, name, layer), fit);
    let px = at.width * fit.scale * nearestScale(composition, at.depth);
    widths.set(layer.asset, Math.max(widths.get(layer.asset) ?? 0, px));
  }
  return widths;
}

/**
 * The plate images to load for a composition drawn at `fit` (see stageFit): per asset, the smallest image that still
 * has a texel for every device pixel at the camera's nearest point.
 *
 * @param {import('./format.js').SceneDocument} scene
 * @param {'desktop' | 'portrait'} name
 * @param {{ scale: number }} fit
 * @param {number} [maxTextureSize]
 * @returns {Map<string, import('./format.js').SceneImage>} by asset id
 */
export function plateChoices(scene, name, fit, maxTextureSize = Infinity) {
  return new Map([...layerWidthsPx(scene, name, fit)].map(([id, widthPx]) => [id, pickPlate(scene.assets.find((asset) => asset.id === id), {
    widthPx,
    maxTextureSize,
  })]));
}

/**
 * A layer's pivot in stage units: the share `[u, v]` of its unrotated rectangle (see SWING_SHAPE).
 *
 * @param {{ x: number, y: number, width: number, height: number }} rect
 * @param {number[]} [pivot]
 */
export function pivotPoint(rect, pivot = [0.5, 0]) {
  return [rect.x + pivot[0] * rect.width, rect.y + pivot[1] * rect.height];
}

/**
 * A point turned around a centre by an angle in radians (clockwise on screen, y down, as CSS rotate).
 *
 * @param {{ x: number, y: number }} point
 * @param {number[]} centre
 * @param {number} rotation
 * @returns {{ x: number, y: number }}
 */
export function turnPoint(point, centre, rotation) {
  let c = Math.cos(rotation);
  let s = Math.sin(rotation);
  let dx = point.x - centre[0];
  let dy = point.y - centre[1];
  return { x: centre[0] + c * dx - s * dy, y: centre[1] + s * dx + c * dy };
}

/**
 * Where a layer is drawn on the drawing buffer in one frame, for page text that follows it. `x` and `y` are the centre
 * after the layer's swing; `width` and `height` are the drawn size before it; `scale` is buffer pixels per stage unit
 * at that layer. `visible` is true while the layer is not clear and its turned bounds meet the buffer; covering by
 * nearer layers is not considered. Null for an id that is not a layer of the scene.
 *
 * @param {{
 *   scene: import('./format.js').SceneDocument,
 *   name: 'desktop' | 'portrait',
 *   state: import('./timeline.js').SceneState,
 *   fit: { scale: number, x: number, y: number },
 *   width: number,
 *   height: number,
 * }} frame
 * @param {string} id
 */
export function layerPlace({ scene, name, state, fit, width, height }, id) {
  let layer = scene.layers.find((item) => item.id === id);
  if (!layer) return null;
  let at = placed(scene, name, layer);
  let rect = layerRect(scene, name, layer, state, fit);
  let box = {
    x: fit.x + rect.x * fit.scale,
    y: fit.y + rect.y * fit.scale,
    width: rect.width * fit.scale,
    height: rect.height * fit.scale,
  };
  let rotation = state.layers[id]?.rotation ?? 0;
  let opacity = state.layers[id]?.opacity ?? 1;
  let pivot = pivotPoint(box, layer.swing?.pivot);
  let corners = [
    { x: box.x, y: box.y },
    { x: box.x + box.width, y: box.y },
    { x: box.x, y: box.y + box.height },
    { x: box.x + box.width, y: box.y + box.height },
  ].map((point) => turnPoint(point, pivot, rotation));
  let centre = turnPoint({ x: box.x + box.width / 2, y: box.y + box.height / 2 }, pivot, rotation);
  let xs = corners.map((point) => point.x);
  let ys = corners.map((point) => point.y);
  let onBuffer = Math.max(...xs) >= 0 && Math.min(...xs) <= width && Math.max(...ys) >= 0 && Math.min(...ys) <= height;
  return {
    x: centre.x,
    y: centre.y,
    width: box.width,
    height: box.height,
    scale: box.width / at.width,
    rotation,
    opacity,
    visible: opacity > 0 && onBuffer,
    composition: name,
  };
}
