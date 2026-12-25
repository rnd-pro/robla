// The actions of declared parameters: add one, and rename one with its bindings. A refused id leaves the document and
// its selection as they are and says why (session notice).
import { PARAMETER_LIMIT } from '../../scene/parameter-format.js';
import { EDITOR_TEXT } from './editor-text.js';
import { addParameter, parameterIdError, parameterIds, renameParameter } from './scene-parameter-edits.js';

const TEXT = EDITOR_TEXT.scene;

/**
 * Declares a parameter and selects it, or says the scene is at its limit.
 *
 * @param {import('./scene-session.js').SceneSession} session
 */
export function addParameterAction(session) {
  if (parameterIds(session.state.doc).length >= PARAMETER_LIMIT) {
    session.set({
      notice: TEXT.parameterLimit,
    });
    return;
  }
  let key = '';
  session.edit((doc) => {
    key = addParameter(doc);
  });
  session.select(key);
}

/**
 * Renames a declared parameter: its declaration, binds and sound gains follow; the preview value follows too.
 *
 * @param {import('./scene-session.js').SceneSession} session
 * @param {string} from
 * @param {string} to
 */
export function renameParameterAction(session, from, to) {
  let reason = parameterIdError(session.state.doc, to, from);
  if (reason) {
    session.set({
      notice: `${TEXT.parameterRefused} ${reason}`,
    });
    return;
  }
  session.edit((doc) => {
    renameParameter(doc, from, to);
  });
  if (from in session.parameterValues) {
    let { [from]: value, ...rest } = session.parameterValues;
    session.parameterValues = {
      ...rest,
      [to]: value,
    };
  }
  session.select(`parameter:${to}`);
}
