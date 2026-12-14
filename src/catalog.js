import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

import { SHOWMD_V1_VERSION, parseShowMdV1, readShowMdFrontmatter } from './parser.js';

export const SHOW_MAIN_FILE = 'main.show.md';
export const SHOW_DETAILS_FILE = 'details.show.md';
/** The shared part of a locale's tour, beside its scene folders. */
export const SHOW_FILE = 'show.md';
/** What a `show.md` may set for every scene of its locale. */
const SHARED_FIELDS = ['lang', 'narration', 'speechWait', 'setupWait', 'chat'];
const SHOW_COMMANDS = ['track', 'align', 'beats', 'scene'];
/** Performers every tour has: the tour's own presenter, and the whole cast at once. */
export const BUILT_IN_PERFORMERS = Object.freeze(['robot', 'all']);
const CAST_RE = /^@cast\s+([a-z][a-z0-9-]*)\s+(\S+)(\s+lead)?$/u;
const SCENE_DIR_RE = /^(\d{3})-([a-z0-9][a-z0-9-]*)$/u;

/**
 * @typedef {{ file: string, line: number, message: string }} CatalogError
 * @typedef {{
 *   locale: string,
 *   order: number,
 *   folder: string,
 *   id: string,
 *   mainFile: string,
 *   detailsFile: string | null,
 *   frontmatter: Record<string, string>,
 *   scene: any,
 *   detailsFrontmatter: Record<string, string> | null,
 *   details: any,
 * }} CatalogScene
 * @typedef {{
 *   file: string,
 *   frontmatter: Record<string, string>,
 *   track: string | null,
 *   align: string | null,
 *   beats: string | null,
 *   scene: string | null,
 *   cast: { id: string, avatar: string, lead: boolean }[],
 * }} CatalogShow
 */

/**
 * @param {string} rootDir
 * @returns {{
 *   scenes: CatalogScene[],
 *   shows: Object<string, CatalogShow>,
 *   skipped: string[],
 *   errors: CatalogError[],
 * }}
 */
export function readShowCatalog(rootDir) {
  let scenes = [];
  let skipped = [];
  let errors = [];
  let shows = {};
  for (let locale of listDirs(rootDir)) {
    let localeDir = join(rootDir, locale);
    let show = readShowFile(localeDir, join(locale, SHOW_FILE), errors);
    if (show) shows[locale] = show;
    let withShared = (frontmatter) => ({ ...sharedFrontmatter(show), ...frontmatter });
    let seenOrders = new Map();
    for (let folder of listDirs(localeDir)) {
      let match = SCENE_DIR_RE.exec(folder);
      if (folder.startsWith('_') || !match) {
        skipped.push(join(locale, folder));
        continue;
      }
      let order = Number(match[1]);
      let folderDir = join(localeDir, folder);
      let mainFile = join(folderDir, SHOW_MAIN_FILE);
      let label = join(locale, folder, SHOW_MAIN_FILE);
      if (!existsSync(mainFile)) {
        errors.push({ file: label, line: 1, message: `scene folder has no ${SHOW_MAIN_FILE}` });
        continue;
      }
      let main = parseShowMdV1(readFileSync(mainFile, 'utf8'));
      if (main.frontmatter.draft === 'true') {
        skipped.push(join(locale, folder));
        continue;
      }
      for (let error of main.errors) errors.push({ file: label, line: error.line, message: error.message });
      if (!main.scene) continue;
      if (main.scene.id !== match[2]) {
        errors.push({
          file: label,
          line: main.scene.heading,
          message: `scene id "${main.scene.id}" does not match folder "${match[2]}"`,
        });
      }
      if (seenOrders.has(order)) {
        errors.push({ file: label, line: 1, message: `order ${order} is also used by ${seenOrders.get(order)}` });
        continue;
      }
      seenOrders.set(order, folder);

      let detailsFile = join(folderDir, SHOW_DETAILS_FILE);
      let details = null;
      let detailsPath = null;
      if (existsSync(detailsFile)) {
        detailsPath = join(locale, folder, SHOW_DETAILS_FILE);
        details = parseShowMdV1(readFileSync(detailsFile, 'utf8'));
        for (let error of details.errors) {
          errors.push({ file: detailsPath, line: error.line, message: error.message });
        }
      }
      scenes.push({
        locale,
        order,
        folder,
        id: main.scene?.id ?? match[2],
        mainFile: label,
        detailsFile: detailsPath,
        frontmatter: withShared(main.frontmatter),
        scene: main.scene,
        detailsFrontmatter: details ? withShared(details.frontmatter) : null,
        details: details?.scene ?? null,
      });
    }
  }
  scenes.sort((a, b) => a.locale.localeCompare(b.locale) || a.order - b.order);
  errors.push(...untilErrors(scenes));
  return { scenes, shows, skipped, errors };
}

