// What the viewer shows, derived from a workspace (avatar.workspace.json) without the DOM: the slot tree, the variant
// in view with its parent, the passport rows and the selection a snapshot names. The viewer never writes: selecting a
// variant or a snapshot here only changes what is shown.

import { EDITOR_TEXT } from './editor-text.js';
import { PRODUCTION_TEXT } from './production-text.js';

/**
 * @param {number | null | undefined} value share 0..1
 */
export function formatShare(value) {
  return typeof value === 'number' ? `${Math.round(value * 100)}%` : '';
}

/**
 * @param {number | null | undefined} value
 */
export function formatPx(value) {
  return typeof value === 'number' ? `${Math.round(value * 100) / 100} px` : '';
}

/**
 * How many snapshots name each variant of a slot.
 *
 * @param {any} workspace
 * @param {string} slotId
 */
function snapshotCounts(workspace, slotId) {
  let counts = {};
  for (let snapshot of workspace.snapshots ?? []) {
    let variantId = snapshot.selection?.[slotId];
    if (variantId) counts[variantId] = (counts[variantId] ?? 0) + 1;
  }
  return counts;
}

/**
 * @typedef {object} TreeLabels
 * @property {string} [pick]
 * @property {string} [picked]
 * @property {(count: number) => string} [findingCount]
 * @property {(count: number) => string} [snapshotCount]
 */

/**
 * Badges of a variant in the tree: its colour match, finding count and how many snapshots keep it (the passport has
 * the rest).
 *
 * @param {any} variant
 * @param {number} snapshots
 * @param {TreeLabels} labels
 */
function variantBadges(variant, snapshots, labels) {
  let findings = variant.findings?.length ?? 0;
  return [
    formatShare(variant.registration?.colourMatch),
    findings ? labels.findingCount?.(findings) ?? String(findings) : '',
    snapshots ? labels.snapshotCount?.(snapshots) ?? String(snapshots) : '',
  ].filter(Boolean);
}

/**
 * The tree id of a slot (`slot:<slot>`), of one of its variants (`slot:<slot>/<variant>`) or of a packed layer
 * (`layer:<id>`).
 */
export const TREE_IDS = {
  rig: 'rig',
  slots: 'slots',
  slot: (slotId) => `slot:${slotId}`,
  variant: (slotId, variantId) => `slot:${slotId}/${variantId}`,
  layer: (layerId) => `layer:${layerId}`,
};

/**
 * Tree items of the source slots: one branch per slot, its variants as its history, newest first. The variant a
 * slot uses carries a pressed `pick` action, the others an unpressed one, or none without a `pick` label (a
 * read-only editor); `shown` marks the variant in view.
 *
 * @param {any} workspace
 * @param {Record<string, string>} [selection] slot -> variant shown; defaults to each slot's selected variant
 * @param {TreeLabels} [labels] accessible names of the pick action and the badge formats
 */
export function slotTreeItems(workspace, selection = {}, labels = {}) {
  return Object.entries(workspace?.slots ?? {}).map(([slotId, slot]) => {
    let shown = selection[slotId] ?? slot.selected;
    let kept = snapshotCounts(workspace, slotId);
    let history = Object.entries(slot.variants).sort(([, a], [, b]) => String(b.measuredAt ?? '').localeCompare(String(a.measuredAt ?? '')));
    return {
      id: TREE_IDS.slot(slotId),
      label: slotId,
      icon: 'image',
      kind: slot.layerClass ?? slot.role ?? '',
      badges: [
        shown,
      ].filter(Boolean),
      children: history.map(([variantId, variant]) => ({
        id: TREE_IDS.variant(slotId, variantId),
        label: variantId === shown ? `${variantId} *` : variantId,
        icon: 'history',
        badges: variantBadges(variant, kept[variantId] ?? 0, labels),
        actions: labels.pick || variantId === slot.selected ? [
          {
            id: 'pick',
            icon: variantId === slot.selected ? 'radio_button_checked' : 'radio_button_unchecked',
            label: variantId === slot.selected ? labels.picked : labels.pick,
            pressed: variantId === slot.selected,
          },
        ] : [],
      })),
    };
  });
}

