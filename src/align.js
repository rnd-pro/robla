import { readFileSync } from 'node:fs';
import { basename, extname } from 'node:path';

import { computePrefixedIntegrity, sha256Hex } from './hash.js';

export const ALIGNED_SEQUENCE_VERSION = 'workspace-aligned-sequence-v3';
export const TIMELINE_CONTRACT_VERSION = 'presentation-timeline-v3';
export const DEFAULT_OPENROUTER_ASR_MODEL = 'elevenlabs/scribe-v2';
export const DEFAULT_WORDS_PER_MINUTE = 150;

const PAIR_COST_PER_EDIT = 2;
const SKIP_NARRATION_COST = 3;
const SKIP_ALIGNED_COST = 1;
const SENTENCE_PAUSE_RE = /[.!?…]$/u;
const CLAUSE_PAUSE_RE = /[,;:—–]$/u;

const MIME_BY_EXT = Object.freeze({
  '.mp3': 'audio/mpeg',
  '.opus': 'audio/ogg',
  '.ogg': 'audio/ogg',
  '.wav': 'audio/wav',
  '.m4a': 'audio/mp4',
  '.webm': 'audio/webm',
});

function normalizeWord(text, locale = 'ru') {
  return String(text || '').toLocaleLowerCase(locale).replace(/[^\p{L}\p{N}]/gu, '');
}

function editDistance(a, b) {
  let previous = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i += 1) {
    let row = [i];
    for (let j = 1; j <= b.length; j += 1) {
      let substitution = previous[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1);
      row.push(Math.min(previous[j] + 1, row[j - 1] + 1, substitution));
    }
    previous = row;
  }
  return previous[b.length];
}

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

/**
 * @param {Array<{ text: string }>} narration
 * @param {Array<{ text: string, startMs: number, endMs: number }>} aligned
 * @param {string} [locale]
 * @returns {{ startMs: number[], paired: number }}
 */
export function alignNarrationWords(narration, aligned, locale = 'ru') {
  let a = narration.map((word) => normalizeWord(word.text, locale));
  let b = aligned.map((word) => normalizeWord(word.text, locale));
  let n = a.length;
  let m = b.length;
  let width = m + 1;
  let cost = new Float64Array((n + 1) * width);
  let step = new Uint8Array((n + 1) * width);
  for (let i = 1; i <= n; i += 1) {
    cost[i * width] = i * SKIP_NARRATION_COST;
    step[i * width] = 1;
  }
  for (let j = 1; j <= m; j += 1) {
    cost[j] = j * SKIP_ALIGNED_COST;
    step[j] = 2;
  }
  for (let i = 1; i <= n; i += 1) {
    for (let j = 1; j <= m; j += 1) {
      let options = [
        [cost[(i - 1) * width + j] + SKIP_NARRATION_COST, 1],
        [cost[i * width + j - 1] + SKIP_ALIGNED_COST, 2],
      ];
      let pairable = a[i - 1] && b[j - 1];
      let distance = pairable ? editDistance(a[i - 1], b[j - 1]) : Infinity;
      let tolerance = Math.max(1, Math.floor(Math.max(a[i - 1].length, (b[j - 1] || '').length) / 3));
      if (distance <= tolerance) {
        options.push([cost[(i - 1) * width + j - 1] + distance * PAIR_COST_PER_EDIT, 0]);
      }
      let [best, kind] = options.reduce((min, option) => (option[0] < min[0] ? option : min));
      cost[i * width + j] = best;
      step[i * width + j] = kind;
    }
  }
  let pairOf = new Array(n).fill(-1);
  let i = n;
  let j = m;
  while (i > 0 || j > 0) {
    let kind = step[i * width + j];
    if (i > 0 && j > 0 && kind === 0) {
      pairOf[i - 1] = j - 1;
      i -= 1;
      j -= 1;
    } else if (i > 0 && (j === 0 || kind === 1)) {
      i -= 1;
    } else {
      j -= 1;
    }
  }
  let paired = pairOf.filter((value) => value >= 0).length;
  let startMs = new Array(n).fill(0);
  let nextStart = aligned.length ? aligned[aligned.length - 1].endMs : 0;
  for (let k = n - 1; k >= 0; k -= 1) {
    if (pairOf[k] >= 0) nextStart = aligned[pairOf[k]].startMs;
    startMs[k] = nextStart;
  }
  return { startMs, paired };
}

/**
 * @param {string} filePath
 * @returns {{ words: Array<{ text: string, startMs: number, endMs: number }>, endMs: number } | null}
 */
export function readAlignedWords(filePath) {
  let json;
  try {
    json = JSON.parse(readFileSync(filePath, 'utf8'));
  } catch {
    return null;
  }
  let turns = Array.isArray(json?.turns) ? json.turns : null;
  if (!turns) return null;
  let words = [];
  for (let turn of turns) {
    for (let word of Array.isArray(turn.words) ? turn.words : []) {
      words.push({ text: word.text, startMs: Number(word.startMs), endMs: Number(word.endMs) });
    }
  }
  let endMs = Math.max(0, ...turns.map((turn) => Number(turn.endMs) || 0));
  return words.length ? { words, endMs } : null;
}

/**
 * @param {{
 *   audioBytes: Uint8Array,
 *   durationMs: number,
 *   locale: string,
 *   speaker: string,
 *   transcript: string,
 *   words: Array<{ text: string, startMs: number, endMs: number }>,
 *   timelineHash?: string,
 * }} options
 * @returns {Record<string, any>}
 */
