import Symbiote, { html, css } from '@symbiotejs/symbiote';
import 'symbiote-ui/control/segmented-control';
import 'symbiote-ui/control/slider';
import 'symbiote-ui/control/button';
import { createOverrides, describeOverrides, setOverride } from '../avatar/overrides.js';

const FIRST_MOOD = 'happy';

/**
 * A value shown with as many decimals as its slider step has.
 *
 * @param {number} value
 * @param {number} step
 */
function formatTuned(value, step) {
  let decimals = Math.max(0, -Math.floor(Math.log10(step)));
  return Number(value).toFixed(decimals);
}

/**
 * The rows of one section (from `describeOverrides`): one per tunable value, the group named on its first row. In
 * the moods section only the chosen state is listed.
 *
 * @param {ReturnType<typeof describeOverrides>} described
 * @param {'physics' | 'parallax' | 'effects' | 'moods'} section
 * @param {string} [state] the mood shown in the moods section
 */
function inspectorRows(described, section, state) {
  let groups = described[section].filter((entry) => section !== 'moods' || entry.group === state);
  return groups.flatMap(({ group, fields }) => fields.map((field, index) => ({
    groupLabel: index === 0 && section !== 'moods' ? group : '',
    path: field.path,
    key: field.key,
    min: field.min,
    max: field.max,
    step: field.step,
    value: field.value,
    valueText: formatTuned(field.value, field.step),
    changed: field.value !== field.base,
  })));
}

// The list items are named components rather than inline itemize templates: an inline template registers an
// automatic `sym-<n>` tag, and another Symbiote copy on the page (a separately bundled entry) may hold that name.

class InspectorRow extends Symbiote {
  init$ = {
    groupLabel: '',
    path: '',
    key: '',
    min: 0,
    max: 1,
    step: 0.01,
    value: 0,
    valueText: '',
    changed: false,
  };
}

InspectorRow.template = html`
  <h4 ${{'@hidden': '!groupLabel'}}>{{groupLabel}}</h4>
  <label>
    <span>{{key}}</span>
    <sn-slider ${{'@name': 'path', '@min': 'min', '@max': 'max', '@step': 'step', '@value': 'value', '@aria-label': 'key'}}></sn-slider>
    <output ${{'@data-changed': 'changed'}}>{{valueText}}</output>
  </label>
`;

InspectorRow.reg('robla-avatar-inspector-row');

class InspectorNote extends Symbiote {
  init$ = {
    check: '',
    message: '',
  };
}

InspectorNote.template = html`<code ${{'@hidden': '!check'}}>{{check}}</code> {{message}}`;

InspectorNote.reg('robla-avatar-inspector-note');

/**
 * `<robla-avatar-inspector>`: tunes a loaded `<robla-avatar>` live with overrides (physics, parallax, effects and
 * moods), within the engine's bounds, and exports them as overrides.json. It knows only the public avatar runtime,
 * and builds on symbiote-ui controls (an optional peer dependency) and their `--sn-*` theme tokens. The page around
 * it may check each change (the `robla-overrides-change` event, `detail: { overrides }`) and show the result through
 * `showCheck`; with `savable` set it offers to save them (the `robla-overrides-save` event). Its text comes from
 * `label-<key>` attributes (`ROBLA_INSPECTOR_LABELS_EN`).
 */
export class RoblaAvatarInspector extends Symbiote {
  init$ = {
    '@label-physics': '',
    '@label-parallax': '',
    '@label-effects': '',
    '@label-moods': '',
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
    rows: [],
    emptyText: '',
    errors: [],
    findings: [],
    findingsText: '',
    noTarget: true,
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

  /**
   * Tune a loaded avatar element, starting from overrides (null for none). Refused overrides are shown with their
   * reasons and tuning starts from the packed avatar.
   *
   * @param {any} target a `<robla-avatar>` with a loaded avatar
   * @param {any} [overrides]
   */
  attach(target, overrides = null) {
    this.#target = target;
    this.$.noTarget = false;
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
  }

  #renderRows() {
    if (!this.#target) return;
    let section = this.$.section;
    let moods = section === 'moods';
    this.ref.mood.hidden = !moods;
    this.#target.setAttribute('mood', moods ? this.#state : 'idle');
    this.$.rows = inspectorRows(describeOverrides(this.#target.avatar, this.#overrides), section, this.#state);
    // sn-slider gives its native input the value before min, max and step, so a value outside 0..100 or finer than
    // a whole step is clamped when a row is created; giving it again once they are set keeps it.
    for (let slider of this.querySelectorAll('sn-slider')) slider.value = slider.getAttribute('value');
    this.$.emptyText = this.$.rows.length ? '' : this.$[`@label-no-${section}`] ?? '';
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
      this.#renderRows();
    });
    this.ref.mood.addEventListener('sn-segmented-change', () => {
      this.#state = this.ref.mood.value;
      this.#renderRows();
    });
  }
}

RoblaAvatarInspector.template = html`
  <sn-segmented-control ref="section" value="physics" process-inner-html="false">
    <button type="button" value="physics" ${{textContent: '@label-physics'}}></button>
    <button type="button" value="parallax" ${{textContent: '@label-parallax'}}></button>
    <button type="button" value="effects" ${{textContent: '@label-effects'}}></button>
    <button type="button" value="moods" ${{textContent: '@label-moods'}}></button>
  </sn-segmented-control>
  <sn-segmented-control ref="mood" hidden></sn-segmented-control>
  <p ${{'@hidden': '!emptyText'}}>{{emptyText}}</p>
  <div itemize="rows" item-tag="robla-avatar-inspector-row"></div>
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

    & [itemize='rows'] h4 {
      font-family: var(--sn-font-mono);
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
