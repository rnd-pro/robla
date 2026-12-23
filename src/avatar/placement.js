// How a page presents a standing avatar: the settings `standAvatar` (layout.js) reads beside the avatar's anatomy (its
// stance, measured from the rig) and the page's layout. Settings are plain JSON, resolved in layers: engine defaults,
// then a context profile, then the avatar's own overrides, the scene's overrides and the overrides active at a time
// of the scene. Pure (no DOM), apart from reading and saving overrides in the browser's local storage.

/** Share of the free height kept clear above the head's reach (the default `clearance`). */
export const STAND_CLEARANCE = 0.04;
/** Share of the box width kept clear beside the head's reach when the sides are cropped (the default `margin`). */
export const STAND_MARGIN = 0.04;
/** How far `crop` may enlarge a figure around its eyes past the size that shows its whole width (`maxZoom`). */
export const STAND_MAX_ZOOM = 2;
/** The smallest size `adaptive` gives a figure, as a share of the size `head-top` gives it (`minScale`, a trial value). */
export const ADAPTIVE_MIN_SCALE = 0.85;
/** How far below its target `adaptive` may put the eyes, as a share of the free height (`eyeDeviation`, a trial value). */
export const ADAPTIVE_EYE_DEVIATION = 0.25;

/**
 * Horizontal fits: `contain` keeps the whole width of the avatar's region in the box; `crop` enlarges the figure
 * around its eyes and lets shoulders and body pass the sides.
 */
export const PLACEMENT_FITS = Object.freeze(['contain', 'crop']);

/**
 * Vertical anchors: `bottom` stands the region's bottom on the line; `stand` does too, with the page's eye floor and
 * the line it may rise to (a tour's stand hidden behind its content); `head-top` puts the top of the head's reach at
 * the clearance under the top of the free region; `eye-line` puts the eyes at `eyeTarget` of the free region;
 * `adaptive` (Adaptive Eye Line) aims the eyes at that target without making the figure smaller than `minScale` of
 * its `head-top` size, and lets the eyes sit lower, at most `eyeDeviation`, where its head would not fit otherwise;
 * `center` puts the middle of the region at the middle of the free region; `top` puts the top of the region on the top
 * edge of the stage, for a figure that hangs from above.
 */
export const PLACEMENT_ANCHORS = Object.freeze(['bottom', 'stand', 'head-top', 'eye-line', 'adaptive', 'center', 'top']);

/** The numeric settings, their bounds and editor steps. */
export const PLACEMENT_TUNING = Object.freeze({
  // Eyes, as a share of the free region's height from its top (`eye-line`).
  eyeTarget: Object.freeze({
    min: 0.2,
    max: 0.8,
    step: 0.01,
  }),
  // Room above the head's reach, as a share of the free height.
  clearance: Object.freeze({
    min: 0,
    max: 0.2,
    step: 0.005,
  }),
  // The line moved up (positive) or down (negative), as a share of the free height.
  bottomOffset: Object.freeze({
    min: -0.3,
    max: 0.3,
    step: 0.01,
  }),
  // The size, times the size the box and the page allow; the head's clearance still holds.
  scale: Object.freeze({
    min: 0.5,
    max: 1.5,
    step: 0.01,
  }),
  // The zoom limit of `crop`.
  maxZoom: Object.freeze({
    min: 1,
    max: 3,
    step: 0.05,
  }),
  // Room beside the head's reach in `crop`, as a share of the box width.
  margin: Object.freeze({
    min: 0,
    max: 0.2,
    step: 0.005,
  }),
  // The smallest size of `adaptive`, times the size of `head-top`.
  minScale: Object.freeze({
    min: 0.5,
    max: 1,
    step: 0.01,
  }),
  // How far below the target `adaptive` may put the eyes, as a share of the free height.
  eyeDeviation: Object.freeze({
    min: 0,
    max: 0.5,
    step: 0.01,
  }),
});

/**
 * @typedef {{
 *   fit: 'contain' | 'crop',
 *   anchor: 'bottom' | 'stand' | 'head-top' | 'eye-line' | 'adaptive' | 'center' | 'top',
 *   eyeTarget: number,
 *   clearance: number,
 *   bottomOffset: number,
 *   scale: number,
 *   maxZoom: number,
 *   margin: number,
 *   minScale: number,
 *   eyeDeviation: number,
 *   headGuard: boolean,
 * }} PlacementSettings
 */

/** @type {Readonly<PlacementSettings>} */
export const PLACEMENT_DEFAULTS = Object.freeze({
  fit: 'contain',
  anchor: 'bottom',
  eyeTarget: 0.45,
  clearance: STAND_CLEARANCE,
  bottomOffset: 0,
  scale: 1,
  maxZoom: STAND_MAX_ZOOM,
  margin: STAND_MARGIN,
  minScale: ADAPTIVE_MIN_SCALE,
  eyeDeviation: ADAPTIVE_EYE_DEVIATION,
  // Head clipping protection of `adaptive`: the head's reach stays below the clearance, the eyes going lower if needed.
  headGuard: true,
});

