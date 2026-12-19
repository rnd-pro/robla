/**
 * The Studio viewport's view of its content: drawn `scale` times its own size (content units, 1 per CSS pixel at
 * 100%) with its top-left corner at `x`, `y` in the area's pixels. Fit, 100%, zoom around a point and pan keep the
 * point under the cursor where it was. Pure, for the viewport and its tests.
 */

/** The smallest and largest scale a person can zoom to. */
export const VIEW_LIMITS = {
  min: 0.05,
  max: 8,
};

/** One zoom step of the buttons and keys. */
export const ZOOM_STEP = 1.25;

/** Area pixels kept free around fitted content. */
export const FIT_PADDING = 16;

/**
 * @typedef {{ scale: number, x: number, y: number }} View
 * @typedef {{ width: number, height: number }} Size
 */

/**
 * @param {number} scale
 * @param {{ min: number, max: number }} [limits]
 */
export function clampScale(scale, limits = VIEW_LIMITS) {
  return Math.min(limits.max, Math.max(limits.min, scale));
}

/**
 * The content at a scale, centred in the area.
 *
 * @param {Size} content
 * @param {Size} area
 * @param {number} scale
 * @returns {View}
 */
export function centredView(content, area, scale) {
  return {
    scale,
    x: (area.width - content.width * scale) / 2,
    y: (area.height - content.height * scale) / 2,
  };
}

/**
 * The whole content as large as fits the area with a padding, centred.
 *
 * @param {Size} content
 * @param {Size} area
 * @param {number} [padding]
 * @returns {View}
 */
export function fitView(content, area, padding = FIT_PADDING) {
  if (!content.width || !content.height) return centredView(content, area, 1);
  let room = {
    width: Math.max(1, area.width - padding * 2),
    height: Math.max(1, area.height - padding * 2),
  };
  let scale = clampScale(Math.min(room.width / content.width, room.height / content.height));
  return centredView(content, area, scale);
}

/**
 * Scale by a factor around a point of the area (the cursor): the content point under it stays under it.
 *
 * @param {View} view
 * @param {number} factor
 * @param {{ x: number, y: number }} point area pixels
 * @returns {View}
 */
export function zoomAt(view, factor, point) {
  let scale = clampScale(view.scale * factor);
  let ratio = scale / view.scale;
  return {
    scale,
    x: point.x - (point.x - view.x) * ratio,
    y: point.y - (point.y - view.y) * ratio,
  };
}

/**
 * @param {View} view
 * @param {number} dx area pixels
 * @param {number} dy area pixels
 * @returns {View}
 */
export function panBy(view, dx, dy) {
  return {
    ...view,
    x: view.x + dx,
    y: view.y + dy,
  };
}

/**
 * Keep at least `margin` pixels of the content inside the area, so a pan never loses it.
 *
 * @param {View} view
 * @param {Size} content
 * @param {Size} area
 * @param {number} [margin]
 * @returns {View}
 */
export function keepInView(view, content, area, margin = 48) {
  let width = content.width * view.scale;
  let height = content.height * view.scale;
  return {
    ...view,
    x: Math.min(area.width - margin, Math.max(margin - width, view.x)),
    y: Math.min(area.height - margin, Math.max(margin - height, view.y)),
  };
}

/**
 * The content point (content units) under an area point.
 *
 * @param {View} view
 * @param {{ x: number, y: number }} point
 */
export function contentPoint(view, point) {
  return {
    x: (point.x - view.x) / view.scale,
    y: (point.y - view.y) / view.scale,
  };
}
