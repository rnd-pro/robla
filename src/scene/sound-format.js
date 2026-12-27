// The `sound` part of a scene document (`robla-scene-v1`): clips (packaged sound files with their provenance), tracks
// (mix groups, ducked under speech or not) and sources (what plays a clip, when, how loud and where on the stage).
// Shapes and rules only, read by validate.js; pure and without imports, like it.

/**
 * When a source plays: `start` at its window's start (with `loop`, through the whole window), `random` at seeded
 * intervals within its window, `at` at the listed times, `gesture` on the strokes of its actor's greeting hand (the
 * wing of a bird) as the avatar actually moves it, so a gesture that is left out makes no sound.
 */
export const SOUND_TRIGGERS = Object.freeze([
  'start',
  'random',
  'at',
  'gesture',
]);
/** Where a clip comes from: made by code here, recorded, derived from another file, made by a generator, or a stand-in. */
export const SOUND_ORIGINS = Object.freeze([
  'synthesized',
  'recorded',
  'derived',
  'generated',
  'placeholder',
]);
/** The defaults of `sound`: the scene's level, and how far ducked tracks go down under speech and how fast. */
export const SOUND_DEFAULTS = Object.freeze({
  gain: 1,
  duck: Object.freeze({
    gain: 0.4,
    attackMs: 250,
    releaseMs: 900,
  }),
  fadeInMs: 1200,
  fadeOutMs: 600,
});

const finite = (value) => typeof value === 'number' && Number.isFinite(value);
const ordered = (value, check) => Array.isArray(value) && value.length === 2 && value.every(check) && value[0] <= value[1];

/** Field checks the sound shapes use besides validate.js's own (each returns an error text or ''). */
export const SOUND_FIELDS = {
  trigger: (value) => (SOUND_TRIGGERS.includes(value) ? '' : `must be one of ${SOUND_TRIGGERS.join(', ')}`),
  soundOrigin: (value) => (SOUND_ORIGINS.includes(value) ? '' : `must be one of ${SOUND_ORIGINS.join(', ')}`),
  ids: (value) => (Array.isArray(value) && value.length && value.every((id) => typeof id === 'string' && /^[a-z0-9-]+$/u.test(id))
    ? ''
    : 'must be a list of at least one id'),
  times: (value) => (Array.isArray(value) && value.length && value.every(finite) ? '' : 'must be a list of at least one time in ms'),
  spanMs: (value) => (ordered(value, (part) => finite(part) && part > 0) ? '' : 'must be [min, max] in ms above 0, min first'),
  shareSpan: (value) => (ordered(value, (part) => finite(part) && part >= 0 && part <= 1) ? '' : 'must be [min, max] in 0..1, min first'),
  rateSpan: (value) => (ordered(value, (part) => finite(part) && part >= 0.25 && part <= 4) ? '' : 'must be [min, max] in 0.25..4, min first'),
};

/** Object shapes of the sound part, in validate.js's `[check, required]` form. */
export const SOUND_SHAPES = {
  sound: {
    gain: ['share', false],
    duck: [{
      gain: ['share', true],
      attackMs: ['atLeastZero', false],
      releaseMs: ['atLeastZero', false],
    }, false],
    clips: [['soundClip'], true],
    tracks: [['soundTrack'], true],
    sources: [['soundSource'], true],
  },
  soundClip: {
    id: ['id', true],
    src: ['path', true],
    durationMs: ['positive', true],
    sha256: ['sha256', false],
    origin: ['soundOrigin', true],
    library: ['text', false],
    note: ['text', false],
  },
  soundTrack: {
    id: ['id', true],
    label: ['text', false],
    gain: ['share', false],
    duck: ['flag', false],
    duckGain: ['share', false],
    muted: ['flag', false],
  },
  soundSource: {
    id: ['id', true],
    track: ['id', true],
    clips: ['ids', true],
    trigger: ['trigger', true],
    loop: ['flag', false],
    gain: ['share', false],
    gainParameter: ['id', false],
    at: [{
      x: ['number', true],
      y: ['number', true],
      depth: ['positive', true],
    }, false],
    bind: ['id', false],
    range: ['positive', false],
    fromMs: ['atLeastZero', false],
    toMs: ['positive', false],
    times: ['times', false],
    every: ['spanMs', false],
    vary: [{
      gain: ['shareSpan', false],
      pitch: ['rateSpan', false],
    }, false],
    fadeInMs: ['atLeastZero', false],
    fadeOutMs: ['atLeastZero', false],
  },
};

