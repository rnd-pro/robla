import { bottomCutDrop } from './cut.js';
import { ADAPTIVE_EYE_DEVIATION, ADAPTIVE_MIN_SCALE, PLACEMENT_DEFAULTS, STAND_CLEARANCE, STAND_MARGIN, STAND_MAX_ZOOM } from './placement.js';

export * from './placement.js';

/**
 * Fits the avatar's head rectangle into a screen-space area, preserving proportions.
 * Coordinates in `head` and the returned view are avatar canvas units.
 * Returns null for avatars without head metadata, allowing the caller's existing framing.
 */
export function fitAvatarHead(avatar, { width, height, area }) {
  if (!avatar.head) return null;
  const [x, y, headWidth, headHeight] = avatar.head;
  if (![width, height, area.width, area.height, headWidth, headHeight].every((value) => Number.isFinite(value) && value > 0)
    || ![x, y, area.x, area.y].every(Number.isFinite)) {
    throw new RangeError('Head framing needs finite coordinates and positive dimensions');
  }
  const eyeLine = avatar.eyeLine ?? y + headHeight / 2;
  if (!Number.isFinite(eyeLine) || eyeLine <= y || eyeLine >= y + headHeight) {
    throw new RangeError('Eye line must be inside the head rectangle');
  }
  const eyeY = area.y + area.height * .45;
  const scale = Math.min(
    area.width / headWidth,
    (eyeY - area.y) / (eyeLine - y),
    (area.y + area.height - eyeY) / (y + headHeight - eyeLine),
  );
  return {
    x: x + headWidth / 2 - (area.x + area.width / 2) / scale,
    y: eyeLine - eyeY / scale,
    width: width / scale,
    height: height / scale,
  };
}

/**
 * Where an avatar is drawn in a drawing buffer: the one mapping from its canvas units to buffer pixels (y down), used
 * by the renderer and by every coordinate the avatar gives out, so what it draws and where it looks agree. The shown
 * region (`view`) is fitted into the buffer and centred; a partial-body figure whose bottom cut ends a little above
 * the buffer's bottom edge is lowered onto it by `drop` (see cut.js). Only each cut's rest height (`bottom`) is read,
 * so a page can place a still of the avatar before its atlas is loaded, from the cut heights `findBottomCuts` gives
 * (`robla/avatar/layout` carries this module alone, for such a page).
 *
 * @param {{ x: number, y: number, width: number, height: number }} view in canvas units
 * @param {{ width: number, height: number }} buffer in pixels, or any unit: the placement follows its proportions
 * @param {Map<string, { bottom: number }>} [cuts] the avatar's bottom cuts, or their rest heights
 * @returns {{ scale: number, x: number, y: number, drop: number, edge: number, height: number }} a point is drawn at
 *   `unit * scale + (x, y)`; `edge` and `height` are the buffer's bottom edge and the height it shows, in canvas
 *   units before the drop
 */
export function placeAvatar(view, buffer, cuts = new Map()) {
  let scale = Math.min(buffer.width / view.width, buffer.height / view.height);
  let shown = {
    edge: view.y + (view.height + buffer.height / scale) / 2,
    height: buffer.height / scale,
  };
  let drop = bottomCutDrop(cuts, shown);
  return {
    scale,
    x: (buffer.width - view.width * scale) / 2 - view.x * scale,
    y: (buffer.height - view.height * scale) / 2 - (view.y - drop) * scale,
    drop,
    ...shown,
  };
}

/**
 * A partial-body avatar standing on a line, in its canvas units: `view` is the region it shows (the bottom of the
 * region stands on the line, and `contain` keeps its whole width in view), `eyes` the point between its eyes at rest,
 * and `reach` how far up and to the sides its head goes over all its motion (see `measureStance`). Without `reach`
 * (a rig whose head layers cannot be told apart) the whole region counts as the head's reach.
 *
 * @typedef {{
 *   view: { x: number, y: number, width: number, height: number },
 *   eyes: [number, number],
 *   reach?: { top: number, left: number, right: number } | null,
 * }} AvatarStance
 */

