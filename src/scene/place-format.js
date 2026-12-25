// The per-composition overrides of placed items (`compositions.<name>.place.<id>`): where a layer, actor or sound
// source stands, its keys, and the travel offsets a composition may replace. Shapes and the travel rule for validate.js.
import { LAYER_KEY, PLACE_TRAVEL_SHAPE } from './motion-format.js';

/** Shape of `compositions.<name>.place.<id>` in validate.js's `[check, required]` form. */
export const PLACE = {
  x: ['number', false],
  y: ['number', false],
  width: ['positive', false],
  bottom: ['number', false],
  height: ['positive', false],
  keys: [[LAYER_KEY], false],
  travel: [PLACE_TRAVEL_SHAPE, false],
};

/**
 * Why a travel override in `compositions.<name>.place.<id>` is refused: only a layer that has travel takes one.
 *
 * @param {{ layers: any[] }} doc
 * @param {string} name
 * @param {string} id
 * @param {{ travel?: unknown }} override
 * @returns {string[]}
 */
export function travelOverrideErrors(doc, name, id, override) {
  if (!override.travel || doc.layers.find((layer) => layer.id === id)?.travel) return [];
  return [`compositions.${name}.place.${id}.travel: only a layer with travel takes a travel override`];
}
