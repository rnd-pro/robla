import Symbiote, { html, css } from '@symbiotejs/symbiote';
import 'symbiote-ui/control/segmented-control';
import 'symbiote-ui/control/slider';
import 'symbiote-ui/control/button';
import { createOverrides, describeOverrides, setOverride } from '../avatar/overrides.js';
import './robla-avatar-inspector-items.js';

const FIRST_MOOD = 'happy';

/**
 * A value rounded to its slider step's decimals, without trailing zeros.
 *
 * @param {number} value
 * @param {number} step
 */
function formatTuned(value, step) {
  let decimals = Math.max(0, -Math.floor(Math.log10(step)));
  return String(Number(Number(value).toFixed(decimals)));
}

/**
 * The groups of one section (from `describeOverrides`), each with its rows: one per tunable value. In the moods
 * section only the chosen state is listed, open and without a header (the mood control above names it); the others
 * start closed. `thumb` crops the group's layer from the loaded atlas.
 *
 * @param {ReturnType<typeof describeOverrides>} described
 * @param {'physics' | 'parallax' | 'effects' | 'moods'} section
 * @param {string} state the mood shown in the moods section
 * @param {(layerId: string | null) => any} thumbOf
 */
function inspectorGroups(described, section, state, thumbOf) {
  let moods = section === 'moods';
  return described[section].filter((entry) => !moods || entry.group === state).map(({ group, layer, fields }) => ({
    label: group,
    thumb: thumbOf(layer),
    effect: section === 'effects',
    flat: moods,
    changed: fields.some((field) => field.value !== field.base),
    // Left out elsewhere, so that a re-render keeps a group the person opened.
    ...(moods ? {
      open: true,
    } : {}),
    rows: fields.map((field) => ({
      path: field.path,
      key: field.key,
      min: field.min,
      max: field.max,
      step: field.step,
      value: field.value,
      valueText: formatTuned(field.value, field.step),
      changed: field.value !== field.base,
    })),
  }));
}

/**
 * `<robla-avatar-inspector>`: tunes a loaded `<robla-avatar>` live with overrides (physics, parallax, effects and
 * moods), within the engine's bounds, and exports them as overrides.json. It knows only the public avatar runtime,
 * and builds on symbiote-ui controls (an optional peer dependency) and their `--sn-*` theme tokens. The page around
 * it may check each change (the `robla-overrides-change` event, `detail: { overrides }`) and show the result through
 * `showCheck`; with `savable` set it offers to save them (the `robla-overrides-save` event). Beside the moods it plays
 * the avatar's own gestures (`gestures.custom`), which are not tuned. For an avatar that stands on the element's bottom
 * edge (its `stance`), it switches the horizontal fit (`fit`: `contain` or `crop`) to compare them on the page's
 * proportions; the page hears of it by the `robla-fit-change` event (`detail: { fit }`). Its text comes from
 * `label-<key>` attributes (`ROBLA_INSPECTOR_LABELS_EN`).
 */
export class RoblaAvatarInspector extends Symbiote {
  init$ = {
    '@label-physics': '',
    '@label-parallax': '',
    '@label-effects': '',
    '@label-moods': '',
    '@label-gestures': '',
    '@label-fit': '',
    '@label-fit-contain': '',
    '@label-fit-crop': '',
    '@label-no-physics': '',
    '@label-no-parallax': '',
    '@label-no-effects': '',
    '@label-export': '',
    '@label-save': '',
    '@label-reset': '',
    '@label-added': '',
    '@label-none-added': '',
    '@label-not-loaded': '',
    section: 'physics',
    gestureRows: [],
    noGestures: true,
    groups: [],
    emptyText: '',
    errors: [],
    findings: [],
    findingsText: '',
    noTarget: true,
    standing: false,
    savable: false,
    onExport: () => this.#export(),
    onSave: () => this.dispatchEvent(new CustomEvent('robla-overrides-save', {
      bubbles: true,
      detail: {
        overrides: this.#overrides,
      },
    })),
    onReset: () => this.#change(null),
  };

