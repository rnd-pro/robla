import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';

import {
  DEFAULT_WORDS_PER_MINUTE,
  alignNarrationWords,
  estimateNarrationTimings,
} from './align.js';
import { readShowCatalog } from './catalog.js';
import { compileTrack } from './track.js';

export const DEFAULT_RHYTHM_RULES = Object.freeze({
  dwellMs: Object.freeze({ go: 3000, show: 2500, mark: 2000, select: 2000, do: 1500, media: 2000 }),
  voidStepFactor: 2.5,
  voidFloorMs: 10_000,
  denseStepFactor: 0.5,
  sparseFactor: 0.5,
  sparseMinMs: 40_000,
  pauseShare: 0.2,
  searchWords: 4,
  topicBeforeWords: 8,
  topicAfterWords: 16,
  stemLength: 5,
  monotonyRun: 4,
  backtrackBlocks: 2,
  unusedListed: 6,
});

const PHRASE_END_RE = /[.!?…:;,—–]$/u;
const STOP_WORDS = new Set([
  'и', 'а', 'но', 'или', 'это', 'этот', 'эта', 'эти', 'в', 'во', 'на', 'с', 'со', 'по', 'к', 'ко', 'о', 'об',
  'из', 'за', 'для', 'до', 'от', 'при', 'про', 'что', 'чтобы', 'как', 'так', 'же', 'ли', 'бы', 'не', 'ни', 'я',
  'мы', 'он', 'она', 'они', 'оно', 'его', 'её', 'ее', 'их', 'то', 'там', 'тут', 'здесь', 'все', 'всё', 'уже',
  'ещё', 'еще', 'был', 'была', 'было', 'были', 'есть', 'мне', 'меня', 'у', 'где', 'когда', 'который', 'которая',
  'которые', 'the', 'a', 'an', 'and', 'or', 'of', 'to', 'in', 'on', 'for', 'it', 'this', 'that', 'is', 'was',
  'with', 'at', 'by', 'from', 'as', 'el', 'la', 'los', 'las', 'de', 'y', 'en', 'un', 'una', 'que', 'con', 'por',
]);

