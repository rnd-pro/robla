const SENTENCE_END_RE = /[.!?…]$/u;

function pad(value, width = 2) {
  return String(Math.max(0, Math.floor(value))).padStart(width, '0');
}

function formatTimestamp(ms, decimalSeparator) {
  let safeMs = Math.max(0, Math.round(Number(ms) || 0));
  let hours = Math.floor(safeMs / 3_600_000);
  let minutes = Math.floor((safeMs % 3_600_000) / 60_000);
  let seconds = Math.floor((safeMs % 60_000) / 1000);
  let millis = safeMs % 1000;
  return `${pad(hours)}:${pad(minutes)}:${pad(seconds)}${decimalSeparator}${pad(millis, 3)}`;
}

function extractWords(source) {
  if (Array.isArray(source)) return source;
  if (Array.isArray(source?.words)) return source.words;
  if (Array.isArray(source?.turns)) {
    return source.turns.flatMap((turn) => (Array.isArray(turn.words) ? turn.words : []));
  }
  return [];
}

/**
 * Groups word timestamps into readable subtitle cues.
 * @param {Array<{ text: string, startMs: number, endMs: number }> | Record<string, any>} source
 * @param {{ maxWordsPerCue?: number, maxCueMs?: number, maxGapMs?: number }} [options]
 * @returns {Array<{ startMs: number, endMs: number, text: string }>}
 */
export function buildCaptionCues(source, {
  maxWordsPerCue = 10,
  maxCueMs = 4500,
  maxGapMs = 700,
} = {}) {
  let words = extractWords(source).filter((word) => String(word?.text || '').trim().length > 0);
  let cues = [];
  let bucket = [];

  let flush = () => {
    if (!bucket.length) return;
    let startMs = Number(bucket[0].startMs) || 0;
    let endMs = Math.max(startMs + 1, Number(bucket[bucket.length - 1].endMs) || startMs + 1);
    cues.push({
      startMs,
      endMs,
      text: bucket.map((word) => String(word.text).trim()).join(' '),
    });
    bucket = [];
  };

  for (let word of words) {
    if (bucket.length) {
      let first = bucket[0];
      let prev = bucket[bucket.length - 1];
      let gapMs = Number(word.startMs) - Number(prev.endMs);
      let spanMs = Number(word.endMs) - Number(first.startMs);
      if (bucket.length >= maxWordsPerCue || spanMs > maxCueMs || gapMs > maxGapMs) {
        flush();
      }
    }
    bucket.push(word);
    if (SENTENCE_END_RE.test(String(word.text).trim())) flush();
  }
  flush();
  return cues;
}

/**
 * Formats an aligned sequence or word list as a WebVTT (.vtt) subtitle document.
 * @param {Array<{ text: string, startMs: number, endMs: number }> | Record<string, any>} source
 * @param {{ maxWordsPerCue?: number, maxCueMs?: number, maxGapMs?: number }} [options]
 * @returns {string}
 */
export function formatWebVtt(source, options = {}) {
  let cues = buildCaptionCues(source, options);
  let lines = ['WEBVTT', ''];
  for (let cue of cues) {
    lines.push(`${formatTimestamp(cue.startMs, '.')} --> ${formatTimestamp(cue.endMs, '.')}`);
    lines.push(cue.text);
    lines.push('');
  }
  return `${lines.join('\n').trimEnd()}\n`;
}

/**
 * Formats an aligned sequence or word list as a SubRip (.srt) subtitle document.
 * @param {Array<{ text: string, startMs: number, endMs: number }> | Record<string, any>} source
 * @param {{ maxWordsPerCue?: number, maxCueMs?: number, maxGapMs?: number }} [options]
 * @returns {string}
 */
export function formatSrt(source, options = {}) {
  let cues = buildCaptionCues(source, options);
  let lines = [];
  cues.forEach((cue, index) => {
    lines.push(String(index + 1));
    lines.push(`${formatTimestamp(cue.startMs, ',')} --> ${formatTimestamp(cue.endMs, ',')}`);
    lines.push(cue.text);
    lines.push('');
  });
  return cues.length ? `${lines.join('\n').trimEnd()}\n` : '';
}