  /** @type {any} the `<robla-avatar>` element */
  #target = null;
  #overrides = null;
  #state = FIRST_MOOD;
  /** @type {Map<string | null, any>} atlas crops by layer id, for the avatar attached */
  #thumbs = new Map();

  /**
   * Tune a loaded avatar element, starting from overrides (null for none). Refused overrides are shown with their
   * reasons and tuning starts from the packed avatar.
   *
   * @param {any} target a `<robla-avatar>` with a loaded avatar
   * @param {any} [overrides]
   */
  attach(target, overrides = null) {
    this.#target = target;
    this.#thumbs.clear();
    this.$.groups = [];
    this.$.noTarget = false;
    this.$.standing = Boolean(target.stance);
    this.ref.fit.value = target.getAttribute('fit') === 'crop' ? 'crop' : 'contain';
    this.#overrides = createOverrides(target.avatar, target.avatarSha256);
    this.#fillMoods();
    if (overrides) {
      let result = target.applyOverrides(overrides);
      this.$.errors = result.errors.map((message) => ({
        message,
      }));
      if (result.valid) this.#overrides = overrides;
    }
    this.#renderRows();
  }

  /** Whether the page can save the overrides (it handles `robla-overrides-save`). */
  set savable(value) {
    this.$.savable = Boolean(value);
  }

  /** The overrides as tuned so far. */
  get overrides() {
    return this.#overrides;
  }

  /**
   * Show what checking the current overrides found.
   *
   * @param {{ errors?: string[], added?: Array<{ check: string, message: string }> }} result
   */
  showCheck({ errors = [], added = [] }) {
    this.$.errors = errors.map((message) => ({
      message,
    }));
    this.$.findings = added.map(({ check, message }) => ({
      check,
      message,
    }));
    this.$.findingsText = this.$[added.length ? '@label-added' : '@label-none-added'];
  }