function median(values) {
  if (!values.length) return 0;
  let sorted = [...values].sort((a, b) => a - b);
  let middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

function seconds(ms) {
  return `${(ms / 1000).toFixed(1)}s`;
}

function normalize(text, locale = 'ru') {
  return String(text || '').toLocaleLowerCase(locale).replace(/[^\p{L}\p{N}]/gu, '');
}

function readSceneWords(sceneFile, scene, wordsPerMinute) {
  if (!scene.audio && !scene.align) {
    if (!scene.words?.length) return null;
    let estimated = estimateNarrationTimings(scene.words, { wordsPerMinute });
    return { durationMs: estimated.durationMs, words: estimated.words, estimated: true };
  }
  if (!scene.audio || !scene.align) return null;
  let audioFile = resolve(dirname(sceneFile), scene.audio.path);
  let manifestFile = join(dirname(dirname(audioFile)), 'manifest.json');
  if (!existsSync(manifestFile)) return null;
  let manifest = JSON.parse(readFileSync(manifestFile, 'utf8'));
  let clip = manifest.clips?.find((item) => item.id === scene.id);
  if (!clip) return null;
  let alignPath = resolve(dirname(sceneFile), scene.align.path);
  if (!existsSync(alignPath)) return null;
  let aligned = JSON.parse(readFileSync(alignPath, 'utf8'));
  let words = (aligned.turns || []).flatMap((turn) => (turn.words || []).map((word) => ({
    text: word.text,
    startMs: Number(word.startMs),
    endMs: Number(word.endMs),
  })));
  return {
    durationMs: Number(clip.masterDurationMs || aligned.media?.durationMs || 0),
    words,
    estimated: false,
  };
}

function stems(text, locale, stemLength) {
  let result = new Set();
  for (let raw of String(text || '').split(/\s+/u)) {
    let word = normalize(raw, locale);
    if (word.length < 4 || STOP_WORDS.has(word)) continue;
    result.add(word.slice(0, stemLength));
  }
  return result;
}

function nearestWord(words, from, accept, searchWords, min = 1) {
  for (let distance = 0; distance <= searchWords; distance += 1) {
    for (let index of [from + distance, from - distance]) {
      if (index >= min && index < words.length && accept(index)) return index;
    }
  }
  return -1;
}

function estimatePauseMs(event) {
  if (event.frames && event.holdMs) return 1000 + event.frames * (event.holdMs + 900);
  let durations = { go: 800, show: 1200, mark: 1200, select: 1000, do: 800, media: 800 };
  return 1000 + (durations[event.intent] ?? 0);
}

/**
 * How long the last cue of a main scene stays in view after the scene ends: the presenter clears marks only on a
 * seek, a stop or a scroll, so it stays until the next scene's first cue, and while that scene opens on the same
 * target, until its first cue elsewhere. Unknown (0) when the next scene was not measured or this is the last scene.
 *
 * @param {Array<{ order: number, durationMs: number, cues: Array<{ atMs: number, target: string }> }>} measured
 * @param {Array<{ parent: string | null }>} items
 * @param {number} order
 * @param {(target: string) => string} sameAsLast
 */
function nextSceneLeadMs(measured, items, order, sameAsLast) {
  let nextOrder = items.findIndex((item, index) => index > order && !item.parent);
  if (nextOrder < 0) return 0;
  let next = measured.find((entry) => entry.order === nextOrder);
  if (!next) return 0;
  return next.cues.find((cue) => !sameAsLast(cue.target))?.atMs ?? next.durationMs;
}

/** Where in the scene a hint is: the cue's word and time, or the start of a span. */
function hintPlace({ word, atMs }) {
  if (atMs === undefined) return '';
  return word ? ` "${word}" at ${seconds(atMs)}` : ` from ${seconds(atMs)}`;
}

function sameZoneRelation(previous, current, resolveZone, locale) {
  if (!previous || !current) return '';
  if (previous === current) return 'exact';
  if (previous.startsWith(`${current}.`) || current.startsWith(`${previous}.`)) return 'nested';
  if (resolveZone) {
    let prevZone = resolveZone(previous, locale);
    let currZone = resolveZone(current, locale);
    if (prevZone && currZone && prevZone === currZone) return 'zone';
  }
  return '';
}

/**
 * @param {{
 *   root: string,
 *   locale?: string,
 *   defaultSpeechWait?: 'explicit' | 'all',
 *   rules?: Partial<typeof DEFAULT_RHYTHM_RULES>,
 *   resolveBlockPosition?: (target: string, locale: string) => { page: string, block: string, index: number, text?: string } | null,
 *   resolveZone?: (target: string, locale: string) => string | null,
 * }} options
 */
export function analyzeTourRhythm({
  root,
  locale = '',
  defaultSpeechWait = 'explicit',
  wordsPerMinute = DEFAULT_WORDS_PER_MINUTE,
  rules: customRules = {},
  resolveBlockPosition = null,
  resolveZone = null,
}) {
  let rules = { ...DEFAULT_RHYTHM_RULES, ...customRules };
  let catalog = readShowCatalog(root);
  let locales = [...new Set(catalog.scenes.map((item) => item.locale))].sort();
  let activeLocale = locale || (locales.length === 1 ? locales[0] : (locales.includes('en') ? 'en' : locales[0] || 'en'));
  let mains = catalog.scenes.filter((item) => item.locale === activeLocale);
  let items = [];
  for (let main of mains) {
    items.push({ file: main.mainFile, frontmatter: main.frontmatter, scene: main.scene, parent: null });
    if (main.details) {
      items.push({
        file: main.detailsFile,
        frontmatter: main.detailsFrontmatter,
        scene: main.details,
        parent: main.scene.id,
      });
    }
  }

  let show = catalog.shows[activeLocale];
  let track = show?.track ? compileTrack({
    root,
    show,
    lines: items.map(({ file, scene }) => ({
      id: scene.id,
      text: scene.words.map((word) => word.text).join(' '),
      file,
      line: scene.heading,
    })),
    locale: activeLocale,
  }) : null;
  if (track?.errors.length) {
    let [{ file, line, message }] = track.errors;
    throw new Error(`${file}:${line}: ${message}`);
  }

  let measured = [];
  let allSteps = [];
  let allDensities = [];
  for (let [order, item] of items.entries()) {
    let media = track?.track.turns[item.scene.id]
      ?? readSceneWords(join(root, item.file), item.scene, wordsPerMinute);
    if (!media || !media.words.length || !media.durationMs) continue;
    let startMs = media.estimated
      ? media.words.map((word) => word.startMs)
      : alignNarrationWords(item.scene.words, media.words, activeLocale).startMs;
    let cues = item.scene.anchors
      .filter((anchor) => anchor.wordIndex >= 0 && anchor.wordIndex < item.scene.words.length)
      .map((anchor) => ({
        atMs: startMs[anchor.wordIndex],
        target: anchor.target,
      }))
      .filter((cue) => Number.isFinite(cue.atMs))
      .sort((a, b) => a.atMs - b.atMs);
    let waitPolicy = item.frontmatter.speechWait || defaultSpeechWait;
    let events = item.scene.anchors
      .filter((anchor) => anchor.wordIndex > 0 && anchor.wordIndex < item.scene.words.length)
      .map((anchor) => {
        let waits = anchor.options?.wait === 'yes'
          ? true
          : anchor.options?.wait === 'no'
            ? false
            : waitPolicy === 'all';
        return {
          intent: anchor.intent,
          target: anchor.target,
          line: anchor.line,
          wordIndex: anchor.wordIndex,
          atMs: startMs[anchor.wordIndex],
          waits,
          frames: anchor.options?.frames ? anchor.options.frames.split(',').length : 0,
          holdMs: Number(anchor.options?.hold) || 0,
        };
      })
      .sort((a, b) => a.atMs - b.atMs || a.line - b.line);
    let steps = [];
    for (let index = 1; index < events.length; index += 1) {
      steps.push(events[index].atMs - events[index - 1].atMs);
    }
    let density = (events.length / media.durationMs) * 60_000;
    allSteps.push(...steps);
    if (events.length) allDensities.push(density);
    measured.push({
      order,
      id: item.scene.id,
      file: item.file,
      parent: item.parent,
      cues,
      scene: item.scene,
      durationMs: media.durationMs,
      startMs,
      events,
      steps,
      density,
      medianStepMs: median(steps),
    });
  }

  let tourMedianStepMs = median(allSteps) || 5000;
  let tourMedianDensity = median(allDensities) || 6;
  let hints = [];

  for (let entry of measured) {
    let { file, scene, events, durationMs } = entry;
    let lastTarget = events.at(-1)?.target ?? '';
    let carryMs = entry.parent ? 0 : nextSceneLeadMs(measured, items, entry.order, (target) => sameZoneRelation(lastTarget, target, resolveZone, activeLocale));
    let voidThreshold = Math.max(
      rules.voidFloorMs,
      tourMedianStepMs * rules.voidStepFactor,
      entry.medianStepMs ? entry.medianStepMs * 2 : 0,
    );
    let boundaries = [0, ...events.map((ev) => ev.atMs), durationMs];
    for (let index = 1; index < boundaries.length; index += 1) {
      let gap = boundaries[index] - boundaries[index - 1];
      if (gap > voidThreshold) {
        hints.push({
          file,
          line: events[index - 1]?.line ?? scene.heading,
          atMs: Math.round(boundaries[index - 1]),
          kind: 'void',
          level: gap > voidThreshold * 1.5 ? 'important' : 'hint',
          measure: `${seconds(gap)} without events`,
          suggestion: 'consider placing a visual cue near a phrase boundary in this span',
        });
      }
    }

    let pauseTotal = 0;
    let runIntent = '';
    let runCount = 0;
    let prevTarget = '';
    let prevIntent = '';
    let prevPos = null;
    for (let index = 0; index < events.length; index += 1) {
      let ev = events[index];
      let nextAt = events[index + 1]?.atMs ?? durationMs + carryMs;
      let dwell = nextAt - ev.atMs;
      let minDwell = rules.dwellMs[ev.intent] ?? 2000;
      let at = {
        word: scene.words[ev.wordIndex]?.text ?? '',
        atMs: Math.round(ev.atMs),
      };
      if (dwell < minDwell) {
        hints.push({
          file,
          line: ev.line,
          ...at,
          kind: 'short',
          level: 'important',
          measure: `${seconds(dwell)} before next event (min ${seconds(minDwell)})`,
          suggestion: 'space out adjacent cues or drop a redundant cue',
        });
      }
      if (ev.waits) {
        pauseTotal += estimatePauseMs(ev);
        let prevWord = scene.words[ev.wordIndex - 1]?.text || '';
        if (!PHRASE_END_RE.test(prevWord)) {
          let near = nearestWord(
            scene.words,
            ev.wordIndex,
            (idx) => PHRASE_END_RE.test(scene.words[idx - 1]?.text || ''),
            rules.searchWords,
          );
          if (near >= 0) {
            hints.push({
              file,
              line: ev.line,
              ...at,
              kind: 'mid-phrase',
              level: 'hint',
              measure: `speech pause on "${scene.words[ev.wordIndex].text}" mid-phrase`,
              suggestion: `move before "${scene.words[near].text}" or mark wait:no`,
            });
          }
        }
      }
      let wordNorm = normalize(scene.words[ev.wordIndex]?.text, activeLocale);
      if (wordNorm && (wordNorm.length < 3 || STOP_WORDS.has(wordNorm))) {
        hints.push({
          file,
          line: ev.line,
          ...at,
          kind: 'weak-anchor',
          level: 'hint',
          measure: `anchored on service word "${scene.words[ev.wordIndex].text}"`,
          suggestion: 'anchor on the next content word',
        });
      }
      // Pressing one control again is the next step of a sequence, not a repeated highlight.
      let stepping = prevIntent === 'do' && ev.intent === 'do';
      let repeatRelation = stepping ? '' : sameZoneRelation(prevTarget, ev.target, resolveZone, activeLocale);
      if (repeatRelation) {
        hints.push({
          file,
          line: ev.line,
          ...at,
          kind: 'repeat-target',
          level: 'important',
          measure: repeatRelation === 'exact'
            ? `same target "${ev.target}" twice in a row`
            : `same zone twice in a row ("${prevTarget}" -> "${ev.target}")`,
          suggestion: 'combine cues or pick a distinct target',
        });
      }
      prevTarget = ev.target;
      prevIntent = ev.intent;
      if (ev.intent === runIntent) runCount += 1;
      else {
        runIntent = ev.intent;
        runCount = 1;
      }
      if (runCount === rules.monotonyRun) {
        hints.push({
          file,
          line: ev.line,
          ...at,
          kind: 'monotony',
          level: 'hint',
          measure: `${runCount} @${ev.intent} cues in a row`,
          suggestion: 'vary intent or remove repetitive highlights',
        });
      }
      if (resolveBlockPosition) {
        let pos = resolveBlockPosition(ev.target, activeLocale);
        if (pos) {
          if (prevPos && prevPos.page === pos.page && prevPos.index - pos.index >= rules.backtrackBlocks) {
            hints.push({
              file,
              line: ev.line,
              ...at,
              kind: 'backtrack',
              level: 'important',
              measure: `jumps back ${prevPos.index - pos.index} blocks on ${pos.page}`,
              suggestion: 'keep visual flow top-to-bottom where possible',
            });
          }
          if (pos.text) {
            let blockStems = stems(pos.text, activeLocale, rules.stemLength);
            let slice = scene.words.slice(
              Math.max(0, ev.wordIndex - rules.topicBeforeWords),
              Math.min(scene.words.length, ev.wordIndex + rules.topicAfterWords),
            ).map((w) => w.text).join(' ');
            let speechStems = stems(slice, activeLocale, rules.stemLength);
            let overlap = [...blockStems].some((stem) => speechStems.has(stem));
            if (blockStems.size && !overlap) {
              hints.push({
                file,
                line: ev.line,
                ...at,
                kind: 'off-topic',
                level: 'hint',
                measure: `nearby speech shares no stems with "${ev.target}"`,
                suggestion: 'verify anchor placement matches spoken phrase',
              });
            }
          }
          prevPos = pos;
        }
      }
    }

    if (pauseTotal > durationMs * rules.pauseShare) {
      hints.push({
        file,
        line: scene.heading,
        kind: 'pauses',
        level: 'important',
        measure: `${Math.round((pauseTotal / durationMs) * 100)}% of scene paused for gestures`,
        suggestion: 'use speechWait: explicit or wait:no on non-blocking cues',
      });
    }
    if (durationMs >= rules.sparseMinMs && entry.density < tourMedianDensity * rules.sparseFactor) {
      hints.push({
        file,
        line: scene.heading,
        kind: 'sparse',
        level: 'hint',
        measure: `${entry.density.toFixed(1)} events/min vs tour median ${tourMedianDensity.toFixed(1)}`,
        suggestion: 'add a visual anchor if a key element is mentioned',
      });
    }
  }

  return {
    locale: activeLocale,
    scenes: measured.map(({ id, file, durationMs, events, density, medianStepMs }) => ({
      id,
      file,
      durationMs,
      events: events.length,
      density: Number(density.toFixed(2)),
      medianStepMs: Math.round(medianStepMs),
    })),
    hints,
    tour: {
      medianStepMs: Math.round(tourMedianStepMs),
      medianDensity: Number(tourMedianDensity.toFixed(2)),
    },
  };
}

/**
 * @param {ReturnType<typeof analyzeTourRhythm>} report
 * @returns {string}
 */
export function formatRhythmReport(report) {
  let label = report.locale ? ` (${report.locale})` : '';
  let lines = [
    `Tour rhythm${label}: ${report.scenes.length} scenes, median step ${seconds(report.tour.medianStepMs)}, `
      + `median density ${report.tour.medianDensity} events/min`,
  ];
  for (let hint of report.hints) {
    lines.push(`  [${hint.level}] ${hint.file}:${hint.line}${hintPlace(hint)} (${hint.kind}): ${hint.measure} — ${hint.suggestion}`);
  }
  if (!report.hints.length) lines.push('  No rhythm hints.');
  return `${lines.join('\n')}\n`;
}
