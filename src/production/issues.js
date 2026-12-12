// The open issues of a character: everything that stands between it and acceptance, in one list an agent and a
// person read the same way. Recorded issues (what someone saw that no check reports), the base level (the base
// standard's speech states, emotions, blink, breath and mouth mechanics, with the mouth criteria left to a person's
// review), the packed avatar's findings, the next actions of the workflow, waivers a person has to decide and the one
// look at the assembled rig the noise baseline asks for. Each names who settles it: an agent may settle any issue but
// a person's decision, a person's review and the owner's verdict. Resolved recorded issues stay listed with their
// resolution.

import { BASE_MOTION, BASE_STANDARD, baseLevel } from '../avatar/base-level.js';
import { ALPHA_NOISE_MAX } from './alpha.js';
import { judgeFindings } from './workspace.js';

/** The stage whose pass is the owner's; the look for baseline noise belongs to it. */
const REVIEW_STAGE = 'S7';
/** The workspace checks of the base standard: every selected rig layer is held to them. */
const WORKSPACE_STANDARD = Object.freeze(['layer.alpha-noise', 'registration.not-on-master']);
/** Findings of the packed avatar a base-level issue already states. */
const MOTION_INPUTS = new Set(BASE_MOTION.map((motion) => motion.input));
const coveredByBase = (result) => result.check === 'check/mouth.mechanics'
  || (['check/input.missing', 'check/input.unseen'].includes(result.check) && MOTION_INPUTS.has(result.subject));

/**
 * @typedef {object} Issue
 * @property {string} kind recorded | base | avatar | workflow | decision | review
 * @property {string} subject what it is about
 * @property {string} message
 * @property {string} action the command or step that settles it
 * @property {'agent' | 'person' | 'owner'} who who settles it: an agent (or a person), a person only, the owner only
 * @property {string} [id] a recorded issue's id
 */

/**
 * @param {{
 *   workspace: any,
 *   avatar: any | null,
 *   avatarResults: Array<{ check: string, subject: string | null, message: string, severity: string, blocking: boolean }>,
 *   actions: Array<{ action: string, target: string, reason: string }>,
 * }} state `avatarResults` are the judged findings of the packed avatar; `actions` the workflow's next actions
 * @returns {{ baseLevelMet: boolean | null, issues: Issue[] }}
 */
export function openIssues({ workspace, avatar, avatarResults, actions }) {
  let issues = (workspace.issues ?? []).filter((issue) => issue.state === 'open').map((issue) => ({
    kind: 'recorded',
    id: issue.id,
    subject: issue.subject ?? '',
    message: `${issue.text} (${issue.by}, ${issue.at})`,
    action: 'issue.resolve',
    who: 'agent',
  }));
  let level = avatar ? baseLevel(avatar) : null;
  if (!level) {
    issues.push({
      kind: 'base',
      subject: 'out/avatar.json',
      message: 'no packed avatar: the base level (mouths and emotions) cannot be read',
      action: 'pack the rig (S4)',
      who: 'agent',
    });
  }
  for (let viseme of level?.visemes.filter((entry) => entry.status === 'missing') ?? []) {
    issues.push({
      kind: 'base',
      subject: `mouth ${viseme.id}`,
      message: `required mouth ${viseme.id} (${viseme.sounds}) is missing: it ${viseme.reason}`,
      action: 'make the mouth and pack the rig (S2-S4)',
      who: 'agent',
    });
  }
  for (let emotion of level?.emotions.filter((entry) => entry.status === 'missing') ?? []) {
    issues.push({
      kind: 'base',
      subject: `emotion ${emotion.id}`,
      message: `required emotion ${emotion.id} is missing: ${emotion.reason}`,
      action: 'give the face a way to show it and pack the rig (S2-S4)',
      who: 'agent',
    });
  }
  for (let motion of level?.motion.filter((entry) => entry.status === 'missing') ?? []) {
    issues.push({
      kind: 'base',
      subject: motion.id,
      message: `required ${motion.id} is missing: ${motion.reason}`,
      action: 'rig the input and pack the rig (S4)',
      who: 'agent',
    });
  }
  for (let criterion of level?.mouth.criteria ?? []) {
    if (criterion.status === 'met') continue;
    let gap = criterion.status === 'missing';
    issues.push({
      kind: gap ? 'base' : 'review',
      subject: `mouth ${criterion.id}`,
      message: `${level.mouth.mechanics} mouth: ${criterion.reason}`,
      action: gap ? 'rig the mouth as its mechanics ask, or declare the mechanics it has, and pack the rig (S4)' : 'look at the speech states in the editor (robla_ui_avatar_speak)',
      who: gap ? 'agent' : 'person',
    });
  }
  for (let result of avatarResults.filter((entry) => entry.blocking && !coveredByBase(entry))) {
    issues.push({
      kind: 'avatar',
      subject: result.subject ?? result.check,
      message: `${result.severity}: ${result.message}`,
      action: result.severity === 'hard' ? 'fix it' : 'fix it, or propose a waiver for a person to decide',
      who: 'agent',
    });
  }
  for (let action of actions) {
    let verdict = action.action === 'stage.set' && action.target === REVIEW_STAGE
      && workspace.stages[REVIEW_STAGE]?.status === 'AWAITING_OWNER';
    issues.push({
      kind: 'workflow',
      subject: action.target,
      message: verdict ? `${action.reason}: the owner gives the ${REVIEW_STAGE} verdict` : action.reason,
      action: action.action,
      who: verdict ? 'owner' : 'agent',
    });
  }
  for (let decision of workspace.decisions.filter((entry) => entry.type === 'waiver' && entry.state === 'proposed')) {
    issues.push({
      kind: 'decision',
      subject: `${decision.id} ${decision.check} (${decision.scope})`,
      message: `proposed waiver awaits a person: ${decision.reason}`,
      action: 'decision.grant (people only)',
      who: 'person',
    });
  }
  let noisy = Object.entries(workspace.slots)
    .filter(([slotId]) => slotId !== 'master')
    .map(([slotId, slot]) => [slotId, slot.variants[slot.selected]?.alpha?.noiseMax ?? 0])
    .filter(([, max]) => max > 0 && max <= ALPHA_NOISE_MAX);
  if (noisy.length && workspace.stages[REVIEW_STAGE]?.status !== 'PASSED') {
    issues.push({
      kind: 'review',
      subject: 'assembled rig',
      message: `baseline generator noise (up to ${Math.max(...noisy.map(([, max]) => max))}/255) in ${noisy.length} layer(s): look once at the assembled rig for anything visible; visible noise is a defect`,
      action: `${REVIEW_STAGE} review`,
      who: 'owner',
    });
  }
  return {
    baseLevelMet: level ? level.met : null,
    issues,
  };
}

