/**
 * Builds a playable timeline from a compiled robla project (`compileShowCatalog`).
 *
 * Stage 1 timing model: every narration turn is timed by the same word-timing
 * estimate that `check` and `compile` use (`estimateNarrationTimings`), and turns
 * play back-to-back. Speech anchors are resolved against that estimate, so the
 * player shows the same cue order the compiler validated. Recorded audio clocks
 * replace the estimate in a later stage.
 *
 * Cue rule (from the compiled `timing` block):
 *   start = anchorTime + leadMs, then pushed to the end of any `settled`
 *   dependency (`dependsOn: [{ barrier: 'settled', cellId }]`).
 */
import { estimateNarrationTimings, DEFAULT_WORDS_PER_MINUTE } from '../timing.js';

/**
 * @typedef {{ text: string, startMs: number, endMs: number, charStart: number }} TimelineWord
 * @typedef {{
 *   id: string, startMs: number, durationMs: number, text: string,
 *   words: TimelineWord[],
 * }} TimelineTurn
 * @typedef {{
 *   id: string, cellId: string, turnId: string | null, kind: string,
 *   startMs: number, endMs: number, gestureDurationMs: number,
 *   targetId: string | null, cue: object,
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
 * }} [options] `timings` is keyed by turn id and replaces the estimate for that turn
 * @returns {Timeline}
 */
export function buildTimeline(project, { wordsPerMinute = DEFAULT_WORDS_PER_MINUTE, timings = {} } = {}) {
  const cells = Array.isArray(project?.cells) ? project.cells : [];
  const turns = [];
  const turnById = new Map();
  const events = [];
  const eventById = new Map();
  let cursor = 0;

  for (const cell of cells) {
    if (cell.kind !== 'narration') continue;
    const text = String(cell.turn?.text ?? '');
    const turnId = String(cell.turn?.id ?? cell.id);
    const measured = Object.prototype.hasOwnProperty.call(timings, turnId) ? timings[turnId] : null;
    const timed = measured
      ? { durationMs: measured.durationMs, words: withCharStarts(measured.words) }
      : timeNarrationText(text, wordsPerMinute);
    const turn = {
      id: turnId,
      startMs: cursor,
      durationMs: timed.durationMs,
      text,
      words: timed.words.map((word) => ({ ...word, startMs: cursor + word.startMs, endMs: cursor + word.endMs })),
    };
    turns.push(turn);
    turnById.set(turn.id, turn);
    cursor += timed.durationMs;
  }

  for (const cell of cells) {
    if (cell.kind !== 'cue') continue;
    const turn = cell.turnId ? turnById.get(cell.turnId) ?? null : null;
    const anchorMs = anchorTime(cell.timing?.at, turn, turns);
    const gestureDurationMs = Math.max(0, Number(cell.timing?.gestureDurationMs) || 0);
    let startMs = anchorMs + Math.max(0, Number(cell.timing?.leadMs) || 0);
    for (const dependency of cell.dependsOn ?? []) {
      if (dependency.barrier !== 'settled') continue;
      const before = eventById.get(dependency.cellId);
      if (before) startMs = Math.max(startMs, before.endMs);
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
    };
    events.push(event);
    eventById.set(event.cellId, event);
  }

  events.sort((a, b) => a.startMs - b.startMs || a.id.localeCompare(b.id));
  const lastEnd = Math.max(cursor, ...events.map((event) => event.endMs), 0);
  return { turns, events, durationMs: lastEnd };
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
  if (at.anchor === 'speech' && turn) {
    const hit = findSpeechQuote(turn, at.quote, at.occurrence);
    if (hit) return hit.startMs + offset;
    return base + offset;
  }
  return base + offset;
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
