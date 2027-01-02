// Passports of a character's image files: for every master, candidate and layer, its hash, size, alpha state,
// framing, its parent and where it registers on that parent. The inventory groups the files of a character folder
// into slots and variants and merges them into its workspace without losing what people decided there.

import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { basename, join } from 'node:path';

import { decodePng } from '../avatar/png.js';
import { sourcePlacements } from './source-placements.js';
import { ALPHA_NOISE_MAX, ALPHA_SOLID, alphaNoise, cleaned, noiseFindings, noiseMeasures, withoutStudioBackground } from './alpha.js';
import { colourMatchIn, landmarkResidual, registerLayer } from './register.js';
import { MASTER_SLOT, createWorkspace } from './workspace.js';

/**
 * Under this colour match on the master, a base or feature layer draws a part the master does not show: such a part
 * matches it by a few percent, while parts the master shows match by a third or more.
 */
export const NOT_ON_MASTER = 0.2;
/** How `registration` was measured: a search of scale and offset maximising the colour match (register.js). */
export const REGISTRATION_METHOD = 'colour-match-search';
/** The owner's colour match floor for a registered layer (2026-12-08); a catalog check may set another. */
export const COLOUR_MATCH_FLOOR = 0.8;
/**
 * A layer scored on its comparable pixels only (the part the parent shows like for like, such as the sclera visible
 * beside the iris for an eye white) needs at least this share of its solid pixels and this many pixels there; with
 * less, the score says little and a person judges the layer (`registration.visual-review`), it never passes alone.
 */
export const MIN_COMPARABLE_SHARE = 0.25;
export const MIN_COMPARABLE_PIXELS = 200;
/** How `landmarkResidualPx` is measured: interior edges placed on the parent's edges (register.js). */
export const LANDMARK_METHOD = 'edge-chamfer-median';

/**
 * Registration limits per layer class, chosen on the four source characters (2026-12-10, Team Memory
 * workspace/robla/planning/avatar-editor.md).
 * base: large parts with painted hidden areas; the colour match only says how much shows in the master, so the
 *   landmark residual is the gate and the colour floor drops to 0.5.
 * feature: small parts (eyes, brows, mouth); few edges, so a looser residual. Eye whites and brows are repainted under
 *   lids and irises like base layers, so the same 0.5 colour floor.
 * alternate: states the master does not show (closed eyes, other shapes): lids drawn over white eyes match nothing in
 *   the master, so neither limit applies and a person judges them.
 * Without a measurable residual (under 20 edge points) the colour floor is COLOUR_MATCH_FLOOR, except for alternates.
 */
export const LAYER_CLASSES = {
  base: {
    colourMatchFloor: 0.5,
    landmarkResidualPx: 2,
  },
  feature: {
    colourMatchFloor: 0.5,
    landmarkResidualPx: 3,
  },
  alternate: {
    colourMatchFloor: null,
    landmarkResidualPx: null,
  },
};

const ALTERNATE_SLOT = /(^|-)(closed|blink|shut|open|smile|frown|alt|round)(-|$)/i;
const FEATURE_SLOT = /^(eye|eyes|brow|brows|mouth|mouths|pupil|pupils|lid|lids|lash|lashes|beak|glint|glints|teeth|tongue)(-|$)/i;

/**
 * The class of a layer slot by its name; a workspace may set `layerClass` on a slot instead.
 * @param {string} slotId
 * @returns {'base' | 'feature' | 'alternate'}
 */
export function layerClass(slotId) {
  if (ALTERNATE_SLOT.test(slotId)) return 'alternate';
  return FEATURE_SLOT.test(slotId) ? 'feature' : 'base';
}

const round = (value, places = 4) => Math.round(value * 10 ** places) / 10 ** places;

/** Opaque pixel counts along the left, right and top canvas edges: framing allows only the bottom edge to cut. */
function edgeCuts({ width, height, data }) {
  let alpha = (x, y) => data[(y * width + x) * 4 + 3];
  let left = 0;
  let right = 0;
  let top = 0;
  for (let y = 0; y < height; y += 1) {
    if (alpha(0, y) > ALPHA_NOISE_MAX) left += 1;
    if (alpha(width - 1, y) > ALPHA_NOISE_MAX) right += 1;
  }
  for (let x = 0; x < width; x += 1) {
    if (alpha(x, 0) > ALPHA_NOISE_MAX) top += 1;
  }
  return {
    left,
    right,
    top,
  };
}

