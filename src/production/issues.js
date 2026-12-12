// The open issues of a character: everything that stands between it and acceptance, in one list an agent and a
// person read the same way. Recorded issues (what someone saw that no check reports), the base level (required
// mouths and emotions), the packed avatar's findings, the next actions of the workflow, waivers a person has to
// decide and the one look at the assembled rig the noise baseline asks for. Each names who settles it: an agent may
// settle any issue but a person's decision and the owner's verdict. Resolved recorded issues stay listed with their
// resolution.

import { baseLevel } from '../avatar/base-level.js';
import { ALPHA_NOISE_MAX } from './alpha.js';

/** The stage whose pass is the owner's; the look for baseline noise belongs to it. */
const REVIEW_STAGE = 'S7';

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
  for (let result of avatarResults.filter((entry) => entry.blocking)) {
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
