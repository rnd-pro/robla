/**
 * Builds a playable timeline from a compiled robla project (`compileShowCatalog`).
 *
 * Stage 1 timing model: every narration turn is timed by the same word-timing
 * estimate that `check` and `compile` use (`estimateNarrationTimings`), and turns
 * play back-to-back. Speech anchors are resolved against that estimate, so the
 * player shows the same cue order the compiler validated. Recorded word times
 * (`timings`) replace the estimate.
 *
 * Cue rule (from the compiled `timing` block):
 *   start = anchorTime - leadMs, so the gesture is under way before its word,
 *   then pushed to the end of any `settled` dependency
 *   (`dependsOn: [{ barrier: 'settled', cellId }]`).
 * A cue that has to start before its turn's narration (the scene setup) delays
 * that narration by the turn's `leadInMs`.
 * Gestures that one hand cannot perform at once are then fitted one after another (`fitGestures`).
 */
import { estimateNarrationTimings, DEFAULT_WORDS_PER_MINUTE } from '../timing.js';
import { COMPILED_PROJECT_SCHEMA } from '../project-schema.js';
import { fitGestures } from './fit.js';

/**
 * @typedef {{ text: string, startMs: number, endMs: number, charStart: number }} TimelineWord
 * @typedef {{
 *   id: string, startMs: number, leadInMs: number, durationMs: number, text: string,
 *   words: TimelineWord[],
 * }} TimelineTurn
 * @typedef {{
 *   id: string, cellId: string, turnId: string | null, kind: string,
 *   startMs: number, endMs: number, gestureDurationMs: number,
 *   targetId: string | null, cue: object, refinements: object,
 * }} TimelineEvent
 * @typedef {{ turns: TimelineTurn[], events: TimelineEvent[], durationMs: number }} Timeline
 */

/**
 * @param {string} text
 * @param {number} wordsPerMinute
 * @returns {{ words: TimelineWord[], durationMs: number }}
 */
export function timeNarrationText(text, wordsPerMinute = DEFAULT_WORDS_PER_MINUTE) {
  const tokens = String(text).split(/\s+/u).filter(Boolean);
  const estimate = estimateNarrationTimings(tokens.map((token) => ({ text: token })), { wordsPerMinute });
  let charStart = 0;
  const words = estimate.words.map((word, index) => {
    const timed = { text: word.text, startMs: word.startMs, endMs: word.endMs, charStart };
    charStart += tokens[index].length + 1;
    return timed;
  });
  return { words, durationMs: estimate.durationMs };
}

/**
 * Reads word timing from an aligned sequence (`workspace-aligned-sequence-v3`).
 * The clip's duration is its media duration; words keep their clip-relative times.
 * @param {object} sequence aligned sequence JSON
 * @returns {{ durationMs: number, words: TimelineWord[] }}
 */
export function timingFromAlignedSequence(sequence) {
  const turns = Array.isArray(sequence?.turns) ? sequence.turns : [];
  const words = turns.flatMap((turn) => (turn.words ?? []).map((word) => ({
    text: String(word.text ?? ''),
    startMs: Math.max(0, Math.round(Number(word.startMs) || 0)),
    endMs: Math.max(0, Math.round(Number(word.endMs) || 0)),
  })));
  const durationMs = Math.max(0, Math.round(Number(sequence?.media?.durationMs) || 0), ...words.map((word) => word.endMs));
  return { durationMs, words: withCharStarts(words) };
}

/**
 * @param {{ text: string, startMs: number, endMs: number }[]} words
 * @returns {TimelineWord[]}
 */
function withCharStarts(words) {
  let charStart = 0;
  return words.map((word) => {
    const timed = { text: word.text, startMs: word.startMs, endMs: word.endMs, charStart };
    charStart += word.text.length + 1;
    return timed;
  });
}

/**
 * @param {object} project compiled project JSON
 * @param {{
 *   wordsPerMinute?: number,
 *   timings?: Record<string, { durationMs: number, words: TimelineWord[] }>,
 *   branchId?: string,
 *   handOf?: (turn: TimelineTurn) => string,
 * }} [options] `timings` is keyed by turn id and replaces the estimate for that turn. `handOf` names who draws a
 *   turn's gestures (its persona by default). A project with a `track` carries its own timings, and its narration is
 *   never delayed: a gesture starts with its turn at the earliest.
 * @returns {Timeline}
 */
