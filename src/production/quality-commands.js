// The quality review of a character: for every layer variant, whether a person or an agent accepted it and, apart
// from that, which checks are still outstanding, with their severity and the state of any waiver, linked to the layer
// and to its frame on the canvas (the variant's bounds). Where a check measures pixels (the alpha noise), the review
// shows them: a mask of the problem pixels over the variant before and after the build's cleaning, or over another
// variant of the slot to compare a fix with. A scene's review is its checks' findings, linked to the part and the
// composition they are about.

import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { decodePng, encodePng } from '../avatar/png.js';
import { alphaNoise, cleaned, NOISE_SPECK } from './alpha.js';
import { checkSceneFolder } from './scene-check.js';
import * as ws from './workspace.js';

/** Checks whose problem pixels a mask shows. */
const MASKED_CHECKS = new Set([
  'check/layer.alpha-noise',
]);
/** The longest side of a mask view, in pixels, unless asked otherwise. */
const MASK_VIEW = 320;
const frameTime = (message) => {
  let match = /at ([\d.]+) ms/.exec(message);
  return match ? Number(match[1]) : null;
};
/** Pixels of context around the problem pixels. */
const MASK_MARGIN = 8;
const WAIVER_ORDER = [
  'granted',
  'proposed',
  'declined',
];

/**
 * The waiver of a finding, if any: a granted one first, then one proposed, then one declined.
 *
 * @param {any} workspace
 * @param {string} check with its `check/` prefix
 * @param {string | null} subject
 */
function waiverOf(workspace, check, subject) {
  let waivers = workspace.decisions.filter((decision) => decision.type === 'waiver' && decision.check === check
    && (decision.scope === 'avatar' || decision.scope === subject));
  let waiver = WAIVER_ORDER.map((state) => waivers.findLast((decision) => decision.state === state)).find(Boolean);
  return waiver ? {
    id: waiver.id,
    state: waiver.state,
    reason: waiver.reason,
    proposedBy: waiver.by,
    decidedBy: waiver.decision?.by ?? waiver.grantedBy ?? null,
  } : null;
}

/**
 * @param {any} workspace
 * @param {ReturnType<typeof ws.judgeFindings>[number]} result
 */
function checkRow(workspace, result) {
  return {
    check: result.check,
    severity: result.severity,
    message: result.message,
    outstanding: result.blocking,
    waiver: waiverOf(workspace, result.check, result.subject),
    mask: MASKED_CHECKS.has(result.check),
  };
}

/**
 * @param {any} workspace
 * @param {Map<string, { severity: string, from: string }>} severities
 * @param {Array<{ check: string, subject: string | null, message: string, severity: string, blocking: boolean }>} avatarResults
 */
export function qualityReview(workspace, severities, avatarResults = []) {
  let layers = Object.entries(workspace.slots).map(([slotId, slot]) => ({
    slot: slotId,
    layerClass: slot.layerClass ?? null,
    selected: slot.selected,
    missing: Boolean(slot.missing),
    variants: Object.entries(slot.variants).map(([variantId, variant]) => {
      let [x, y, width, height] = variant.bounds ?? [];
      return {
        variant: variantId,
        file: variant.file,
        selected: slot.selected === variantId,
        acceptance: {
          status: variant.status,
          by: variant.judgedBy?.by ?? null,
          note: variant.note ?? '',
        },
        frame: variant.bounds ? {
          x,
          y,
          width,
          height,
        } : null,
        checks: ws.judgeFindings(workspace, variant.findings ?? [], severities).map((result) => checkRow(workspace, result)),
      };
    }),
  }));
  let slotOf = (subject) => Object.keys(workspace.slots).find((slotId) => subject === slotId || subject?.includes(`layers/${slotId}`)) ?? null;
  let avatar = avatarResults.map((result) => ({
    ...checkRow(workspace, result),
    subject: result.subject,
    slot: slotOf(result.subject),
  }));
  let variants = layers.flatMap((layer) => layer.variants);
  let checks = [
    ...variants.flatMap((variant) => variant.checks),
    ...avatar,
  ];
  let count = (status) => variants.filter((variant) => variant.acceptance.status === status).length;
  return {
    summary: {
      variants: variants.length,
      accepted: count('accepted'),
      candidates: count('candidate'),
      rejected: count('rejected'),
      acceptedWithOutstanding: variants.filter((variant) => variant.acceptance.status === 'accepted' && variant.checks.some((check) => check.outstanding)).length,
      outstanding: checks.filter((check) => check.outstanding).length,
      waived: checks.filter((check) => check.waiver?.state === 'granted').length,
      proposed: checks.filter((check) => check.waiver?.state === 'proposed').length,
    },
    layers,
    avatar,
  };
}