/** The opaque bounding box, [x, y, width, height], or null for an empty image. */
function opaqueBounds({ width, height, data }) {
  let [x0, y0, x1, y1] = [width, height, -1, -1];
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      if (data[(y * width + x) * 4 + 3] <= ALPHA_NOISE_MAX) continue;
      x0 = Math.min(x0, x);
      x1 = Math.max(x1, x);
      y0 = Math.min(y0, y);
      y1 = Math.max(y1, y);
    }
  }
  return x1 < 0 ? null : [x0, y0, x1 - x0 + 1, y1 - y0 + 1];
}

/**
 * The shares of solid and partial alpha and the noise of an image as it comes from the generator, on the current
 * noise baseline.
 *
 * @param {{ width: number, height: number, data: Uint8Array }} image
 */
function alphaMeasures(image) {
  let pixels = image.width * image.height;
  let solid = 0;
  let partial = 0;
  for (let i = 3; i < image.data.length; i += 4) {
    let alpha = image.data[i];
    if (alpha >= ALPHA_SOLID) solid += 1;
    else if (alpha > ALPHA_NOISE_MAX) partial += 1;
  }
  return {
    solid: round(solid / pixels),
    partial: round(partial / pixels),
    ...noiseMeasures(alphaNoise(image)),
  };
}

/**
 * Measures one image. Alpha noise is measured on the file as it is, and judged only on a `layer` the rig draws (a
 * master is a reference); everything else is measured on the alpha the build loads. `parent` registers it on its parent image (the colour match is a share of its opaque pixels, not a
 * distance), unless `register` is false (a sprite sheet is not on its parent's canvas); `canvas` is the size it
 * must have; `at` is when it was measured (pass a fixed time for a reproducible passport).
 *
 * `layerClass` picks the registration limits (LAYER_CLASSES). `window` keeps the registration search near the
 * placement the layer is built at (registerLayer). `comparable` (a mask of the image's size) scores the colour match
 * on the pixels the parent shows like for like only, for a layer that is mostly painted where the parent shows
 * something else (an eye white where the parent shows the iris); its share and pixel count are recorded.
 *
 * @param {{ width: number, height: number, data: Uint8Array }} image
 * @param {{ file: string, sha256: string, canvas?: { width: number, height: number }, parent?: { slot: string, sha256: string, image: any } | null, register?: boolean, framing?: boolean, layer?: boolean, layerClass?: 'base' | 'feature' | 'alternate', window?: { shiftPx: number, scale: number } | null, comparable?: { width: number, height: number, data: Uint8Array } | null, at?: string }} options
 */
export function passportFor(image, { file, sha256, canvas, parent = null, register = true, framing = false, layer = true, layerClass = 'feature', window = null, comparable = null, at = new Date().toISOString() }) {
  let findings = [];
  if (canvas && (image.width !== canvas.width || image.height !== canvas.height)) {
    findings.push({
      check: 'layer.canvas',
      subject: file,
      message: `${file}: ${image.width}x${image.height}, the canvas is ${canvas.width}x${canvas.height}`,
    });
  }
  let clean = cleaned(image);
  let edges = edgeCuts(framing ? withoutStudioBackground(clean) : clean);
  if (framing && (edges.left || edges.right || edges.top)) {
    findings.push({
      check: 'framing.edges',
      subject: file,
      message: `${file}: the figure touches the canvas edge (left ${edges.left}, right ${edges.right}, top ${edges.top} px)`,
    });
  }
  let passport = {
    file,
    sha256,
    width: image.width,
    height: image.height,
    bounds: opaqueBounds(clean),
    alpha: alphaMeasures(image),
    edges,
    parent: null,
    registration: null,
    status: 'candidate',
    note: '',
    measuredAt: at,
    findings,
  };
  findings.push(...noiseFindings(passport, layer));
  if (parent) {
    passport.parent = {
      slot: parent.slot,
      sha256: parent.sha256,
    };
  }
  if (parent && register) {
    let target = cleaned(parent.image);
    let found = registerLayer(clean, target, [1, 0, 0], { window });
    let landmarks = landmarkResidual(clean, target, found);
    passport.registration = {
      method: REGISTRATION_METHOD,
      ...(window && { window }),
      scale: round(found.scale),
      x: round(found.x, 2),
      y: round(found.y, 2),
      colourMatch: round(found.match),
      colourMatchAtGuess: round(found.atGuess),
      landmarkMethod: LANDMARK_METHOD,
      landmarkResidualPx: landmarks.residualPx,
      landmarkP90Px: landmarks.p90Px,
      landmarkInliers: landmarks.inliers,
      landmarkPoints: landmarks.points,
      layerClass,
    };
    if (comparable) {
      let solid = colourMatchIn(clean, target, found, { width: clean.width, height: clean.height, data: new Uint8Array(clean.data.length).fill(255) }).pixels;
      let { match, pixels } = colourMatchIn(clean, target, found, comparable);
      passport.registration.comparable = {
        share: round(solid ? pixels / solid : 0),
        pixels,
        colourMatch: round(match),
      };
    }
    findings.push(...registrationFindings(passport, canvas));
  }
  return passport;
}

