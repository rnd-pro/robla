// The rows and actions the scene inspector shows for an item: a field with its label, input type, value and how a new
// value edits the page's copy of the document, and the remove action.
import { EDITOR_TEXT } from './editor-text.js';

const TEXT = EDITOR_TEXT.scene;

/**
 * @typedef {{
 *   field: string,
 *   label: string,
 *   type: 'number' | 'text' | 'flag' | 'choice' | 'range',
 *   value: unknown,
 *   options?: { value: string, label: string }[],
 *   min?: number,
 *   max?: number,
 *   step?: string,
 *   set: (value: any) => void,
 * }} SceneFieldRow
 * @typedef {{ id: string, label: string, run: () => void, preview?: boolean }} SceneFieldAction
 */

/**
 * @param {string} field
 * @param {unknown} value
 * @param {(value: any) => void} set
 * @param {Partial<SceneFieldRow>} [more]
 * @returns {SceneFieldRow}
 */
export function row(field, value, set, more = {}) {
  return {
    field,
    label: TEXT.fields[field] ?? field,
    type: 'number',
    value,
    set,
    ...more,
  };
}

/**
 * @param {string[]} values
 * @param {Record<string, string>} [labels]
 */
export function choices(values, labels = {}) {
  return values.map((value) => ({
    value,
    label: labels[value] ?? value,
  }));
}

/**
 * @param {import('./scene-session.js').SceneSession} session
 * @param {string} key
 */
export function removing(session, key) {
  return {
    id: 'remove',
    label: TEXT.remove,
    run: () => session.remove(key),
  };
}
