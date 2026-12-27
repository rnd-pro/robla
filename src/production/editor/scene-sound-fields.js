// The scene inspector's fields for the sound part: a source's track, trigger, loop, gain, clips, place or the item it
// follows, range, window, trigger timing, variation and fades; a track's label, gain, ducking and mute; and the
// scene's sound level and its level under speech.
import { placed } from '../../scene/format.js';
import { SOUND_DEFAULTS, SOUND_TRIGGERS } from '../../scene/sound-format.js';
import { sourcePoint, windowOf } from '../../scene/sound-timeline.js';
import { EDITOR_TEXT } from './editor-text.js';
import { itemOf } from './scene-edits.js';
import { bindRows } from './scene-bind-fields.js';
import { choices, removing, row } from './scene-field-rows.js';
import { soundLevels } from './scene-sound-edits.js';

const TEXT = EDITOR_TEXT.scene;
/** What a source switched to another trigger starts with. */
const RANDOM_EVERY = [
  5000,
  10000,
];

/** The `bind` choice of a source with a point of its own (`at`), not an item id. */
const OWN_PLACE = '.';

/** A list of numbers or ids typed as text, comma separated. */
const listOf = (text, number) => String(text).split(',').map((part) => part.trim()).filter(Boolean).map((part) => (number ? Number(part) : part));

/**
 * Sets a source's loop. Unticking it also removes its gain binding, which only a looping source may keep.
 *
 * @param {any} item
 * @param {boolean} value
 */
function setLoop(item, value) {
  item.loop = value;
  if (!value) delete item.gainParameter;
}

/**
 * The fields of the source selected.
 *
 * @param {import('./scene-session.js').SceneSession} session
 * @param {string} key
 */
