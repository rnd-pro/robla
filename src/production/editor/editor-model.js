// What the viewer shows, derived from a workspace (avatar.workspace.json) without the DOM: the slot tree, the variant
// in view with its parent, the passport rows and the selection a snapshot names. The viewer never writes: selecting a
// variant or a snapshot here only changes what is shown.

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
 * Badges of a variant in the tree: its status, colour match, landmark residual and finding count.
 *
 * @param {any} variant
 */
function variantBadges(variant) {
  let registration = variant.registration ?? {};
  return [
    variant.status,
    formatShare(registration.colourMatch),
    formatPx(registration.landmarkResidualPx),
    variant.findings?.length ? `${variant.findings.length}!` : '',
  ].filter(Boolean);
}

/**
 * Items for `sn-tree-view`: one branch per slot, one leaf per variant. A variant id is `<slot>/<variant>`.
 *
 * @param {any} workspace
 * @param {Record<string, string>} [selection] slot -> variant shown; defaults to each slot's selected variant
 */
export function slotTreeItems(workspace, selection = {}) {
  return Object.entries(workspace?.slots ?? {}).map(([slotId, slot]) => {
    let shown = selection[slotId] ?? slot.selected;
    return {
      id: slotId,
      label: slotId,
      kind: slot.layerClass ?? slot.role ?? '',
      badges: [
        shown,
      ].filter(Boolean),
      children: Object.entries(slot.variants).map(([variantId, variant]) => ({
        id: `${slotId}/${variantId}`,
        label: variantId === shown ? `${variantId} *` : variantId,
        kind: 'variant',
        badges: variantBadges(variant),
      })),
    };
  });
}

/**
 * @param {string} id `<slot>` or `<slot>/<variant>`
 * @returns {{ slot: string, variant: string | null }}
 */
export function parseTreeId(id) {
  let cut = id.indexOf('/');
  return cut < 0 ? {
    slot: id,
    variant: null,
  } : {
    slot: id.slice(0, cut),
    variant: id.slice(cut + 1),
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
 */

/**
 * @param {any} variant
 * @returns {PlacedImage}
 */
function placed(variant) {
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
      x: 0,
      y: 0,
      scale: 1,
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
 * A value shown with as many decimals as its slider step has.
 *
 * @param {number} value
 * @param {number} step
 */
export function formatTuned(value, step) {
  let decimals = Math.max(0, -Math.floor(Math.log10(step)));
  return Number(value).toFixed(decimals);
}

/**
 * The inspector rows of one section (from `describeOverrides`): one per tunable value, the group named on its first
 * row. In the moods section only the chosen state is listed.
 *
 * @param {ReturnType<typeof import('../../avatar/overrides.js').describeOverrides>} described
 * @param {'physics' | 'parallax' | 'effects' | 'moods'} section
 * @param {string} [state] the mood shown in the moods section
 */
export function inspectorRows(described, section, state) {
  let groups = described[section].filter((entry) => section !== 'moods' || entry.group === state);
  return groups.flatMap(({ group, fields }) => fields.map((field, index) => ({
    groupLabel: index === 0 && section !== 'moods' ? group : '',
    path: field.path,
    key: field.key,
    min: field.min,
    max: field.max,
    step: field.step,
    value: field.value,
    valueText: formatTuned(field.value, field.step),
    changed: field.value !== field.base,
  })));
}

/**
 * The buttons of a segmented control.
 *
 * @param {Record<string, string>} labels value -> label
 */
export function segmentButtons(labels) {
  return Object.entries(labels).map(([value, label]) => `<button type="button" value="${value}">${label}</button>`).join('');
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
      ? `${decision.check} (${decision.scope}): ${decision.reason}`
      : `${decision.item} ${decision.from ?? ''} -> ${decision.to}`,
    meta: [decision.state, decision.by, decision.grantedBy ? `granted by ${decision.grantedBy}` : ''].filter(Boolean).join(', '),
    proposed: decision.state === 'proposed',
  }));
}
