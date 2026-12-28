// The scene inspector's fields for the item selected: what each shows and how a new value edits the page's copy of
// the document (scene-session.js). Placement fields show the composition in use (its `place` override over the
// item); keyed fields show the camera, layer or actor at the playhead.
import { placed } from '../../scene/format.js';
import { SCENE_CUE_KINDS, SCENE_GAZES } from '../../scene/validate.js';
import { EDITOR_TEXT } from './editor-text.js';
import { cameraPresetFields } from './scene-camera-presets.js';
import { frameEdgeFields } from './scene-edge-fields.js';
import { EFFECT_KINDS_FIELDS, crystalFields, flameFields, reducedParticlesRow } from './scene-effect-fields.js';
import { itemOf, keyAt, keysOf, parseKey } from './scene-edits.js';
import { choices, removing, row } from './scene-field-rows.js';
import { declaredParameterFields, parameterActions, parameterRows } from './scene-parameter-fields.js';
import { bindRows } from './scene-bind-fields.js';
import { layerMotionFields } from './scene-motion-fields.js';
import { SOUND_KINDS, soundSceneRows } from './scene-sound-fields.js';

const TEXT = EDITOR_TEXT.scene;

/**
 * The keyed fields of the camera, layer or actor at the playhead, with the action that adds or removes the key there.
 *
 * @param {import('./scene-session.js').SceneSession} session
 * @param {string} target "camera" or a layer id
 * @param {Record<string, string>} labels the field label key per keyed field
 */
function keyed(session, target, labels) {
  let { doc, composition, playheadMs } = session.state;
  let { values, index } = keyAt(doc, target, composition, playheadMs);
  let rows = Object.entries(labels).map(([field, label]) => row(label, values[field], (value) => session.setKeyAt(target, field, value)));
  let keys = keysOf(doc, target, composition) ?? [];
  if (target === 'camera' && index >= 0) {
    let key = keys[index];
    if (index > 0) {
      rows.push(row('keyCut', key.cut ?? false, (value) => session.setKeyAt(target, 'cut', value || undefined), {
        type: 'flag',
      }));
    }
    rows.push(row('keyShotDepth', key.shotDepth, (value) => session.setKeyAt(target, 'shotDepth', value)));
  }
  let kind = doc.actors.some((actor) => actor.id === target) ? 'actor' : 'layer';
  let clip = target === 'camera' ? `key:camera:${index}` : `key:${kind}:${target}:${index}`;
  let action = index < 0 ? {
    id: 'add-key',
    label: TEXT.addKey,
    run: () => session.setKeyAt(target),
  } : {
    id: 'remove-key',
    label: TEXT.removeKey,
    run: () => session.remove(clip),
  };
  return {
    rows,
    actions: target === 'camera' && keys.length < 2 && index >= 0 ? [] : [action],
    note: index < 0 ? TEXT.noKeyHere : TEXT.keyAt(keys[index].atMs),
  };
}

