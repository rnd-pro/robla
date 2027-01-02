// The production workspace of one character (`avatar.workspace.json`): the slots of its layer plan, the variants of
// each slot with their passports, which variant each slot uses, snapshots of that selection, the catalog items the
// project is pinned to, stage status, the tours that use the character, decisions (waivers, overrides), lessons and the
// issues people and agents recorded on it.
// Pure functions over plain data; every change returns a new workspace, so the caller decides when to write it.

import { STAGES, SEVERITIES, compareVersions, diffCatalogItem } from './catalog.js';
import { staleGraphVariants, validateGraph } from './production-graph.js';
import { validatePortrait } from './portrait-plan.js';

export const WORKSPACE_SCHEMA = 'robla-avatar-workspace';
export const WORKSPACE_FILE = 'avatar.workspace.json';
/** The stage status vocabulary of the ChatGPT executor profile (section 4): status stays apart from approval. */
export const STAGE_STATUSES = Object.freeze(['NOT_STARTED', 'IN_PROGRESS', 'PASSED', 'FAILED', 'BLOCKED', 'AWAITING_OWNER']);
export const VARIANT_STATUSES = Object.freeze(['candidate', 'accepted', 'rejected']);
export const ISSUE_STATES = Object.freeze(['open', 'resolved']);
/** The master slot: the parent of every layer that names no other. */
export const MASTER_SLOT = 'master';

const clone = (value) => structuredClone(value);
const isText = (value) => typeof value === 'string' && value.length > 0;
const SHA256 = /^[0-9a-f]{64}$/;
const isShare = (value) => typeof value === 'number' && value >= 0 && value <= 1;

/**
 * @param {{ id: string, name?: string, canvas: { width: number, height: number }, lock?: Record<string, string> }} options
 */
export function createWorkspace({ id, name = id, canvas, lock = {} }) {
  return {
    schema: WORKSPACE_SCHEMA,
    version: 1,
    id,
    name,
    canvas: {
      width: canvas.width,
      height: canvas.height,
    },
    catalog: {
      lock: { ...lock },
    },
    stages: Object.fromEntries(Object.keys(STAGES).map((stage) => [stage, {
      status: 'NOT_STARTED',
      note: '',
    }])),
    slots: {},
    graph: {},
    snapshots: [],
    decisions: [],
    lessons: [],
    attempts: [],
  };
}

/**
 * @param {any} workspace
 * @returns {{ valid: boolean, errors: string[] }}
 */
