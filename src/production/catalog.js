// The production catalog: a versioned index of traits, presets, effects, checks and recipes. It does not repeat the
// skills or the code: each item points at the skill rule that explains it (`knowledge`) and at the code that
// implements it (`code`), and records only what neither holds: status, version, the stages it helps with, profile
// values that differ from a library default, and check severities. Projects pin exact item versions in their
// workspace lock, so publishing a new version never changes a project underneath it.

import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

import { AVATAR_EFFECTS } from '../avatar/effects.js';

export const CATALOG_SCHEMA = 'robla-catalog-item';
export const CATALOG_KINDS = Object.freeze(['trait', 'preset', 'effect', 'check', 'recipe']);
/** Only `approved` items may become defaults; the others are offered with their status shown. */
export const CATALOG_STATUSES = Object.freeze(['experimental', 'trial', 'approved', 'deprecated']);
export const SEVERITIES = Object.freeze(['hard', 'gate', 'advisory']);
/** The production stages of the rigging skill (RULE STAGES 1-8). Guidance, not a sequence. */
export const STAGES = Object.freeze({
  S1: 'Concept and master',
  S2: 'Reference tree and layer plan',
  S3: 'Layers: generate, cut, register, merge',
  S4: 'Rig, physics, parallax and effects',
  S5: 'Tool acceptance',
  S6: 'Engine behaviour',
  S7: 'Owner approval',
  S8: 'Tour integration and publish',
});

const ITEM_KEYS = ['schema', 'version', 'id', 'itemVersion', 'kind', 'status', 'title', 'summary', 'stages', 'traits',
  'defaults', 'checkSeverity', 'severity', 'threshold', 'knowledge', 'code', 'evidence', 'worksWell', 'knownFailures',
  'supersedes', 'effect', 'rigTemplate', 'method'];
const SEMVER = /^\d+\.\d+\.\d+$/;
const ID = /^(trait|preset|effect|check|recipe)\/[a-z0-9.-]+(\/[a-z0-9.-]+)?$/;

const isText = (value) => typeof value === 'string' && value.length > 0;

/**
 * @param {any} item
 * @returns {{ valid: boolean, errors: string[] }}
 */
export function validateCatalogItem(item) {
  let errors = [];
  let label = `catalog item "${item?.id}"`;
  if (!item || typeof item !== 'object') return { valid: false, errors: ['catalog item must be an object'] };
  if (item.schema !== CATALOG_SCHEMA || item.version !== 1) errors.push(`${label}: schema must be "${CATALOG_SCHEMA}" version 1`);
  if (!ID.test(item.id ?? '')) errors.push(`${label}: id must be <kind>/<name>`);
  if (!CATALOG_KINDS.includes(item.kind) || !item.id?.startsWith(`${item.kind}/`)) errors.push(`${label}: kind must match the id prefix`);
  if (!SEMVER.test(item.itemVersion ?? '')) errors.push(`${label}: itemVersion must be x.y.z`);
  if (!CATALOG_STATUSES.includes(item.status)) errors.push(`${label}: status must be one of ${CATALOG_STATUSES.join(', ')}`);
  if (!isText(item.title) || !isText(item.summary)) errors.push(`${label}: needs a title and a summary`);
  for (let key of Object.keys(item)) {
    if (!ITEM_KEYS.includes(key)) errors.push(`${label}: unknown key "${key}"`);
  }
  if (item.stages !== undefined && !(Array.isArray(item.stages) && item.stages.every((stage) => Object.hasOwn(STAGES, stage)))) {
    errors.push(`${label}: stages must name ${Object.keys(STAGES).join(', ')}`);
  }
  if (!(Array.isArray(item.knowledge) && item.knowledge.every((ref) => isText(ref?.doc) && isText(ref?.anchor)))) {
    errors.push(`${label}: knowledge must list { doc, anchor } references`);
  }
  if (item.kind === 'check' && !SEVERITIES.includes(item.severity)) errors.push(`${label}: a check needs a severity (${SEVERITIES.join(', ')})`);
  if (item.checkSeverity !== undefined) {
    for (let [check, severity] of Object.entries(item.checkSeverity)) {
      if (!check.startsWith('check/') || !SEVERITIES.includes(severity)) errors.push(`${label}: checkSeverity maps check ids to a severity`);
    }
  }
  if (item.kind === 'effect' && !Object.hasOwn(AVATAR_EFFECTS, item.effect)) errors.push(`${label}: effect must name a kind of the engine registry`);
  if (item.kind === 'preset' && !(Array.isArray(item.traits) && item.traits.every((ref) => /^trait\/.+@\d+\.\d+\.\d+$/.test(ref)))) {
    errors.push(`${label}: a preset lists traits as trait/<name>@x.y.z`);
  }
  return { valid: errors.length === 0, errors };
}

const walk = (folder) => readdirSync(folder).flatMap((name) => {
  let path = join(folder, name);
  if (statSync(path).isDirectory()) return walk(path);
  return name.endsWith('.json') ? [path] : [];
});