/**
 * Where a page's layout lets a standing avatar be, in box units from the box's top left corner: the line it stands on
 * (`bottom`, by default the box's bottom), the free region between `top` and `panel` (the top of the page's active UI
 * below the figure; by default the line), the sides its head stays inside (`left`, `right`), the middle it is centred
 * on (`centre`, the region's middle, or its eyes with `align: 'eyes'`), a size cap (`maxScale`, box units per canvas
 * unit), the lowest its eyes may be (`floor`, anchor `stand`) and the highest its region's bottom may rise to (`rise`;
 * by default the line). `floor` and a `rise` above the line are for a page whose line is hidden behind its content.
 *
 * @typedef {{
 *   bottom?: number,
 *   top?: number,
 *   panel?: number,
 *   left?: number,
 *   right?: number,
 *   centre?: number,
 *   align?: 'view' | 'eyes',
 *   maxScale?: number,
 *   floor?: number,
 *   rise?: number,
 * }} PlacementLayout
 */

/**
 * Where a standing avatar goes in a box, and why: the region to show (a `view` for placeAvatar, or what a `framing`
 * returns, with the box's proportions), its scale (box units per canvas unit), where its eyes are, the eye target of
 * `eye-line`, the top of its head's reach and the clearance line under the top, in box units, and the constraints
 * that decided it.
 *
 * Size: the region's whole width (at most `maxScale`), times `scale`, and never so large that the head's reach would
 * come within `clearance` of the free height under `top` while the region stands on its line (`bottomOffset` moves the
 * line). Every anchor takes that size, so they compare on identical inputs. Then by `anchor`: `bottom` stands the
 * region's bottom on the line; `stand` does too, lifts the figure if its eyes would fall below `floor` and rises it into
 * the room above its head as far as `rise`; `head-top` puts the head's reach at the clearance; `eye-line` puts the eyes
 * at `eyeTarget` of the free region (from `top` down to `panel`) and makes the figure smaller around them if its head
 * would pass the clearance. `crop` then enlarges the figure around its eyes, up to `maxZoom` times, while its head's
 * reach stays `margin` of the box width inside `left` and `right` (and below the clearance): shoulders and body may pass
 * the sides. `head-top` and `eye-line` move the figure down if its region's bottom would rise above `rise`, so no gap
 * opens under it. `adaptive` starts from the `head-top` placement (see adaptiveEyeLine). `center` puts the middle of the
 * region at the middle of the free region (`top` to `panel`); its size is also held by its head at that middle, and
 * `crop` keeps it there. `top` puts the region's top edge on the stage's top edge (box 0), so the size is capped where
 * its bottom would pass the line (`line`), and `crop` keeps that cap; it has no head clearance, so the head may pass
 * under a header. Neither moves for `rise` or `gap`. `scale` multiplies the size of every anchor and stays within the
 * caps; `bottomOffset` only moves the line, so it can limit the size of `top` but never shifts the middle or the top edge.
 * Constraints: `width`, `head`, `line` or `max-scale` (what set the size), `eye-floor`, `head-scale` (the head made an
 * `eye-line` figure smaller), `crop:<limit>` (what stopped the zoom), `rise` and `gap` (a figure moved to keep its
 * region's bottom at the line).
 * `fallback` names why an `adaptive` figure took the `head-top` placement, else it is null. A box without a size shows
 * the region itself.
 *
 * @param {AvatarStance} stance
 * @param {{ width: number, height: number }} box in any unit, CSS px for an element
 * @param {Partial<import('./placement.js').PlacementSettings> & PlacementLayout} [options]
 * @returns {{
 *   view: { x: number, y: number, width: number, height: number },
 *   scale: number | null,
 *   eyes: [number, number] | null,
 *   target: number | null,
 *   headTop: number | null,
 *   limit: number | null,
 *   constraints: string[],
 *   fallback: string | null,
 * }}
 */