function sourceFields(session, key) {
  let { doc, composition, playheadMs } = session.state;
  let source = itemOf(doc, key);
  let set = (field) => (value) => session.setField(key, field, value);
  let change = (edit) => session.edit((next) => edit(itemOf(next, key), next));
  let pair = (field, index, fallback) => (value) => change((item) => {
    let next = [...(item[field] ?? fallback)];
    next[index] = value;
    item[field] = next;
  });
  let vary = (field, index) => (value) => change((item) => {
    let next = [...(item.vary?.[field] ?? [1, 1])];
    next[index] = value;
    item.vary = {
      ...item.vary,
      [field]: next,
    };
  });
  let trigger = (value) => change((item, next) => {
    delete item.loop;
    delete item.gainParameter;
    delete item.every;
    delete item.times;
    item.trigger = value;
    if (value === 'random') item.every = [...RANDOM_EVERY];
    if (value === 'at') item.times = [Math.round(playheadMs)];
    if (value === 'gesture' && !next.actors.some((actor) => actor.id === item.bind)) {
      delete item.at;
      item.bind = next.actors[0]?.id;
    }
  });
  // A point of its own starts where the source is heard now; heard all around, it has no place and no range.
  let follow = (value) => change((item, next) => {
    let { stage, camera } = next.compositions.desktop;
    let point = sourcePoint(next, 'desktop', item) ?? {
      x: stage.width / 2,
      y: stage.height / 2,
      depth: camera.focusDepth,
    };
    delete item.at;
    delete item.bind;
    if (!value) delete item.range;
    if (value && value !== OWN_PLACE) item.bind = value;
    if (value !== OWN_PLACE) return;
    item.at = {
      x: Math.round(point.x),
      y: Math.round(point.y),
      depth: point.depth,
    };
  });
  let place = (field) => (value) => change((item, next) => {
    if (composition === 'desktop') item.at[field] = value;
    else {
      let at = placed(next, composition, {
        id: item.id,
        x: item.at.x,
        y: item.at.y,
      });
      (next.compositions[composition].place ??= {})[item.id] = {
        x: at.x,
        y: at.y,
        [field]: value,
      };
    }
  });
  let shown = source.at ? placed(doc, composition, {
    id: source.id,
    ...source.at,
  }) : null;
  let { fromMs, toMs } = windowOf(doc, source);
  let byTrigger = {
    start: () => [
      row('loop', source.loop ?? false, (value) => change((item) => setLoop(item, value)), {
        type: 'flag',
      }),
      ...(source.loop ? [
        row('fadeInMs', source.fadeInMs ?? SOUND_DEFAULTS.fadeInMs, set('fadeInMs')),
        row('fadeOutMs', source.fadeOutMs ?? SOUND_DEFAULTS.fadeOutMs, set('fadeOutMs')),
        ...bindRows(session, key, 'gainParameter', TEXT.fields.gain, (next) => itemOf(next, key)),
      ] : []),
    ],
    random: () => [
      row('everyMin', source.every[0], pair('every', 0, RANDOM_EVERY)),
      row('everyMax', source.every[1], pair('every', 1, RANDOM_EVERY)),
    ],
    at: () => [row('times', source.times.join(', '), (value) => change((item) => {
      item.times = listOf(value, true);
    }), {
      type: 'text',
    })],
    gesture: () => [],
  };
  return {
    title: `${TEXT.sound.source}: ${source.id}`,
    rows: [
      row('track', source.track, set('track'), {
        type: 'choice',
        options: doc.sound.tracks.map((track) => ({
          value: track.id,
          label: track.label ?? track.id,
        })),
      }),
      row('trigger', source.trigger, trigger, {
        type: 'choice',
        options: choices([...SOUND_TRIGGERS], TEXT.sound.triggers),
      }),
      ...byTrigger[source.trigger](),
      row('gain', source.gain ?? 1, set('gain')),
      row('clips', source.clips.join(', '), (value) => change((item) => {
        item.clips = listOf(value, false);
      }), {
        type: 'text',
      }),
      row('bind', source.bind ?? (source.at ? OWN_PLACE : ''), follow, {
        type: 'choice',
        options: [
          {
            value: '',
            label: TEXT.sound.allAround,
          },
          {
            value: OWN_PLACE,
            label: TEXT.sound.ownPlace,
          },
          ...choices([...doc.actors, ...doc.layers].map((item) => item.id)),
        ],
      }),
      ...(shown ? [
        row('x', shown.x, place('x')),
        row('y', shown.y, place('y')),
        row('depth', source.at.depth, (value) => change((item) => {
          item.at.depth = value;
        })),
      ] : []),
      row('range', source.range ?? '', set('range')),
      row('fromMs', fromMs, set('fromMs')),
      row('toMs', toMs, set('toMs')),
      row('gainMin', source.vary?.gain?.[0] ?? 1, vary('gain', 0)),
      row('gainMax', source.vary?.gain?.[1] ?? 1, vary('gain', 1)),
      row('pitchMin', source.vary?.pitch?.[0] ?? 1, vary('pitch', 0)),
      row('pitchMax', source.vary?.pitch?.[1] ?? 1, vary('pitch', 1)),
    ],
    note: source.at ? TEXT.sound.dragHint : '',
    actions: [removing(session, key)],
  };
}

/** The fields and actions of the sound part's items, by kind of item key (see scene-fields.js). */
export const SOUND_KINDS = {
  sound: sourceFields,
  /**
   * @param {import('./scene-session.js').SceneSession} session
   * @param {string} key
   */
  track: (session, key) => {
    let track = itemOf(session.state.doc, key);
    let set = (field) => (value) => session.setField(key, field, value);
    return {
      title: `${TEXT.sound.track}: ${track.label ?? track.id}`,
      rows: [
        row('label', track.label ?? '', set('label'), {
          type: 'text',
        }),
        row('gain', track.gain ?? 1, set('gain')),
        row('duck', track.duck ?? false, set('duck'), {
          type: 'flag',
        }),
        row('duckGain', track.duckGain ?? soundLevels(session.state.doc).duck, set('duckGain')),
        row('muted', track.muted ?? false, set('muted'), {
          type: 'flag',
        }),
      ],
      actions: [removing(session, key)],
    };
  },
};

/**
 * The scene's sound level and its level under speech, for a scene with a sound part.
 *
 * @param {import('./scene-session.js').SceneSession} session
 */
export function soundSceneRows(session) {
  let { doc } = session.state;
  if (!doc.sound) return [];
  let levels = soundLevels(doc);
  return [
    row('soundGain', levels.gain, (value) => session.edit((next) => {
      next.sound.gain = value;
    })),
    row('duckGain', levels.duck, (value) => session.edit((next) => {
      next.sound.duck = {
        ...next.sound.duck,
        gain: value,
      };
    })),
  ];
}
