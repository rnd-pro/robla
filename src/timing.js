/**
 * Browser-safe narration timing. No Node built-ins: shared by the compiler,
 * the checker and the tour player.
 */

export const DEFAULT_WORDS_PER_MINUTE = 150;
const SENTENCE_PAUSE_RE = /[.!?…]$/u;
const CLAUSE_PAUSE_RE = /[,;:—–]$/u;

/**
 * Estimates monotonic word timestamps for zero-audio (`text`) and browser TTS (`tts`) scenes.
 * @param {Array<{ text: string }>} words
 * @param {{
 *   wordsPerMinute?: number,
 *   leadInMs?: number,
 *   tailMs?: number,
 *   sentencePauseMs?: number,
 *   clausePauseMs?: number,
 * }} [options]
 * @returns {{ words: Array<{ text: string, startMs: number, endMs: number }>, durationMs: number }}
 */
export function estimateNarrationTimings(words, {
  wordsPerMinute = DEFAULT_WORDS_PER_MINUTE,
  leadInMs = 150,
  tailMs = 600,
  sentencePauseMs = 420,
  clausePauseMs = 180,
} = {}) {
  let wpm = Math.max(60, Number(wordsPerMinute) || DEFAULT_WORDS_PER_MINUTE);
  let baseMsPerWord = Math.round(60_000 / wpm);
  let cursorMs = Math.max(0, Math.round(leadInMs));
  let timed = [];
  for (let item of words || []) {
    let text = String(item?.text ?? '').trim();
    if (!text) continue;
    let letters = text.replace(/[^\p{L}\p{N}]/gu, '').length;
    let weight = Math.max(0.55, Math.min(1.9, (letters || 3) / 5));
    let wordMs = Math.max(180, Math.min(900, Math.round(baseMsPerWord * weight)));
    let startMs = cursorMs;
    let endMs = startMs + wordMs;
    timed.push({ text, startMs, endMs });
    let pauseMs = 55;
    if (SENTENCE_PAUSE_RE.test(text)) pauseMs = sentencePauseMs;
    else if (CLAUSE_PAUSE_RE.test(text)) pauseMs = clausePauseMs;
    cursorMs = endMs + pauseMs;
  }
  let lastEnd = timed.length ? timed[timed.length - 1].endMs : 0;
  let durationMs = Math.max(1, lastEnd + Math.max(0, Math.round(tailMs)));
  return { words: timed, durationMs };
}