export function standAvatarPlacement(stance, box, options = {}) {
  if (options.anchor === 'adaptive') return adaptiveEyeLine(stance, box, options);
  let { view, eyes, reach: measured } = stance;
  let {
    fit = 'contain',
    anchor = 'bottom',
    eyeTarget = PLACEMENT_DEFAULTS.eyeTarget,
    clearance = STAND_CLEARANCE,
    bottomOffset = 0,
    scale: factor = 1,
    maxZoom = STAND_MAX_ZOOM,
    margin = STAND_MARGIN,
    bottom = box.height,
    top = 0,
    panel = bottom,
    left = 0,
    right = box.width,
    centre = box.width / 2,
    align = 'view',
    maxScale = Infinity,
    floor = Infinity,
    rise,
  } = options;
  let reach = measured ?? {
    top: view.y,
    left: view.x,
    right: view.x + view.width,
  };
  let base = view.y + view.height;
  let centreY = view.y + view.height / 2;
  let middle = (top + panel) / 2;
  let line = bottom - bottomOffset * (bottom - top);
  let limit = top + (bottom - top) * clearance;
  let riseTo = anchor === 'bottom' ? line : rise ?? line;
  let sized = Math.min(box.width / view.width, maxScale) * factor;
  let headFit = (line - limit) / (base - reach.top);
  let cap = anchor === 'center' ? (middle - limit) / (centreY - reach.top)
    : anchor === 'top' ? line / view.height
      : headFit;
  let scale = Math.min(sized, cap);
  let constraints = [cap < sized ? (anchor === 'top' ? 'line' : 'head') : box.width / view.width <= maxScale ? 'width' : 'max-scale'];
  let target = anchor === 'eye-line' ? top + eyeTarget * (panel - top) : null;
  let y = line - base * scale;
  if (anchor === 'eye-line' && (target - limit) / (eyes[1] - reach.top) < scale) {
    scale = (target - limit) / (eyes[1] - reach.top);
    constraints.push('head-scale');
  }
  if (anchor === 'eye-line') y = target - eyes[1] * scale;
  if (anchor === 'head-top') y = limit - reach.top * scale;
  if (anchor === 'center') y = middle - centreY * scale;
  if (anchor === 'top') y = -view.y * scale;
  if (anchor === 'stand' && y + eyes[1] * scale > floor) {
    scale = Math.min(scale, (floor - limit) / (eyes[1] - reach.top));
    y = floor - eyes[1] * scale;
    constraints.push('eye-floor');
  }
  if (!(box.width > 0 && box.height > 0 && scale > 0)) {
    return {
      view: {
        ...view,
      },
      scale: null,
      eyes: null,
      target: null,
      headTop: null,
      limit: null,
      constraints: ['no-size'],
      fallback: null,
    };
  }
  let x = centre - (align === 'eyes' ? eyes[0] : view.x + view.width / 2) * scale;
  if (fit === 'crop') {
    let eyeX = x + eyes[0] * scale;
    let eyeY = y + eyes[1] * scale;
    let side = margin * box.width;
    let zooms = {
      'zoom-limit': maxZoom,
      'max-scale': (maxScale * factor) / scale,
      // A head-top figure keeps its head at the clearance as it grows: only the others are held by it. A top figure has
      // no clearance, and a centred figure is held by its head at its middle.
      head: anchor === 'head-top' || anchor === 'top' ? Infinity
        : anchor === 'center' ? (middle - limit) / ((centreY - reach.top) * scale)
          : (eyeY - limit) / ((eyes[1] - reach.top) * scale),
      line: anchor === 'top' ? line / (view.height * scale) : Infinity,
      sides: Math.min(
        (eyeX - left - side) / ((eyes[0] - reach.left) * scale),
        (right - side - eyeX) / ((reach.right - eyes[0]) * scale),
      ),
    };
    let [bound, zoom] = Object.entries(zooms).reduce((least, entry) => (entry[1] < least[1] ? entry : least));
    if (zoom > 1 + 1e-9) {
      scale *= zoom;
      x = eyeX - eyes[0] * scale;
      if (anchor === 'center') y = middle - centreY * scale;
      else if (anchor === 'top') y = -view.y * scale;
      else y = anchor === 'head-top' ? limit - reach.top * scale : eyeY - eyes[1] * scale;
      constraints.push(`crop:${bound}`);
    }
  }
  if (anchor === 'bottom' || anchor === 'stand') {
    // Into the room left above the head, as far as the region's bottom may rise.
    let up = Math.max(0, Math.min(y + reach.top * scale - limit, y + base * scale - riseTo));
    if (up > 0) constraints.push('rise');
    y -= up;
  } else if (anchor !== 'center' && anchor !== 'top' && y + base * scale < riseTo) {
    y = riseTo - base * scale;
    constraints.push('gap');
  }
  return {
    view: {
      x: -x / scale,
      y: -y / scale,
      width: box.width / scale,
      height: box.height / scale,
    },
    scale,
    eyes: [
      x + eyes[0] * scale,
      y + eyes[1] * scale,
    ],
    target,
    headTop: y + reach.top * scale,
    limit,
    constraints,
    fallback: null,
  };
}