export function validateWorkspace(workspace) {
  let errors = [];
  if (workspace?.schema !== WORKSPACE_SCHEMA || workspace.version !== 1) {
    return { valid: false, errors: [`workspace: schema must be "${WORKSPACE_SCHEMA}" version 1`] };
  }
  if (!isText(workspace.id)) errors.push('workspace: needs an id');
  try {
    validateGraph(workspace);
    validatePortrait(workspace);
  } catch (error) {
    errors.push(error.message);
  }
  if (!(Number.isInteger(workspace.canvas?.width) && Number.isInteger(workspace.canvas?.height))) errors.push('workspace: canvas needs an integer width and height');
  for (let [id, version] of Object.entries(workspace.catalog?.lock ?? {})) {
    if (!/^\d+\.\d+\.\d+$/.test(version)) errors.push(`workspace: catalog lock pins ${id} to "${version}", not x.y.z`);
  }
  for (let [stage, entry] of Object.entries(workspace.stages ?? {})) {
    if (!Object.hasOwn(STAGES, stage) || !STAGE_STATUSES.includes(entry?.status)) errors.push(`workspace: stage ${stage} needs a status of ${STAGE_STATUSES.join(', ')}`);
  }
  for (let [slotId, slot] of Object.entries(workspace.slots ?? {})) {
    let label = `slot "${slotId}"`;
    if (slotId !== MASTER_SLOT && !Object.hasOwn(workspace.slots, slot.parent ?? '')) errors.push(`${label}: parent must name a slot`);
    if (slot.selected != null && !Object.hasOwn(slot.variants ?? {}, slot.selected)) errors.push(`${label}: selected names no variant`);
    for (let [variantId, passport] of Object.entries(slot.variants ?? {})) {
      let where = `${label} variant "${variantId}"`;
      if (!isText(passport.file) || !SHA256.test(passport.sha256 ?? '')) errors.push(`${where}: needs a file and a sha256`);
      if (!VARIANT_STATUSES.includes(passport.status)) errors.push(`${where}: status must be one of ${VARIANT_STATUSES.join(', ')}`);
      if (passport.parent && !SHA256.test(passport.parent.sha256 ?? '')) errors.push(`${where}: parent needs the sha256 it was made from`);
      let found = passport.registration;
      if (found && !(isShare(found.colourMatch) && (found.landmarkResidualPx === null || found.landmarkResidualPx >= 0))) {
        errors.push(`${where}: registration needs a colourMatch in 0..1 and a landmarkResidualPx that is null or >= 0`);
      }
    }
  }
  for (let snapshot of workspace.snapshots ?? []) {
    for (let [slotId, variantId] of Object.entries(snapshot.selection ?? {})) {
      if (!workspace.slots?.[slotId]?.variants?.[variantId]) errors.push(`snapshot "${snapshot.id}": ${slotId} -> ${variantId} is not a variant`);
    }
  }
  for (let tour of workspace.tours ?? []) {
    if (!isText(tour?.scenes) || typeof (tour.locale ?? '') !== 'string') errors.push('workspace: a tour needs a scenes folder and a locale (may be empty)');
  }
  for (let issue of workspace.issues ?? []) {
    if (!isText(issue?.id) || !isText(issue.text) || !isText(issue.by) || !ISSUE_STATES.includes(issue.state)) {
      errors.push(`issue "${issue?.id}": needs an id, a text, who raised it and a state (${ISSUE_STATES.join(', ')})`);
    }
  }
  for (let decision of workspace.decisions ?? []) {
    if (!['waiver', 'override'].includes(decision.type) || !isText(decision.reason) || !isText(decision.by)) {
      errors.push(`decision "${decision.id}": needs a type (waiver, override), a reason and who made it`);
    }
  }
  return { valid: errors.length === 0, errors };
}

/** The variant a slot draws with: the selected one. */
export const selectedVariant = (workspace, slotId) => {
  let slot = workspace.slots[slotId];
  return slot?.selected ? slot.variants[slot.selected] : null;
};

/**
 * Variants whose recorded parent is no longer what their parent slot uses, or whose parent was rejected. Only the
 * selected variants matter for the drawing, but every variant is reported, so a candidate made from an old master
 * is not picked by mistake.
 *
 * @returns {Array<{ slot: string, variant: string, reason: string }>}
 */
export function staleVariants(workspace) {
  let stale = staleGraphVariants(workspace);
  for (let [slotId, slot] of Object.entries(workspace.slots)) {
    if (workspace.graph?.[slotId]) continue;
    for (let [variantId, passport] of Object.entries(slot.variants)) {
      if (!passport.parent) continue;
      let parentSlot = workspace.slots[passport.parent.slot];
      let made = Object.values(parentSlot?.variants ?? {}).find((variant) => variant.sha256 === passport.parent.sha256);
      let current = selectedVariant(workspace, passport.parent.slot);
      if (!made) stale.push({ slot: slotId, variant: variantId, reason: 'its parent image is no longer in the workspace' });
      else if (made.status === 'rejected') stale.push({ slot: slotId, variant: variantId, reason: 'it was made from a rejected parent' });
      else if (current && current.sha256 !== made.sha256) stale.push({ slot: slotId, variant: variantId, reason: `the ${passport.parent.slot} it was made from is no longer selected` });
    }
  }
  return stale;
}

/** Picks which variant a slot draws with. */
export function selectVariant(workspace, slotId, variantId) {
  if (!workspace.slots[slotId]?.variants[variantId]) throw new Error(`workspace: ${slotId} has no variant ${variantId}`);
  let next = clone(workspace);
  next.slots[slotId].selected = variantId;
  return next;
}

/**
 * Marks a variant accepted, rejected or back to candidate, with a note and who judged it (`{ by, role }`, kept so a
 * person sees which judgements an agent made and can overrule them).
 */