/** The smallest box around the marked pixels, with a margin, or null when none is marked. */
function markedBox(mask, width, height) {
  let left = width;
  let top = height;
  let right = -1;
  let bottom = -1;
  for (let p = 0; p < mask.length; p += 1) {
    if (!mask[p]) continue;
    let x = p % width;
    let y = (p - x) / width;
    left = Math.min(left, x);
    right = Math.max(right, x);
    top = Math.min(top, y);
    bottom = Math.max(bottom, y);
  }
  if (right < 0) return null;
  let x = Math.max(0, left - MASK_MARGIN);
  let y = Math.max(0, top - MASK_MARGIN);
  return {
    x,
    y,
    width: Math.min(width, right + MASK_MARGIN + 1) - x,
    height: Math.min(height, bottom + MASK_MARGIN + 1) - y,
  };
}

/**
 * A box of an image at `scale` (one view pixel covers 1/scale image pixels) as a PNG data URL: the image's pixels,
 * or with `mask` the marks (a view pixel shows a mark when any pixel it covers has one: specks red, faint noise amber).
 */
function view(image, box, scale, mask = null) {
  let width = Math.max(1, Math.round(box.width * scale));
  let height = Math.max(1, Math.round(box.height * scale));
  let data = new Uint8Array(width * height * 4);
  for (let vy = 0; vy < height; vy += 1) {
    for (let vx = 0; vx < width; vx += 1) {
      let x0 = box.x + Math.floor(vx / scale);
      let y0 = box.y + Math.floor(vy / scale);
      let at = (vy * width + vx) * 4;
      if (!mask) {
        data.set(image.data.subarray((y0 * image.width + x0) * 4, (y0 * image.width + x0) * 4 + 4), at);
        continue;
      }
      let x1 = Math.min(box.x + box.width, box.x + Math.floor((vx + 1) / scale));
      let y1 = Math.min(box.y + box.height, box.y + Math.floor((vy + 1) / scale));
      let mark = 0;
      for (let y = y0; y <= Math.max(y0, y1 - 1) && mark < NOISE_SPECK; y += 1) {
        for (let x = x0; x <= Math.max(x0, x1 - 1); x += 1) mark = Math.max(mark, mask[y * image.width + x]);
      }
      if (mark) data.set(mark === NOISE_SPECK ? [255, 40, 40, 255] : [255, 176, 0, 255], at);
    }
  }
  return `data:image/png;base64,${encodePng({ width, height, data }).toString('base64')}`;
}

/**
 * @param {string} folder
 * @param {any} variant
 */
function measured(folder, variant) {
  let image = decodePng(readFileSync(join(folder, variant.file)));
  let mask = new Uint8Array(image.width * image.height);
  return {
    image,
    mask,
    noise: alphaNoise(image, mask),
  };
}

/**
 * @param {{
 *   readWorkspace: (folder: string) => any,
 *   severitiesOf: (workspace: any) => Map<string, { severity: string, from: string }>,
 *   checkResults: (avatar: any, workspace: any) => { results: any[] },
 *   packed: (folder: string) => any,
 * }} helpers from createProductionCommands
 */
