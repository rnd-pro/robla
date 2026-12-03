// The robot character is the flying presenter itself: the lesson runtime uses it when it gets no avatar adapter.
// Here is only its portrait for a chooser.
import { MASK_VARIANTS } from '../player/visual/rig-masks.js';

/**
 * Head of the presenter robot as an SVG string.
 *
 * @param {{ label?: string, mask?: keyof typeof MASK_VARIANTS }} [options]
 * @returns {string}
 */
export function robotPortraitMarkup({ label = 'Robot', mask = 'astro' } = {}) {
  let escaped = String(label).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
  return `<svg viewBox="40 40 220 220" role="img" aria-label="${escaped}">
  <circle cx="150" cy="150" r="91" fill="#22251f"/>
  <circle cx="150" cy="150" r="86" fill="none" stroke="#ffffff" stroke-opacity=".85" stroke-width="7"/>
  <svg x="72" y="72" width="156" height="156" viewBox="0 0 54 54" aria-hidden="true">${(MASK_VARIANTS[mask] || MASK_VARIANTS.astro).svg}</svg>
  <path d="M118 212 Q150 228 182 212" fill="none" stroke="#ffffff" stroke-width="6" stroke-linecap="round"/>
</svg>`;
}