/**
 * The rules between the sound part and the rest of a scene whose shape is valid: references, positions, trigger
 * fields and timing.
 *
 * @param {any} doc
 * @param {number} nearest the nearest camera z of every composition
 * @param {number} minDepthGap
 * @returns {string[]}
 */
export function soundErrors(doc, nearest, minDepthGap) {
  let sound = doc.sound;
  if (!sound) return [];
  let errors = [];
  let unique = (list, label) => {
    let seen = new Set();
    list.forEach((item, index) => {
      if (seen.has(item.id)) errors.push(`sound.${label}[${index}].id: "${item.id}" is already used`);
      seen.add(item.id);
    });
  };
  unique(sound.clips, 'clips');
  unique(sound.tracks, 'tracks');
  let clips = new Set(sound.clips.map((clip) => clip.id));
  let tracks = new Set(sound.tracks.map((track) => track.id));
  let actors = new Set(doc.actors.map((actor) => actor.id));
  let layers = new Set(doc.layers.map((layer) => layer.id));
  let within = (atMs, path) => {
    if (atMs > doc.durationMs) errors.push(`${path}: must be within 0..${doc.durationMs}`);
  };
  sound.sources.forEach((source, index) => {
    let path = `sound.sources[${index}]`;
    if (!tracks.has(source.track)) errors.push(`${path}.track: no track "${source.track}"`);
    source.clips.forEach((id, at) => {
      if (!clips.has(id)) errors.push(`${path}.clips[${at}]: no clip "${id}"`);
    });
    if (source.at && source.bind !== undefined) errors.push(`${path}: give at or bind, not both`);
    if (source.bind !== undefined && !actors.has(source.bind) && !layers.has(source.bind)) errors.push(`${path}.bind: no actor or layer "${source.bind}"`);
    if (source.range !== undefined && !source.at && source.bind === undefined) errors.push(`${path}.range: a source with a range needs at or bind`);
    if (source.at && source.at.depth < nearest + minDepthGap) errors.push(`${path}.at.depth: must be at least ${minDepthGap} beyond the nearest camera z (${nearest})`);
    if (source.loop && source.trigger !== 'start') errors.push(`${path}.loop: only a start source loops`);
    if (source.gainParameter !== undefined && !(doc.parameters ?? []).some((parameter) => parameter.id === source.gainParameter)) {
      errors.push(`${path}.gainParameter: no parameter "${source.gainParameter}"`);
    }
    if (source.gainParameter !== undefined && !source.loop) errors.push(`${path}.gainParameter: only for a looping source`);
    if (source.trigger === 'gesture' && !actors.has(source.bind)) errors.push(`${path}.bind: a gesture source binds an actor`);
    if (source.trigger === 'random' && !source.every) errors.push(`${path}.every: a random source needs [min, max] ms between plays`);
    if (source.trigger === 'at' && !source.times) errors.push(`${path}.times: an at source needs its times`);
    if (source.trigger !== 'at' && source.times) errors.push(`${path}.times: only an at source has times`);
    if (source.trigger !== 'random' && source.every) errors.push(`${path}.every: only a random source has every`);
    source.times?.forEach((atMs, at) => {
      if (atMs < 0) errors.push(`${path}.times[${at}]: must be at least 0`);
      within(atMs, `${path}.times[${at}]`);
    });
    if (source.fromMs !== undefined) within(source.fromMs, `${path}.fromMs`);
    if (source.toMs !== undefined) within(source.toMs, `${path}.toMs`);
    if ((source.fromMs ?? 0) >= (source.toMs ?? doc.durationMs)) errors.push(`${path}.toMs: must be after fromMs`);
  });
  return errors;
}
