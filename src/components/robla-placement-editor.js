import Symbiote, { html } from '@symbiotejs/symbiote';
import 'symbiote-ui/control/segmented-control';
import 'symbiote-ui/control/slider';
import 'symbiote-ui/control/button';
import { PLACEMENT_TUNING, readSavedPlacement, resolvePlacement, savePlacement, standAvatarPlacement } from '../avatar/layout.js';
import './robla-avatar.js';
import styles from './robla-placement-editor.css.js';

/** The screens the preview shows the avatar on, by default: two phones held upright, a desktop window and a tile. */
const FRAMES = [
  {
    width: 390,
    height: 760,
  },
  {
    width: 390,
    height: 844,
  },
  {
    width: 1440,
    height: 900,
  },
  {
    width: 320,
    height: 400,
  },
];

/** The settings edited with a slider, in the order shown, by their label keys. */
const SLIDERS = {
  eyeTarget: 'eye-target',
  clearance: 'clearance',
  bottomOffset: 'bottom-offset',
  scale: 'scale',
  maxZoom: 'max-zoom',
  minScale: 'min-scale',
  eyeDeviation: 'eye-deviation',
};

/** A row per slider: its label, the slider within the setting's bounds, and its value. */
const SLIDER_ROWS = Object.entries(SLIDERS).map(([key, label]) => {
  let tuning = PLACEMENT_TUNING[key];
  return `<label><span bind="textContent: @label-${label}"></span><sn-slider name="${key}" min="${tuning.min}" max="${tuning.max}" step="${tuning.step}"></sn-slider><output data-for="${key}"></output></label>`;
}).join('');

/** The page's layout when it gives none: the whole box is free and the avatar stands on its bottom. */
const WHOLE_BOX = () => ({});

/** The layout numbers in box units, multiplied by `k` (a frame drawn smaller than the screen it stands for). */
const SCALED = ['bottom', 'top', 'panel', 'left', 'right', 'centre', 'floor', 'rise'];

/**
 * @param {Record<string, any>} layout
 * @param {number} k
 */
function scaleLayout(layout, k) {
  let scaled = {
    ...layout,
  };
  for (let key of SCALED) if (Number.isFinite(layout[key])) scaled[key] = layout[key] * k;
  if (Number.isFinite(layout.maxScale)) scaled.maxScale = layout.maxScale * k;
  return scaled;
}

/**
 * @param {number} value
 * @param {number} step
 */
function formatStep(value, step) {
  let decimals = Math.max(0, -Math.floor(Math.log10(step)));
  return Number(value).toFixed(decimals);
}

/**
 * `<robla-placement-editor>`: edits how a standing avatar is presented (see `resolvePlacement`): the context profile,
 * the horizontal fit, the vertical anchor, the eye target, the head clearance, the bottom offset, the scale, the
 * zoom limit and Adaptive Eye Line's minimum scale, allowed eye deviation and head clipping protection. A live preview shows the avatar attached (a loaded `<robla-avatar>` with a `stance`) on a chosen screen
 * size through the page's layout for the profile (`layoutFor(profile, { width, height }, avatar)`: the free region,
 * the line and the UI around it, see `PlacementLayout`); a second preview compares another anchor on identical inputs.
 * Each preview marks the free region's UI, the eye target, where the eyes are and the head clearance, and reads out the
 * target against the eye height reached, the size against the `head-top` size, how far the head passes the clearance,
 * the constraints that decided it and the reason of a fallback to `head-top`. Edits are the avatar's placement
 * overrides (`{ profiles: { [profile]: settings } }`): `robla-placement-change` (`detail: { key, profile, overrides,
 * settings }`) follows each edit, Reset drops the profile's overrides and Save keeps them in local storage under
 * `storage-key` (by `avatar-key`, or the avatar's id) and dispatches `robla-placement-save`. Its text comes from
 * `label-<key>` attributes (`ROBLA_PLACEMENT_LABELS_EN`); it builds on symbiote-ui controls and their `--sn-*` tokens.
 */
