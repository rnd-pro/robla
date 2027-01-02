import Symbiote, { html } from '@symbiotejs/symbiote';
import 'symbiote-ui/control/segmented-control';
import 'symbiote-ui/display/Progress/Progress.js';
import '../../../components/robla-avatar.js';
import '../layer-viewport.js';
import '../portrait-preview.js';
import { editor, editorContext, RIG_MODES } from '../editor-session.js';
import { EDITOR_TEXT } from '../editor-text.js';

/**
 * @param {string[]} values
 * @param {Record<string, string>} labels
 */
function segmentButtonsFor(values, labels) {
  return values.map((value) => Object.assign(document.createElement('button'), {
    type: 'button',
    value,
    textContent: labels[value],
  }));
}

/**
 * `<robla-editor-viewport>`: the stage. A source layer alone, over its faded parent (onion) or flipping with a
 * sibling or the parent (A/B); or the packed rig assembled at rest or live, without the layers hidden in the tree. A
 * partial-body rig stands on the stage's bottom edge as a page shows it (`stand`); the Inspector switches its fit.
 * The background (checker, light, dark) is the same for every view. The zoom (Settings) draws the stage larger and
 * scrolls it: a source layer up to its own pixel size, the avatar at a drawing resolution that follows. While the view
 * in front loads (another avatar, layer or variant) a progress bar runs over it.
 */
export class RoblaEditorViewport extends Symbiote {
  init$ = {
    'EDITOR/statusText': '',
    rigMode: false,
    loading: false,
    onCompare: () => editor.active?.setCompare(this.ref.compare.value),
  };

  #showMode() {
    let mode = editorContext.read('mode');
    let rigMode = RIG_MODES.includes(mode);
    let portrait = mode === 'portrait';
    let session = editor.active;
    this.ref.portrait.show((session?.base ?? '') + 'character/portrait/',
      session?.state.portraitRevision, portrait && Boolean(session?.state.portraitRevision));
    this.$.rigMode = rigMode || portrait;
    this.ref.mode.value = mode;
    this.ref.layer.hidden = rigMode || portrait;
    this.ref.rig.hidden = !rigMode;
    this.#showLoading();
    this.ref.rig.toggleAttribute('still', mode === 'assembled');
    if (!rigMode && !portrait) this.ref.layer.setAttribute('mode', mode);
  }

  /**
   * @param {boolean} hasRig
   */
  #fillModes(hasRig) {
    let modes = Object.keys(EDITOR_TEXT.modes).filter((mode) => hasRig || !RIG_MODES.includes(mode));
    if (editor.active?.state.portraitRevision) modes.unshift('portrait');
    this.ref.mode.replaceChildren(...segmentButtonsFor(modes, {
      ...EDITOR_TEXT.modes,
      portrait: 'Portrait',
    }));
    this.#showMode();
  }

  /** Whether the view in front is still loading: the avatar until it is drawn, a source layer until its images are. */
  #showLoading() {
    let { rig, layer } = this.ref;
    let loading = rig.hidden ? layer.hasAttribute('loading') : rig.hasAttribute('src') && !rig.hasAttribute('ready');
    if (!this.ref.portrait.hidden) loading = false;
    if (loading !== this.$.loading) {
      this.$.loading = loading;
    }
  }

  #loadingObserver = new MutationObserver(() => this.#showLoading());

  destroyCallback() {
    this.#loadingObserver.disconnect();
  }

  renderCallback() {
    this.#loadingObserver.observe(this.ref.rig, { attributeFilter: ['src', 'ready', 'hidden'] });
    this.#loadingObserver.observe(this.ref.layer, { attributeFilter: ['loading', 'hidden'] });
    this.ref.background.replaceChildren(...segmentButtonsFor(Object.keys(EDITOR_TEXT.backgrounds), EDITOR_TEXT.backgrounds));
    this.ref.mode.addEventListener('sn-segmented-change', () => editor.active?.set({
      mode: this.ref.mode.value,
    }));
    this.ref.background.addEventListener('sn-segmented-change', () => editor.active?.set({
      background: this.ref.background.value,
    }));
    this.ref.rig.addEventListener('robla-ready', () => {
      editor.liveElement = this.ref.rig;
      editorContext.pub('liveReady', editorContext.read('liveReady') + 1);
    });
    this.sub('EDITOR/portraitRevision', () => this.#fillModes(editor.active?.state.hasRig));
    this.sub('EDITOR/hasRig', (hasRig) => this.#fillModes(hasRig));
    this.sub('EDITOR/mode', () => this.#showMode());
    this.sub('EDITOR/background', (background) => {
      this.ref.background.value = background;
      this.ref.stage.setAttribute('background', background);
    });
    this.sub('EDITOR/liveAvatar', (url) => {
      if (url) this.ref.rig.setAttribute('src', url);
      else this.ref.rig.removeAttribute('src');
    });
    this.sub('EDITOR/hiddenLayers', (ids) => {
      this.ref.rig.hiddenLayers = ids;
    });
    this.sub('EDITOR/view', (view) => {
      if (editor.active) this.ref.layer.baseUrl = `${editor.active.base}character/`;
      this.ref.layer.view = view;
    });
    this.sub('EDITOR/viewScale', (scale) => {
      this.ref.stage.style.setProperty('--view-scale', String(scale));
    });
    this.sub('EDITOR/compare', (compare) => {
      this.ref.layer.compare = compare;
    });
    this.sub('EDITOR/compareOptions', (options) => {
      this.ref.compare.replaceChildren(...options.map(({ value, label }) => new Option(label, value)));
      this.ref.compare.value = editor.active?.state.compareValue ?? '';
    });
    this.sub('EDITOR/compareValue', (value) => {
      this.ref.compare.value = value;
    });
  }
}

RoblaEditorViewport.template = html`
  <div class="toolbar">
    <sn-segmented-control ref="mode" value="onion" aria-label="${EDITOR_TEXT.view}"></sn-segmented-control>
    <sn-segmented-control ref="background" value="checker" aria-label="${EDITOR_TEXT.background}"></sn-segmented-control>
    <label ${{'@hidden': 'rigMode'}}>${EDITOR_TEXT.compareWith} <select ref="compare" ${{onchange: 'onCompare'}}></select></label>
  </div>
  <div class="stage" ref="stage" background="checker">
    <robla-layer-viewport ref="layer" mode="onion"></robla-layer-viewport>
    <robla-portrait-preview ref="portrait" hidden></robla-portrait-preview>
    <robla-avatar ref="rig" stand hidden></robla-avatar>
    <sn-progress-bar indeterminate aria-label="${EDITOR_TEXT.loadingView}" ${{'@hidden': '!loading'}}></sn-progress-bar>
    <p ${{'@hidden': '!EDITOR/statusText'}}>{{EDITOR/statusText}}</p>
  </div>
`;

RoblaEditorViewport.reg('robla-editor-viewport');