export function qualityCommands({ readWorkspace, severitiesOf, checkResults, packed }) {
  let workspaceOf = (folder) => {
    let workspace = readWorkspace(folder);
    if (!workspace) throw new Error(`no ${ws.WORKSPACE_FILE} in ${folder}; run workspace.inventory first`);
    return workspace;
  };
  let variantOf = (workspace, slotId, variantId) => {
    let variant = workspace.slots[slotId]?.variants[variantId];
    if (!variant) throw new Error(`no variant ${slotId}/${variantId}`);
    return variant;
  };
  return {
    'quality.review': {
      stages: [
        'S2',
        'S3',
        'S5',
        'S7',
      ],
      description: 'The quality review: for every layer variant its acceptance (accepted, candidate or rejected, and by whom) apart from its outstanding checks, each with its severity and its waiver (granted, proposed or declined, who proposed and who decided), linked to the layer (slot and variant) and its frame on the canvas (bounds in canvas pixels); the packed avatar\'s findings with the layer they name. `mask: true` marks a check whose problem pixels quality.mask shows. A waiver is only proposed by an agent; a person decides it.',
      run: ({ folder }) => {
        let workspace = workspaceOf(folder);
        let avatar = packed(folder);
        return qualityReview(workspace, severitiesOf(workspace), avatar ? checkResults(avatar, workspace).results : []);
      },
    },
    'quality.mask': {
      stages: [
        'S2',
        'S3',
      ],
      description: 'The problem pixels of a layer variant (its alpha noise: specks red, faint baseline noise amber) as a mask over the box around them, with the variant before and after the build\'s cleaning; with `against`, another variant of the slot as the before, to compare a fix. PNG data URLs scaled to `size` (longest side, default 320); `box` is the frame in canvas pixels.',
      run: ({ folder, slot, variant, against, size = MASK_VIEW }) => {
        let workspace = workspaceOf(folder);
        let after = measured(folder, variantOf(workspace, slot, variant));
        let other = against ? measured(folder, variantOf(workspace, slot, against)) : null;
        let union = other && other.image.width === after.image.width && other.image.height === after.image.height
          ? after.mask.map((mark, p) => Math.max(mark, other.mask[p])) : after.mask;
        let box = markedBox(union, after.image.width, after.image.height);
        let counts = (noise) => ({
          faint: noise.faint,
          specks: noise.specks,
          max: noise.max,
        });
        let result = {
          slot,
          variant,
          against: against ?? null,
          noise: counts(after.noise),
          ...(other ? { againstNoise: counts(other.noise) } : {}),
          box,
        };
        if (!box) return result;
        let scale = Math.min(1, Math.min(2048, Math.max(32, size)) / Math.max(box.width, box.height));
        return {
          ...result,
          scale,
          images: {
            before: other ? view(other.image, box, scale) : view(after.image, box, scale),
            beforeMask: view(other?.image ?? after.image, box, scale, other?.mask ?? after.mask),
            after: other ? view(after.image, box, scale) : view(cleaned(after.image), box, scale),
            // The cleaning takes the faint noise away; specks stay, so they are what is left after it.
            afterMask: view(after.image, box, scale, other ? after.mask : after.mask.map((mark) => (mark === NOISE_SPECK ? mark : 0))),
          },
        };
      },
    },
  };
}

/** The part of a scene a finding's path names: `layers[2]`, `actors[0]`, `assets[1]...`. */
const SCENE_PARTS = {
  layers: 'layer',
  actors: 'actor',
  assets: 'asset',
};

/**
 * The quality review of a scene folder: each finding of the scene checks with its severity, outstanding unless it is
 * advisory (scenes have no waivers), linked to the layer, actor or asset its path names and to the composition and
 * time it is seen in (a check of the rest pose is at 0 ms).
 *
 * @param {string} folder
 * @param {{ uncut?: string[] }} [options]
 */
export function sceneQualityReview(folder, { uncut = [] } = {}) {
  let { scene, sha256, findings } = checkSceneFolder(folder, { uncut });
  let rows = findings.map((finding) => {
    let [, list, index] = /^(layers|actors|assets)\[(\d+)\]/.exec(finding.path ?? '') ?? [];
    let part = list ? scene?.[list]?.[Number(index)] : null;
    let composition = /\b(desktop|portrait)\b/.exec(`${finding.path ?? ''} ${finding.message}`)?.[1] ?? null;
    return {
      check: finding.id,
      severity: finding.severity,
      message: finding.message,
      path: finding.path ?? null,
      outstanding: finding.severity !== 'advisory',
      waiver: null,
      target: part ? {
        kind: SCENE_PARTS[list],
        id: part.id,
      } : null,
      frame: composition ? {
        composition,
        timeMs: /at rest/.test(finding.message) ? 0 : frameTime(finding.message),
      } : null,
    };
  });
  return {
    sha256,
    summary: {
      findings: rows.length,
      outstanding: rows.filter((row) => row.outstanding).length,
      hard: rows.filter((row) => row.severity === 'hard').length,
    },
    findings: rows,
  };
}
