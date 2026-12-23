// What the viewport and the Passport show for a layer of the packed rig chosen in the layer tree: the layer as packed
// (its atlas frame at its rest place on the rig's canvas) and its facts. A packed layer records no source slot, so it
// is shown as packed unless a source slot has its very id.

/**
 * The rest rectangle of a packed layer on the rig's canvas: the bounds of its mesh, whose vertices are
 * `[x, y, u, v]` in canvas units.
 *
 * @param {any} layer
 */
function restBounds(layer) {
  let vertices = layer.mesh?.vertices ?? [];
  if (!vertices.length) return null;
  let xs = vertices.map(([x]) => x);
  let ys = vertices.map(([, y]) => y);
  let x = Math.min(...xs);
  let y = Math.min(...ys);
  return {
    x,
    y,
    width: Math.max(...xs) - x,
    height: Math.max(...ys) - y,
  };
}

/**
 * A packed layer as the viewport draws it (a `variantView()` shape with `packed` set) and its Passport rows, or null
 * when the rig has no such layer or it has no frame or mesh to draw.
 *
 * @param {any} rig the packed avatar.json
 * @param {string} layerId
 * @param {string} avatarUrl where the packed avatar.json is served, which its atlas file is relative to
 * @param {Record<string, string>} text EDITOR_TEXT.packedLayer
 */
export function packedLayerView(rig, layerId, avatarUrl, text) {
  let layer = rig?.layers?.find((entry) => entry.id === layerId);
  let frame = layer?.frames?.default ?? Object.values(layer?.frames ?? {})[0];
  let bounds = layer ? restBounds(layer) : null;
  if (!frame || !bounds || !rig.atlas?.file) return null;
  let [frameX, frameY, frameWidth, frameHeight] = frame;
  return {
    view: {
      packed: layer.id,
      slot: '',
      variant: '',
      layerClass: null,
      canvas: rig.canvas,
      layer: {
        file: rig.atlas.file,
        url: new URL(rig.atlas.file, avatarUrl).href,
        crop: frame,
        x: bounds.x,
        y: bounds.y,
        width: bounds.width,
        height: bounds.height,
        scale: 1,
      },
      parent: null,
      siblings: [],
      passport: null,
    },
    rows: [
      [text.source, text.packedOnly],
      [text.bone, layer.parent ?? ''],
      [text.order, String(layer.order ?? '')],
      [text.bounds, [bounds.x, bounds.y, bounds.width, bounds.height].map((value) => Math.round(value)).join(' ')],
      [text.frame, `${rig.atlas.file} ${frameX} ${frameY} ${frameWidth} x ${frameHeight}`],
    ].filter(([, value]) => value).map(([label, value]) => ({
      label,
      value,
    })),
  };
}
