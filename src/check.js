import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';

import { alignNarrationWords, readAlignedWords } from './align.js';
import { sha256Hex } from './hash.js';
import { parseShowMdV1, readShowMdFrontmatter } from './parser.js';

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

/**
 * @typedef {{ file: string, line: number, message: string }} CheckError
 */

/**
 * @param {string} lang
 * @param {readonly string[]} [locales]
 * @returns {string | null}
 */
export function localeFromLang(lang, locales = ['ru', 'en', 'es']) {
  let code = String(lang || '').split('-')[0].toLowerCase();
  return locales.includes(code) ? code : null;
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
 *   supportedLocales?: readonly string[],
 *   minGestureWindowMs?: number,
 *   minAlignedShare?: number,
 * }} options
 * @returns {{ errors: CheckError[], scenes: number, cues: number }}
 */
export function checkShowMdScene(text, {
  file,
  classifyTarget = () => ({ ok: true }),
  targetPage = defaultTargetPage,
  isPageRoute = defaultIsPageRoute,
  allowedDoActions = DEFAULT_DO_ACTIONS,
  allowedMediaModes = DEFAULT_MEDIA_MODES,
  supportedLocales = ['ru', 'en', 'es'],
  minGestureWindowMs = DEFAULT_MIN_GESTURE_WINDOW_MS,
  minAlignedShare = DEFAULT_MIN_ALIGNED_SHARE,
}) {
  let errors = [];
  let fail = (line, message) => errors.push({ file, line, message });
  let { frontmatter } = readShowMdFrontmatter(text);
  let lang = frontmatter.lang || '';
  let locale = localeFromLang(lang, supportedLocales);
  if (!locale) {
    fail(1, `scene lang "${lang}" is not in supported locales (${supportedLocales.join(', ')})`);
    return Object.freeze({ errors, scenes: 0, cues: 0 });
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
  checkSceneClip(scene, file, fail);
  if (scene.anchors.length) {
    checkSceneBudget(scene, file, locale, minGestureWindowMs, minAlignedShare, fail);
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
  let sorted = [...scene.anchors]
    .filter((anchor) => anchor.wordIndex < scene.words.length)
    .sort((a, b) => a.wordIndex - b.wordIndex);
  sorted.forEach((anchor, index) => {
    let startMs = timing.startMs[anchor.wordIndex];
    let next = sorted[index + 1];
    let nextMs = next ? timing.startMs[next.wordIndex] : aligned.endMs;
    let windowMs = nextMs - startMs;
    if (windowMs < minGestureWindowMs) {
      fail(
        anchor.line,
        `gesture budget: ${windowMs} ms until the next anchor or scene end, minimum ${minGestureWindowMs} ms`,
      );
    }
  });
}
