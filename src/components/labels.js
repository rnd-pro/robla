/**
 * User-facing text of the robla components. The components hold no text of their own: each label is a
 * `label-<key>` attribute on the component, so a page writes the attributes in its own language or applies a
 * shipped set in one call.
 */

/** English labels of the components. */
export const ROBLA_LABELS_EN = Object.freeze({
  controls: 'Tour controls',
  play: 'Play',
  pause: 'Pause',
  previous: 'Previous',
  next: 'Next',
  details: 'Open details',
  position: 'Position',
  speed: 'Speed',
  subtitles: 'Subtitles',
  cc: 'CC',
  step: 'Step',
  logo: 'robla',
});

/**
 * Writes `labels` to `element` as `label-<key>` attributes.
 * @param {Element} element
 * @param {Record<string, string>} labels
 */
export function applyLabels(element, labels) {
  for (let [key, text] of Object.entries(labels)) {
    element.setAttribute(`label-${key}`, text);
  }
}
