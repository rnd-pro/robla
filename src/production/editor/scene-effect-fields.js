// The scene inspector's fields for the effects part: plate flames and crystals, particle emitters and the singletons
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
 * Each wick belongs to its plate in both compositions. Read the current document on every edit so that changing
 * one coordinate keeps the other coordinate and the other flames on the plate.
 *
 * @param {import('./scene-session.js').SceneSession} session
 * @param {string} key a layer key
 * @returns {{ rows: import('./scene-field-rows.js').SceneFieldRow[], actions: import('./scene-field-rows.js').SceneFieldAction[] }}
 */
export function flameFields(session, key) {
  let rows = [];
  let actions = [];
  let current = () => itemOf(session.state.doc, key).flames ?? [];
  let write = (flames) => session.setField(key, 'flames', flames.length ? flames : undefined);
  current().forEach((flame, index) => {
    let number = index + 1;
    let field = (name, value, set) => rows.push(row(`flame-${number}-${name}`, value, (next) => {
      session.edit((doc) => set(itemOf(doc, key).flames[index], next));
    }, {
      label: TEXT.effects.flame[name](number),
    }));
    field('wickX', flame.wick[0], (item, value) => {
      item.wick[0] = value;
    });
    field('wickY', flame.wick[1], (item, value) => {
      item.wick[1] = value;
    });
    field('height', flame.height, (item, value) => {
      item.height = value;
    });
    field('seed', flame.seed ?? 0, (item, value) => {
      if (value === undefined) delete item.seed;
      else item.seed = value;
    });
    actions.push({
      id: `remove-flame-${number}`,
      label: TEXT.effects.removeFlame(number),
      run: () => write(current().filter((_, at) => at !== index)),
    });
  });
  actions.push({
    id: 'add-flame',
    label: TEXT.effects.addFlame,
    run: () => {
      let flames = current();
      let seeds = new Set(flames.map((flame) => flame.seed ?? 0));
      let seed = 0;
      while (seeds.has(seed)) seed++;
      write([
        ...flames,
        {
          wick: [
            0.5,
            0.5,
          ],
          height: 0.065,
          seed,
        },
      ]);
    },
  });
  return {
    rows,
    actions,
  };
}

/**
 * The crystal is in plate coordinates. An absent phase hides the moon. Zero still draws a new moon.
 *
 * @param {import('./scene-session.js').SceneSession} session
 * @param {string} key a layer key
 * @returns {{ rows: import('./scene-field-rows.js').SceneFieldRow[], actions: import('./scene-field-rows.js').SceneFieldAction[] }}
 */
export function crystalFields(session, key) {
  let crystal = itemOf(session.state.doc, key).crystal;
  if (!crystal) {
    return {
      rows: [],
      actions: [{
        id: 'add-crystal',
        label: TEXT.effects.addCrystal,
        run: () => session.setField(key, 'crystal', {
          center: [
            0.5,
            0.5,
          ],
          radius: 0.15,
          intensity: 1,
          peakMs: session.state.playheadMs,
        }),
      }],
    };
  }
  let set = (field) => (value) => session.edit((doc) => {
    let target = itemOf(doc, key).crystal;
    if (value === undefined) delete target[field];
    else target[field] = value;
  });
  let center = (axis) => (value) => session.edit((doc) => {
    itemOf(doc, key).crystal.center[axis] = value;
  });
  let moon = crystal.phase !== undefined;
  let phase = set('phase');
  let rows = [
    effectRow('crystalX', crystal.center[0], center(0)),
    effectRow('crystalY', crystal.center[1], center(1)),
    effectRow('crystalRadius', crystal.radius, set('radius')),
    effectRow('intensity', crystal.intensity, set('intensity')),
    effectRow('crystalPeak', crystal.peakMs, set('peakMs')),
    effectRow('crystalMoon', moon, (show) => phase(show ? 180 : undefined), {
      type: 'flag',
    }),
  ];
  if (moon) rows.push(effectRow('crystalPhase', crystal.phase, phase));
  return {
    rows,
    actions: [{
      id: 'remove-crystal',
      label: TEXT.effects.removeCrystal,
      run: () => session.setField(key, 'crystal', undefined),
    }],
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