/**
 * Adaptive Eye Line: the eyes aimed at `eyeTarget` of the free region with the figure kept readable. It starts from the
 * `head-top` placement on the same inputs (its size, and its eyes' horizontal place, which every scaling keeps) and
 * takes the largest size up to it at which the eyes are on the target and the head's reach stays below the clearance.
 * The size never goes under `minScale` of the `head-top` size, nor under the size that keeps the region's bottom below
 * `rise` with the eyes on the target. Where the head does not fit at that size, the eyes go lower until it does
 * (`eyes-lower`), at most `eyeDeviation` of the free height under the target; with `headGuard` off they stay on the
 * target and the head passes the clearance (`head-clip`). The `head-top` placement is used, with `fallback` naming why,
 * when the stance has no measured head reach (`no-reach`), when no size up to the `head-top` one keeps the region's
 * bottom below `rise` (`gap`) or when the eyes would have to go lower than allowed (`deviation`). Constraints: those of
 * the `head-top` size, then `target` (eyes on the target at full size), `head-scale` (smaller, eyes on the target), or
 * `min-scale` or `gap` (what held the size), then `eyes-lower` or `head-clip`.
 *
 * @param {AvatarStance} stance
 * @param {{ width: number, height: number }} box
 * @param {Partial<import('./placement.js').PlacementSettings> & PlacementLayout} options
 * @returns {ReturnType<typeof standAvatarPlacement>}
 */