/** A click `until:<scene id>` holds until a later scene of its locale. */
function untilErrors(scenes) {
  return scenes.flatMap((own) => {
    let later = new Set(scenes
      .filter((item) => item.locale === own.locale && item.order > own.order)
      .map((item) => item.id));
    return [[own.mainFile, own.scene], [own.detailsFile, own.details]].flatMap(([file, scene]) => (
      (scene?.anchors ?? [])
        .filter(({ intent, options }) => intent === 'do' && options?.until && options.until !== 'turn-end')
        .filter(({ options }) => !later.has(options.until))
        .map(({ line, options }) => ({ file, line, message: `until:${options.until} names no later scene` }))
    ));
  });
}

/**
 * The front matter a `show.md` gives every scene of its locale.
 * @param {CatalogShow | null | undefined} show
 * @returns {Record<string, string>}
 */
export function sharedFrontmatter(show) {
  return Object.fromEntries(Object.entries(show?.frontmatter ?? {}).filter(([field]) => SHARED_FIELDS.includes(field)));
}

/** Reads `show.md`: front matter with the shared fields, then `@track`, `@align`, `@beats`, `@scene` and `@cast` lines. */
function readShowFile(localeDir, label, errors) {
  let path = join(localeDir, SHOW_FILE);
  if (!existsSync(path)) return null;
  let source = readFileSync(path, 'utf8').replace(/\r\n/gu, '\n');
  let { frontmatter, bodyStartLine, errors: headErrors } = readShowMdFrontmatter(source);
  let fail = (line, message) => errors.push({ file: label, line, message });
  for (let error of headErrors) fail(error.line, error.message);
  if (frontmatter.showmd !== SHOWMD_V1_VERSION) fail(1, `frontmatter must declare showmd: ${SHOWMD_V1_VERSION}`);
  let show = { file: label, frontmatter, track: null, align: null, beats: null, scene: null, cast: [] };
  source.split('\n').slice(bodyStartLine).forEach((text, index) => {
    if (!text.trim()) return;
    let line = bodyStartLine + index + 1;
    let [, id, avatar, lead] = CAST_RE.exec(text.trim()) ?? [];
    if (id) {
      if (BUILT_IN_PERFORMERS.includes(id)) fail(line, `"${id}" is built in and is not a @cast member`);
      else if (show.cast.some((member) => member.id === id)) fail(line, `"${id}" is already in the @cast`);
      else show.cast.push({ id, avatar, lead: Boolean(lead) });
      return;
    }
    let [, command, value] = /^@([a-z]+)\s+(\S+)$/u.exec(text.trim()) ?? [];
    if (SHOW_COMMANDS.includes(command)) show[command] = value;
    else fail(line, `expected one of ${[...SHOW_COMMANDS, 'cast'].map((name) => `@${name}`).join(', ')}`);
  });
  if (show.cast.length && show.cast.filter((member) => member.lead).length !== 1) {
    fail(1, 'one @cast member is the lead');
  }
  if (Boolean(show.track) !== Boolean(show.align)) fail(1, '@track and @align go together');
  return show;
}

/**
 * @param {string} rootDir
 * @returns {string[]}
 */
export function listCatalogShowFiles(rootDir) {
  let files = [];
  for (let locale of listDirs(rootDir)) {
    let localeDir = join(rootDir, locale);
    for (let folder of listDirs(localeDir)) {
      if (folder.startsWith('_') || !SCENE_DIR_RE.test(folder)) continue;
      let mainFile = join(localeDir, folder, SHOW_MAIN_FILE);
      if (existsSync(mainFile)) files.push(mainFile);
      let detailsFile = join(localeDir, folder, SHOW_DETAILS_FILE);
      if (existsSync(detailsFile)) files.push(detailsFile);
    }
  }
  return files.sort();
}

function listDirs(dir) {
  if (!existsSync(dir)) return [];
  return readdirSync(dir).filter((name) => statSync(join(dir, name)).isDirectory()).sort();
}