/**
 * The context profiles: what each surface changes from the engine defaults. A tour's lead on desktop keeps its stand (with
 * the eye floor and, on a portrait screen, the rise under the header); a phone tour uses `adaptive`. Per-character
 * desktop anchors are publication settings, not profile defaults.
 */
export const PLACEMENT_PROFILES = Object.freeze({
  catalog: Object.freeze({}),
  card: Object.freeze({}),
  'tour-desktop': Object.freeze({
    fit: 'crop',
    anchor: 'stand',
  }),
  'tour-mobile': Object.freeze({
    fit: 'crop',
    anchor: 'adaptive',
  }),
});

/**
 * The known settings of `settings`, each within its bounds; anything else is left out.
 *
 * @param {any} settings
 * @returns {Partial<PlacementSettings>}
 */
export function cleanPlacement(settings) {
  /** @type {Record<string, any>} */
  let clean = {};
  if (!settings || typeof settings !== 'object') return clean;
  if (PLACEMENT_FITS.includes(settings.fit)) clean.fit = settings.fit;
  if (PLACEMENT_ANCHORS.includes(settings.anchor)) clean.anchor = settings.anchor;
  if (typeof settings.headGuard === 'boolean') clean.headGuard = settings.headGuard;
  for (let [key, bounds] of Object.entries(PLACEMENT_TUNING)) {
    let value = Number(settings[key]);
    if (settings[key] != null && settings[key] !== '' && Number.isFinite(value)) clean[key] = Math.min(bounds.max, Math.max(bounds.min, value));
  }
  return clean;
}

/**
 * One layer of overrides for a profile: its settings for every profile, then those under `profiles[profile]`.
 *
 * @param {any} layer `{ ...settings, profiles?: { [profile]: settings } }`
 * @param {string} profile
 */
function layerFor(layer, profile) {
  return {
    ...cleanPlacement(layer),
    ...cleanPlacement(layer?.profiles?.[profile]),
  };
}

/**
 * The settings in force for a profile: the engine defaults, the profile, the avatar's overrides, the scene's
 * overrides, then each timed override active at `timeMs` (from its `atMs`, until its `untilMs` if given), later ones
 * over earlier ones. Avatar and scene overrides hold settings for every profile and, under `profiles`, for one.
 *
 * @param {{
 *   profile?: string,
 *   avatar?: any,
 *   scene?: any,
 *   timed?: Array<{ atMs: number, untilMs?: number } & Record<string, any>>,
 *   timeMs?: number,
 * }} [layers]
 * @returns {PlacementSettings}
 */
export function resolvePlacement({
  profile = '',
  avatar = null,
  scene = null,
  timed = [],
  timeMs = 0,
} = {}) {
  let active = timed.filter((entry) => timeMs >= entry.atMs && (entry.untilMs == null || timeMs < entry.untilMs));
  return /** @type {PlacementSettings} */ (Object.assign(
    {},
    PLACEMENT_DEFAULTS,
    cleanPlacement(PLACEMENT_PROFILES[profile]),
    layerFor(avatar, profile),
    layerFor(scene, profile),
    ...active.map((entry) => layerFor(entry, profile)),
  ));
}

/**
 * The placement overrides saved in the browser's local storage under `storageKey` (an object by avatar key, each an
 * avatar layer for `resolvePlacement`), or those of one avatar; empty where nothing is saved or storage is not
 * available.
 *
 * @param {string} storageKey
 * @param {string} [avatarKey]
 */
export function readSavedPlacement(storageKey, avatarKey) {
  let saved = {};
  try {
    saved = JSON.parse(globalThis.localStorage?.getItem(storageKey) ?? '{}') ?? {};
  } catch {
    saved = {};
  }
  return avatarKey === undefined ? saved : saved[avatarKey] ?? {};
}

/**
 * Saves one avatar's placement overrides under `storageKey` (see `readSavedPlacement`); an empty layer removes them.
 *
 * @param {string} storageKey
 * @param {string} avatarKey
 * @param {any} overrides
 */
export function savePlacement(storageKey, avatarKey, overrides) {
  let saved = readSavedPlacement(storageKey);
  let empty = !Object.keys(cleanPlacement(overrides)).length
    && !Object.values(overrides?.profiles ?? {}).some((settings) => Object.keys(cleanPlacement(settings)).length);
  if (empty) delete saved[avatarKey];
  else saved[avatarKey] = overrides;
  globalThis.localStorage?.setItem(storageKey, JSON.stringify(saved));
}