/**
 * Tree items of the packed rig's layers, front first as in a layer stack, each with a visibility action.
 *
 * @param {any} avatar the packed avatar.json
 * @param {string[]} hidden ids of the hidden layers
 * @param {{ hide?: string, show?: string }} [labels] accessible names of the visibility action
 */
export function rigTreeItems(avatar, hidden = [], labels = {}) {
  let off = new Set(hidden);
  return [...(avatar?.layers ?? [])].sort((a, b) => (b.order ?? 0) - (a.order ?? 0)).map((layer) => ({
    id: TREE_IDS.layer(layer.id),
    label: layer.id,
    icon: layer.effect ? 'auto_awesome' : 'layers',
    muted: off.has(layer.id),
    actions: [
      {
        id: 'visibility',
        icon: off.has(layer.id) ? 'visibility_off' : 'visibility',
        label: off.has(layer.id) ? labels.show : labels.hide,
        pressed: !off.has(layer.id),
      },
    ],
  }));
}

/**
 * @param {string} id a tree id (`TREE_IDS`)
 * @returns {{ kind: 'slot' | 'layer' | 'group', slot?: string, variant?: string | null, layer?: string }}
 */
export function parseTreeId(id) {
  if (id.startsWith('layer:')) return {
    kind: 'layer',
    layer: id.slice('layer:'.length),
  };
  if (!id.startsWith('slot:')) return {
    kind: 'group',
  };
  let rest = id.slice('slot:'.length);
  let cut = rest.indexOf('/');
  return cut < 0 ? {
    kind: 'slot',
    slot: rest,
    variant: null,
  } : {
    kind: 'slot',
    slot: rest.slice(0, cut),
    variant: rest.slice(cut + 1),
  };
}

/**
 * An image the viewport draws: its file in the character folder and where it sits on the canvas.
 *
 * @typedef {Object} PlacedImage
 * @property {string} file
 * @property {number} x
 * @property {number} y
 * @property {number} scale parent pixels per image pixel
 * @property {number} [scaleY] vertical scale of a separately generated map
 */

/**
 * @param {any} variant
 * @returns {PlacedImage}
 */
function placed(variant) {
  if (variant.placement) return {
    file: variant.file,
    ...variant.placement,
  };
  let registration = variant.registration;
  return {
    file: variant.file,
    x: registration?.x ?? 0,
    y: registration?.y ?? 0,
    scale: registration?.scale ?? 1,
  };
}

/**
 * The parent variant a passport was registered on (by its hash), else the parent slot's shown variant.
 *
 * @param {any} parentSlot
 * @param {string | undefined} sha256
 * @param {string | undefined} shown
 */
function parentVariantOf(parentSlot, sha256, shown) {
  let registeredOn = Object.values(parentSlot.variants).find((candidate) => sha256 && candidate.sha256 === sha256);
  return registeredOn ?? parentSlot.variants[shown ?? parentSlot.selected];
}

/**
 * The variant in view, the parent image it was registered on and the other variants of its slot, which the A/B
 * flip can compare against.
 *
 * @param {any} workspace
 * @param {string} slotId
 * @param {string | null} [variantId] defaults to the shown variant
 * @param {Record<string, string>} [selection]
 */