/**
 * Loads every item version under a catalog folder (`<kind>s/<name>@<version>.json`). Effect items get the engine's
 * parameter schema attached, so the catalog never copies it.
 *
 * @param {string} folder
 * @returns {{ items: any[], errors: string[], get: (id: string, version?: string) => any, versions: (id: string) => string[] }}
 */
export function loadCatalog(folder) {
  let items = [];
  let errors = [];
  for (let file of walk(folder).filter((path) => !relative(folder, path).startsWith('proposals'))) {
    let item;
    try {
      item = JSON.parse(readFileSync(file, 'utf8'));
    } catch (error) {
      errors.push(`${relative(folder, file)}: ${error.message}`);
      continue;
    }
    let checked = validateCatalogItem(item);
    errors.push(...checked.errors.map((error) => `${relative(folder, file)}: ${error}`));
    if (!checked.valid) continue;
    if (item.kind === 'effect') item = { ...item, engine: AVATAR_EFFECTS[item.effect] };
    items.push(item);
  }
  let seen = new Set();
  for (let item of items) {
    let key = `${item.id}@${item.itemVersion}`;
    if (seen.has(key)) errors.push(`${key}: published twice`);
    seen.add(key);
  }
  for (let item of items.filter((entry) => entry.kind === 'preset')) {
    for (let ref of item.traits) {
      let [id, version] = ref.split('@');
      if (!items.some((entry) => entry.id === id && entry.itemVersion === version)) errors.push(`${item.id}@${item.itemVersion}: unknown trait ${ref}`);
    }
  }
  let versions = (id) => items.filter((item) => item.id === id).map((item) => item.itemVersion).sort(compareVersions);
  let get = (id, version) => {
    let wanted = version ?? versions(id).at(-1);
    return items.find((item) => item.id === id && item.itemVersion === wanted) ?? null;
  };
  return { items, errors, get, versions };
}

/** Orders two x.y.z versions. */
export function compareVersions(a, b) {
  let [x, y] = [a, b].map((version) => version.split('.').map(Number));
  for (let i = 0; i < 3; i += 1) {
    if (x[i] !== y[i]) return x[i] - y[i];
  }
  return 0;
}

/**
 * Items that fit a query, newest version of each id, approved first. Deprecated items are left out unless asked.
 *
 * @param {ReturnType<typeof loadCatalog>} catalog
 * @param {{ stage?: string, kind?: string, traits?: string[], text?: string, status?: string[] }} query
 */
export function searchCatalog(catalog, { stage, kind, traits, text, status } = {}) {
  let latest = new Map();
  for (let item of catalog.items) {
    let known = latest.get(item.id);
    if (!known || compareVersions(item.itemVersion, known.itemVersion) > 0) latest.set(item.id, item);
  }
  let words = text?.toLowerCase().split(/\s+/).filter(Boolean) ?? [];
  let rank = (item) => CATALOG_STATUSES.length - CATALOG_STATUSES.indexOf(item.status) + (item.status === 'approved' ? 10 : 0);
  return [...latest.values()]
    .filter((item) => (status ? status.includes(item.status) : item.status !== 'deprecated'))
    .filter((item) => !kind || item.kind === kind)
    .filter((item) => !stage || !item.stages || item.stages.includes(stage))
    .filter((item) => !traits?.length || item.kind !== 'preset' || traits.every((trait) => item.traits.some((ref) => ref.startsWith(`${trait}@`))))
    .filter((item) => words.every((word) => `${item.id} ${item.title} ${item.summary}`.toLowerCase().includes(word)))
    .sort((a, b) => rank(b) - rank(a) || a.id.localeCompare(b.id));
}

/**
 * What changes between two versions of an item, key by key.
 *
 * @returns {Array<{ key: string, from: any, to: any }>}
 */
export function diffCatalogItem(catalog, id, fromVersion, toVersion) {
  let [from, to] = [catalog.get(id, fromVersion), catalog.get(id, toVersion)];
  if (!from || !to) throw new Error(`catalog: ${id} has no version ${from ? toVersion : fromVersion}`);
  let keys = new Set([...Object.keys(from), ...Object.keys(to)]);
  return [...keys].filter((key) => key !== 'engine' && JSON.stringify(from[key]) !== JSON.stringify(to[key]))
    .map((key) => ({ key, from: from[key], to: to[key] }));
}

/**
 * The severity of each check for a project: the check's own severity, raised or lowered by the locked traits and
 * presets that name it.
 *
 * @param {ReturnType<typeof loadCatalog>} catalog
 * @param {Record<string, string>} lock item id -> pinned version
 * @returns {Map<string, { severity: string, from: string }>}
 */
export function checkSeverities(catalog, lock) {
  let severities = new Map();
  for (let item of catalog.items.filter((entry) => entry.kind === 'check' && entry.itemVersion === (lock[entry.id] ?? catalog.versions(entry.id).at(-1)))) {
    severities.set(item.id, { severity: item.severity, from: `${item.id}@${item.itemVersion}` });
  }
  for (let [id, version] of Object.entries(lock)) {
    let item = catalog.get(id, version);
    for (let [check, severity] of Object.entries(item?.checkSeverity ?? {})) {
      if (severities.get(check)?.severity === 'hard') continue;
      severities.set(check, { severity, from: `${id}@${version}` });
    }
  }
  return severities;
}