function adaptiveEyeLine(stance, box, options) {
  let headTop = standAvatarPlacement(stance, box, {
    ...options,
    anchor: 'head-top',
  });
  if (headTop.scale === null || headTop.eyes === null || headTop.limit === null) return headTop;
  let fallback = (reason) => ({
    ...headTop,
    constraints: [...headTop.constraints, `fallback:${reason}`],
    fallback: reason,
  });
  if (!stance.reach) return fallback('no-reach');
  let { view, eyes, reach } = stance;
  let {
    eyeTarget = PLACEMENT_DEFAULTS.eyeTarget,
    bottomOffset = 0,
    minScale = ADAPTIVE_MIN_SCALE,
    eyeDeviation = ADAPTIVE_EYE_DEVIATION,
    headGuard = true,
    bottom = box.height,
    top = 0,
    panel = bottom,
    rise,
  } = options;
  let full = headTop.scale;
  let limit = headTop.limit;
  let free = panel - top;
  let target = top + eyeTarget * free;
  let riseTo = rise ?? bottom - bottomOffset * (bottom - top);
  let below = view.y + view.height - eyes[1];
  let fits = (target - limit) / (eyes[1] - reach.top);
  let least = minScale * full;
  let held = 'min-scale';
  if (below > 0 && (riseTo - target) / below > least) {
    least = (riseTo - target) / below;
    held = 'gap';
  }
  if (least > full * (1 + 1e-9)) return fallback('gap');
  let scale = Math.min(full, Math.max(least, fits));
  let eyeY = target;
  let constraints = [headTop.constraints[0]];
  if (fits >= full) constraints.push('target');
  else if (fits >= least) constraints.push('head-scale');
  else {
    constraints.push(held);
    if (headGuard) {
      eyeY = limit + (eyes[1] - reach.top) * scale;
      if (!(free > 0) || (eyeY - target) / free > eyeDeviation + 1e-9) return fallback('deviation');
      constraints.push('eyes-lower');
    } else {
      constraints.push('head-clip');
    }
  }
  let x = headTop.eyes[0] - eyes[0] * scale;
  let y = eyeY - eyes[1] * scale;
  return {
    view: {
      x: -x / scale,
      y: -y / scale,
      width: box.width / scale,
      height: box.height / scale,
    },
    scale,
    eyes: [
      headTop.eyes[0],
      eyeY,
    ],
    target,
    headTop: y + reach.top * scale,
    limit,
    constraints,
    fallback: null,
  };
}

/**
 * The region of a standing avatar to show in a box: `standAvatarPlacement`'s `view`.
 *
 * @param {AvatarStance} stance
 * @param {{ width: number, height: number }} box
 * @param {Partial<import('./placement.js').PlacementSettings> & PlacementLayout} [options]
 * @returns {{ x: number, y: number, width: number, height: number }} in canvas units
 */
export function standAvatar(stance, box, options) {
  return standAvatarPlacement(stance, box, options).view;
}

/**
 * The point between an avatar's eyes at rest, in canvas units: the middle of the layers its gaze moves (those on a
 * node keyed on both `gaze.x` and `gaze.y`), else the middle of its `head` at its `eyeLine`; null without either.
 *
 * @param {any} avatar a valid `avatar.json`
 * @param {ReturnType<typeof import('./rig.js').createRig>} rig
 * @returns {[number, number] | null}
 */
export function avatarEyes(avatar, rig) {
  let gazeNodes = new Set(avatar.nodes
    .filter((node) => ['gaze.x', 'gaze.y'].every((axis) => node.axes?.includes(axis)))
    .map((node) => node.id));
  let movedByGaze = (layer) => (layer.bind?.map(([id]) => id) ?? [layer.parent]).some((id) => gazeNodes.has(id));
  let eyeLayers = new Set(avatar.layers
    .filter((layer) => !layer.effect && movedByGaze(layer))
    .map((layer) => layer.id));
  let bounds = {
    left: Infinity,
    top: Infinity,
    right: -Infinity,
    bottom: -Infinity,
  };
  for (let out of rig.evaluate()) {
    if (!eyeLayers.has(out.id)) continue;
    for (let i = 0; i < out.positions.length; i += 2) {
      bounds.left = Math.min(bounds.left, out.positions[i]);
      bounds.right = Math.max(bounds.right, out.positions[i]);
      bounds.top = Math.min(bounds.top, out.positions[i + 1]);
      bounds.bottom = Math.max(bounds.bottom, out.positions[i + 1]);
    }
  }
  if (bounds.right >= bounds.left) return [(bounds.left + bounds.right) / 2, (bounds.top + bounds.bottom) / 2];
  if (!avatar.head || avatar.eyeLine == null) return null;
  return [avatar.head[0] + avatar.head[2] / 2, avatar.eyeLine];
}
