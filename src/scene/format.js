// The scene document `robla-scene-v1`: plates, avatars, atmosphere, timed cues, sound and per-viewport compositions
// in one JSON file; its types, and what the runtime reads from it. `validateScene` (validate.js) refuses unknown keys and
// lists every reason. Pure: no DOM, no Node imports; the file checks are in robla/production (scene-check.js).

export * from './validate.js';

/** The portrait composition's `maxAspect` when the document gives none. */
export const DEFAULT_PORTRAIT_ASPECT = 0.8;

/**
 * @typedef {{ x: number, y: number, width: number, height: number }} SceneRect
 * @typedef {{ src: string, width: number, height: number }} SceneImage
 * @typedef {SceneImage & {
 *   id: string,
 *   sha256?: string,
 *   variants?: SceneImage[],
 *   origin: 'generated' | 'derived' | 'placeholder',
 *   recipes?: string[],
 *   note?: string,
 * }} SceneAsset
 * @typedef {{ atMs: number, dx?: number, dy?: number }} SceneActorKey
 * @typedef {SceneActorKey & { scaleY?: number, rotation?: number, opacity?: number }} SceneLayerKey
 * @typedef {{ wick: [number, number], height: number, seed?: number }} SceneFlame Wick coordinates from the top left
 *   and flame height are fractions of the plate, before projection and motion.
 * @typedef {{ center: [number, number], radius: number, intensity: number, peakMs: number, phase?: number }} SceneCrystal
 *   Center in plate fractions, radius in plate heights, peak in scene time. Optional lunar angle in degrees from new.
 * @typedef {{
 *   id: string,
 *   asset: string,
 *   depth: number,
 *   x: number,
 *   y: number,
 *   width: number,
 *   parallax?: number,
 *   frameEdges?: { left?: number, right?: number, top?: number, bottom?: number, pivotY?: number },
 *   opacity?: number,
 *   windSway?: number,
 *   flames?: SceneFlame[],
 *   crystal?: SceneCrystal,
 *   haze?: boolean,
 *   crossing?: string,
 *   keys?: SceneLayerKey[],
 *   travel?: { from: number[], to: number[], at?: number, bind?: { at: string } },
 *   swing?: { angle: number, pivot?: number[] },
 * }} SceneLayer
 * @typedef {{
 *   id: string,
 *   avatar: string,
 *   src: string,
 *   sha256?: string,
 *   overrides?: string | null,
 *   depth: number,
 *   x: number,
 *   bottom: number,
 *   height: number,
 *   mood?: string,
 *   gaze?: 'pointer' | 'camera' | 'none',
 *   keys?: SceneActorKey[],
 * }} SceneActor
 * @typedef {{ id: string, depth: number, colour: number[], band: number[], drift?: number, windSway?: number }} SceneFog
 * @typedef {{
 *   id: string,
 *   depth: number,
 *   count: number,
 *   size: number[],
 *   colour: number[],
 *   drift: number[],
 * }} SceneDust
 * @typedef {{
 *   id: string,
 *   kind: 'streaks',
 *   depth: number,
 *   count: number,
 *   length: number[],
 *   thickness: number[],
 *   speed: number[],
 *   colour: number[],
 *   opacity?: number,
 *   angle?: number,
 *   intensity?: number,
 *   seed?: number,
 * }} SceneParticles
 * @typedef {{ strength?: number, direction?: number }} SceneWind
 * @typedef {{ intervalMs: number[], intensity?: number, durationMs?: number, seed?: number }} SceneLightning
 * @typedef {{ tint: number[], strength?: number }} SceneGrade
 * @typedef {{
 *   clear: number[],
 *   haze?: { colour: number[], perDepth: number, max: number },
 *   fog?: SceneFog[],
 *   dust?: SceneDust[],
 *   particles?: SceneParticles[],
 *   wind?: SceneWind,
 *   lightning?: SceneLightning,
 *   grade?: SceneGrade,
 * }} SceneAtmosphere
 * @typedef {{
 *   id: string,
 *   atMs: number,
 *   kind: 'mood' | 'gesture' | 'look' | 'line',
 *   actor: string,
 *   value?: string | number[] | null,
 *   turn?: string,
 * }} SceneCue
 * @typedef {{
 *   id: string,
 *   src: string,
 *   durationMs: number,
 *   sha256?: string,
 *   origin: 'synthesized' | 'recorded' | 'derived' | 'generated' | 'placeholder',
 *   library?: string,
 *   note?: string,
 * }} SceneSoundClip
 * @typedef {{ id: string, label?: string, gain?: number, duck?: boolean, duckGain?: number, muted?: boolean }} SceneSoundTrack
 * @typedef {{
 *   id: string,
 *   track: string,
 *   clips: string[],
 *   trigger: 'start' | 'random' | 'at' | 'gesture',
 *   loop?: boolean,
 *   gain?: number,
 *   at?: { x: number, y: number, depth: number },
 *   bind?: string,
 *   range?: number,
 *   fromMs?: number,
 *   toMs?: number,
 *   times?: number[],
 *   every?: number[],
 *   vary?: { gain?: number[], pitch?: number[] },
 *   fadeInMs?: number,
 *   fadeOutMs?: number,
 * }} SceneSoundSource
 * @typedef {{
 *   gain?: number,
 *   duck?: { gain: number, attackMs?: number, releaseMs?: number },
 *   clips: SceneSoundClip[],
 *   tracks: SceneSoundTrack[],
 *   sources: SceneSoundSource[],
 * }} SceneSound
 * @typedef {{ name: string, x: number, y: number, z: number, shotDepth?: number }} SceneCameraPreset
 * @typedef {{ atMs: number, x: number, y: number, z: number, cut?: boolean, shotDepth?: number }} SceneCameraKey
 *   A cut holds the previous framing and focus until this key. Moves between optical depths ease in inverse depth.
 *   The composition's focusDepth remains the reference plane for pan and parallax.
 * @typedef {{
 *   stage: { width: number, height: number },
 *   safe?: SceneRect,
 *   maxAspect?: number,
 *   restAtMs?: number,
 *   camera: { focusDepth: number, aperture?: number, keys: SceneCameraKey[], presets?: SceneCameraPreset[] },
 *   place?: Record<string, Partial<SceneLayer & SceneActor>>,
 * }} SceneComposition
 * @typedef {{
 *   schemaVersion: 'robla-scene-v1',
 *   id: string,
 *   title?: string,
 *   durationMs: number,
 *   loop?: boolean,
 *   assets: SceneAsset[],
 *   layers: SceneLayer[],
 *   actors: SceneActor[],
 *   atmosphere?: SceneAtmosphere,
 *   cues?: SceneCue[],
 *   interaction?: { idleOnly?: boolean, pointer?: { reach: number }, tilt?: { reach: number, optional?: boolean } },
 *   compositions: { desktop: SceneComposition, portrait: SceneComposition },
 *   motion?: { reduced?: Partial<Record<keyof typeof import('./validate.js').REDUCED_MOTION, string>> },
 *   fallback?: { posters?: Partial<Record<'desktop' | 'portrait', string>> },
 *   sound?: SceneSound,
 * }} SceneDocument
 */

