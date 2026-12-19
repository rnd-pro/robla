// The Scene workspace's edits of a scene's sound part and what its timeline and tree show of it. Pure, as
// scene-edits.js: sources are named `sound:<id>` (`sound:<id>:<index>` for one time of an `at` source on the
// timeline) and tracks `track:<id>`.
import { placed } from '../../scene/format.js';
import { project } from '../../scene/geometry.js';
import { SOUND_DEFAULTS } from '../../scene/sound-format.js';
import { sourcePoint, windowOf } from '../../scene/sound-timeline.js';
import { stateAt } from '../../scene/timeline.js';

/** How long a time of an `at` source is drawn on the timeline, in ms. */
const MARK_MS = 100;

/**
 * Moves a placed source by a distance in stage units: its own `at` in the desktop composition, the composition's
 * `place` override in another. A source that follows a layer or an actor moves with it, not by itself.
 *
 * @param {any} doc
 * @param {string} key
 * @param {number} dx
 * @param {number} dy
 * @param {'desktop' | 'portrait'} composition
 */
export function moveSound(doc, key, dx, dy, composition) {
  let id = key.split(':')[1];
  let source = doc.sound?.sources.find((item) => item.id === id);
  if (!source?.at) return;
  let at = placed(doc, composition, {
    id,
    x: source.at.x,
    y: source.at.y,
  });
  let next = {
    x: Math.round(at.x + dx),
    y: Math.round(at.y + dy),
  };
  if (composition === 'desktop') Object.assign(source.at, next);
  else ((doc.compositions[composition].place ??= {})[id] = next);
}

/**
 * Moves a source's window, or one time of an `at` source, by a time, kept on the timeline.
 *
 * @param {any} doc
 * @param {string} key
 * @param {number} deltaMs
 */
export function moveSoundTimed(doc, key, deltaMs) {
  let [, id, index] = key.split(':');
  let source = doc.sound?.sources.find((item) => item.id === id);
  if (!source) return;
  let clamp = (ms) => Math.min(doc.durationMs, Math.max(0, Math.round(ms)));
  if (index !== undefined && source.times) {
    source.times[Number(index)] = clamp(source.times[Number(index)] + deltaMs);
    source.times.sort((a, b) => a - b);
    return;
  }
  let { fromMs, toMs } = windowOf(doc, source);
  let shift = Math.min(doc.durationMs - toMs, Math.max(-fromMs, Math.round(deltaMs)));
  source.fromMs = fromMs + shift;
  source.toMs = toMs + shift;
}

/**
 * Removes a source with its place overrides, or a track with its sources; clips no source plays any more go too.
 *
 * @param {any} doc
 * @param {'sound' | 'track'} kind
 * @param {string} id
 */
export function removeSound(doc, kind, id) {
  let sound = doc.sound;
  if (!sound) return;
  let gone = sound.sources.filter((source) => (kind === 'sound' ? source.id === id : source.track === id)).map((source) => source.id);
  sound.sources = sound.sources.filter((source) => !gone.includes(source.id));
  if (kind === 'track') sound.tracks = sound.tracks.filter((track) => track.id !== id);
  Object.values(doc.compositions).forEach((entry) => gone.forEach((source) => delete entry.place?.[source]));
  let played = new Set(sound.sources.flatMap((source) => source.clips));
  sound.clips = sound.clips.filter((clip) => played.has(clip.id));
}

/**
 * The timeline's sound rows: one per source, in the order of its track, named by source and track, with its window
 * (a gesture source's too, which sounds only when its actor moves) or each time of an `at` source. Sources of one
 * track share a row only in the tree: their windows would hide each other on one timeline row.
 *
 * @param {any} doc
 * @param {(ms: number) => number} frameOf
 */
export function soundTimeline(doc, frameOf) {
  let sound = doc.sound;
  if (!sound) return [];
  return sound.tracks.flatMap((track) => sound.sources.filter((source) => source.track === track.id).map((source) => {
    let { fromMs, toMs } = windowOf(doc, source);
    let clips = source.trigger === 'at' ? source.times.map((atMs, index) => ({
      id: `sound:${source.id}:${index}`,
      start: frameOf(atMs),
      end: frameOf(atMs + MARK_MS),
      label: source.id,
    })) : [{
      id: `sound:${source.id}`,
      start: frameOf(fromMs),
      end: frameOf(toMs),
      label: `${source.id} (${source.trigger}${source.loop ? ', loop' : ''})`,
    }];
    return {
      id: `track:${track.id}:${source.id}`,
      type: 'audio',
      label: `${source.id} (${track.label ?? track.id})`,
      clips,
    };
  }));
}

/**
 * The scene tree's sound group: each track (hidden ones are muted in the preview) with its sources.
 *
 * @param {any} doc
 * @param {(key: string) => any} visibility the tree's visibility action for an item key
 * @param {any} text EDITOR_TEXT.scene
 */
export function soundTreeGroup(doc, visibility, text) {
  let sound = doc.sound;
  let tracks = (sound?.tracks ?? []).map((track) => {
    let sources = sound.sources.filter((source) => source.track === track.id);
    return {
      id: `track:${track.id}`,
      label: track.label ?? track.id,
      icon: 'graphic_eq',
      badges: [`${sources.length}`],
      actions: [visibility(`track:${track.id}`)],
      children: sources.map((source) => ({
        id: `sound:${source.id}`,
        label: source.id,
        icon: source.at || source.bind !== undefined ? 'spatial_audio' : 'volume_up',
        badges: [text.sound.triggers[source.trigger]],
      })),
    };
  });
  return {
    id: 'group:sound',
    label: text.groups.sound,
    icon: 'music_note',
    badges: [`${tracks.length}`],
    children: tracks,
  };
}

/**
 * Where each placed source shows on the stage at a time, in stage units, with whether it can be dragged (an `at`
 * source; a bound one follows its item).
 *
 * @param {any} doc
 * @param {'desktop' | 'portrait'} composition
 * @param {number} timeMs
 */
export function soundMarkers(doc, composition, timeMs) {
  let { camera } = stateAt(doc, composition, timeMs);
  let stage = doc.compositions[composition].stage;
  return (doc.sound?.sources ?? []).flatMap((source) => {
    let point = sourcePoint(doc, composition, source);
    if (!point) return [];
    let shown = project({
      ...point,
      width: 0,
      height: 0,
    }, camera, stage);
    return [{
      key: `sound:${source.id}`,
      x: shown.x,
      y: shown.y,
      movable: Boolean(source.at),
    }];
  });
}

/**
 * The document the stage plays sound from: tracks hidden in the tree are muted.
 *
 * @param {any} preview a copy of the document
 * @param {Set<string>} hidden
 */
export function previewSound(preview, hidden) {
  preview.sound?.tracks.forEach((track) => {
    if (hidden.has(`track:${track.id}`)) track.muted = true;
  });
  return preview;
}

/** The scene's sound level and its level under speech, with their defaults. */
export function soundLevels(doc) {
  return {
    gain: doc.sound?.gain ?? SOUND_DEFAULTS.gain,
    duck: doc.sound?.duck?.gain ?? SOUND_DEFAULTS.duck.gain,
  };
}
