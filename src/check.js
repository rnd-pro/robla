import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';

import {
  DEFAULT_WORDS_PER_MINUTE,
  alignNarrationWords,
  estimateNarrationTimings,
  readAlignedWords,
} from './align.js';
import { compileShowCatalog } from './compile.js';
import { buildTimeline } from './player/schedule.js';
import { BUILT_IN_PERFORMERS, readShowCatalog, sharedFrontmatter } from './catalog.js';
import { sha256Hex } from './hash.js';
import { SHOWMD_V1_NARRATION_MODES, parseShowMdV1, readShowMdFrontmatter } from './parser.js';

export const DEFAULT_DO_ACTIONS = Object.freeze(['click']);
export const DEFAULT_MEDIA_MODES = Object.freeze([
  'gallery',
  'spinner',
  'video',
  'play',
  'pause',
  'focus',
]);
export const DEFAULT_MIN_GESTURE_WINDOW_MS = 800;
export const DEFAULT_MIN_ALIGNED_SHARE = 0.75;

const PRIMARY_LANG_RE = /^[a-z]{2,3}$/u;

/**
 * @typedef {{ file: string, line: number, message: string }} CheckError
 */

/**
 * Extracts and validates the BCP-47 primary language subtag.
 * When `locales` is provided, restricts the result to that allowlist.
 * @param {string} lang
 * @param {readonly string[] | null} [locales]
 * @returns {string | null}
 */
export function localeFromLang(lang, locales = null) {
  let code = String(lang || '').split('-')[0].toLowerCase();
  if (!PRIMARY_LANG_RE.test(code)) return null;
  if (Array.isArray(locales)) return locales.includes(code) ? code : null;
  return code;
}

/**
 * @param {string} text
 * @param {{
 *   file: string,
 *   classifyTarget?: (target: string, locale: string) => { ok: boolean, message?: string },
 *   targetPage?: (target: string) => string | null,
 *   isPageRoute?: (target: string) => boolean,
 *   allowedDoActions?: readonly string[],
 *   allowedMediaModes?: readonly string[],
 *   supportedLocales?: readonly string[] | null,
 *   minGestureWindowMs?: number,
 *   minAlignedShare?: number,
 *   shared?: Record<string, string>,
 * }} options `shared` is the front matter of the locale's `show.md`
 * @returns {{ errors: CheckError[], scenes: number, cues: number }}
 */