/**
 * The registration findings of a passport, from its recorded measures and the current LAYER_CLASSES limits, so a
 * kept passport is judged by today's limits without measuring it again. A layer on the master's `canvas` that barely
 * matches it draws a part the master does not show: the rig follows the master, so that is its one finding.
 *
 * @param {any} passport
 * @param {{ width: number, height: number } | null} [canvas] the master's size
 * @returns {{ check: string, subject: string, message: string }[]}
 */
export function registrationFindings({ file, parent, registration, width, height }, canvas = null) {
  if (!registration) return [];
  let { landmarkResidualPx, layerClass = 'feature', comparable } = registration;
  let colourMatch = comparable ? comparable.colourMatch : registration.colourMatch;
  if (comparable && layerClass !== 'alternate' && (comparable.share < MIN_COMPARABLE_SHARE || comparable.pixels < MIN_COMPARABLE_PIXELS)) {
    return [
      {
        check: 'registration.visual-review',
        subject: file,
        message: `${file}: only ${Math.round(comparable.share * 100)}% (${comparable.pixels} px) of it is comparable with the ${parent.slot}, under ${Math.round(MIN_COMPARABLE_SHARE * 100)}% or ${MIN_COMPARABLE_PIXELS} px: a person judges it`,
      },
    ];
  }
  let onCanvas = !canvas || (width === canvas.width && height === canvas.height);
  if (parent.slot === MASTER_SLOT && layerClass !== 'alternate' && onCanvas && colourMatch < NOT_ON_MASTER) {
    return [
      {
        check: 'registration.not-on-master',
        subject: file,
        message: `${file}: only ${Math.round(colourMatch * 100)}% of its opaque pixels match the master: it draws a part the master does not show, and the rig follows the master (leave the part out)`,
      },
    ];
  }
  let limits = LAYER_CLASSES[layerClass] ?? LAYER_CLASSES.feature;
  let measured = landmarkResidualPx !== null && landmarkResidualPx !== undefined;
  let floor = measured || layerClass === 'alternate' ? limits.colourMatchFloor : COLOUR_MATCH_FLOOR;
  let findings = [];
  if (measured && limits.landmarkResidualPx !== null && landmarkResidualPx > limits.landmarkResidualPx) {
    findings.push({
      check: 'registration.landmark-residual',
      subject: file,
      message: `${file}: its edges sit ${landmarkResidualPx} px (median) from the ${parent.slot} edges, over ${limits.landmarkResidualPx} px for a ${layerClass} layer`,
    });
  }
  if (floor !== null && colourMatch < floor) {
    findings.push({
      check: 'registration.colour-match',
      subject: file,
      message: `${file}: ${Math.round(colourMatch * 100)}% of its ${comparable ? 'comparable' : 'opaque'} pixels match the ${parent.slot} colour, under ${Math.round(floor * 100)}%`,
    });
  }
  return findings;
}

const sha256Of = (buffer) => createHash('sha256').update(buffer).digest('hex');
const pngs = (folder) => (existsSync(folder) ? readdirSync(folder).filter((name) => name.toLowerCase().endsWith('.png')).sort() : []);

/** Contact sheets, montages, comparisons and diffs made while choosing: kept in the folder, never a layer or variant. */
const AUXILIARY_IMAGE = /(^|[-_.])(montage|contact|contact-sheet|compare|comparison|diff|onion|preview)([-_.]|$)/i;

