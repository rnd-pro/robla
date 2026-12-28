// The pure part of a scene's runtime lines: the rules a script must meet (with the path of each problem), and its timed
// plan on the scene clock, and the sources of the live voice element and the media clock. No browser API is used here.
import { timeNarrationText } from '../player/schedule.js';
import { applyPronunciations } from '../voice/speech-text.js';

/** The longest text a line may carry, in characters. */
const MAX_LINE_CHARS = 600;
/** The most lines one script may carry. */
const MAX_LINES = 200;
const ID_RE = /^[a-z0-9-]+$/u;
const CUE_KINDS = ['mood', 'gesture', 'look'];
const finite = (value) => typeof value === 'number' && Number.isFinite(value);

/**
 * The problems of one cue, with its path.
 *
 * @param {any} cue
 * @param {string} path
 * @returns {string[]}
 */
function cueErrors(cue, path) {
  let errors = [];
  if (!CUE_KINDS.includes(cue?.kind)) errors.push(`${path}.kind: must be mood, gesture or look`);
  let wordAt = Number.isInteger(cue?.at?.word) && cue.at.word >= 0;
  if (cue?.at !== 'start' && !wordAt) errors.push(`${path}.at: must be "start" or { word: n }`);
  if (cue?.kind === 'look') {
    let look = Array.isArray(cue.value) && cue.value.length === 2 && cue.value.every((item) => finite(item) && Math.abs(item) <= 1);
    if (!look) errors.push(`${path}.value: a look is [x, y] in -1..1`);
  } else if (typeof cue?.value !== 'string' || !cue.value) {
    errors.push(`${path}.value: must name a ${cue?.kind ?? 'cue'}`);
  }
  return errors;
}

/**
 * The problems of one line's own fields (not its order or its cues), with its path.
 *
 * @param {any} line
 * @param {string} path
 * @param {{ actors: Set<string>, durationMs: number }} scene
 * @returns {string[]}
 */
function fieldErrors(line, path, scene) {
  let errors = [];
  if (typeof line.id !== 'string' || !ID_RE.test(line.id)) errors.push(`${path}.id: must match [a-z0-9-]+`);
  if (!scene.actors.has(line.actor)) errors.push(`${path}.actor: no actor "${line.actor}" in the scene`);
  if (typeof line.text !== 'string' || !line.text.trim()) errors.push(`${path}.text: must be non-empty text`);
  else if (line.text.length > MAX_LINE_CHARS) errors.push(`${path}.text: at most ${MAX_LINE_CHARS} characters`);
  if (line.atMs !== undefined && (!finite(line.atMs) || line.atMs < 0 || line.atMs > scene.durationMs)) {
    errors.push(`${path}.atMs: must be 0..${scene.durationMs}`);
  }
  if (line.pitch !== undefined && (!finite(line.pitch) || line.pitch < 0.5 || line.pitch > 2)) {
    errors.push(`${path}.pitch: must be 0.5..2`);
  }
  let dictionary = line.dictionary;
  if (dictionary !== undefined && (!dictionary || typeof dictionary !== 'object' || Array.isArray(dictionary)
    || Object.entries(dictionary).some(([key, value]) => !key.trim() || typeof value !== 'string' || !value.trim()))) {
    errors.push(`${path}.dictionary: expected non-empty pronunciations by word`);
  }
  for (let key of ['lang', 'voice']) {
    if (line[key] !== undefined && (typeof line[key] !== 'string' || !line[key])) errors.push(`${path}.${key}: must be a non-empty string`);
  }
  return errors;
}

/**
 * Checks a script against the scene's actors and duration. Returns one message per problem, each with its path.
 *
 * @param {any} script `{ lines: [...] }`, see the scene documentation
 * @param {{ actors: { id: string }[], durationMs: number }} scene
 * @returns {string[]}
 */
export function lineErrors(script, scene) {
  if (!script || typeof script !== 'object' || !Array.isArray(script.lines)) return ['lines: must be a list'];
  let errors = [];
  if (!script.lines.length || script.lines.length > MAX_LINES) errors.push(`lines: 1..${MAX_LINES} lines`);
  let context = {
    actors: new Set(scene.actors.map((actor) => actor.id)),
    durationMs: scene.durationMs,
  };
  let ids = new Set();
  let previous = -Infinity;
  script.lines.forEach((line, index) => {
    let path = `lines[${index}]`;
    if (!line || typeof line !== 'object') {
      errors.push(`${path}: must be an object`);
      return;
    }
    if (ids.has(line.id)) errors.push(`${path}.id: duplicate "${line.id}"`);
    ids.add(line.id);
    errors.push(...fieldErrors(line, path, context));
    if (line.atMs !== undefined && finite(line.atMs)) {
      if (line.atMs < previous) errors.push(`${path}.atMs: must not decrease`);
      previous = line.atMs;
    }
    (line.cues ?? []).forEach((cue, cueIndex) => errors.push(...cueErrors(cue, `${path}.cues[${cueIndex}]`)));
  });
  return errors;
}

