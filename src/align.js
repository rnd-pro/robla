import { readFileSync } from 'node:fs';
import { basename, extname } from 'node:path';

import { computePrefixedIntegrity, sha256Hex } from './hash.js';
import { DEFAULT_WORDS_PER_MINUTE, estimateNarrationTimings } from './timing.js';
import { alignNarrationWords } from './word-align.js';

export { DEFAULT_WORDS_PER_MINUTE, alignNarrationWords, estimateNarrationTimings };

export const ALIGNED_SEQUENCE_VERSION = 'workspace-aligned-sequence-v3';
export const TIMELINE_CONTRACT_VERSION = 'presentation-timeline-v3';
export const DEFAULT_OPENROUTER_ASR_MODEL = 'elevenlabs/scribe-v2';

const MIME_BY_EXT = Object.freeze({
  '.mp3': 'audio/mpeg',
  '.opus': 'audio/ogg',
  '.ogg': 'audio/ogg',
  '.wav': 'audio/wav',
  '.m4a': 'audio/mp4',
  '.webm': 'audio/webm',
});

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