export function buildAlignedSequence({
  audioBytes,
  durationMs,
  locale,
  speaker,
  transcript,
  words,
  timelineHash,
}) {
  let clampedDurationMs = Math.max(1, Math.round(durationMs));
  let mediaHash = `sha256:${sha256Hex(audioBytes)}`;
  let normalizedWords = [];
  let cursorMs = 0;
  for (let raw of words) {
    let text = String(raw.text ?? raw.word ?? '').normalize('NFC').replace(/\s+/gu, ' ').trim();
    if (!text) continue;
    let rawStart = Math.round(Number(raw.startMs));
    let rawEnd = Math.round(Number(raw.endMs));
    let startMs = Math.max(
      cursorMs,
      Math.min(clampedDurationMs - 1, Number.isFinite(rawStart) ? rawStart : cursorMs),
    );
    let endMs = Math.max(
      startMs + 1,
      Math.min(clampedDurationMs, Number.isFinite(rawEnd) ? rawEnd : startMs + 1),
    );
    normalizedWords.push({ endMs, startMs, text });
    cursorMs = endMs;
  }
  let cleanTranscript = String(transcript || normalizedWords.map((w) => w.text).join(' '))
    .normalize('NFC')
    .replace(/\s+/gu, ' ')
    .trim();
  let finalDurationMs = Math.max(
    clampedDurationMs,
    ...normalizedWords.map((word) => word.endMs),
  );
  let resolvedTimelineHash = timelineHash || computePrefixedIntegrity(TIMELINE_CONTRACT_VERSION, {
    locale,
    speaker,
    transcript: cleanTranscript,
    durationMs: finalDurationMs,
  });
  let projection = {
    contractVersion: ALIGNED_SEQUENCE_VERSION,
    events: [],
    media: {
      durationMs: finalDurationMs,
      hash: mediaHash,
      locale,
    },
    timelineHash: resolvedTimelineHash,
    turns: [
      {
        endMs: finalDurationMs,
        speaker,
        startMs: 0,
        transcript: cleanTranscript,
        turnIndex: 0,
        words: normalizedWords,
      },
    ],
  };
  return {
    ...projection,
    hash: computePrefixedIntegrity(ALIGNED_SEQUENCE_VERSION, projection),
  };
}

/**
 * @param {{
 *   audioPath: string,
 *   apiKey: string,
 *   language?: string,
 *   model?: string,
 *   endpoint?: string,
 *   fetchImpl?: typeof globalThis.fetch,
 * }} options
 * @returns {Promise<{
 *   text: string,
 *   durationMs: number,
 *   words: Array<{ text: string, startMs: number, endMs: number }>,
 *   usage: Record<string, any> | null,
 *   model: string,
 * }>}
 */
export async function alignClipWithOpenRouter({
  audioPath,
  apiKey,
  language = 'ru',
  model = DEFAULT_OPENROUTER_ASR_MODEL,
  endpoint = 'https://openrouter.ai/api/v1/audio/transcriptions',
  fetchImpl = globalThis.fetch,
}) {
  if (!apiKey) throw new Error('OpenRouter API key is required for alignment.');
  let audioBytes = readFileSync(audioPath);
  let ext = extname(audioPath).toLowerCase();
  let mimeType = MIME_BY_EXT[ext] || 'application/octet-stream';
  let form = new FormData();
  form.append('file', new Blob([audioBytes], { type: mimeType }), basename(audioPath));
  form.append('model', model);
  if (language) form.append('language', language);
  form.append('response_format', 'verbose_json');
  form.append('timestamp_granularities[]', 'word');

  let response;
  for (let attempt = 1; attempt <= 2; attempt += 1) {
    try {
      response = await fetchImpl(endpoint, {
        method: 'POST',
        signal: AbortSignal.timeout(45_000),
        headers: {
          Authorization: `Bearer ${apiKey}`,
          'HTTP-Referer': 'https://github.com/rnd-pro/robla',
          'X-Title': 'Robla ShowMD Aligner',
        },
        body: form,
      });
      if (response.ok || response.status < 500) break;
    } catch (error) {
      if (attempt === 2) throw error;
    }
  }
  if (!response?.ok) {
    let body = await response?.text?.().catch(() => '');
    throw new Error(`OpenRouter transcription failed (${response?.status}): ${String(body).slice(0, 400)}`);
  }
  let payload = await response.json();
  let rawWords = Array.isArray(payload.words) ? payload.words : [];
  if (!rawWords.length) {
    throw new Error(`Transcription model "${model}" returned no word timestamps for ${basename(audioPath)}`);
  }
  let words = rawWords
    .map((item) => ({
      text: String(item.word ?? item.text ?? '').trim(),
      startMs: Math.round(Number(item.start ?? 0) * 1000),
      endMs: Math.round(Number(item.end ?? 0) * 1000),
    }))
    .filter((item) => item.text.length > 0);
  let durationSec = Number(payload.duration ?? payload.usage?.seconds ?? 0);
  let lastWordEndMs = words.length ? words[words.length - 1].endMs : 0;
  let durationMs = Math.max(Math.round(durationSec * 1000), lastWordEndMs, 1);
  return {
    text: String(payload.text || words.map((w) => w.text).join(' ')).trim(),
    durationMs,
    words,
    usage: payload.usage || null,
    model,
  };
}