export function judgeVariant(workspace, slotId, variantId, status, note = '', judgedBy = null) {
  if (status === 'accepted' && workspace.graph?.[slotId]) {
    let stale = staleVariants(workspace).find((item) => item.slot === slotId && item.variant === variantId);
    if (stale) throw new Error(slotId + ': ' + stale.reason);
  }
  if (!VARIANT_STATUSES.includes(status)) throw new Error(`workspace: unknown variant status ${status}`);
  if (!workspace.slots[slotId]?.variants[variantId]) throw new Error(`workspace: ${slotId} has no variant ${variantId}`);
  let next = clone(workspace);
  Object.assign(next.slots[slotId].variants[variantId], {
    status,
    note,
    ...(judgedBy ? { judgedBy } : {}),
  });
  return next;
}

/** Records the current selection of every slot, so it can be compared with another or restored. */
export function takeSnapshot(workspace, { label = '', by, at = new Date().toISOString(), pinned = false }) {
  let next = clone(workspace);
  let id = `snap-${String(next.snapshots.length + 1).padStart(3, '0')}`;
  let selection = Object.fromEntries(Object.entries(next.slots).filter(([, slot]) => slot.selected).map(([slotId, slot]) => [slotId, slot.selected]));
  next.snapshots.push({
    id,
    label,
    by,
    at,
    pinned,
    selection,
  });
  return {
    workspace: next,
    id,
  };
}

/** Pins a snapshot (a selection to keep) or unpins it. */
export function pinSnapshot(workspace, snapshotId, pinned = true) {
  let next = clone(workspace);
  let snapshot = next.snapshots.find((entry) => entry.id === snapshotId);
  if (!snapshot) throw new Error(`workspace: no snapshot ${snapshotId}`);
  snapshot.pinned = Boolean(pinned);
  return next;
}

/** Selects every variant a snapshot names; slots added after it keep their selection. */
export function restoreSnapshot(workspace, snapshotId) {
  let snapshot = workspace.snapshots.find((entry) => entry.id === snapshotId);
  if (!snapshot) throw new Error(`workspace: no snapshot ${snapshotId}`);
  let next = clone(workspace);
  for (let [slotId, variantId] of Object.entries(snapshot.selection)) {
    if (next.slots[slotId]?.variants[variantId]) next.slots[slotId].selected = variantId;
  }
  return next;
}

/** The slots two snapshots select differently: what an A/B flip changes. */
export function compareSnapshots(workspace, a, b) {
  let [first, second] = [a, b].map((id) => workspace.snapshots.find((entry) => entry.id === id)?.selection);
  if (!first || !second) throw new Error('workspace: compare needs two known snapshots');
  let slots = new Set([...Object.keys(first), ...Object.keys(second)]);
  return [...slots].filter((slot) => first[slot] !== second[slot]).map((slot) => ({
    slot,
    a: first[slot] ?? null,
    b: second[slot] ?? null,
  }));
}

/**
 * Links a tour that uses the character (its ShowMD scenes folder, relative to the character folder when it can be),
 * for the S8 tour checks. Linking it again changes only its locale.
 *
 * @param {{ scenes: string, locale?: string }} tour
 */
export function linkTour(workspace, { scenes, locale = '' }) {
  if (!isText(scenes)) throw new Error('workspace: a tour needs its scenes folder');
  let next = clone(workspace);
  next.tours = [
    ...(next.tours ?? []).filter((tour) => tour.scenes !== scenes),
    {
      scenes,
      locale,
    },
  ];
  return next;
}

/** Removes a linked tour. */
export function unlinkTour(workspace, scenes) {
  if (!(workspace.tours ?? []).some((tour) => tour.scenes === scenes)) throw new Error(`workspace: no linked tour ${scenes}`);
  let next = clone(workspace);
  next.tours = next.tours.filter((tour) => tour.scenes !== scenes);
  return next;
}

/** Sets a stage's status. Stages are a lens for guidance: any stage may be worked on at any time. */
export function setStage(workspace, stage, status, note = '') {
  if (!Object.hasOwn(STAGES, stage) || !STAGE_STATUSES.includes(status)) throw new Error(`workspace: bad stage ${stage} or status ${status}`);
  let next = clone(workspace);
  next.stages[stage] = {
    status,
    note,
  };
  return next;
}

