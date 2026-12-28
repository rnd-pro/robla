import { canProtectEdges } from '../../scene/frame-edges.js';
import { EDGE_TEXT as TEXT } from './scene-edge-text.js';
import { itemOf } from './scene-edits.js';
import { choices, row } from './scene-field-rows.js';

const SIDES = Object.keys(TEXT.sides);

/**
 * Protection belongs to the plate across compositions. Each change writes one fresh value through the session.
 * Zero protects a flush edge. Clearing the final margin removes the pivot along with the protection.
 *
 * @param {import('./scene-session.js').SceneSession} session
 * @param {string} key a layer key
 * @returns {{ rows: import('./scene-field-rows.js').SceneFieldRow[], actions: import('./scene-field-rows.js').SceneFieldAction[], note: string }}
 */
export function frameEdgeFields(session, key) {
  let { doc } = session.state;
  let layer = itemOf(doc, key);
  let edges = layer.frameEdges;
  let rows = [];
  let actions = [];
  let clear = () => session.setField(key, 'frameEdges', undefined);
  if (edges) actions.push({
    id: 'clear-frame-edges',
    label: TEXT.clear,
    run: clear,
  });
  if (!canProtectEdges(doc, layer)) {
    return {
      rows,
      actions,
      note: edges ? TEXT.moving : '',
    };
  }
  let update = (field, value) => {
    let current = itemOf(session.state.doc, key);
    if (!current || !canProtectEdges(session.state.doc, current)) return;
    let next = { ...current.frameEdges };
    if (value === undefined) delete next[field];
    else next[field] = value;
    if (SIDES.some((side) => next[side] !== undefined)) session.setField(key, 'frameEdges', next);
    else clear();
  };
  let available = SIDES.filter((side) => edges?.[side] === undefined);
  if (available.length) {
    rows.push(row('protectFrameEdge', '', (side) => {
      if (available.includes(side) && itemOf(session.state.doc, key)?.frameEdges?.[side] === undefined) update(side, 0);
    }, {
      type: 'choice',
      label: TEXT.protect,
      options: [
        {
          value: '',
          label: TEXT.choose,
        },
        ...choices(available, TEXT.sides),
      ],
    }));
  }
  for (let side of SIDES) {
    if (edges?.[side] === undefined) continue;
    rows.push(row(`frameEdge-${side}`, edges[side], (value) => update(side, value), {
      label: TEXT.margin(TEXT.sides[side]),
    }));
  }
  if (edges) rows.push(row('framePivotY', edges.pivotY ?? 0.5, (value) => update('pivotY', value), {
    label: TEXT.pivot,
  }));
  return {
    rows,
    actions,
    note: edges ? TEXT.help : '',
  };
}
