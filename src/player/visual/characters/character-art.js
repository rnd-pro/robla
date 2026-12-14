import { CLAW_WRIST } from '../hose.js';

// What the drawn characters share: the body box the rig moves, SVG art layers in body units, and the frame a claw is
// drawn in. Body units are px of the reference body (30 px radius); the art is drawn on a 90 x 90 field round the
// centre, so a character may reach 45 units (`MAX_PRESENTER_EXTENT_PX`) a side.

const FIELD = 45;

/**
 * The root the rig moves, turns and scales about its centre: a box of twice the radius, empty and hidden until shown.
 *
 * @param {Document} doc
 * @param {number} radius
 */
export function createCharacterBody(doc, radius) {
  let body = doc.createElement('div');
  body.className = 'pc-rig-body';
  body.setAttribute('aria-hidden', 'true');
  body.style.cssText = `position:absolute;left:0;top:0;box-sizing:border-box;pointer-events:none;
    width:${radius * 2}px;height:${radius * 2}px;margin:${-radius}px 0 0 ${-radius}px;border-radius:50%;opacity:0`;
  return body;
}

/**
 * Px of the body box for a length in body units, and a box style for a rectangle given about the centre.
 *
 * @param {number} radius
 */
export function bodyUnits(radius) {
  let unit = radius / 30;
  let px = (value) => `${value * unit}px`;
  return {
    unit,
    px,
    box: ({ x, y, width, height }) => `left:${px(30 + x)};top:${px(30 + y)};width:${px(width)};height:${px(height)}`,
  };
}

/**
 * An SVG layer over the whole art field, in body units with the centre at (0,0).
 *
 * @param {Document} doc
 * @param {number} radius
 * @param {string} markup
 */
export function artLayer(doc, radius, markup) {
  let unit = radius / 30;
  let layer = doc.createElement('span');
  layer.style.cssText = `position:absolute;left:${(30 - FIELD) * unit}px;top:${(30 - FIELD) * unit}px;
    width:${FIELD * 2 * unit}px;height:${FIELD * 2 * unit}px;pointer-events:none`;
  layer.innerHTML = `<svg viewBox="${-FIELD} ${-FIELD} ${FIELD * 2} ${FIELD * 2}" width="100%" height="100%" aria-hidden="true"
    style="display:block;overflow:visible">${markup}</svg>`;
  return layer;
}

const CLAW_LENGTH = Math.hypot(CLAW_WRIST.x, CLAW_WRIST.y);
const CLAW_UX = -CLAW_WRIST.x / CLAW_LENGTH;
const CLAW_UY = -CLAW_WRIST.y / CLAW_LENGTH;

/**
 * The frame a claw of the left arm is drawn in: `along` the axis from the wrist (0) to the tip (`CLAW_LENGTH`), `side`
 * across it. Returns the point as SVG path text.
 *
 * @param {number} along
 * @param {number} side
 */
export const clawPoint = (along, side) => `${(CLAW_WRIST.x + CLAW_UX * along - CLAW_UY * side).toFixed(2)} ${(CLAW_WRIST.y + CLAW_UY * along + CLAW_UX * side).toFixed(2)}`;

/** The claw axis from the wrist to the tip, in degrees, for parts drawn along it. */
export const CLAW_AXIS_DEG = Math.atan2(CLAW_UY, CLAW_UX) * 180 / Math.PI;

export { CLAW_LENGTH };

/** A closure from 0 (open) to 1 (closed), whatever a host passes. */
export const clawClosure = (closure) => Math.max(0, Math.min(1, Number(closure) || 0));
