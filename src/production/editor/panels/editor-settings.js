import Symbiote, { html } from '@symbiotejs/symbiote';
import 'symbiote-ui/control/button';
import 'symbiote-ui/control/slider';
import { tabCapture } from '../editor-capture.js';
import { EDITOR_TEXT } from '../editor-text.js';

/**
 * `<robla-editor-settings>`: the interface's settings. The type size and density are the theme's own scales (the
 * palette in the header keeps them too); the viewport zoom draws the stage larger and scrolls it. Screenshots of the
 * tab need a person's consent, so only a person turns them on here. The layout buttons bring back the presets.
 */
export class RoblaEditorSettings extends Symbiote {
  init$ = {
    'EDITOR/uiType': 100,
    'EDITOR/uiDensity': 100,
    'EDITOR/viewScale': 1,
    'EDITOR/captureOn': false,
    typeText: '',
    densityText: '',
    zoomText: '',
    captureText: EDITOR_TEXT.screenshotsOff,
    // A refused prompt leaves capture off, which the status already says.
    onAllowCapture: () => tabCapture.allow().catch(() => {}),
    onStopCapture: () => tabCapture.stop(),
    onResetWorkspace: () => this.#shell()?.resetLayout(),
    onResetAll: () => this.#shell()?.resetAllLayouts(),
  };

  #shell() {
    return /** @type {any} */ (this.closest('robla-avatar-editor'));
  }

  renderCallback() {
    let sliders = {
      type: (value) => this.#shell()?.setScale({
        type: value,
      }),
      density: (value) => this.#shell()?.setScale({
        density: value,
      }),
      zoom: (value) => this.#shell()?.setScale({
        viewport: value,
      }),
    };
    this.addEventListener('sn-slider-input', (event) => {
      let { name, value } = /** @type {CustomEvent} */ (event).detail;
      sliders[name]?.(Number(value));
    });
    let follow = (key, format, textKey) => this.sub(`EDITOR/${key}`, (value) => {
      this.$[textKey] = format(value);
    });
    follow('uiType', EDITOR_TEXT.percent, 'typeText');
    follow('uiDensity', EDITOR_TEXT.percent, 'densityText');
    follow('viewScale', EDITOR_TEXT.times, 'zoomText');
    this.sub('EDITOR/captureOn', (on) => {
      this.$.captureText = on ? EDITOR_TEXT.screenshotsOn : EDITOR_TEXT.screenshotsOff;
    });
  }
}

RoblaEditorSettings.template = html`
  <h2>${EDITOR_TEXT.interface}</h2>
  <label>
    <span>${EDITOR_TEXT.typeScale}</span>
    <output>{{typeText}}</output>
    <sn-slider name="type" aria-label="${EDITOR_TEXT.typeScale}" min="80" max="130" step="5" ${{value: 'EDITOR/uiType'}}></sn-slider>
  </label>
  <label>
    <span>${EDITOR_TEXT.density}</span>
    <output>{{densityText}}</output>
    <sn-slider name="density" aria-label="${EDITOR_TEXT.density}" min="75" max="140" step="5" ${{value: 'EDITOR/uiDensity'}}></sn-slider>
  </label>
  <label>
    <span>${EDITOR_TEXT.viewportZoom}</span>
    <output>{{zoomText}}</output>
    <sn-slider name="zoom" aria-label="${EDITOR_TEXT.viewportZoom}" min="0.25" max="4" step="0.25" ${{value: 'EDITOR/viewScale'}}></sn-slider>
  </label>
  <h3>${EDITOR_TEXT.screenshots}</h3>
  <p>{{captureText}}</p>
  <div class="actions">
    <sn-button size="sm" ${{onclick: 'onAllowCapture', '@hidden': 'EDITOR/captureOn'}}>${EDITOR_TEXT.allowScreenshots}</sn-button>
    <sn-button size="sm" ${{onclick: 'onStopCapture', '@hidden': '!EDITOR/captureOn'}}>${EDITOR_TEXT.stopScreenshots}</sn-button>
  </div>
  <h3>${EDITOR_TEXT.layout}</h3>
  <div class="actions">
    <sn-button size="sm" ${{onclick: 'onResetWorkspace'}}>${EDITOR_TEXT.resetWorkspace}</sn-button>
    <sn-button size="sm" ${{onclick: 'onResetAll'}}>${EDITOR_TEXT.resetAllWorkspaces}</sn-button>
  </div>
`;

RoblaEditorSettings.reg('robla-editor-settings');
