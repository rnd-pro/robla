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