  #fillMoods() {
    this.ref.mood.replaceChildren(...this.#target.adapter.states().map((state) => Object.assign(document.createElement('button'), {
      type: 'button',
      value: state,
      textContent: state,
    })));
    this.ref.mood.value = this.#state;
    let adapter = this.#target.adapter;
    this.$.gestureRows = adapter.gestures().map((name) => ({
      name,
      onPlay: () => adapter.playGesture(name),
    }));
  }

  /**
   * The atlas crop that shows a layer, or null.
   *
   * @param {string | null} layerId
   */
  #thumbOf(layerId) {
    if (this.#thumbs.has(layerId)) return this.#thumbs.get(layerId);
    let avatar = this.#target.avatar;
    let image = this.#target.atlas;
    let layer = layerId && avatar.layers.find((entry) => entry.id === layerId);
    let frame = layer?.frames?.default ?? Object.values(layer?.frames ?? {})[0];
    if (!image || !frame) {
      this.#thumbs.set(layerId, null);
      return null;
    }
    let scale = image.naturalWidth / avatar.atlas.width;
    let thumb = {
      image,
      rect: frame.map((value) => value * scale),
    };
    this.#thumbs.set(layerId, thumb);
    return thumb;
  }

  #renderRows() {
    if (!this.#target) return;
    let section = this.$.section;
    let moods = section === 'moods';
    this.ref.mood.hidden = !moods;
    this.$.noGestures = !moods || !this.$.gestureRows.length;
    this.#target.setAttribute('mood', moods ? this.#state : 'idle');
    this.$.groups = inspectorGroups(describeOverrides(this.#target.avatar, this.#overrides), section, this.#state, (layerId) => this.#thumbOf(layerId));
    // sn-slider gives its native input the value before min, max and step, so a value outside 0..100 or finer than
    // a whole step is clamped when a row is created; giving it again once they are set keeps it.
    for (let slider of this.querySelectorAll('sn-slider')) slider.value = slider.getAttribute('value');
    this.$.emptyText = this.$.groups.length ? '' : this.$[`@label-no-${section}`] ?? '';
  }

  /**
   * @param {any} overrides null resets to the packed avatar
   */
  #change(overrides) {
    if (!this.#target) return;
    let next = overrides ?? createOverrides(this.#target.avatar, this.#target.avatarSha256);
    let result = this.#target.applyOverrides(next);
    if (!result.valid) {
      this.showCheck({
        errors: result.errors,
      });
      return;
    }
    this.#overrides = next;
    this.#renderRows();
    this.dispatchEvent(new CustomEvent('robla-overrides-change', {
      bubbles: true,
      detail: {
        overrides: next,
      },
    }));
  }

  /**
   * @param {CustomEvent} event an `sn-slider-input` from one of the rows
   */
  #onSlide(event) {
    let slider = /** @type {any} */ (event.target);
    let value = Number(formatTuned(Number(event.detail.value), Number(slider.step)));
    this.#change(setOverride(this.#target.avatar, this.#overrides, slider.name, value));
  }

  /**
   * @param {string} fit
   */
  #setFit(fit) {
    if (!this.#target) return;
    this.#target.setAttribute('fit', fit);
    this.dispatchEvent(new CustomEvent('robla-fit-change', {
      bubbles: true,
      detail: {
        fit,
      },
    }));
  }

  #export() {
    if (!this.#overrides) return;
    let url = URL.createObjectURL(new Blob([`${JSON.stringify(this.#overrides, null, 2)}\n`], {
      type: 'application/json',
    }));
    Object.assign(document.createElement('a'), {
      href: url,
      download: 'overrides.json',
    }).click();
    URL.revokeObjectURL(url);
  }

  renderCallback() {
    this.sub('@label-not-loaded', (text) => {
      if (!this.#target) this.$.emptyText = text;
    });
    this.addEventListener('sn-slider-input', (event) => this.#onSlide(/** @type {CustomEvent} */ (event)));
    this.ref.section.addEventListener('sn-segmented-change', () => {
      this.$.section = this.ref.section.value;
      // New group elements, so a section opens with its groups closed rather than as the last one was left.
      this.$.groups = [];
      this.#renderRows();
    });
    this.ref.fit.addEventListener('sn-segmented-change', () => this.#setFit(this.ref.fit.value));
    this.ref.mood.addEventListener('sn-segmented-change', () => {
      this.#state = this.ref.mood.value;
      this.#renderRows();
    });
  }
}

RoblaAvatarInspector.template = html`
  <section ${{'@hidden': '!standing'}}>
    <h4 ${{textContent: '@label-fit'}}></h4>
    <sn-segmented-control ref="fit" value="contain" process-inner-html="false">
      <button type="button" value="contain" ${{textContent: '@label-fit-contain'}}></button>
      <button type="button" value="crop" ${{textContent: '@label-fit-crop'}}></button>
    </sn-segmented-control>
  </section>
  <sn-segmented-control ref="section" value="physics" process-inner-html="false">
    <button type="button" value="physics" ${{textContent: '@label-physics'}}></button>
    <button type="button" value="parallax" ${{textContent: '@label-parallax'}}></button>
    <button type="button" value="effects" ${{textContent: '@label-effects'}}></button>
    <button type="button" value="moods" ${{textContent: '@label-moods'}}></button>
  </sn-segmented-control>
  <sn-segmented-control ref="mood" hidden></sn-segmented-control>
  <section ${{'@hidden': 'noGestures'}}>
    <h4 ${{textContent: '@label-gestures'}}></h4>
    <div itemize="gestureRows" item-tag="robla-avatar-inspector-gesture"></div>
  </section>
  <p ${{'@hidden': '!emptyText'}}>{{emptyText}}</p>
  <div itemize="groups" item-tag="robla-avatar-inspector-group"></div>
  <ul itemize="errors" item-tag="robla-avatar-inspector-note"></ul>
  <h4 ${{'@hidden': '!findingsText'}}>{{findingsText}}</h4>
  <ul itemize="findings" item-tag="robla-avatar-inspector-note"></ul>
  <footer>
    <sn-button process-inner-html="false" ${{onclick: 'onExport', '@disabled': 'noTarget'}}><span ${{textContent: '@label-export'}}></span></sn-button>
    <sn-button process-inner-html="false" ${{onclick: 'onSave', '@hidden': '!savable', '@disabled': 'noTarget'}}><span ${{textContent: '@label-save'}}></span></sn-button>
    <sn-button process-inner-html="false" ${{onclick: 'onReset', '@disabled': 'noTarget'}}><span ${{textContent: '@label-reset'}}></span></sn-button>
  </footer>
`;

RoblaAvatarInspector.rootStyles = css`
  robla-avatar-inspector {
    display: flex;
    flex-direction: column;
    gap: var(--sn-space-sm);

    & sn-segmented-control {
      --sn-segmented-padding: var(--sn-step-1) var(--sn-step-2);

      flex-wrap: wrap;
    }

    & h4 {
      margin: var(--sn-space-sm) 0 0;
      font-size: var(--sn-text-sm);
    }

    & section > div {
      display: flex;
      flex-wrap: wrap;
      gap: var(--sn-space-sm);
      margin-top: var(--sn-space-sm);
    }

    & section[hidden] {
      display: none;
    }

    & p,
    & ul {
      margin: 0;
    }

    & p {
      color: var(--sn-sys-on-surface-dim);
      font-size: var(--sn-text-sm);
    }

    & robla-avatar-inspector-group {
      display: block;
      border-bottom: 1px solid var(--sn-sys-outline-variant, var(--sn-sys-outline));
    }

    & summary {
      display: flex;
      align-items: center;
      gap: var(--sn-space-sm);
      min-height: calc(var(--sn-step-12) * 1.5);
      padding-block: var(--sn-step-1);
      font-family: var(--sn-font-mono);
      font-size: var(--sn-text-sm);
      cursor: pointer;

      &[data-changed]::after {
        content: '';
        width: var(--sn-step-2);
        height: var(--sn-step-2);
        margin-inline-start: auto;
        border-radius: var(--sn-radius-full);
        background: var(--sn-sys-accent);
      }

      &:focus-visible {
        outline: 2px solid var(--sn-sys-focus-ring);
      }
    }

    & details[data-flat] > summary {
      display: none;
    }

    & summary canvas {
      flex: none;
      width: calc(var(--sn-step-12) * 1.5);
      height: calc(var(--sn-step-12) * 1.5);
      border-radius: var(--sn-radius-xs);
      background: var(--sn-sys-surface-raised);

      /* Effects are mostly light and thin (steam): a mid tone shows them on light and dark themes alike. */
      &[data-effect] {
        background: color-mix(in oklab, var(--sn-sys-on-surface) 45%, var(--sn-sys-surface-raised));
      }
    }

    & details > div {
      display: flex;
      flex-direction: column;
      gap: var(--sn-step-1);
      padding-block-end: var(--sn-space-sm);
    }

    & label {
      display: grid;
      grid-template-columns: 35% minmax(0, 1fr) calc(var(--sn-step-12) * 1.5);
      align-items: center;
      gap: var(--sn-space-sm);
      font-size: var(--sn-text-sm);
    }

    & output {
      text-align: end;
      font-family: var(--sn-font-mono);
      color: var(--sn-sys-on-surface-dim);

      &[data-changed] {
        color: var(--sn-sys-accent);
      }
    }

    & robla-avatar-inspector-row {
      display: block;
    }

    & robla-avatar-inspector-note {
      display: list-item;
    }

    & ul[itemize='errors'] robla-avatar-inspector-note {
      color: var(--sn-sys-danger, var(--sn-sys-accent));
    }

    & footer {
      display: flex;
      flex-wrap: wrap;
      gap: var(--sn-space-sm);
    }

    & [hidden] {
      display: none;
    }
  }
`;

RoblaAvatarInspector.reg('robla-avatar-inspector');