export class RoblaPlacementEditor extends Symbiote {
  init$ = {
    '@label-profile': '',
    '@label-profile-catalog': '',
    '@label-profile-card': '',
    '@label-profile-tour-desktop': '',
    '@label-profile-tour-mobile': '',
    '@label-fit': '',
    '@label-fit-contain': '',
    '@label-fit-crop': '',
    '@label-anchor': '',
    '@label-anchor-bottom': '',
    '@label-anchor-stand': '',
    '@label-anchor-head-top': '',
    '@label-anchor-eye-line': '',
    '@label-anchor-adaptive': '',
    '@label-anchor-center': '',
    '@label-anchor-top': '',
    '@label-eye-target': '',
    '@label-clearance': '',
    '@label-bottom-offset': '',
    '@label-scale': '',
    '@label-max-zoom': '',
    '@label-min-scale': '',
    '@label-eye-deviation': '',
    '@label-head-guard': '',
    '@label-head-guard-on': '',
    '@label-head-guard-off': '',
    '@label-size': '',
    '@label-clip': '',
    '@label-fallback': '',
    '@label-screen': '',
    '@label-compare': '',
    '@label-compare-off': '',
    '@label-target': '',
    '@label-eyes': '',
    '@label-save': '',
    '@label-reset': '',
    '@profile': 'card',
    noTarget: true,
    comparing: false,
    readA: '',
    readB: '',
    onSave: () => this.#save(),
    onReset: () => this.#reset(),
  };