export function buildTimeline(project, {
  wordsPerMinute = DEFAULT_WORDS_PER_MINUTE,
  timings = {},
  branchId = '',
  handOf = (turn) => turn.persona ?? '',
} = {}) {
  if (!project || (Object.hasOwn(project, 'schemaVersion') && project.schemaVersion !== COMPILED_PROJECT_SCHEMA)) {
    throw new TypeError(`Unsupported tour project schema "${project?.schemaVersion ?? ''}"`);
  }
  if (!Array.isArray(project.cells)) throw new TypeError('Tour project must contain a cells array');
  const entries = Object.values(project.script?.metadata ?? {})
    .flatMap((metadata) => Object.entries(metadata?.entries ?? {}));
  const branches = new Map(entries.filter(([, entry]) => entry?.branchId)
    .map(([parentId, entry]) => [String(entry.branchId), parentId]));
  if (branchId && !branches.has(String(branchId))) {
    throw new RangeError(`Unknown tour branch "${branchId}"`);
  }
  const branchIds = new Set(branches.keys());
  const cells = project.cells.filter((cell) => {
    const turnId = cell.kind === 'narration' ? cell.turn?.id : cell.turnId;
    if (branchId) return String(turnId) === String(branchId);
    return !branchIds.has(String(turnId));
  });
  const turns = [];
  const turnById = new Map();
  const events = [];
  const refinementsOf = readRefinements(project);
  let measuredTimings = project.track?.turns ?? timings;
  let leadIn = !project.track;
  const domainOfLayer = new Map((project?.layers ?? []).map((layer) => [layer.id, layer.collisionDomainId ?? null]));
  let cursor = 0;

  for (const cell of cells) {
    if (cell.kind !== 'narration') continue;
    const text = String(cell.turn?.text ?? '');
    const turnId = String(cell.turn?.id ?? cell.id);
    const measured = Object.hasOwn(measuredTimings, turnId) ? measuredTimings[turnId] : null;
    const timed = measured
      ? { durationMs: measured.durationMs, words: withCharStarts(measured.words) }
      : timeNarrationText(text, wordsPerMinute);
    const leadInMs = leadIn ? leadInFor(cells, { id: turnId, startMs: 0, ...timed }) : 0;
    const startMs = cursor + leadInMs;
    const turn = {
      id: turnId,
      persona: cell.turn?.persona ?? null,
      mood: cell.turn?.mood ?? null,
      gesture: cell.turn?.gesture ?? null,
      startMs,
      leadInMs,
      durationMs: timed.durationMs,
      text,
      words: timed.words.map((word) => ({ ...word, startMs: startMs + word.startMs, endMs: startMs + word.endMs })),
    };
    turns.push(turn);
    turnById.set(turn.id, turn);
    cursor = startMs + timed.durationMs;
  }

  const cueCells = cells.filter((cell) => cell.kind === 'cue');
  const cueById = new Map(cueCells.map((cell) => [String(cell.id), cell]));
  const eventById = new Map();
  const resolving = new Set();
  const resolveEvent = (cell) => {
    const id = String(cell.id);
    if (eventById.has(id)) return eventById.get(id);
    if (resolving.has(id)) throw new Error(`Cyclic cue dependency involving "${id}"`);
    resolving.add(id);
    const turn = cell.turnId ? turnById.get(cell.turnId) ?? null : null;
    const anchorMs = anchorTime(cell.timing?.at, turn, turns);
    const gestureDurationMs = Math.max(0, Number(cell.timing?.gestureDurationMs) || 0);
    let startMs = Math.max(leadIn || !turn ? 0 : turn.startMs, anchorMs - leadOf(cell));
    for (const dependency of cell.dependsOn ?? []) {
      if (dependency.barrier !== 'settled') continue;
      const beforeCell = cueById.get(String(dependency.cellId));
      if (!beforeCell) throw new Error(`Cue "${id}" depends on missing cue "${dependency.cellId}"`);
      const before = resolveEvent(beforeCell);
      startMs = Math.max(startMs, before.endMs);
    }
    const event = {
      id: String(cell.id),
      cellId: String(cell.id),
      turnId: turn?.id ?? null,
      kind: cellKind(cell),
      startMs,
      endMs: startMs + gestureDurationMs,
      gestureDurationMs,
      targetId: cell.cue?.targetId ?? null,
      cue: cell.cue ?? {},
      refinements: refinementsOf.get(String(cell.id)) ?? {},
      collisionDomainId: domainOfLayer.get(cell.layerId) ?? null,
      persona: turn?.persona ?? null,
      hand: turn ? handOf(turn) : '',
    };
    eventById.set(event.cellId, event);
    resolving.delete(id);
    return event;
  };
  for (const cell of cueCells) events.push(resolveEvent(cell));
  let collisionDomains = project?.policy?.collisionDomains ?? [];
  fitGestures(events, {
    collisionDomains,
    turnEndOf: (turnId) => {
      let turn = turnById.get(turnId);
      return turn ? turn.startMs + turn.durationMs : Infinity;
    },
  });

  events.sort((a, b) => a.startMs - b.startMs || a.id.localeCompare(b.id));
  const lastEnd = Math.max(cursor, ...events.map((event) => event.endMs), 0);
  const collisions = findExclusiveCollisions(events, collisionDomains);
  return {
    turns,
    events,
    durationMs: lastEnd,
    collisions,
    branches: Object.fromEntries(entries
      .filter(([, entry]) => entry?.branchId)
      .map(([parentId, entry]) => [parentId, { id: String(entry.branchId), label: entry.chat?.actionLabel ?? '' }])),
  };
}