/**
 * @param {string} path
 * @returns {'auxiliary' | 'image'}
 */
export function classifyImage(path) {
  return AUXILIARY_IMAGE.test(basename(path, '.png')) ? 'auxiliary' : 'image';
}

/**
 * The image files of a character folder, grouped into slots; auxiliary images (see `classifyImage`) are skipped.
 * The layout follows the skill's character folder:
 *   master.png or masters/master.png   the selected master
 *   candidates/master-<n>.png          other master candidates
 *   layers/<slot>.png                  the selected variant of a layer slot
 *   layers/<slot>/<variant>.png        further variants of that slot
 *
 * @param {string} folder
 * @returns {Record<string, { selected: string, files: Record<string, string> }>} slot -> variant id -> relative path
 */
export function characterFiles(folder) {
  let slots = {};
  let add = (slot, variant, path, selected = false) => {
    if (classifyImage(path) === 'auxiliary') return;
    slots[slot] ??= {
      selected: null,
      files: {},
    };
    slots[slot].files[variant] = path;
    if (selected) slots[slot].selected = variant;
  };
  let master = ['master.png', 'masters/master.png'].find((path) => existsSync(join(folder, path)));
  if (master) add(MASTER_SLOT, 'master', master, true);
  for (let name of pngs(join(folder, 'candidates'))) {
    let match = /^(.+?)-(\d+)\.png$/i.exec(name);
    add(match ? match[1] : basename(name, '.png'), match ? `candidate-${match[2]}` : basename(name, '.png'), `candidates/${name}`);
  }
  for (let name of pngs(join(folder, 'layers'))) add(basename(name, '.png'), 'v1', `layers/${name}`, true);
  for (let entry of existsSync(join(folder, 'layers')) ? readdirSync(join(folder, 'layers'), { withFileTypes: true }) : []) {
    if (!entry.isDirectory()) continue;
    for (let name of pngs(join(folder, 'layers', entry.name))) add(entry.name, basename(name, '.png'), `layers/${entry.name}/${name}`);
  }
  return slots;
}

/**
 * Builds or refreshes the workspace of a character folder. Files keep their passports when their hash is unchanged;
 * a changed file gets a new passport; selections, statuses, notes, snapshots and decisions are kept. Candidates that
 * are byte-identical to another variant of their slot are folded into it.
 *
 * @param {string} folder
 * @param {{ id: string, name?: string, previous?: any, lock?: Record<string, string>, parents?: Record<string, string>, at?: string }} options
 *   `at` stamps new passports (a fixed value makes the output reproducible); `parents` maps a layer slot to its parent slot (default: the master); null keeps the master as parent without
 *   registering on it or holding it to the canvas size (a sprite sheet)
 * @returns {{ workspace: any, findings: any[] }}
 */