  /** @type {any} the `<robla-avatar>` attached */
  #target = null;
  /** @type {{ profiles: Record<string, any> }} the avatar's overrides being edited */
  #overrides = {
    profiles: {},
  };
  /** @type {(profile: string, frame: { width: number, height: number }, avatar: any) => Record<string, any>} */
  #layoutFor = WHOLE_BOX;
  #frames = FRAMES;

  /** The page's layout for a profile on a screen (see the class description). */
  get layoutFor() {
    return this.#layoutFor;
  }

  set layoutFor(layoutFor) {
    this.#layoutFor = layoutFor ?? WHOLE_BOX;
    this.#preview();
  }

  /** The screen sizes offered, `[{ width, height }]` in CSS px. */
  get frames() {
    return this.#frames;
  }

  set frames(frames) {
    this.#frames = frames?.length ? frames : FRAMES;
    if (this.isConnected) this.#fillFrames();
  }

  /** The key the avatar's overrides are saved by. Read from the attribute itself: a host sets it just before attach. */
  get key() {
    return this.getAttribute('avatar-key') || this.#target?.avatar?.id || '';
  }

  /** Where the overrides are saved (local storage), if anywhere. */
  get #storageKey() {
    return this.getAttribute('storage-key');
  }

  /** The settings in force for the profile shown, with the edits. */
  get settings() {
    return resolvePlacement({
      profile: this.ref.profile.value,
      avatar: this.#overrides,
    });
  }

  /**
   * Edit the placement of a loaded `<robla-avatar>` that has a stance, from its saved overrides.
   *
   * @param {any} target
   */
  attach(target) {
    this.#target = target;
    if (!this.ref.profile) return;
    this.$.noTarget = !target?.stance;
    let saved = this.#storageKey ? readSavedPlacement(this.#storageKey, this.key) : {};
    this.#overrides = {
      profiles: {
        ...saved.profiles,
      },
    };
    let src = target?.stance ? target.getAttribute('src') : null;
    for (let slot of [this.ref.avatarA, this.ref.avatarB]) {
      slot.stance = target?.stance ?? null;
      if (src && slot.getAttribute('src') !== src) slot.setAttribute('src', src);
    }
    this.#changed();
  }

  /** The controls show the settings in force for the profile. */
  #showSettings() {
    let settings = this.settings;
    this.ref.fit.value = settings.fit;
    this.ref.anchor.value = settings.anchor;
    this.ref.headGuard.value = settings.headGuard ? 'on' : 'off';
    for (let [key, label] of Object.entries(SLIDERS)) {
      let slider = this.querySelector(`sn-slider[name="${key}"]`);
      slider.value = settings[key];
      this.querySelector(`output[data-for="${key}"]`).textContent = formatStep(settings[key], PLACEMENT_TUNING[key].step);
      slider.setAttribute('aria-label', this.$[`@label-${label}`]);
    }
    this.#preview();
  }

  /**
   * @param {string} key
   * @param {any} value
   */
  #edit(key, value) {
    let profile = this.ref.profile.value;
    this.#overrides.profiles[profile] = {
      ...this.#overrides.profiles[profile],
      [key]: value,
    };
    this.#changed();
  }

  #changed() {
    this.#showSettings();
    this.dispatchEvent(new CustomEvent('robla-placement-change', {
      bubbles: true,
      detail: {
        key: this.key,
        profile: this.ref.profile.value,
        overrides: this.#overrides,
        settings: this.settings,
      },
    }));
  }

  #reset() {
    delete this.#overrides.profiles[this.ref.profile.value];
    this.#changed();
  }

  #save() {
    if (this.#storageKey) savePlacement(this.#storageKey, this.key, this.#overrides);
    this.dispatchEvent(new CustomEvent('robla-placement-save', {
      bubbles: true,
      detail: {
        key: this.key,
        overrides: this.#overrides,
      },
    }));
  }

  #fillFrames() {
    let control = this.ref.frame;
    control.replaceChildren(...this.#frames.map((frame, index) => {
      let button = document.createElement('button');
      button.type = 'button';
      button.value = String(index);
      button.textContent = `${frame.width}x${frame.height}`;
      return button;
    }));
    control.value = '0';
  }

  /** The screen chosen. */
  #frame() {
    return this.#frames[Number(this.ref.frame.value)] ?? this.#frames[0];
  }

  /** Both previews follow the screen chosen, the profile's layout and the settings (B with its own anchor). */
  #preview() {
    if (!this.isConnected || !this.ref.previews) return;
    let frame = this.#frame();
    this.ref.previews.style.setProperty('--frame-ratio', `${frame.width} / ${frame.height}`);
    this.$.comparing = this.ref.compare.value !== 'off';
    this.#framePreview(this.ref.avatarA, this.settings, 'readA');
    this.#framePreview(this.ref.avatarB, {
      ...this.settings,
      anchor: this.$.comparing ? this.ref.compare.value : this.settings.anchor,
    }, 'readB');
  }

  /**
   * @param {any} slot a preview `<robla-avatar>`
   * @param {any} settings
   * @param {'readA' | 'readB'} readout
   */
  #framePreview(slot, settings, readout) {
    let frame = this.#frame();
    let profile = this.ref.profile.value;
    slot.framing = (avatar, box) => {
      let k = box.width / frame.width;
      let layout = scaleLayout(this.#layoutFor(profile, frame, avatar) ?? {}, k);
      let placed = standAvatarPlacement(slot.stance, box, {
        ...layout,
        ...settings,
      });
      let headTop = standAvatarPlacement(slot.stance, box, {
        ...layout,
        ...settings,
        anchor: 'head-top',
      });
      this.#mark(slot.parentElement, layout, {
        ...placed,
        size: placed.scale && headTop.scale ? placed.scale / headTop.scale : null,
        clip: placed.limit === null || placed.headTop === null ? 0 : Math.max(0, placed.limit - placed.headTop) / k,
      }, box, settings, readout);
      return placed.view;
    };
  }

  /**
   * Marks the UI around the free region, the eye target, the eyes and the clearance in a preview, and reads them out.
   *
   * @param {HTMLElement} figure
   * @param {Record<string, any>} layout
   * @param {ReturnType<typeof standAvatarPlacement> & { size: number | null, clip: number }} placed with its size against
   *   `head-top` and how far its head's reach passes the clearance, in screen px
   * @param {{ width: number, height: number }} box
   * @param {any} settings
   * @param {'readA' | 'readB'} readout
   */
  #mark(figure, layout, placed, box, settings, readout) {
    let top = layout.top ?? 0;
    let panel = layout.panel ?? layout.bottom ?? box.height;
    let share = (y) => (100 * (y - top)) / (panel - top);
    let at = (name, value) => figure.style.setProperty(name, `${value}px`);
    at('--free-top', top);
    at('--free-bottom', box.height - panel);
    at('--free-right', box.width - (layout.right ?? box.width));
    at('--eyes', placed.eyes?.[1] ?? -10);
    at('--target', placed.target ?? -10);
    at('--limit', placed.limit ?? -10);
    let parts = [
      this.$[`@label-anchor-${settings.anchor}`],
      placed.target === null ? '' : `${this.$['@label-target']} ${share(placed.target).toFixed(1)}%`,
      placed.eyes ? `${this.$['@label-eyes']} ${share(placed.eyes[1]).toFixed(1)}%` : '',
      placed.size === null ? '' : `${this.$['@label-size']} ${(100 * placed.size).toFixed(0)}%`,
      placed.clip > 0.05 ? `${this.$['@label-clip']} ${placed.clip.toFixed(1)} px` : '',
      placed.constraints.filter((constraint) => !constraint.startsWith('fallback:')).join(', '),
      placed.fallback ? `${this.$['@label-fallback']}: ${placed.fallback}` : '',
    ];
    this.$[readout] = parts.filter(Boolean).join(' · ');
  }

  renderCallback() {
    this.#fillFrames();
    this.addEventListener('sn-slider-input', (event) => {
      let slider = /** @type {any} */ (event.target);
      let tuning = PLACEMENT_TUNING[slider.name];
      if (tuning) this.#edit(slider.name, Number(formatStep(Number(/** @type {CustomEvent} */ (event).detail.value), tuning.step)));
    });
    this.ref.fit.addEventListener('sn-segmented-change', () => this.#edit('fit', this.ref.fit.value));
    this.ref.anchor.addEventListener('sn-segmented-change', () => this.#edit('anchor', this.ref.anchor.value));
    this.ref.headGuard.addEventListener('sn-segmented-change', () => this.#edit('headGuard', this.ref.headGuard.value === 'on'));
    this.ref.profile.addEventListener('sn-segmented-change', () => this.#showSettings());
    this.sub('@profile', (profile) => {
      this.ref.profile.value = profile || 'card';
      this.#showSettings();
    }, false);
    for (let control of [this.ref.frame, this.ref.compare]) control.addEventListener('sn-segmented-change', () => this.#preview());
    this.ref.profile.value = this.$['@profile'] || 'card';
    if (this.#target) this.attach(this.#target);
  }
}

RoblaPlacementEditor.template = html`
  <h4 ${{textContent: '@label-profile'}}></h4>
  <sn-segmented-control ref="profile" value="card" process-inner-html="false">
    <button type="button" value="catalog" ${{textContent: '@label-profile-catalog'}}></button>
    <button type="button" value="card" ${{textContent: '@label-profile-card'}}></button>
    <button type="button" value="tour-desktop" ${{textContent: '@label-profile-tour-desktop'}}></button>
    <button type="button" value="tour-mobile" ${{textContent: '@label-profile-tour-mobile'}}></button>
  </sn-segmented-control>
  <h4 ${{textContent: '@label-fit'}}></h4>
  <sn-segmented-control ref="fit" value="contain" process-inner-html="false">
    <button type="button" value="contain" ${{textContent: '@label-fit-contain'}}></button>
    <button type="button" value="crop" ${{textContent: '@label-fit-crop'}}></button>
  </sn-segmented-control>
  <h4 ${{textContent: '@label-anchor'}}></h4>
  <sn-segmented-control ref="anchor" value="bottom" process-inner-html="false">
    <button type="button" value="bottom" ${{textContent: '@label-anchor-bottom'}}></button>
    <button type="button" value="stand" ${{textContent: '@label-anchor-stand'}}></button>
    <button type="button" value="head-top" ${{textContent: '@label-anchor-head-top'}}></button>
    <button type="button" value="eye-line" ${{textContent: '@label-anchor-eye-line'}}></button>
    <button type="button" value="adaptive" ${{textContent: '@label-anchor-adaptive'}}></button>
    <button type="button" value="center" ${{textContent: '@label-anchor-center'}}></button>
    <button type="button" value="top" ${{textContent: '@label-anchor-top'}}></button>
  </sn-segmented-control>
  ${SLIDER_ROWS}
  <h4 ${{textContent: '@label-head-guard'}}></h4>
  <sn-segmented-control ref="headGuard" value="on" process-inner-html="false">
    <button type="button" value="on" ${{textContent: '@label-head-guard-on'}}></button>
    <button type="button" value="off" ${{textContent: '@label-head-guard-off'}}></button>
  </sn-segmented-control>
  <h4 ${{textContent: '@label-screen'}}></h4>
  <sn-segmented-control ref="frame" value="0" process-inner-html="false"></sn-segmented-control>
  <h4 ${{textContent: '@label-compare'}}></h4>
  <sn-segmented-control ref="compare" value="off" process-inner-html="false">
    <button type="button" value="off" ${{textContent: '@label-compare-off'}}></button>
    <button type="button" value="head-top" ${{textContent: '@label-anchor-head-top'}}></button>
    <button type="button" value="eye-line" ${{textContent: '@label-anchor-eye-line'}}></button>
    <button type="button" value="stand" ${{textContent: '@label-anchor-stand'}}></button>
    <button type="button" value="adaptive" ${{textContent: '@label-anchor-adaptive'}}></button>
    <button type="button" value="center" ${{textContent: '@label-anchor-center'}}></button>
    <button type="button" value="top" ${{textContent: '@label-anchor-top'}}></button>
  </sn-segmented-control>
  <section ref="previews" ${{'@data-comparing': 'comparing'}}>
    <figure>
      <div><robla-avatar ref="avatarA" still></robla-avatar><i data-line="target"></i><i data-line="eyes"></i><i data-line="limit"></i></div>
      <figcaption>{{readA}}</figcaption>
    </figure>
    <figure ${{'@hidden': '!comparing'}}>
      <div><robla-avatar ref="avatarB" still></robla-avatar><i data-line="target"></i><i data-line="eyes"></i><i data-line="limit"></i></div>
      <figcaption>{{readB}}</figcaption>
    </figure>
  </section>
  <footer>
    <sn-button process-inner-html="false" ${{onclick: 'onSave', '@disabled': 'noTarget'}}><span ${{textContent: '@label-save'}}></span></sn-button>
    <sn-button process-inner-html="false" ${{onclick: 'onReset', '@disabled': 'noTarget'}}><span ${{textContent: '@label-reset'}}></span></sn-button>
  </footer>
`;

RoblaPlacementEditor.rootStyles = styles;

RoblaPlacementEditor.reg('robla-placement-editor');