export function checkShowMdScene(text, {
  file,
  classifyTarget = () => ({ ok: true }),
  targetPage = defaultTargetPage,
  isPageRoute = defaultIsPageRoute,
  allowedDoActions = DEFAULT_DO_ACTIONS,
  allowedMediaModes = DEFAULT_MEDIA_MODES,
  supportedLocales = null,
  minGestureWindowMs = DEFAULT_MIN_GESTURE_WINDOW_MS,
  minAlignedShare = DEFAULT_MIN_ALIGNED_SHARE,
  requireAudio = false,
  wordsPerMinute = DEFAULT_WORDS_PER_MINUTE,
  shared = {},
}) {
  let errors = [];
  let fail = (line, message) => errors.push({ file, line, message });
  let frontmatter = { ...shared, ...readShowMdFrontmatter(text).frontmatter };
  let lang = frontmatter.lang || '';
  let locale = localeFromLang(lang, supportedLocales);
  if (!locale) {
    let expected = Array.isArray(supportedLocales)
      ? `is not in supported locales (${supportedLocales.join(', ')})`
      : 'must be a valid BCP-47 language tag (e.g. en-US, ru-RU)';
    fail(1, `scene lang "${lang}" ${expected}`);
    return Object.freeze({ errors, scenes: 0, cues: 0 });
  }
  let declaredNarration = frontmatter.narration || '';
  if (declaredNarration && !SHOWMD_V1_NARRATION_MODES.includes(declaredNarration)) {
    fail(
      1,
      `unknown narration mode "${declaredNarration}" (expected ${SHOWMD_V1_NARRATION_MODES.join(', ')})`,
    );
  }
  let { scene, errors: syntaxErrors } = parseShowMdV1(text);
  for (let error of syntaxErrors) fail(error.line, error.message);
  if (!scene) return Object.freeze({ errors: errors.sort((a, b) => a.line - b.line), scenes: 0, cues: 0 });

  for (let anchor of scene.anchors) {
    let argumentError = checkArgumentValue(anchor.intent, anchor.argument, allowedDoActions, allowedMediaModes);
    if (argumentError) fail(anchor.line, argumentError);
    if (!anchor.target.startsWith('"')) {
      let verdict = classifyTarget(anchor.target, locale);
      if (!verdict.ok) fail(anchor.line, verdict.message || `unknown target "${anchor.target}"`);
    } else if (!/^"[^"\s]+"$/u.test(anchor.target)) {
      fail(anchor.line, `malformed quoted selector ${anchor.target}`);
    }
  }
  checkScenePages(scene, targetPage, isPageRoute, fail);
  let hasAudioRef = Boolean(scene.audio || scene.align);
  let modeConflict = (declaredNarration === 'text' || declaredNarration === 'tts') && hasAudioRef;
  if (modeConflict) {
    fail(
      scene.audio?.line || scene.align?.line || scene.heading,
      `narration: ${declaredNarration} cannot be combined with @audio or @align`,
    );
  }
  let usesAudio = Boolean(hasAudioRef || requireAudio || declaredNarration === 'audio');
  if (usesAudio && !modeConflict) {
    checkSceneClip(scene, file, fail);
    if (scene.anchors.length || hasAudioRef || requireAudio) {
      checkSceneBudget(scene, file, locale, minGestureWindowMs, minAlignedShare, fail);
    }
  } else if (!modeConflict && scene.anchors.length) {
    checkEstimatedSceneBudget(scene, minGestureWindowMs, wordsPerMinute, fail);
  }
  let sorted = errors.sort((a, b) => a.line - b.line);
  return Object.freeze({ errors: sorted, scenes: 1, cues: scene.anchors.length });
}

function defaultTargetPage(target) {
  let projectMatch = /^projects\/([a-z0-9-]+)$/u.exec(target)
    || /^article\.([a-z0-9-]+)\./u.exec(target)
    || /^media\/([a-z0-9-]+)\//u.exec(target);
  if (projectMatch) return `projects/${projectMatch[1]}`;
  let dirMatch = /^directions\/([a-z0-9-]+)$/u.exec(target)
    || /^direction\.([a-z0-9-]+)\./u.exec(target);
  if (dirMatch) return `directions/${dirMatch[1]}`;
  return null;
}

function defaultIsPageRoute(target) {
  return /^(projects|directions)\/[a-z0-9-]+$/u.test(target);
}

function checkScenePages(scene, targetPage, isPageRoute, fail) {
  let anchors = [...scene.anchors].sort((a, b) => a.wordIndex - b.wordIndex || a.line - b.line);
  let page = anchors[0] ? targetPage(anchors[0].target) : null;
  for (let anchor of anchors.slice(1)) {
    let target = targetPage(anchor.target);
    if (anchor.intent === 'go') {
      page = isPageRoute(anchor.target) ? target : null;
      continue;
    }
    if (page && target && target !== page) {
      fail(
        anchor.line,
        `${anchor.target} is on page ${target}, the scene is on ${page}: put <!-- @go ${target} --> before it`,
      );
    }
  }
}

function checkArgumentValue(intent, argument, allowedDoActions, allowedMediaModes) {
  if (intent === 'do') {
    return allowedDoActions.includes(argument) ? '' : `unknown @do action "${argument}"`;
  }
  if (intent === 'media') {
    return allowedMediaModes.includes(argument) ? '' : `unknown @media mode "${argument}"`;
  }
  return '';
}