export function variantView(workspace, slotId, variantId = null, selection = {}) {
  let slot = workspace?.slots?.[slotId];
  if (!slot) return null;
  let id = variantId ?? selection[slotId] ?? slot.selected;
  let variant = slot.variants[id];
  if (!variant) return null;
  let parentSlotId = variant.parent?.slot ?? slot.parent;
  let parentSlot = parentSlotId ? workspace.slots[parentSlotId] : null;
  let parentVariant = parentSlot ? parentVariantOf(parentSlot, variant.parent?.sha256, selection[parentSlotId]) : null;
  return {
    slot: slotId,
    variant: id,
    layerClass: slot.layerClass ?? null,
    canvas: workspace.canvas,
    layer: placed(variant),
    parent: parentVariant ? {
      slot: parentSlotId,
      ...placed(parentVariant),
      x: parentVariant.placement?.x ?? 0,
      y: parentVariant.placement?.y ?? 0,
      scale: parentVariant.placement?.scale ?? 1,
    } : null,
    siblings: Object.keys(slot.variants).filter((other) => other !== id),
    passport: variant,
  };
}

/**
 * Rows of a passport, keyed for the page's copy. Empty values are left out.
 *
 * @param {any} variant
 * @returns {{ key: string, value: string }[]}
 */
export function passportRows(variant) {
  if (!variant) return [];
  let registration = variant.registration ?? {};
  let rows = [
    ['file', variant.file],
    ['status', variant.status],
    ['size', variant.width && variant.height ? `${variant.width} x ${variant.height}` : ''],
    ['bounds', Array.isArray(variant.bounds) ? variant.bounds.join(' ') : ''],
    ['parent', variant.parent?.slot ?? ''],
    ['method', registration.method ?? ''],
    ['scale', typeof registration.scale === 'number' ? String(registration.scale) : ''],
    ['offset', typeof registration.x === 'number' ? `${registration.x}, ${registration.y}` : ''],
    ['colourMatch', formatShare(registration.colourMatch)],
    ['landmarkResidual', formatPx(registration.landmarkResidualPx)],
    ['landmarkP90', formatPx(registration.landmarkP90Px)],
    ['landmarkInliers', formatShare(registration.landmarkInliers)],
    ['landmarkPoints', typeof registration.landmarkPoints === 'number' ? String(registration.landmarkPoints) : ''],
    ['alphaNoise', typeof variant.alpha?.noise === 'number' ? String(variant.alpha.noise) : ''],
    ['measuredAt', variant.measuredAt ?? registration.measuredAt ?? ''],
    ['note', variant.note ?? ''],
  ];
  return rows.filter(([, value]) => value).map(([key, value]) => ({
    key,
    value: String(value),
  }));
}

/**
 * The selection (slot -> variant) a snapshot names; slots it does not name keep their selected variant.
 *
 * @param {any} workspace
 * @param {string} snapshotId
 */
export function snapshotSelection(workspace, snapshotId) {
  let snapshot = workspace?.snapshots?.find((entry) => entry.id === snapshotId);
  return snapshot ? { ...snapshot.selection } : {};
}

/**
 * The decisions of a workspace as list rows: what each covers, who made it and its state.
 *
 * @param {any} workspace
 */
export function decisionRows(workspace) {
  return workspace.decisions.map((decision) => ({
    id: decision.id,
    summary: decision.type === 'waiver'
      ? `${decision.check} (${decision.scope}): ${decision.reason}${PRODUCTION_TEXT.findingOf(decision)}`
      : `${decision.item} ${decision.from ?? ''} -> ${decision.to}`,
    meta: decision.type === 'waiver' ? PRODUCTION_TEXT.decisionMeta(decision) : [decision.state, decision.by].filter(Boolean).join(', '),
    proposed: decision.state === 'proposed',
  }));
}

/**
 * The page's notice for a workspace it may not write: who holds the folder, or why the lock was refused when no
 * process holds it (a folder this editor cannot write to).
 *
 * @param {{ writable: boolean, holder?: { owner: string, pid: number } | null, refusal?: string }} info
 */
export function readOnlyNotice({ writable, holder, refusal }) {
  if (writable) return '';
  return holder ? `${EDITOR_TEXT.readOnly} ${holder.owner} (pid ${holder.pid})` : `${EDITOR_TEXT.readOnlyRefused} ${refusal}`;
}
