// Keep the cut sides of a static plate outside the whole camera path. Insets are
// measured in the source image, before the layer is projected or cropped.
const SIDES = ['left', 'right', 'top', 'bottom'];
export const FRAME_EDGE_SHAPE = {
  left: ['share', false],
  right: ['share', false],
  top: ['share', false],
  bottom: ['share', false],
  pivotY: ['share', false],
};

/**
 * @param {import('./format.js').SceneDocument} scene
 * @param {import('./format.js').SceneLayer} layer
 */
export function canProtectEdges(scene, layer) {
  return !layer.keys?.length && !layer.swing && !layer.travel && !layer.windSway
    && !Object.values(scene.compositions).some((view) => view.place?.[layer.id]?.keys?.length);
}

/** @param {import('./format.js').SceneDocument} scene */
export function frameEdgeErrors(scene) {
  let errors = [];
  scene.layers.forEach((layer, index) => {
    let edges = layer.frameEdges;
    if (!edges) return;
    let path = `layers[${index}].frameEdges`;
    if (!canProtectEdges(scene, layer)) errors.push(`${path}: requires a stationary plate`);
    if (!SIDES.some((side) => edges[side] !== undefined)) errors.push(`${path}: choose at least one side`);
    for (let side of SIDES) {
      if (edges[side] >= 0.5) errors.push(`${path}.${side}: inset must be below 0.5`);
    }
  });
  return errors;
}

// Invert the projection at each key. The exposed coordinates are affine in pan
// and dolly, so eased moves between keys cannot exceed these bounds. Include both
// ends of a cut and the full pointer/tilt range. Leave two stage units of bleed.
function footprint({ stage, camera }, fit, layer, interaction) {
  let cx = stage.width / 2;
  let cy = stage.height / 2;
  let halfWidth = cx + (fit.x ?? 0) / fit.scale + 2;
  let halfHeight = cy + (fit.y ?? 0) / fit.scale + 2;
  let pan = camera.focusDepth * (layer.parallax ?? 1) / layer.depth;
  let reach = Math.abs(pan) * ((interaction?.pointer?.reach ?? 0) + (interaction?.tilt?.reach ?? 0));
  let left = Infinity;
  let right = -Infinity;
  let top = Infinity;
  let bottom = -Infinity;
  for (let key of camera.keys) {
    let k = 1 - key.z / layer.depth;
    let x = cx + pan * key.x;
    let y = cy + pan * key.y;
    left = Math.min(left, x - halfWidth * k - reach);
    right = Math.max(right, x + halfWidth * k + reach);
    top = Math.min(top, y - halfHeight * k - reach);
    bottom = Math.max(bottom, y + halfHeight * k + reach);
  }
  return { left, right, top, bottom };
}

/**
 * Fit once for all shots in this viewport, preserving the authored aspect and
 * the horizontal contact line. Untagged plates retain their exact placement.
 * @param {import('./format.js').SceneDocument} scene
 * @param {'desktop' | 'portrait'} name
 * @param {import('./format.js').SceneLayer} at
 * @param {{ scale: number, x?: number, y?: number }} fit
 */
export function fitFrameEdges(scene, name, at, fit) {
  let edges = at.frameEdges;
  if (!edges) return at;
  let asset = scene.assets.find((item) => item.id === at.asset);
  let height = at.width * asset.height / asset.width;
  let bounds = footprint(scene.compositions[name], fit, at, scene.interaction);
  let pivot = edges.pivotY ?? 0.5;
  let cx = at.x + at.width / 2;
  let cy = at.y + height * pivot;
  let scale = 1;
  if (edges.left !== undefined) scale = Math.max(scale, (cx - bounds.left) / (at.width * (0.5 - edges.left)));
  if (edges.right !== undefined) scale = Math.max(scale, (bounds.right - cx) / (at.width * (0.5 - edges.right)));
  let top = edges.top ?? 0;
  let bottom = edges.bottom ?? 0;
  if (edges.top !== undefined && edges.bottom !== undefined) {
    scale = Math.max(scale, (bounds.bottom - bounds.top) / (height * (1 - top - bottom)));
  }
  if (edges.top !== undefined && pivot > top) scale = Math.max(scale, (cy - bounds.top) / (height * (pivot - top)));
  if (edges.bottom !== undefined && pivot < 1 - bottom) {
    scale = Math.max(scale, (bounds.bottom - cy) / (height * (1 - bottom - pivot)));
  }
  // If the pivot lies in the protected margin, scaling alone cannot hide it.
  let y = cy - height * pivot * scale;
  if (edges.top !== undefined) y = Math.min(y, bounds.top - height * scale * top);
  if (edges.bottom !== undefined) y = Math.max(y, bounds.bottom - height * scale * (1 - bottom));
  let width = at.width * scale;
  return { ...at, x: cx - width / 2, y, width };
}