/**
 * Records a waiver of a check with the finding it answers. Only a person decides one: an agent's waiver is stored as
 * `proposed` and does not lower any result until a person grants it; a person's own waiver is granted at once.
 *
 * @param {{ check: string, scope?: string, reason: string, message?: string, by: string, role: 'owner' | 'human' | 'agent', at?: string, expires?: string | null }} waiver
 */
export function recordWaiver(workspace, { check, scope = 'avatar', reason, message = '', by, role, at = new Date().toISOString(), expires = null }) {
  if (!isText(reason)) throw new Error('workspace: a waiver needs a reason');
  let next = clone(workspace);
  let id = `dec-${String(next.decisions.length + 1).padStart(3, '0')}`;
  let proposed = role === 'agent';
  next.decisions.push({
    id,
    type: 'waiver',
    check,
    scope,
    reason,
    finding: {
      check,
      subject: scope,
      message,
    },
    by,
    role,
    state: proposed ? 'proposed' : 'granted',
    at,
    expires,
    ...(proposed ? {} : {
      grantedBy: by,
      decision: {
        verdict: 'granted',
        by,
        role,
        at,
        note: '',
      },
    }),
  });
  return {
    workspace: next,
    id,
  };
}

/**
 * A person's decision on a proposed waiver. Refused for an agent, for a decision already made, and for whoever
 * proposed it (no self-approval, whatever the role the request claims).
 *
 * @param {any} workspace
 * @param {string} decisionId
 * @param {'granted' | 'declined'} verdict
 * @param {{ by: string, role: string, note?: string, at?: string }} decider
 */
export function decideWaiver(workspace, decisionId, verdict, { by, role, note = '', at = new Date().toISOString() }) {
  if (role === 'agent') throw new Error('workspace: an agent cannot decide a waiver; it stays proposed for a person');
  let next = clone(workspace);
  let decision = next.decisions.find((entry) => entry.id === decisionId && entry.type === 'waiver');
  if (!decision) throw new Error(`workspace: no waiver ${decisionId}`);
  if (decision.state !== 'proposed') throw new Error(`workspace: waiver ${decisionId} is ${decision.state} already`);
  if (decision.by === by) throw new Error(`workspace: ${by} proposed waiver ${decisionId} and cannot also decide it`);
  Object.assign(decision, {
    state: verdict,
    ...(verdict === 'granted' ? { grantedBy: by } : {}),
    decision: {
      verdict,
      by,
      role,
      at,
      note,
    },
  });
  return next;
}

/** Grants a proposed waiver; only a person other than its proposer may. */
export function grantWaiver(workspace, decisionId, decider) {
  return decideWaiver(workspace, decisionId, 'granted', decider);
}

/**
 * Check results for this project: each finding gets the severity its locked profile gives it, and a granted,
 * unexpired waiver that covers it.
 *
 * @param {Array<{ check: string, subject?: string | null, message: string }>} findings check ids without the `check/` prefix
 * @param {Map<string, { severity: string, from: string }>} severities from `checkSeverities`
 * @returns {Array<{ check: string, subject: string | null, message: string, severity: string, from: string | null, waivedBy: string | null, blocking: boolean }>}
 */
export function judgeFindings(workspace, findings, severities, now = new Date().toISOString()) {
  let waivers = workspace.decisions.filter((decision) => decision.type === 'waiver' && decision.state === 'granted'
    && (!decision.expires || decision.expires > now));
  return findings.map((finding) => {
    let id = finding.check.startsWith('check/') ? finding.check : `check/${finding.check}`;
    let { severity, from } = severities.get(id) ?? {
      severity: 'gate',
      from: null,
    };
    let waiver = severity === 'hard' ? null : waivers.find((decision) => decision.check === id
      && (decision.scope === 'avatar' || decision.scope === finding.subject));
    return {
      check: id,
      subject: finding.subject ?? null,
      message: finding.message,
      severity,
      from,
      waivedBy: waiver?.id ?? null,
      blocking: severity !== 'advisory' && !waiver,
    };
  });
}

