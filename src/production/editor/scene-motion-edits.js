// The edits that give a layer its travel (a move between two offsets) and its swing (a bounded turn in the wind), and
// their removal. Pure: each edit changes the document it is given. Travel overrides in the compositions go with it.

const TRAVEL = {
  from: [0, -200],
  to: [0, 0],
  at: 0,
};
const SWING = {
  angle: 0.05,
};

/**
 * @param {any} doc
 * @param {string} layerId
 */
function layerOf(doc, layerId) {
  return doc.layers.find((layer) => layer.id === layerId) ?? null;
}

/**
 * Gives a layer a travel from its default offsets; a layer that has one is left as it is.
 *
 * @param {any} doc
 * @param {string} layerId
 */
export function addTravel(doc, layerId) {
  let layer = layerOf(doc, layerId);
  if (layer && !layer.travel) layer.travel = structuredClone(TRAVEL);
}

/**
 * Removes a layer's travel with its override in each composition's place.
 *
 * @param {any} doc
 * @param {string} layerId
 */
export function removeTravel(doc, layerId) {
  let layer = layerOf(doc, layerId);
  if (!layer) return;
  delete layer.travel;
  for (let entry of Object.values(doc.compositions ?? {})) {
    if (entry.place?.[layerId]) {
      delete entry.place[layerId].travel;
      if (Object.keys(entry.place[layerId]).length === 0) delete entry.place[layerId];
      if (Object.keys(entry.place).length === 0) delete entry.place;
    }
  }
}

/**
 * Gives a layer a swing of a small angle about its default pivot (top middle); a layer that has one is left as it is.
 *
 * @param {any} doc
 * @param {string} layerId
 */
export function addSwing(doc, layerId) {
  let layer = layerOf(doc, layerId);
  if (layer && !layer.swing) layer.swing = structuredClone(SWING);
}

/**
 * Removes a layer's swing.
 *
 * @param {any} doc
 * @param {string} layerId
 */
export function removeSwing(doc, layerId) {
  let layer = layerOf(doc, layerId);
  if (layer) delete layer.swing;
}

/**
 * Sets one component of a layer's travel end ("from" or "to") for the composition in view. The desktop composition
 * writes the travel itself, unless its `place` override already replaces that end; another composition writes its
 * `place` override, which keeps the other offset.
 *
 * @param {any} doc
 * @param {string} layerId
 * @param {'from' | 'to'} end
 * @param {number} index 0 for x, 1 for y
 * @param {number} value
 * @param {'desktop' | 'portrait'} composition
 */
export function setTravelOffset(doc, layerId, end, index, value, composition) {
  let layer = layerOf(doc, layerId);
  if (!layer?.travel) return;
  if (composition === 'desktop') {
    let override = doc.compositions?.desktop?.place?.[layerId]?.travel;
    let target = override?.[end] ? override : layer.travel;
    target[end] = target[end].map((part, at) => (at === index ? value : part));
    return;
  }
  let place = (doc.compositions[composition].place ??= {});
  let override = ((place[layerId] ??= {}).travel ??= {});
  override[end] = (override[end] ?? layer.travel[end]).map((part, at) => (at === index ? value : part));
}

/**
 * The offset of one end of a layer's travel as the composition in view shows it (its override, when there is one; the
 * desktop composition has one too).
 *
 * @param {any} doc
 * @param {string} layerId
 * @param {'from' | 'to'} end
 * @param {number} index
 * @param {'desktop' | 'portrait'} composition
 */
export function travelOffsetOf(doc, layerId, end, index, composition) {
  let layer = layerOf(doc, layerId);
  let override = doc.compositions?.[composition]?.place?.[layerId]?.travel;
  return (override?.[end] ?? layer?.travel?.[end] ?? [])[index] ?? 0;
}

/**
 * Sets the angle or one part of the pivot of a layer's swing.
 *
 * @param {any} doc
 * @param {string} layerId
 * @param {'angle' | 'pivot'} field
 * @param {number} index 0 or 1 for the pivot's u and v
 * @param {number} value
 */
export function setSwing(doc, layerId, field, index, value) {
  let swing = layerOf(doc, layerId)?.swing;
  if (!swing) return;
  if (field === 'angle') swing.angle = value;
  else swing.pivot = (swing.pivot ?? [0.5, 0]).map((part, at) => (at === index ? value : part));
}
