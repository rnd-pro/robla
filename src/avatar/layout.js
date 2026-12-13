import { bottomCutDrop } from './cut.js';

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

/** Share of the free height `standAvatar` keeps clear above the head's reach. */
export const STAND_CLEARANCE = 0.04;
/** Share of the box width `standAvatar` keeps clear beside the head's reach when it crops the sides. */
export const STAND_MARGIN = 0.04;
/** How far `standAvatar` may enlarge a figure around its eyes past the size that shows its whole width. */
export const STAND_MAX_ZOOM = 2;

/**
 * A partial-body avatar standing on a line, in its canvas units: `view` is the region it shows (the bottom of the
 * region stands on the line, and `contain` keeps its whole width in view), `eyes` the point between its eyes at rest,
 * and `reach` how far up and to the sides its head goes over all its motion (see `measureStance`).
 *
 * @typedef {{
 *   view: { x: number, y: number, width: number, height: number },
 *   eyes: [number, number],
 *   reach: { top: number, left: number, right: number },
 * }} AvatarStance
 */

/**
 * The region of a partial-body avatar to show in a box (a `view` for placeAvatar, or what a `framing` returns), with
 * the box's proportions. The bottom of the stance's region stands on `bottom`, and the figure is as large as its
 * head's reach allows: the reach stays `clearance` of the free height (from `top` to `bottom`) below `top`, however
 * the head turns, nods or tilts. The horizontal fit is chosen apart from that. `contain` keeps the whole width of the
 * region in the box, centred on `centre` (or its eyes there, with `align: 'eyes'`). `crop` then enlarges the figure
 * around its eyes, up to `maxZoom` times, as long as its head's reach stays `margin` of the box width inside `left`
 * and `right` and below `top` as before: the shoulders and body may pass the sides, and the body the bottom. In
 * either fit the figure then rises into the room left above its head's reach, while its region's bottom stays at or
 * below `rise` (by default `bottom`, so a cropped figure rises only as far as it passed the line). `scale`, in box
 * units per canvas unit, caps the size in either fit (a page that fits the head into an area of its own). `floor` is
 * the lowest the eyes may be: a figure whose eyes would fall below it is lifted off its line until they meet it (and
 * made smaller if its head would then pass `top`). `floor` and a `rise` above `bottom` are for a page whose line is
 * hidden behind its content.
 * A box without a size shows the region itself.
 *
 * @param {AvatarStance} stance
 * @param {{ width: number, height: number }} box in any unit, CSS px for an element
 * @param {{
 *   fit?: 'contain' | 'crop',
 *   bottom?: number,
 *   top?: number,
 *   left?: number,
 *   right?: number,
 *   centre?: number,
 *   align?: 'view' | 'eyes',
 *   scale?: number,
 *   floor?: number,
 *   rise?: number,
 *   clearance?: number,
 *   margin?: number,
 *   maxZoom?: number,
 * }} [options] `bottom`, `top`, `left`, `right`, `centre`, `floor` and `rise` in box units from its top left
 *   corner: by default its edges and its middle (`rise`: `bottom`)
 * @returns {{ x: number, y: number, width: number, height: number }} in canvas units
 */
export function standAvatar({ view, eyes, reach }, box, {
  fit = 'contain',
  bottom = box.height,
  top = 0,
  left = 0,
  right = box.width,
  centre = box.width / 2,
  align = 'view',
  scale: largest = Infinity,
  floor = Infinity,
  rise = bottom,
  clearance = STAND_CLEARANCE,
  margin = STAND_MARGIN,
  maxZoom = STAND_MAX_ZOOM,
} = {}) {
  let base = view.y + view.height;
  let limit = top + (bottom - top) * clearance;
  let scale = Math.min(box.width / view.width, (bottom - limit) / (base - reach.top), largest);
  if (!(box.width > 0 && box.height > 0 && scale > 0)) return { ...view };
  let y = bottom - base * scale;
  if (y + eyes[1] * scale > floor) {
    scale = Math.min(scale, (floor - limit) / (eyes[1] - reach.top));
    y = floor - eyes[1] * scale;
  }
  let x = centre - (align === 'eyes' ? eyes[0] : view.x + view.width / 2) * scale;
  if (fit === 'crop') {
    let eyeX = x + eyes[0] * scale;
    let eyeY = y + eyes[1] * scale;
    let side = margin * box.width;
    let zoom = Math.min(
      maxZoom,
      largest / scale,
      (eyeY - limit) / ((eyes[1] - reach.top) * scale),
      (eyeX - left - side) / ((eyes[0] - reach.left) * scale),
      (right - side - eyeX) / ((reach.right - eyes[0]) * scale),
    );
    if (zoom > 1 + 1e-9) {
      scale *= zoom;
      x = eyeX - eyes[0] * scale;
      y = eyeY - eyes[1] * scale;
    }
  }
  // Into the room left above the head, as far as the region's bottom may rise.
  y -= Math.max(0, Math.min(y + reach.top * scale - limit, y + base * scale - rise));
  return {
    x: -x / scale,
    y: -y / scale,
    width: box.width / scale,
    height: box.height / scale,
  };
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