function checkSceneClip(scene, file, fail) {
  if (!scene.audio) return;
  let audioFile = resolve(dirname(file), scene.audio.path);
  let manifestFile = join(dirname(dirname(audioFile)), 'manifest.json');
  if (!existsSync(manifestFile)) {
    fail(scene.audio.line, `manifest.json not found next to the clip: ${scene.audio.path}`);
    return;
  }
  let clips = readManifestClips(manifestFile);
  let clip = clips.find((item) => item.id === scene.id);
  if (!clip) {
    fail(scene.audio.line, `manifest.json has no clip "${scene.id}"`);
    return;
  }
  let spoken = scene.words.map((word) => word.text).join(' ');
  let digest = sha256Hex(spoken);
  if (clip.speechSha256 !== digest) {
    fail(scene.heading, 'narration text differs from the recorded clip: re-record the scene or revert the text');
  }
}

function readManifestClips(file) {
  try {
    let json = JSON.parse(readFileSync(file, 'utf8'));
    return Array.isArray(json?.clips) ? json.clips : [];
  } catch {
    return [];
  }
}

function checkEstimatedSceneBudget(scene, minGestureWindowMs, wordsPerMinute, fail) {
  let estimated = estimateNarrationTimings(scene.words, { wordsPerMinute });
  let startMs = estimated.words.map((word) => word.startMs);
  checkAnchorWindows(scene, startMs, estimated.durationMs, minGestureWindowMs, fail);
}

function checkAnchorWindows(scene, startMs, endMs, minGestureWindowMs, fail) {
  let sorted = [...scene.anchors]
    .filter((anchor) => anchor.wordIndex < scene.words.length)
    .sort((a, b) => a.wordIndex - b.wordIndex);
  sorted.forEach((anchor, index) => {
    let anchorStartMs = startMs[anchor.wordIndex];
    let next = sorted[index + 1];
    let nextMs = next ? startMs[next.wordIndex] : endMs;
    let windowMs = nextMs - anchorStartMs;
    if (windowMs < minGestureWindowMs) {
      fail(
        anchor.line,
        `gesture budget: ${windowMs} ms until the next anchor or scene end, minimum ${minGestureWindowMs} ms`,
      );
    }
  });
}

function checkSceneBudget(scene, file, locale, minGestureWindowMs, minAlignedShare, fail) {
  if (!scene.audio) fail(scene.heading, 'scene with cues needs an @audio line');
  if (!scene.align) {
    fail(scene.heading, 'scene with cues needs an @align line');
    return;
  }
  let alignFile = resolve(dirname(file), scene.align.path);
  if (!existsSync(alignFile)) {
    fail(scene.align.line, `@align file not found: ${scene.align.path}`);
    return;
  }
  let aligned = readAlignedWords(alignFile);
  if (!aligned) {
    fail(scene.align.line, '@align file is not a valid aligned-sequence JSON with turns[].words');
    return;
  }
  let timing = alignNarrationWords(scene.words, aligned.words, locale);
  if (timing.paired < scene.words.length * minAlignedShare) {
    fail(
      scene.align.line,
      `narration matches ${timing.paired} of ${scene.words.length} aligned words, `
        + `minimum ${Math.ceil(scene.words.length * minAlignedShare)}`,
    );
    return;
  }
  checkAnchorWindows(scene, timing.startMs, aligned.endMs, minGestureWindowMs, fail);
}

/**
 * Overlapping presenter gestures are a script defect: the author moves the cue or its anchor word.
 * The check needs measured narration, so it runs only when every turn of the locale has audio.
 * @param {string} root
 * @param {string} locale
 * @returns {Array<{ file: string, line: number, message: string }>}
 */
