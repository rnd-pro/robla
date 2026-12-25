// The inspector row that binds one field of a target to a declared parameter: a choice of none or one declared id.
// The row shows only while the scene declares a parameter. An edit changes the copy through setBinding, and a
// sound source's gainParameter is its own field (not a bind entry).
import { itemOf } from './scene-edits.js';
import { parameterIds, setBinding } from './scene-parameter-edits.js';
import { EDITOR_TEXT } from './editor-text.js';
import { choices, row } from './scene-field-rows.js';

const TEXT = EDITOR_TEXT.scene;

/**
 * The bound value of a field of a holder, or '' for none.
 *
 * @param {any} holder
 * @param {string} field
 */
function boundTo(holder, field) {
  return (field === 'gainParameter' ? holder.gainParameter : holder.bind?.[field]) ?? '';
}

/**
 * The bind row of one field, as a list (empty when no parameter is declared or the target is gone).
 *
 * @param {import('./scene-session.js').SceneSession} session
 * @param {string} key the item key of the target, unless `locate` names its object
 * @param {string} field the bound field
 * @param {string} label the field's label
 * @param {(doc: any) => any} [locate] the target object in a copy of the document
 * @returns {import('./scene-field-rows.js').SceneFieldRow[]}
 */
export function bindRows(session, key, field, label, locate = (doc) => itemOf(doc, key)) {
  let { doc } = session.state;
  let ids = parameterIds(doc);
  let holder = ids.length ? locate(doc) : null;
  if (!holder) return [];
  return [row(`bind-${field}`, boundTo(holder, field), (value) => session.edit((next) => {
    let target = locate(next);
    if (target) setBinding(target, field, value || undefined);
  }), {
    label: `${label} ${TEXT.follows}`,
    type: 'choice',
    options: [
      {
        value: '',
        label: TEXT.none,
      },
      ...choices(ids),
    ],
  })];
}