export function inventoryCharacter(folder, { id, name, previous = null, lock = {}, parents = {}, at = new Date().toISOString() }) {
  let files = characterFiles(folder);
  if (!files[MASTER_SLOT]) throw new Error(`inventory: ${folder} has no master.png`);
  let images = new Map();
  let read = (path) => {
    if (!images.has(path)) {
      let buffer = readFileSync(join(folder, path));
      images.set(path, {
        sha256: sha256Of(buffer),
        image: decodePng(buffer),
      });
    }
    return images.get(path);
  };
  let masterFile = files[MASTER_SLOT].files.master;
  let { image: masterImage, sha256: masterHash } = read(masterFile);
  let canvas = {
    width: masterImage.width,
    height: masterImage.height,
  };
  let workspace = previous ? structuredClone(previous) : createWorkspace({ id, name, canvas, lock });
  let resized = workspace.canvas.width !== canvas.width || workspace.canvas.height !== canvas.height;
  workspace.canvas = canvas;
  let layouts = sourcePlacements(folder, masterHash, workspace.graph);
  let findings = [];
  let order = Object.keys(files).sort((a, b) => (a === MASTER_SLOT ? -1 : b === MASTER_SLOT ? 1 : a.localeCompare(b)));
  for (let slotId of order) {
    let { files: variants, selected } = files[slotId];
    let pose = workspace.graph?.[slotId]?.inputs.find((input) => input.role === 'pose');
    let parentSlot = slotId === MASTER_SLOT ? null : pose?.slot ?? parents[slotId] ?? MASTER_SLOT;
    let reference = layouts.isGuide(slotId) || workspace.graph?.[slotId]?.kind === 'map';
    let register = !reference && !(Object.hasOwn(parents, slotId) && parents[slotId] === null);
    let framing = slotId === MASTER_SLOT && !layouts.scene;
    let layer = slotId !== MASTER_SLOT && !reference;
    let known = workspace.slots[slotId];
    let slotClass = known?.layerClass ?? layerClass(slotId);
    let slot = {
      role: known?.role ?? slotId,
      layerClass: slotClass,
      parent: parentSlot,
      selected: known?.selected ?? selected,
      variants: {},
    };
    let seen = new Map();
    for (let [variantId, path] of Object.entries(variants)) {
      let { sha256, image } = read(path);
      if (seen.has(sha256)) continue;
      seen.set(sha256, variantId);
      let old = Object.values(known?.variants ?? {}).find((passport) => passport.sha256 === sha256);
      let placement = layouts.get(slotId, sha256);
      let parent = null;
      if (parentSlot) {
        let source = files[parentSlot];
        let parentPath = source?.files[workspace.slots[parentSlot]?.selected ?? source.selected];
        if (parentPath) parent = { slot: parentSlot, ...read(parentPath) };
      }
      // An unchanged file keeps its passport, parent included: a layer made from an older master stays stale until it is
      // remade or judged, even though it could be registered on the new one. A passport from before the landmark
      // residual is measured again on the same parent, keeping what people decided.
      let remeasure = Boolean(old?.registration && !old.registration.landmarkMethod && parent && old.parent?.sha256 === parent.sha256);
      let movedMaster = slotId === MASTER_SLOT && (resized || old?.file !== path
        || old?.findings?.some(finding => finding.subject !== path));
      let layoutChanged = movedMaster || Boolean(placement) !== Boolean(old?.placement)
        || reference !== Boolean(old?.reference)
        || (slotId === MASTER_SLOT && framing === Boolean(old?.sceneMaster));
      let passport = old && !remeasure && !layoutChanged ? old : {
        ...passportFor(image, {
          file: path,
          sha256,
          canvas: register && !placement ? canvas : undefined,
          parent,
          register,
          framing,
          layer,
          layerClass: slotClass,
          at,
        }),
        status: old?.status ?? (slotId === MASTER_SLOT && variantId === 'master' ? 'accepted' : 'candidate'),
        note: old?.note ?? '',
        ...(old?.judgedBy ? { judgedBy: old.judgedBy } : {}),
        ...(old?.generation ? { generation: old.generation } : {}),
      };
      if (passport === old) {
        // A passport measured on another noise baseline, or before there was one, gets its alpha measured again on the
        // unchanged file.
        let alpha = old.alpha?.noiseBaseline === ALPHA_NOISE_MAX ? old.alpha : alphaMeasures(image);
        let kept = {
          ...old,
          file: path,
          alpha,
        };
        passport = {
          ...kept,
          findings: [
            ...old.findings.filter((finding) => !finding.check.startsWith('registration.') && finding.check !== 'layer.alpha-noise'),
            ...noiseFindings(kept, layer),
            ...registrationFindings(kept, canvas),
          ],
        };
      }
      if (slotId === MASTER_SLOT && layouts.scene) passport.sceneMaster = true;
      if (reference) passport.reference = true;
      if (placement) passport.placement = placement;
      slot.variants[variantId] = passport;
      findings.push(...passport.findings);
    }
    if (!slot.variants[slot.selected]) slot.selected = selected && slot.variants[selected] ? selected : Object.keys(slot.variants)[0] ?? null;
    workspace.slots[slotId] = slot;
  }
  for (let [slotId, slot] of Object.entries(workspace.slots)) {
    if (files[slotId]) continue;
    let paths = Object.values(slot.variants).map((passport) => passport.file);
    // A slot an older inventory made from a montage or comparison image is dropped, not reported missing.
    if (paths.length && paths.every((path) => classifyImage(path) === 'auxiliary')) {
      delete workspace.slots[slotId];
      for (let snapshot of workspace.snapshots ?? []) delete snapshot.selection?.[slotId];
    } else {
      slot.missing = true;
    }
  }
  return {
    workspace,
    findings,
  };
}
