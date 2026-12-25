// The inspector's rows and actions for a layer's travel and swing: the offsets of the travel as the composition in view
// shows them (a portrait end writes its override), the travel's position and its binding, the swing's angle and pivot,
// and the actions that add or remove each.
import { itemOf } from './scene-edits.js';
import { bindRows } from './scene-bind-fields.js';
import { EDITOR_TEXT } from './editor-text.js';
import { row } from './scene-field-rows.js';
import { addSwing, addTravel, removeSwing, removeTravel, setSwing, setTravelOffset, travelOffsetOf } from './scene-motion-edits.js';

const TEXT = EDITOR_TEXT.scene;

/**
 * @param {import('./scene-session.js').SceneSession} session
 * @param {string} key a layer key
 * @returns {{ rows: import('./scene-field-rows.js').SceneFieldRow[], actions: import('./scene-field-rows.js').SceneFieldAction[], note: string }}
 */
export function layerMotionFields(session, key) {
  let { doc, composition } = session.state;
  let layer = itemOf(doc, key);
  let id = layer.id;
  let rows = [];
  let actions = [];
  let notes = [];
  if (layer.travel) {
    let end = (name, field, index) => row(`${name}-${index}`, travelOffsetOf(doc, id, field, index, composition), (value) => session.edit((next) => {
      setTravelOffset(next, id, field, index, value, composition);
    }), {
      label: TEXT.motion[name],
      step: 'any',
    });
    rows.push(end('fromX', 'from', 0), end('fromY', 'from', 1), end('toX', 'to', 0), end('toY', 'to', 1));
    rows.push(row('at', layer.travel.at ?? 0, (value) => session.edit((next) => {
      let travel = itemOf(next, key)?.travel;
      if (travel) travel.at = value;
    }), {
      label: TEXT.motion.at,
      type: 'range',
      min: 0,
      max: 1,
      step: 'any',
    }));
    rows.push(...bindRows(session, key, 'at', TEXT.motion.at, (next) => itemOf(next, key)?.travel));
    actions.push({
      id: 'remove-travel',
      label: TEXT.removeTravel,
      run: () => session.edit((next) => removeTravel(next, id)),
    });
  } else {
    actions.push({
      id: 'add-travel',
      label: TEXT.addTravel,
      run: () => session.edit((next) => addTravel(next, id)),
    });
  }
  if (layer.swing) {
    let swing = layer.swing;
    rows.push(row('angle', swing.angle, (value) => session.edit((next) => setSwing(next, id, 'angle', 0, value)), {
      label: TEXT.motion.angle,
      step: 'any',
    }));
    rows.push(row('pivotU', swing.pivot?.[0] ?? 0.5, (value) => session.edit((next) => setSwing(next, id, 'pivot', 0, value)), {
      label: TEXT.motion.pivotU,
      step: 'any',
    }));
    rows.push(row('pivotV', swing.pivot?.[1] ?? 0, (value) => session.edit((next) => setSwing(next, id, 'pivot', 1, value)), {
      label: TEXT.motion.pivotV,
      step: 'any',
    }));
    if (!doc.atmosphere?.wind) notes.push(TEXT.swingNoWind);
    actions.push({
      id: 'remove-swing',
      label: TEXT.removeSwing,
      run: () => session.edit((next) => removeSwing(next, id)),
    });
  } else {
    actions.push({
      id: 'add-swing',
      label: TEXT.addSwing,
      run: () => session.edit((next) => addSwing(next, id)),
    });
  }
  return {
    rows,
    actions,
    note: notes.join(' '),
  };
}
