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

/** English labels of `<robla-avatar-inspector>`. */
export const ROBLA_INSPECTOR_LABELS_EN = Object.freeze({
  'physics': 'Physics',
  'parallax': 'Parallax',
  'effects': 'Effects',
  'moods': 'Moods',
  'motion': 'Motion',
  'gestures': 'Gestures',
  'no-physics': 'No physics chains',
  'no-parallax': 'No inner parallax',
  'no-effects': 'No effects',
  'no-motion': 'No steered inputs',
  'export': 'Export overrides.json',
  'save': 'Save',
  'reset': 'Reset',
  'added': 'Findings the overrides add',
  'none-added': 'No new findings',
  'not-loaded': 'Open the live avatar to tune it',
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

/** The English text of `<robla-placement-editor>`, by label key. */
export const ROBLA_PLACEMENT_LABELS_EN = Object.freeze({
  'profile': 'Placement profile',
  'profile-catalog': 'Catalog',
  'profile-card': 'Avatar card',
  'profile-tour-desktop': 'Tour desktop',
  'profile-tour-mobile': 'Tour mobile',
  'fit': 'Horizontal fit',
  'fit-contain': 'Contain',
  'fit-crop': 'Crop',
  'anchor': 'Vertical placement',
  'anchor-bottom': 'Bottom',
  'anchor-stand': 'Stand',
  'anchor-head-top': 'Head top',
  'anchor-eye-line': 'Eye line',
  'anchor-adaptive': 'Adaptive eye line',
  'anchor-center': 'Center',
  'anchor-top': 'Top',
  'eye-target': 'Eye target',
  'clearance': 'Head clearance',
  'bottom-offset': 'Bottom offset',
  'scale': 'Scale',
  'max-zoom': 'Zoom limit',
  'min-scale': 'Minimum scale (of head top)',
  'eye-deviation': 'Allowed eye deviation',
  'head-guard': 'Head clipping protection',
  'head-guard-on': 'On',
  'head-guard-off': 'Off',
  'size': 'size',
  'clip': 'head clipped',
  'fallback': 'fallback to head top',
  'screen': 'Preview screen',
  'compare': 'Compare with',
  'compare-off': 'Off',
  'target': 'target',
  'eyes': 'eyes',
  'save': 'Save placement',
  'reset': 'Reset placement',
});
