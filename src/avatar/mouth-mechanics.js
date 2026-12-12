// How an avatar's mouth may move. Every avatar has the same functional speech states (the base visemes); how they
// look and move depends on the character's style and mechanics, which the avatar declares in `mouthMechanics`. A
// stylized mouth may move on its own; a mechanical jaw and a realistic face are held to their mechanics. What a
// mouth drawn by frame swaps shows cannot be measured from the rig: those criteria are left to a person's review.
// Pure: no DOM.

import { movedVertices, poseDifference, rigSnapshot, VISIBLE_MOTION } from './pose.js';

/** The mouth mechanics an avatar may declare, and what each allows. */
export const MOUTH_MECHANICS = Object.freeze({
  independent: 'stylized: the mouth may move on its own, swap drawn shapes and change size; the speech states are all it needs',
  jaw: 'a mechanical jaw: opening the mouth turns or lowers a jaw part (a bone keyed on mouth.open) while the head above it holds still',
  anatomical: 'a realistic face: opening the mouth drops the lower jaw within its natural range while the upper face holds still',
});
/** An avatar that declares nothing is checked as a stylized one. */
export const DEFAULT_MOUTH_MECHANICS = 'independent';
/** The farthest a realistic jaw drops in speech, as a share of the head height. */
const MAX_JAW_DROP = 0.15;

/**
 * @typedef {object} MouthCriterion
 * @property {string} id
 * @property {'met' | 'missing' | 'review'} status `review`: the rig cannot show it, a person looks
 * @property {string} reason why it is missing or left to review
 */

const met = (id) => ({
  id,
  status: 'met',
  reason: '',
});
const missing = (id, reason) => ({
  id,
  status: 'missing',
  reason,
});
const review = (id, reason) => ({
  id,
  status: 'review',
  reason,
});

/**
 * A realistic jaw drops within its range, and the upper lip rises less than it drops.
 *
 * @param {number | undefined} height the head height
 * @param {number} drop how far the jaw drops, in canvas pixels
 * @param {number} rise how far the upper lip rises
 * @returns {MouthCriterion}
 */
function jawRange(height, drop, rise) {
  if (!height) return review('jaw.range', 'no head rectangle: the jaw drop cannot be set against the head');
  if (drop > MAX_JAW_DROP * height) {
    return missing('jaw.range', `the jaw drops ${Math.round(drop)} px, over ${Math.round(MAX_JAW_DROP * 100)}% of the head height (${Math.round(MAX_JAW_DROP * height)} px)`);
  }
  if (rise > drop) return missing('jaw.range', `the upper lip rises ${Math.round(rise)} px, more than the jaw drops (${Math.round(drop)} px)`);
  return met('jaw.range');
}

/**
 * Whether the mouth moves as the avatar's declared mechanics allow, over its speech states.
 *
 * @param {any} avatar a valid `robla-avatar-v2` avatar
 * @param {any} rig `createRig(avatar)`
 * @param {ReadonlyArray<{ id: string, pose: Record<string, number> }>} states the speech states, the closed one first
 * @returns {{ mechanics: string, declared: boolean, criteria: MouthCriterion[] }}
 */
export function mouthMechanics(avatar, rig, states) {
  let mechanics = avatar.mouthMechanics ?? DEFAULT_MOUTH_MECHANICS;
  let result = (criteria) => ({
    mechanics,
    declared: avatar.mouthMechanics !== undefined,
    criteria,
  });
  if (mechanics === 'independent') return result([]);

  let size = avatar.canvas.height;
  let [closed, ...spoken] = states;
  let rest = rigSnapshot(rig, closed.pose);
  let widest = spoken.reduce((best, state) => (state.pose['mouth.open'] > best.pose['mouth.open'] ? state : best));
  let opened = rigSnapshot(rig, widest.pose);
  let opening = movedVertices(rest, opened, size);
  let drop = Math.max(0, ...opening.map((point) => point.dy));
  let rise = Math.max(0, ...opening.map((point) => -point.dy));
  let dropped = drop / size >= VISIBLE_MOTION;
  let swappedOnOpen = poseDifference(rest, opened).swapped;
  let speaking = spoken.map((state) => rigSnapshot(rig, state.pose));
  let moving = speaking.flatMap((pose) => movedVertices(rest, pose, size));
  let swapped = [...new Set(speaking.flatMap((pose) => poseDifference(rest, pose).swapped))];
  let byFrames = (what) => `the mouth is drawn by swapping frames (${swapped.join(', ')}): ${what}`;
  let criteria = [];

  if (mechanics === 'jaw') {
    let bone = avatar.nodes.some((node) => node.type === 'bone' && node.axes?.includes('mouth.open'));
    if (dropped && bone) criteria.push(met('jaw.part'));
    else if (dropped) criteria.push(missing('jaw.part', 'opening the mouth stretches the face: a mechanical jaw is a part moved by a bone keyed on mouth.open'));
    else if (swappedOnOpen.length) criteria.push(review('jaw.part', byFrames('check that each open frame draws the jaw part lowered')));
    else criteria.push(missing('jaw.part', 'opening the mouth moves no jaw part down'));
  } else {
    if (dropped) criteria.push(met('jaw.drop'));
    else if (swappedOnOpen.length) criteria.push(review('jaw.drop', byFrames('check that each open frame drops the lower jaw')));
    else criteria.push(missing('jaw.drop', 'opening the mouth does not drop the lower jaw'));
    // Without a measured drop, the range is part of what jaw.drop leaves to review or asks for.
    if (dropped) criteria.push(jawRange(avatar.head?.[3], drop, rise));
  }

  if (avatar.eyeLine === undefined) {
    criteria.push(review('upper-face.still', 'no eyeLine: check by eye that nothing above the mouth moves with it'));
  } else {
    let above = moving.filter((point) => point.y <= avatar.eyeLine);
    let reaching = swapped.filter((id) => {
      let positions = rest.get(id).positions;
      for (let i = 1; i < positions.length; i += 2) if (positions[i] <= avatar.eyeLine) return true;
      return false;
    });
    if (above.length) {
      criteria.push(missing('upper-face.still', `parts at or above the eye line move with the mouth (${[...new Set(above.map((point) => point.layer))].join(', ')})`));
    } else if (reaching.length) {
      criteria.push(review('upper-face.still', `frames reaching above the eye line swap with the mouth (${reaching.join(', ')}): check that the upper face stays the same`));
    } else criteria.push(met('upper-face.still'));
  }

  if (!avatar.head) {
    criteria.push(review('mouth.inside-head', 'no head rectangle: check by eye that the mouth stays on the face'));
  } else if (!moving.length && swapped.length) {
    criteria.push(review('mouth.inside-head', byFrames('check that every mouth stays on the face')));
  } else {
    let [x, y, width, height] = avatar.head;
    let outside = moving.filter((point) => point.x + point.dx < x || point.x + point.dx > x + width
      || point.y + point.dy < y || point.y + point.dy > y + height);
    if (outside.length) criteria.push(missing('mouth.inside-head', `the mouth moves outside the head rectangle (${[...new Set(outside.map((point) => point.layer))].join(', ')})`));
    else criteria.push(met('mouth.inside-head'));
  }
  return result(criteria);
}