function gestureCollisionErrors(root, locale) {
  let result = compileShowCatalog({ root, locale });
  // A show.md track, cast and stage scene are checked against the scenes only here, so their mismatches are reported too.
  if (result.errors.length || !result.project) {
    let show = readShowCatalog(root).shows[locale];
    return show?.track || show?.cast.length || show?.scene ? result.errors : [];
  }
  let turns = result.project.cells.filter((cell) => cell.kind === 'narration').map((cell) => cell.turn.id);
  if (!turns.length || !turns.every((id) => result.timings[id])) return [];
  let timeline;
  // The page of a `@cast` tour has two hands: the robot's, and the one wand every member draws with.
  let handOf = result.project.cast
    ? (turn) => (BUILT_IN_PERFORMERS.includes(turn.persona) ? 'robot' : 'wand')
    : undefined;
  try {
    timeline = buildTimeline(result.project, { timings: result.timings, handOf });
  } catch (error) {
    return [{ file: locale, line: 1, message: `cue timing cannot be resolved against the recording: ${error.message}` }];
  }
  return timeline.collisions.map(({ after, overlapMs }) => {
    // A scroll is a separate cell of the cue that owns it; both report the cue's line.
    let source = result.cellSources[after.cellId.replace(/:scroll$/u, '')] ?? { file: locale, line: 1 };
    return {
      file: source.file,
      line: source.line,
      message: `presenter gesture overlaps the previous one by ${overlapMs} ms; move the cue to a later word`
        + ' or shorten the marker before it',
    };
  });
}

/**
 * Validates an entire ShowMD v1 catalog directory (both catalog structure and every active scene file).
 * @param {string} rootDir
 * @param {{
 *   locale?: string,
 *   classifyTarget?: (target: string, locale: string) => { ok: boolean, message?: string },
 *   targetPage?: (target: string) => string | null,
 *   isPageRoute?: (target: string) => boolean,
 *   allowedDoActions?: readonly string[],
 *   allowedMediaModes?: readonly string[],
 *   supportedLocales?: readonly string[] | null,
 *   minGestureWindowMs?: number,
 *   minAlignedShare?: number,
 * }} [options]
 * @returns {{ errors: CheckError[], files: number, scenes: number, cues: number, skipped: string[] }}
 */
export function checkShowCatalog(rootDir, options = {}) {
  let root = resolve(rootDir);
  if (!existsSync(root)) {
    return Object.freeze({
      errors: [{ file: rootDir, line: 1, message: `catalog directory not found: ${rootDir}` }],
      files: 0,
      scenes: 0,
      cues: 0,
      skipped: [],
    });
  }
  let catalog = readShowCatalog(root);
  let localeFilter = options.locale || '';
  let seen = new Set();
  let errors = [];
  let pushUnique = (error) => {
    let key = `${error.file}:${error.line}:${error.message}`;
    if (seen.has(key)) return;
    seen.add(key);
    errors.push(error);
  };

  let checkedFiles = new Set();
  for (let error of catalog.errors) {
    if (
      localeFilter
      && !error.file.startsWith(`${localeFilter}/`)
      && !error.file.startsWith(`${localeFilter}\\`)
    ) continue;
    if (error.file.endsWith('.show.md')) checkedFiles.add(error.file);
    pushUnique(error);
  }

  let matchedScenes = localeFilter
    ? catalog.scenes.filter((entry) => entry.locale === localeFilter)
    : catalog.scenes;

  let scenes = 0;
  let cues = 0;
  for (let entry of matchedScenes) {
    let relFiles = [entry.mainFile];
    if (entry.detailsFile) relFiles.push(entry.detailsFile);
    for (let relFile of relFiles) {
      checkedFiles.add(relFile);
      let absFile = join(root, relFile);
      let checked = checkShowMdScene(readFileSync(absFile, 'utf8'), {
        ...options,
        file: absFile,
        shared: sharedFrontmatter(catalog.shows[entry.locale]),
      });
      scenes += checked.scenes;
      cues += checked.cues;
      for (let error of checked.errors) {
        pushUnique({ file: relFile, line: error.line, message: error.message });
      }
    }
  }

  let files = checkedFiles.size;
  if (files === 0 && errors.length === 0) {
    let detail = localeFilter ? ` for locale "${localeFilter}"` : '';
    pushUnique({ file: rootDir, line: 1, message: `no active ShowMD scenes found${detail}` });
  }

  if (errors.length === 0) {
    for (let locale of new Set(matchedScenes.map((entry) => entry.locale))) {
      for (let error of gestureCollisionErrors(root, locale)) pushUnique(error);
    }
  }

  return Object.freeze({
    errors,
    files,
    scenes,
    cues,
    skipped: catalog.skipped,
  });
}