/** The fields and actions per kind of item key. */
const KINDS = {
  /** @param {import('./scene-session.js').SceneSession} session */
  scene: (session) => {
    let { doc } = session.state;
    let set = (field) => (value) => session.setField('scene', field, value);
    // A reach of 0 turns the sway off; tilt stays optional, asked of the reader where the browser needs it.
    let sway = (input) => (value) => session.edit((next) => {
      let interaction = (next.interaction ??= {});
      if (value > 0) interaction[input] = input === 'tilt' ? {
        reach: value,
        optional: true,
      } : {
        reach: value,
      };
      else delete interaction[input];
      if (!Object.keys(interaction).length) delete next.interaction;
    });
    return {
      title: doc.title || doc.id,
      rows: [
        row('title', doc.title ?? '', set('title'), {
          type: 'text',
        }),
        row('durationMs', doc.durationMs, set('durationMs')),
        row('loop', doc.loop, set('loop'), {
          type: 'flag',
        }),
        row('pointerReach', doc.interaction?.pointer?.reach ?? 0, sway('pointer')),
        row('idleOnly', doc.interaction?.idleOnly ?? false, (idleOnly) => {
          session.edit((next) => {
            (next.interaction ??= {}).idleOnly = idleOnly;
          });
        }, {
          type: 'flag',
        }),
        row('tiltReach', doc.interaction?.tilt?.reach ?? 0, sway('tilt')),
        reducedParticlesRow(session),
        ...soundSceneRows(session),
        ...parameterRows(session),
      ],
      actions: parameterActions(session),
    };
  },
  /** @param {import('./scene-session.js').SceneSession} session */
  camera: (session) => {
    let { doc, composition } = session.state;
    let entry = doc.compositions[composition];
    let presets = cameraPresetFields(session);
    let keys = keyed(session, 'camera', {
      x: 'keyX',
      y: 'keyY',
      z: 'keyZ',
    });
    return {
      title: `${TEXT.groups.camera}: ${TEXT.compositions[composition]}`,
      rows: [
        row('focusDepth', entry.camera.focusDepth, (value) => session.setField('camera', 'focusDepth', value)),
        row('aperture', entry.camera.aperture ?? 0, (value) => session.setField('camera', 'aperture', value)),
        row('restAtMs', entry.restAtMs ?? 0, (value) => session.edit((next) => {
          next.compositions[composition].restAtMs = value;
        })),
        ...keys.rows,
        ...presets.rows,
      ],
      actions: [...keys.actions, ...presets.actions],
      note: keys.note,
    };
  },
  /**
   * @param {import('./scene-session.js').SceneSession} session
   * @param {string} key
   */
  layer: (session, key) => {
    let { doc, composition } = session.state;
    let layer = itemOf(doc, key);
    let at = placed(doc, composition, layer);
    let set = (field) => (value) => session.setField(key, field, value);
    let fixed = layer.frameEdges;
    let stationary = { rows: [], actions: [], note: '' };
    let keys = fixed ? stationary : keyed(session, layer.id, {
      dx: 'keyDx',
      dy: 'keyDy',
      opacity: 'keyOpacity',
      rotation: 'keyRotation',
      scaleY: 'keyScaleY',
    });
    let motion = fixed ? stationary : layerMotionFields(session, key);
    let edges = frameEdgeFields(session, key);
    let flames = flameFields(session, key);
    let crystal = crystalFields(session, key);
    return {
      title: `${layer.id} (${layer.asset})`,
      rows: [
        ...['x', 'y', 'width', 'depth', 'parallax', 'opacity'].map((field) => row(field, at[field] ?? (field === 'opacity' || field === 'parallax' ? 1 : ''), set(field))),
        ...edges.rows,
        ...(fixed ? [] : [row('windSway', layer.windSway ?? 0, set('windSway'), {
          label: TEXT.effects.fields.windSway,
        })]),
        row('haze', layer.haze ?? false, set('haze'), {
          type: 'flag',
        }),
        row('crossing', layer.crossing ?? '', set('crossing'), {
          type: 'choice',
          options: [
            {
              value: '',
              label: TEXT.none,
            },
            ...choices(doc.actors.map((actor) => actor.id)),
          ],
        }),
        ...bindRows(session, key, 'opacity', TEXT.fields.opacity),
        ...keys.rows,
        ...motion.rows,
        ...flames.rows,
        ...crystal.rows,
      ],
      note: [edges.note, keys.note, motion.note].filter(Boolean).join(' '),
      actions: [
        ...edges.actions,
        ...keys.actions,
        ...motion.actions,
        ...flames.actions,
        ...crystal.actions,
        removing(session, key),
      ],
    };
  },
  /**
   * @param {import('./scene-session.js').SceneSession} session
   * @param {string} key
   */
  actor: (session, key) => {
    let { doc, composition } = session.state;
    let actor = itemOf(doc, key);
    let at = placed(doc, composition, actor);
    let keys = keyed(session, actor.id, {
      dx: 'keyDx',
      dy: 'keyDy',
    });
    let set = (field) => (value) => session.setField(key, field, value);
    return {
      title: `${actor.id} (${actor.avatar})`,
      rows: [
        ...['x', 'bottom', 'height', 'depth'].map((field) => row(field, at[field], set(field))),
        row('mood', actor.mood ?? 'idle', set('mood'), {
          type: 'choice',
          options: choices(avatarOf(session, actor)?.states ?? [actor.mood ?? 'idle']),
        }),
        row('gaze', actor.gaze ?? 'pointer', set('gaze'), {
          type: 'choice',
          options: choices([...SCENE_GAZES], TEXT.gazes),
        }),
        ...keys.rows,
      ],
      note: keys.note,
      actions: [
        ...keys.actions,
        {
          id: 'add-cue',
          label: TEXT.addCue,
          run: () => session.addCue(actor.id),
        },
        removing(session, key),
      ],
    };
  },
  /**
   * @param {import('./scene-session.js').SceneSession} session
   * @param {string} key
   */
  fog: (session, key) => {
    let fog = itemOf(session.state.doc, key);
    let set = (field) => (value) => session.setField(key, field, value);
    let band = (index) => (value) => session.setField(key, 'band', fog.band.map((part, at) => (at === index ? value : part)));
    return {
      title: fog.id,
      rows: [
        row('depth', fog.depth, set('depth')),
        row('band', fog.band[0], band(0)),
        row('bandWidth', fog.band[1], band(1)),
        row('density', fog.band[2], band(2)),
        row('drift', fog.drift ?? 0, set('drift')),
        row('windSway', fog.windSway ?? 0, set('windSway'), {
          label: TEXT.effects.fields.windSway,
        }),
        ...bindRows(session, key, 'intensity', TEXT.effects.fields.intensity),
      ],
      actions: [removing(session, key)],
    };
  },
  /**
   * @param {import('./scene-session.js').SceneSession} session
   * @param {string} key
   */
  dust: (session, key) => {
    let dust = itemOf(session.state.doc, key);
    let set = (field) => (value) => session.setField(key, field, value);
    return {
      title: dust.id,
      rows: [
        row('depth', dust.depth, set('depth')),
        row('count', dust.count, set('count')),
      ],
      actions: [removing(session, key)],
    };
  },
  /**
   * @param {import('./scene-session.js').SceneSession} session
   * @param {string} key
   */
  cue: (session, key) => {
    let { doc } = session.state;
    let cue = itemOf(doc, key);
    let avatar = avatarOf(session, doc.actors.find((actor) => actor.id === cue.actor));
    let values = {
      mood: avatar?.states ?? [],
      gesture: avatar?.gestures ?? [],
    };
    let set = (field) => (value) => session.setField(key, field, value);
    let startOf = {
      mood: () => ({
        value: values.mood[0] ?? 'idle',
      }),
      gesture: () => ({
        value: values.gesture[0] ?? 'wave',
      }),
      look: () => ({
        value: [
          0,
          0,
        ],
      }),
      line: () => ({
        turn: cue.id,
      }),
    };
    let setKind = (kind) => session.edit((next) => {
      let item = itemOf(next, key);
      delete item.value;
      delete item.turn;
      Object.assign(item, {
        kind,
      }, startOf[kind]());
    });
    let look = (index) => (value) => session.setField(key, 'value', [0, 1].map((at) => (at === index ? value : cue.value?.[at] ?? 0)));
    let valueRows = {
      mood: () => [row('value', cue.value, set('value'), {
        type: 'choice',
        options: choices(values.mood),
      })],
      gesture: () => [row('value', cue.value, set('value'), {
        type: 'choice',
        options: choices(values.gesture),
      })],
      look: () => [
        row('lookX', cue.value?.[0] ?? 0, look(0)),
        row('lookY', cue.value?.[1] ?? 0, look(1)),
      ],
      line: () => [row('turn', cue.turn ?? '', set('turn'), {
        type: 'text',
      })],
    };
    return {
      title: `${cue.actor}: ${TEXT.cueKinds[cue.kind]}`,
      rows: [
        row('atMs', cue.atMs, (value) => session.moveTimed(key, value - cue.atMs)),
        row('kind', cue.kind, setKind, {
          type: 'choice',
          options: choices([...SCENE_CUE_KINDS], TEXT.cueKinds),
        }),
        ...valueRows[cue.kind](),
      ],
      actions: [removing(session, key)],
    };
  },
  /** @param {import('./scene-session.js').SceneSession} session */
  parameter: (session, key) => declaredParameterFields(session, key),
  ...SOUND_KINDS,
  ...EFFECT_KINDS_FIELDS,
};

/**
 * The avatar an actor shows, as scene.avatars lists the scene folder's avatars.
 *
 * @param {import('./scene-session.js').SceneSession} session
 * @param {any} actor
 */
function avatarOf(session, actor) {
  return session.state.avatars.find((entry) => entry.source === 'scene' && entry.src === actor?.src) ?? null;
}

/**
 * What the inspector shows for the selected item: a title, fields, actions and a note; null when nothing is selected
 * or the item is gone.
 *
 * @param {import('./scene-session.js').SceneSession} session
 * @returns {{
 *   title: string,
 *   rows: import('./scene-field-rows.js').SceneFieldRow[],
 *   actions?: import('./scene-field-rows.js').SceneFieldAction[],
 *   note?: string,
 * } | null}
 */
export function sceneFieldsOf(session) {
  let { doc, selected } = session.state;
  if (!doc) return null;
  let { kind } = parseKey(selected);
  if (!KINDS[kind] || (kind !== 'scene' && kind !== 'camera' && !itemOf(doc, selected))) return null;
  return KINDS[kind](session, selected);
}