/** Appends an attempt record: what an action read, with which parameters, what it wrote and how it was judged. */
export function recordAttempt(workspace, attempt) {
  let next = clone(workspace);
  let id = `att-${String(next.attempts.length + 1).padStart(4, '0')}`;
  next.attempts.push({
    id,
    at: new Date().toISOString(),
    ...attempt,
  });
  return {
    workspace: next,
    id,
  };
}

/**
 * Records an open issue of the character: a defect or a gap someone saw that no check reports (as a layer drawn in the
 * wrong order). It stays open until someone resolves it with a note.
 *
 * @param {{ text: string, subject?: string | null, by: string, role: 'owner' | 'human' | 'agent', at?: string }} issue
 */
export function recordIssue(workspace, { text, subject = null, by, role, at = new Date().toISOString() }) {
  if (!isText(text)) throw new Error('workspace: an issue needs a text');
  let next = clone(workspace);
  next.issues ??= [];
  let id = `iss-${String(next.issues.length + 1).padStart(3, '0')}`;
  next.issues.push({
    id,
    text,
    subject,
    by,
    role,
    at,
    state: 'open',
  });
  return {
    workspace: next,
    id,
  };
}

/**
 * Resolves an open issue with a note on what was done.
 *
 * @param {string} issueId
 * @param {{ note: string, by: string, role: 'owner' | 'human' | 'agent', at?: string }} resolution
 */
export function resolveIssue(workspace, issueId, { note, by, role, at = new Date().toISOString() }) {
  if (!isText(note)) throw new Error('workspace: resolving an issue needs a note');
  let next = clone(workspace);
  let issue = next.issues?.find((entry) => entry.id === issueId);
  if (!issue) throw new Error(`workspace: no issue ${issueId}`);
  if (issue.state !== 'open') throw new Error(`workspace: issue ${issueId} is already ${issue.state}`);
  Object.assign(issue, {
    state: 'resolved',
    resolution: {
      note,
      by,
      role,
      at,
    },
  });
  return next;
}

/** Files what production taught. A lesson never edits the catalog; it becomes a proposal for its maintainer. */
export function recordLesson(workspace, { observation, evidence = [], proposal = null, by }) {
  if (!isText(observation)) throw new Error('workspace: a lesson needs an observation');
  let next = clone(workspace);
  let id = `L-${String(next.lessons.length + 1).padStart(3, '0')}`;
  next.lessons.push({
    id,
    observation,
    evidence,
    proposal,
    by,
    state: 'proposed',
  });
  return {
    workspace: next,
    id,
  };
}

/**
 * Moves one pinned catalog item to another version. Returns the diff the person confirms before the result is
 * written; the decision log records the upgrade.
 */
export function upgradeItem(workspace, catalog, id, toVersion, { by, reason = 'upgrade' }) {
  let fromVersion = workspace.catalog.lock[id];
  if (!catalog.get(id, toVersion)) throw new Error(`catalog: ${id} has no version ${toVersion}`);
  let diff = fromVersion ? diffCatalogItem(catalog, id, fromVersion, toVersion) : [];
  let next = clone(workspace);
  next.catalog.lock[id] = toVersion;
  next.decisions.push({
    id: `dec-${String(next.decisions.length + 1).padStart(3, '0')}`,
    type: 'override',
    item: id,
    from: fromVersion ?? null,
    to: toVersion,
    reason,
    by,
    at: new Date().toISOString(),
  });
  return {
    workspace: next,
    diff,
    direction: fromVersion ? Math.sign(compareVersions(toVersion, fromVersion)) : 1,
  };
}

/**
 * The lock for a new project from a preset: the preset, its traits, and the newest version of every check and of
 * the effects its traits name.
 */
export function lockFromPreset(catalog, presetId, version) {
  let preset = catalog.get(presetId, version);
  if (!preset) throw new Error(`catalog: no preset ${presetId}`);
  let lock = { [preset.id]: preset.itemVersion };
  for (let ref of preset.traits) {
    let [id, pinned] = ref.split('@');
    lock[id] = pinned;
    let effect = catalog.get(id, pinned)?.defaults?.effect;
    if (effect) lock[effect] = catalog.versions(effect).at(-1);
  }
  for (let item of catalog.items.filter((entry) => entry.kind === 'check')) lock[item.id] = catalog.versions(item.id).at(-1);
  return lock;
}

export { SEVERITIES };
