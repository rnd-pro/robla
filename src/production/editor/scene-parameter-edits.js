// The edits the Scene workspace makes to the declared parameters of its copy of a scene document, and to their bindings:
// a target's `bind` map, and a sound source's `gainParameter`. Pure: each edit changes the document it is given. A
// parameter is the item `parameter:<id>`; its binding is read by bindingsOf and written by setBinding.
import { PARAMETER_LIMIT } from '../../scene/parameter-format.js';
import { bindingsOf } from '../../scene/parameter-format.js';
import { freeId } from './scene-edits.js';

const ID_RE = /^[a-z0-9-]+$/u;

/**
 * The declared parameters' ids of a document.
 *
 * @param {any} doc
 * @returns {string[]}
 */
export function parameterIds(doc) {
  return (doc.parameters ?? []).map((parameter) => parameter.id);
}

/**
 * Declares a parameter with the range 0 to 1 and the default 0; returns its key, or null at the limit.
 *
 * @param {any} doc
 */
export function addParameter(doc) {
  if (parameterIds(doc).length >= PARAMETER_LIMIT) return null;
  let id = freeId(parameterIds(doc), 'parameter');
  (doc.parameters ??= []).push({
    id,
    min: 0,
    max: 1,
    default: 0,
  });
  return `parameter:${id}`;
}

/**
 * The reason a new id cannot name a parameter, or '' when it can.
 *
 * @param {any} doc
 * @param {string} id
 * @param {string} [current] the id being renamed, which the new id may keep
 */
export function parameterIdError(doc, id, current = '') {
  if (typeof id !== 'string' || id === '') return 'the id is empty';
  if (!ID_RE.test(id)) return `"${id}" must match [a-z0-9-]+`;
  if (id !== current && parameterIds(doc).includes(id)) return `"${id}" is already a parameter`;
  return '';
}

/**
 * Renames a parameter in its declaration, in every bind and in every sound source's gainParameter. A refused id
 * leaves the document as it is and gives the reason.
 *
 * @param {any} doc
 * @param {string} from
 * @param {string} to
 * @returns {{ ok: true, key: string } | { ok: false, reason: string }}
 */
export function renameParameter(doc, from, to) {
  let reason = parameterIdError(doc, to, from);
  if (reason) return {
    ok: false,
    reason,
  };
  let declaration = (doc.parameters ?? []).find((parameter) => parameter.id === from);
  if (!declaration) return {
    ok: false,
    reason: `no parameter "${from}"`,
  };
  declaration.id = to;
  for (let { key, holder } of bindingsOf(doc)) {
    if (holder.bind?.[key] === from) holder.bind[key] = to;
  }
  for (let source of doc.sound?.sources ?? []) {
    if (source.gainParameter === from) source.gainParameter = to;
  }
  return {
    ok: true,
    key: `parameter:${to}`,
  };
}

/**
 * Removes a parameter with what refers to it: each bind of it (an emptied `bind` map goes too), each sound source's
 * gainParameter, and the `parameters` list when it is left empty.
 *
 * @param {any} doc
 * @param {string} id
 */
export function removeParameter(doc, id) {
  doc.parameters = (doc.parameters ?? []).filter((parameter) => parameter.id !== id);
  for (let { key, holder } of bindingsOf(doc)) {
    if (holder.bind?.[key] === id) setBinding(holder, key, undefined);
  }
  for (let source of doc.sound?.sources ?? []) {
    if (source.gainParameter === id) delete source.gainParameter;
  }
  if (doc.parameters.length === 0) delete doc.parameters;
}

/**
 * Binds a field of a target to a parameter, or unbinds it when `id` is undefined. A sound source's gainParameter is
 * its own field, not a bind entry. An emptied `bind` map is dropped.
 *
 * @param {any} holder the target object (a layer, a travel, an atmosphere effect or a sound source)
 * @param {string} field
 * @param {string | undefined} id
 */
export function setBinding(holder, field, id) {
  if (field === 'gainParameter') {
    if (id === undefined) delete holder.gainParameter;
    else holder.gainParameter = id;
    return;
  }
  if (id === undefined) {
    if (holder.bind) delete holder.bind[field];
  } else {
    holder.bind ??= {};
    holder.bind[field] = id;
  }
  if (holder.bind && Object.keys(holder.bind).length === 0) delete holder.bind;
}

/**
 * Sets a parameter's declared fields (min, max, default, easeMs). An empty easeMs removes the field (the default ease
 * applies).
 *
 * @param {any} doc
 * @param {string} id
 * @param {string} field
 * @param {unknown} value
 */
export function setParameterField(doc, id, field, value) {
  let declaration = (doc.parameters ?? []).find((parameter) => parameter.id === id);
  if (!declaration) return;
  if (value === undefined) delete declaration[field];
  else declaration[field] = value;
}
