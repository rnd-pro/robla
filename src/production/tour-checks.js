// The tour checks of stage S8: robla's own ShowMD check (`robla check`) and static rhythm analysis (`robla rhythm`)
// run on a tour that uses the character, as findings of catalog checks. The project's severities and waivers judge
// them like the avatar's findings; a rhythm hint the analysis rates below important never blocks.

import { existsSync, statSync } from 'node:fs';
import { isAbsolute, relative, resolve } from 'node:path';

import { checkShowCatalog } from '../check.js';
import { readShowCatalog } from '../catalog.js';
import { analyzeTourRhythm } from '../rhythm.js';
import { judgeFindings } from './workspace.js';

/** The check of a tour's ShowMD files: syntax, targets, audio, alignment, gesture budget and overlaps. */
export const TOUR_VALID_CHECK = 'tour.valid';
/** The rhythm checks, one per kind of hint `analyzeTourRhythm` gives. */
export const tourRhythmCheck = (kind) => `tour.rhythm.${kind}`;

/**
 * The scenes folder of a linked tour, resolved against the character folder, and how the workspace records it:
 * relative inside the character folder, absolute outside it.
 *
 * @param {string} folder the character folder
 * @param {string} scenes a scenes folder, absolute or relative to the character folder
 */
export function tourPath(folder, scenes) {
  let root = resolve(folder, scenes);
  let inside = relative(folder, root) || '.';
  return {
    root,
    recorded: inside.startsWith('..') || isAbsolute(inside) ? root : inside,
  };
}

/**
 * Refuses a folder that is not a ShowMD catalog with scenes in the locale.
 *
 * @param {string} root
 * @param {string} locale
 */
export function assertTour(root, locale) {
  if (!existsSync(root) || !statSync(root).isDirectory()) throw new Error(`no tour folder ${root}`);
  let { scenes } = readShowCatalog(root);
  let found = scenes.filter((scene) => !locale || scene.locale === locale);
  if (!found.length) throw new Error(`no ShowMD scenes${locale ? ` in locale ${locale}` : ''} under ${root}`);
}

/**
 * The findings of one tour, with check ids without the `check/` prefix. The subject is the scene file and line, so a
 * waiver can cover one place; `hint` marks rhythm findings the analysis does not rate important.
 *
 * @param {string} root the scenes folder
 * @param {string} [locale] empty: the tour's only locale, or English
 */
export function tourFindings(root, locale = '') {
  let findings = [];
  let rhythm = null;
  try {
    rhythm = analyzeTourRhythm({
      root,
      locale,
    });
  } catch (error) {
    findings.push({
      check: TOUR_VALID_CHECK,
      subject: null,
      message: `rhythm analysis failed: ${error.message}`,
      hint: false,
    });
  }
  let checked = checkShowCatalog(root, {
    locale: rhythm?.locale ?? locale,
  });
  for (let error of checked.errors) {
    let file = isAbsolute(error.file) ? relative(root, error.file) : error.file;
    findings.push({
      check: TOUR_VALID_CHECK,
      subject: `${file}:${error.line}`,
      message: error.message,
      hint: false,
    });
  }
  for (let hint of rhythm?.hints ?? []) {
    let place = hint.word && !hint.measure.includes(`"${hint.word}"`) ? ` on "${hint.word}"` : '';
    let time = hint.atMs === undefined ? '' : ` ${hint.word ? 'at' : 'from'} ${(hint.atMs / 1000).toFixed(1)}s`;
    findings.push({
      check: tourRhythmCheck(hint.kind),
      subject: `${hint.file}:${hint.line}`,
      message: `${hint.measure}${place}${time}: ${hint.suggestion}`,
      hint: hint.level !== 'important',
    });
  }
  return {
    locale: rhythm?.locale ?? locale,
    files: checked.files,
    cues: checked.cues,
    sceneCount: rhythm?.scenes.length ?? 0,
    medianStepMs: rhythm?.tour.medianStepMs ?? null,
    medianDensity: rhythm?.tour.medianDensity ?? null,
    findings,
  };
}

/**
 * Judges a tour's findings for a project: severities and waivers as for every check, and a rhythm hint lowered to
 * advisory unless the project makes its check hard.
 *
 * @param {any} workspace
 * @param {ReturnType<typeof tourFindings>['findings']} findings
 * @param {Map<string, { severity: string, from: string }>} severities
 */
export function judgeTourFindings(workspace, findings, severities) {
  let judged = judgeFindings(workspace, findings, severities);
  return judged.map((result, index) => (findings[index].hint && result.severity !== 'hard' ? {
    ...result,
    severity: 'advisory',
    blocking: false,
  } : result));
}