/**
 * The base standard's workspace criteria: no selected rig layer (the master is measured, not held to them) with an
 * unwaived finding of the noise baseline or of a part the master does not show, and the one look at the assembled
 * rig, which the owner's pass of the review stage settles.
 *
 * @param {any} workspace
 * @returns {Array<{ id: string, checked: string, status: string, reason: string }>} `checked`: workspace or review;
 *   `status`: met, missing or review
 */
export function workspaceStandard(workspace) {
  let findings = Object.entries(workspace.slots)
    .filter(([slotId, slot]) => slotId !== 'master' && !slot.missing)
    .map(([, slot]) => slot.variants[slot.selected])
    .filter((variant) => variant && variant.status !== 'rejected')
    .flatMap((variant) => (variant.findings ?? []).filter((finding) => WORKSPACE_STANDARD.includes(finding.check)));
  let open = judgeFindings(workspace, findings, new Map()).filter((result) => !result.waivedBy);
  let looked = workspace.stages[REVIEW_STAGE]?.status === 'PASSED';
  return [
    ...WORKSPACE_STANDARD.map((id) => {
      let against = open.filter((result) => result.check === `check/${id}`);
      return {
        id,
        checked: 'workspace',
        status: against.length ? 'missing' : 'met',
        reason: against.map((result) => result.message).join('; '),
      };
    }),
    {
      id: 'rig.look',
      checked: 'review',
      status: looked ? 'met' : 'review',
      reason: looked ? '' : `the ${REVIEW_STAGE} look at the assembled rig is open`,
    },
  ];
}

/**
 * Where the character stands on each criterion of the base standard: the packed avatar's (from `baseLevel`) and the
 * workspace's. `met` is true when no criterion is missing; what is left to review is listed, not counted.
 *
 * @param {ReturnType<typeof baseLevel>} level
 * @param {any} workspace
 */
export function standardReport(level, workspace) {
  let presence = (entries) => (entries.every((entry) => entry.status === 'present') ? 'met' : 'missing');
  let mouth = level.mouth.criteria.map((criterion) => criterion.status);
  let avatar = {
    speech: presence(level.visemes),
    emotions: presence(level.emotions),
    blink: presence(level.motion.filter((motion) => motion.id === 'blink')),
    breath: presence(level.motion.filter((motion) => motion.id === 'breath')),
    'mouth.mechanics': mouth.includes('missing') ? 'missing' : mouth.includes('review') ? 'review' : 'met',
  };
  let produced = new Map((workspace ? workspaceStandard(workspace) : []).map((criterion) => [criterion.id, criterion]));
  let criteria = BASE_STANDARD.map(({ id, checked, text }) => ({
    id,
    checked,
    text,
    status: avatar[id] ?? produced.get(id)?.status ?? 'unknown',
    reason: produced.get(id)?.reason ?? (avatar[id] || workspace ? '' : 'no workspace: not measured'),
  }));
  return {
    criteria,
    met: criteria.every((criterion) => criterion.status !== 'missing'),
  };
}

/**
 * The recorded issues someone resolved, with the note on what was done and how it was checked.
 *
 * @param {any} workspace
 */
export function resolvedIssues(workspace) {
  return (workspace.issues ?? []).filter((issue) => issue.state === 'resolved').map((issue) => ({
    id: issue.id,
    subject: issue.subject ?? '',
    text: issue.text,
    by: issue.by,
    at: issue.at,
    resolution: issue.resolution,
  }));
}