/**
 * Gestures of one exclusive collision domain (the presenter's hand) that overlap in time; each hand (`hand`, or the
 * performer's persona) is checked apart.
 * Each result names the earlier and later event and the overlap in ms.
 * @param {Array<{ cellId: string, startMs: number, endMs: number, collisionDomainId: string | null }>} events
 * @param {Array<{ id: string, exclusive?: boolean }>} collisionDomains
 */
export function findExclusiveCollisions(events, collisionDomains) {
  const exclusive = new Set(collisionDomains.filter((domain) => domain.exclusive).map((domain) => domain.id));
  const byDomain = new Map();
  for (const event of events) {
    if (!exclusive.has(event.collisionDomainId)) continue;
    // Each performer has a hand of its own: two hosts may gesture at the same time.
    const key = `${event.collisionDomainId}\u0000${event.hand ?? event.persona ?? ''}`;
    const list = byDomain.get(key) ?? [];
    list.push(event);
    byDomain.set(key, list);
  }
  const found = [];
  for (const list of byDomain.values()) {
    const domainId = list[0].collisionDomainId;
    list.sort((a, b) => a.startMs - b.startMs);
    // Compare with the gesture that keeps the hand busy longest, not only the previous one:
    // a long gesture can overlap several shorter ones that start after it.
    let busy = list[0];
    for (const after of list.slice(1)) {
      if (after.startMs < busy.endMs) {
        found.push({ domainId, before: busy, after, overlapMs: busy.endMs - after.startMs });
      }
      if (after.endMs > busy.endMs) busy = after;
    }
  }
  return found;
}

/**
 * Refuses a timeline whose gestures overlap in an exclusive domain: the presenter cannot perform both.
 * @param {{ collisions: ReturnType<typeof findExclusiveCollisions> }} timeline
 */
export function assertNoCollisions(timeline) {
  const [first] = timeline.collisions;
  if (!first) return;
  throw new Error(`Gesture "${first.after.cellId}" starts ${first.overlapMs} ms before "${first.before.cellId}" `
    + `settles (exclusive domain ${first.domainId})`);
}

/** Cue refinements (a selected quote, media frames) that the compiler keeps beside the cells. */
function readRefinements(project) {
  const byCell = new Map();
  for (const metadata of Object.values(project?.script?.metadata ?? {})) {
    for (const [cellId, directive] of Object.entries(metadata?.directives ?? {})) {
      if (directive?.refinements) byCell.set(cellId, directive.refinements);
    }
  }
  return byCell;
}

const leadOf = (cell) => Math.max(0, Number(cell.timing?.leadMs) || 0);

/** How long before its narration the earliest cue of a turn has to start. */
function leadInFor(cells, turn) {
  const own = cells.filter((cell) => cell.kind === 'cue' && String(cell.turnId) === turn.id);
  return Math.max(0, ...own.map((cell) => leadOf(cell) - anchorTime(cell.timing?.at, turn, [turn])));
}

/**
 * Resolves an anchor to a timeline time (ms).
 * @param {object | undefined} at compiled `timing.at`
 * @param {TimelineTurn | null} turn
 * @param {TimelineTurn[]} turns
 * @returns {number}
 */
function anchorTime(at, turn, turns) {
  const base = turn ? turn.startMs : 0;
  const offset = Math.max(0, Number(at?.offsetMs) || 0);
  if (!at || at.anchor === 'turn-start' || at.anchor === undefined) return base + offset;
  if (at.anchor === 'turn-end') return turn ? turn.startMs + turn.durationMs : base;
  if (at.anchor === 'speech') {
    const word = speechAnchorWord(at, turn);
    if (!word) throw new Error(`Speech anchor "${at.quote ?? at.wordIndex}" has no word in turn ${turn?.id ?? '?'}`);
    return word.startMs + offset;
  }
  return base + offset;
}

/** The narration word a speech anchor points at: its compiled word index first, the quote only without one. */
function speechAnchorWord(at, turn) {
  if (!turn) return null;
  if (Number.isInteger(at.wordIndex)) return turn.words[at.wordIndex] ?? null;
  return findSpeechQuote(turn, at.quote, at.occurrence);
}

/**
 * @param {TimelineTurn} turn
 * @param {string} quote
 * @param {number} occurrence 1-based
 * @returns {TimelineWord | null}
 */
function findSpeechQuote(turn, quote, occurrence = 1) {
  if (!quote) return null;
  const joined = turn.words.map((word) => word.text).join(' ');
  let from = 0;
  let found = -1;
  for (let count = 0; count < Math.max(1, occurrence); count += 1) {
    found = joined.indexOf(quote, from);
    if (found < 0) return null;
    from = found + Math.max(1, quote.length);
  }
  return turn.words.find((word, index) => {
    const next = turn.words[index + 1];
    return word.charStart <= found && (!next || next.charStart > found);
  }) ?? null;
}

function cellKind(cell) {
  if (cell.cue?.kind === 'interaction') return `interaction:${cell.cue.interaction?.type ?? 'unknown'}`;
  if (cell.cue?.kind === 'focus') return `focus:${cell.cue.focus?.mode ?? 'frame'}`;
  return cell.cue?.kind ?? 'cue';
}
