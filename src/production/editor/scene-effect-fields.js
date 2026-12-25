// The scene inspector's fields for the effects part: the particle emitters (`particles:<id>`) and the singletons
// `wind`, `lightning` and `grade`, plus the reduced-motion choice of particles on the scene item. A field of a range
// or a colour edits one element of its array; an absent optional field shows the contract default and is written
// only when edited.
import { itemOf } from './scene-edits.js';
import { EDITOR_TEXT } from './editor-text.js';
import { bindRows } from './scene-bind-fields.js';
import { choices, removing, row } from './scene-field-rows.js';

const TEXT = EDITOR_TEXT.scene;

/**
 * A row whose label comes from the effects text, so that labels which the rest of the inspector uses differently
 * (count) stay separate.
 *
 * @param {string} field
 * @param {unknown} value
 * @param {(value: any) => void} set
 * @param {Partial<import('./scene-field-rows.js').SceneFieldRow>} [more]
 */
function effectRow(field, value, set, more = {}) {
  return row(field, value, set, {
    label: TEXT.effects.fields[field],
    ...more,
  });
}

/**
 * The setter of one element of a list field of an item.
 *
 * @param {import('./scene-session.js').SceneSession} session
 * @param {string} key
 * @param {string} field
 * @param {number} index
 */
function partOf(session, key, field, index) {
  return (value) => {
    let item = itemOf(session.state.doc, key);
    session.setField(key, field, item[field].map((part, at) => (at === index ? value : part)));
  };
}

/**
 * The fields of a particle emitter, by the rows of its inspector.
 *
 * @param {import('./scene-session.js').SceneSession} session
 * @param {string} key
 */
function particleFields(session, key) {
  let item = itemOf(session.state.doc, key);
  let set = (field) => (value) => session.setField(key, field, value);
  let part = (field, index) => partOf(session, key, field, index);
  return {
    title: `${TEXT.effects.names.particles}: ${item.id}`,
    rows: [
      effectRow('depth', item.depth, set('depth')),
      effectRow('count', item.count, set('count')),
      effectRow('intensity', item.intensity ?? 1, set('intensity')),
      ...bindRows(session, key, 'intensity', TEXT.effects.fields.intensity),
      effectRow('angle', item.angle ?? 0, set('angle')),
      effectRow('speedMin', item.speed[0], part('speed', 0)),
      effectRow('speedMax', item.speed[1], part('speed', 1)),
      effectRow('lengthMin', item.length[0], part('length', 0)),
      effectRow('lengthMax', item.length[1], part('length', 1)),
      effectRow('thicknessMin', item.thickness[0], part('thickness', 0)),
      effectRow('thicknessMax', item.thickness[1], part('thickness', 1)),
      effectRow('opacity', item.opacity ?? 1, set('opacity')),
      effectRow('seed', item.seed ?? 0, set('seed')),
      effectRow('colourR', item.colour[0], part('colour', 0)),
      effectRow('colourG', item.colour[1], part('colour', 1)),
      effectRow('colourB', item.colour[2], part('colour', 2)),
    ],
    actions: [removing(session, key)],
  };
}

/**
 * The fields and actions of the effects part's items, by kind of item key (see scene-fields.js).
 */
export const EFFECT_KINDS_FIELDS = {
  /**
   * @param {import('./scene-session.js').SceneSession} session
   * @param {string} key
   */
  particles: (session, key) => particleFields(session, key),
  /**
   * @param {import('./scene-session.js').SceneSession} session
   * @param {string} key
   */
  wind: (session, key) => {
    let wind = itemOf(session.state.doc, key);
    let set = (field) => (value) => session.setField(key, field, value);
    return {
      title: TEXT.effects.names.wind,
      rows: [
        effectRow('strength', wind.strength ?? 0, set('strength')),
        ...bindRows(session, key, 'strength', TEXT.effects.fields.strength),
        effectRow('direction', wind.direction ?? 0, set('direction')),
      ],
      actions: [removing(session, key)],
    };
  },
  /**
   * @param {import('./scene-session.js').SceneSession} session
   * @param {string} key
   */
  lightning: (session, key) => {
    let lightning = itemOf(session.state.doc, key);
    let set = (field) => (value) => session.setField(key, field, value);
    let part = (index) => partOf(session, key, 'intervalMs', index);
    return {
      title: TEXT.effects.names.lightning,
      rows: [
        effectRow('intensity', lightning.intensity ?? 0, set('intensity')),
        ...bindRows(session, key, 'intensity', TEXT.effects.fields.intensity),
        effectRow('intervalMin', lightning.intervalMs[0], part(0)),
        effectRow('intervalMax', lightning.intervalMs[1], part(1)),
        effectRow('durationMs', lightning.durationMs ?? 180, set('durationMs')),
        effectRow('seed', lightning.seed ?? 0, set('seed')),
      ],
      actions: [removing(session, key)],
    };
  },
  /**
   * @param {import('./scene-session.js').SceneSession} session
   * @param {string} key
   */
  grade: (session, key) => {
    let grade = itemOf(session.state.doc, key);
    let set = (field) => (value) => session.setField(key, field, value);
    let part = (index) => partOf(session, key, 'tint', index);
    return {
      title: TEXT.effects.names.grade,
      rows: [
        effectRow('strength', grade.strength ?? 0, set('strength')),
        ...bindRows(session, key, 'strength', TEXT.effects.fields.strength),
        effectRow('tintR', grade.tint[0], part(0)),
        effectRow('tintG', grade.tint[1], part(1)),
        effectRow('tintB', grade.tint[2], part(2)),
      ],
      actions: [removing(session, key)],
    };
  },
};

/**
 * The reduced-motion choice of particles on the scene item. `off` (the default) removes the key, and an object left
 * empty is removed with it; the other motion keys stay.
 *
 * @param {import('./scene-session.js').SceneSession} session
 */
export function reducedParticlesRow(session) {
  return row('reducedParticles', session.state.doc.motion?.reduced?.particles ?? 'off', (value) => session.edit((next) => {
    let motion = (next.motion ??= {});
    let reduced = (motion.reduced ??= {});
    if (value === 'off') delete reduced.particles;
    else reduced.particles = value;
    if (!Object.keys(reduced).length) delete motion.reduced;
    if (!Object.keys(motion).length) delete next.motion;
  }), {
    label: TEXT.effects.fields.reducedParticles,
    type: 'choice',
    options: choices(['off', 'still', 'live'], TEXT.effects.reduced),
  });
}
