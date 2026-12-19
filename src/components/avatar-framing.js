import { standAvatar } from '../avatar/layout.js';
import { measureStance } from '../avatar/stance.js';

/**
 * @param {string} text `x y width height` in the avatar's canvas units
 */
function parseView(text) {
  let [x, y, width, height] = String(text).trim().split(/[\s,]+/u).map(Number);
  return [x, y, width, height].every(Number.isFinite) && width > 0 && height > 0 ? {
    x,
    y,
    width,
    height,
  } : null;
}

/**
 * The region of a `view` attribute, or the avatar's whole canvas.
 *
 * @param {string | null | undefined} viewText
 * @param {any} avatar
 */
export function ownView(viewText, avatar) {
  return parseView(viewText) ?? {
    x: 0,
    y: 0,
    ...avatar.canvas,
  };
}

/**
 * The region a `<robla-avatar>` shows: its `framing`'s, else its stance's (standAvatar with its placement, the `fit`
 * attribute over the placement's fit when set), else its `view` attribute's. `box` measures the element only when a
 * framing or a stance needs it.
 *
 * @param {any} avatar
 * @param {{
 *   framing: ((avatar: any, box: { width: number, height: number }) => any) | null,
 *   stance: import('../avatar/layout.js').AvatarStance | null,
 *   placement: Partial<import('../avatar/placement.js').PlacementSettings>,
 *   fit: string | null | undefined,
 *   viewText: string | null | undefined,
 *   box: () => { width: number, height: number },
 * }} element
 */
export function viewOfAvatar(avatar, { framing, stance, placement, fit, viewText, box }) {
  let fitOverride = fit ? {
    fit: fit === 'crop' ? 'crop' : 'contain',
  } : {};
  return framing?.(avatar, box()) ?? (stance && standAvatar(stance, box(), {
    ...placement,
    ...fitOverride,
  })) ?? ownView(viewText, avatar);
}

/**
 * The stance of a loaded avatar on its lowest bottom cut (see `measureStance`), its region cut there; null for a
 * figure without a cut or a measurable stance.
 *
 * @param {any} avatar
 * @param {number | null | undefined} cut
 * @param {string | null | undefined} viewText
 */
export function stanceOnCut(avatar, cut, viewText) {
  let measured = cut != null ? measureStance(avatar) : null;
  if (!measured) return null;
  let view = ownView(viewText, avatar);
  return {
    view: {
      ...view,
      height: Math.min(view.y + view.height, cut) - view.y,
    },
    ...measured,
  };
}