/**
 * Time what the browser pronounces. Caption events and actor cues refer to
 * authored words, including when a single reading expands to several words.
 * @param {string} text
 * @param {Record<string, string>} [dictionary]
 */
function speechTiming(text, dictionary) {
  if (!dictionary || !Object.keys(dictionary).length) return timeNarrationText(text);
  let prepared = applyPronunciations(text, dictionary);
  let timed = timeNarrationText(prepared.text);
  let source = [...text.matchAll(/\S+/gu)];
  let origins = Array.from(prepared.text.matchAll(/\S+/gu), match => prepared.map[match.index]);
  let cursor = 0;
  let words = source.map((token, index) => {
    let startMs = timed.words[cursor]?.startMs ?? timed.durationMs;
    let endMs = startMs;
    let limit = source[index + 1]?.index ?? text.length;
    while (cursor < timed.words.length && origins[cursor] < limit) {
      endMs = timed.words[cursor++].endMs;
    }
    return { text: token[0], startMs, endMs };
  });
  return { words, spoken: timed.words, durationMs: timed.durationMs };
}

/**
 * The timed plan of a valid script: each line's scene start, its words on the scene clock, and its length. A line
 * without `atMs` starts where the previous one's speech and pause end; the first one starts at `origin`, the scene
 * time when the list is given. An explicit `atMs` is a time of the current pass of a looping scene (the one `origin` is
 * in); a non-looping scene has one pass.
 *
 * @param {any} script
 * @param {number} [origin]
 * @param {{ loop?: boolean, durationMs?: number }} [scene]
 * @returns {{ id: string, actor: string, atMs: number, text: string, durationMs: number,
 *   lang?: string, voice?: string, pitch?: number,
 *   cues: any[], spoken?: { text: string, startMs: number, endMs: number }[],
 *   words: { text: string, startMs: number, endMs: number }[] }[]}
 */
export function planLines(script, origin = 0, scene = {}) {
  let end = origin;
  let pass = scene.loop ? Math.floor(origin / scene.durationMs) * scene.durationMs : 0;
  return script.lines.map((line) => {
    let timed = speechTiming(line.text, line.dictionary);
    let atMs = line.atMs === undefined ? end : pass + line.atMs;
    end = atMs + timed.durationMs;
    return {
      id: line.id,
      actor: line.actor,
      atMs,
      text: line.text,
      durationMs: timed.durationMs,
      lang: line.lang,
      voice: line.voice,
      ...(line.pitch === undefined ? {} : { pitch: line.pitch }),
      cues: line.cues ?? [],
      ...('spoken' in timed ? { spoken: timed.spoken } : {}),
      words: timed.words.map((word) => ({
        text: word.text,
        startMs: atMs + word.startMs,
        endMs: atMs + word.endMs,
      })),
    };
  });
}

/**
 * The lines of a plan as the live voice element and the clock use them: a source per line, its words from the line's
 * start, and the turns of the clock on the scene timeline.
 *
 * @param {ReturnType<typeof planLines>} plan
 */
export function lineSources(plan) {
  let sources = {};
  let entries = new Map();
  let turns = plan.map((line, index) => {
    let previous = plan[index - 1];
    let leadInMs = previous ? Math.max(0, line.atMs - (previous.atMs + previous.durationMs)) : 0;
    let source = `line:${line.id}`;
    sources[line.id] = source;
    entries.set(source, {
      words: line.spoken ?? line.words.map((word) => ({
        text: word.text,
        startMs: word.startMs - line.atMs,
        endMs: word.endMs - line.atMs,
      })),
      durationMs: line.durationMs,
      lang: line.lang,
      voice: line.voice,
      ...(line.pitch === undefined ? {} : { pitch: line.pitch }),
      recording: null,
    });
    return {
      id: line.id,
      startMs: line.atMs,
      leadInMs,
      durationMs: line.durationMs,
      words: line.words,
    };
  });
  let durationMs = Math.max(1, ...turns.map((turn) => turn.startMs + turn.durationMs));
  return {
    sources,
    entries,
    timeline: {
      turns,
      durationMs,
    },
  };
}
