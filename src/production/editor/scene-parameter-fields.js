// The scene inspector's preview of the declared run-time parameters: one range per parameter and the action that returns
// them to their defaults. A preview sets the stage's player only; it never edits the document (scene-session.js).
import { EDITOR_TEXT } from './editor-text.js';
import { sceneContext } from './scene-state.js';
import { row } from './scene-field-rows.js';

const TEXT = EDITOR_TEXT.scene;

/**
 * The preview values of the parameters the document still declares, by id.
 *
 * @param {import('./scene-session.js').SceneSession} session
 */
export function keptParameters(session) {
  let declared = new Set((session.state.doc?.parameters ?? []).map(({ id }) => id));
  return Object.fromEntries(Object.entries(session.parameterValues).filter(([id]) => declared.has(id)));
}

/**
 * Sets one parameter on the stage's player. The value is kept for the next player of this scene; the document is
 * not changed.
 *
 * @param {import('./scene-session.js').SceneSession} session
 * @param {string} id
 * @param {number} value
 */
export function previewParameter(session, id, value) {
  session.parameterValues = {
    ...session.parameterValues,
    [id]: value,
  };
  session.player?.setParameters({
    [id]: value,
  });
}

/**
 * Returns every parameter to its default on the stage and forgets the preview values.
 *
 * @param {import('./scene-session.js').SceneSession} session
 */
export function resetParameters(session) {
  let defaults = Object.fromEntries((session.state.doc?.parameters ?? []).map(({ id, default: value }) => [id, value]));
  session.parameterValues = {};
  session.player?.setParameters(defaults);
  if (session.active) sceneContext.pub('shown', sceneContext.read('shown') + 1);
}

/**
 * @param {import('./scene-session.js').SceneSession} session
 * @returns {import('./scene-field-rows.js').SceneFieldRow[]}
 */
export function parameterRows(session) {
  let values = keptParameters(session);
  return (session.state.doc?.parameters ?? []).map((parameter) => row(parameter.id, values[parameter.id] ?? parameter.default, (value) => previewParameter(session, parameter.id, value), {
    label: parameter.id,
    type: 'range',
    min: parameter.min,
    max: parameter.max,
    step: 'any',
  }));
}

/**
 * @param {import('./scene-session.js').SceneSession} session
 * @returns {import('./scene-field-rows.js').SceneFieldAction[]}
 */
export function parameterActions(session) {
  if (!session.state.doc?.parameters?.length) return [];
  return [{
    id: 'reset-parameters',
    label: TEXT.resetParameters,
    preview: true,
    run: () => resetParameters(session),
  }];
}