/** The ShowMD turn id a `line` cue's `turn` names: the scene folder name (`094-guest`) or the turn id itself. */
export function turnIdOf(turn) {
  return String(turn).replace(/^\d{3}-/u, '');
}

/**
 * How a scene and the ShowMD tour that references it disagree: every actor a `line` cue speaks for is a `@cast`
 * member, the cue's turn is a turn of the tour, and that turn's persona is the cue's actor.
 *
 * @param {SceneDocument} scene a valid scene
 * @param {{ cast: { id: string }[], turns: Map<string, { persona?: string }> }} show the tour's `@cast` and its turns
 *   by id
 * @returns {string[]}
 */
export function sceneShowErrors(scene, { cast, turns }) {
  let members = new Set(cast.map((member) => member.id));
  let errors = [];
  (scene.cues ?? []).forEach((cue, index) => {
    if (cue.kind !== 'line') return;
    if (!members.has(cue.actor)) errors.push(`cues[${index}].actor: "${cue.actor}" is not in the @cast of show.md`);
    let turn = turns.get(turnIdOf(cue.turn));
    if (!turn) errors.push(`cues[${index}].turn: the tour has no turn "${cue.turn}"`);
    else if (turn.persona !== cue.actor) errors.push(`cues[${index}].turn: "${cue.turn}" is spoken by "${turn.persona}", not "${cue.actor}"`);
  });
  return errors;
}

/**
 * The composition for a stage of this size: portrait when it is at most `maxAspect` wide per unit of height.
 *
 * @param {SceneDocument} scene
 * @param {number} width
 * @param {number} height
 * @returns {'desktop' | 'portrait'}
 */
export function compositionFor(scene, width, height) {
  let limit = scene.compositions.portrait.maxAspect ?? DEFAULT_PORTRAIT_ASPECT;
  return height > 0 && width / height <= limit ? 'portrait' : 'desktop';
}

/**
 * An item as a composition places it: its own fields with the composition's `place` override over them.
 *
 * @template T
 * @param {SceneDocument} scene
 * @param {'desktop' | 'portrait'} name
 * @param {T & { id: string }} item
 * @returns {T}
 */
export function placed(scene, name, item) {
  let override = scene.compositions[name].place?.[item.id];
  return override ? {
    ...item,
    ...override,
  } : item;
}

/**
 * The image of an asset to load: of the asset and its variants, the smallest that is at least `widthPx` wide and fits
 * the texture limit, or the largest that fits when none is wide enough.
 *
 * @param {SceneAsset} asset
 * @param {{ widthPx?: number, maxTextureSize?: number }} [target]
 * @returns {SceneImage}
 */
export function pickPlate(asset, { widthPx = Infinity, maxTextureSize = Infinity } = {}) {
  let images = [asset, ...(asset.variants ?? [])].sort((a, b) => a.width - b.width);
  let fitting = images.filter((image) => Math.max(image.width, image.height) <= maxTextureSize);
  if (!fitting.length) return images[0];
  return fitting.find((image) => image.width >= widthPx) ?? fitting.at(-1);
}
