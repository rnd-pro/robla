import Symbiote, { html } from '@symbiotejs/symbiote';
import { paintButton, bindGrip } from './scene-menu-buttons.js';
import { sceneMenuStyles } from './scene-menu.css.js';

export { sceneMenuLabels } from './scene-menu-labels.js';

const LIGHT_ICONS = {
  auto: 'clock',
  dawn: 'dawn',
  day: 'light',
  dusk: 'dusk',
  night: 'night',
};

const SHORTCUTS = {
  KeyM: 'sound',
  KeyR: 'replay',
  KeyF: 'full',
  Space: 'primary',
};

/**
 * @typedef {object} SceneMenuState
 * @property {ReturnType<typeof import('./scene-menu-labels.js').sceneMenuLabels>} labels
 * @property {boolean} running
 * @property {boolean} playing
 * @property {boolean} [busy]
 * @property {boolean} [sound]
 * @property {string} [language]
 * @property {string} [light]
 * @property {{ label: string, value: string, options: Record<string, string> }} [extra]
 */

/** A scene overlay. The host owns playback and settings, including saving preferences. */
export class RoblaSceneMenu extends Symbiote {
  /** @type {SceneMenuState} */
  #state;
  #bindings;
  #buttons;
  #fade;
  #choice;
  #denied = false;
  #expanded;

  get #open() {
    return this.dataset.open === 'true';
  }

  renderCallback() {
    this.#bindings = new AbortController();
    let { signal } = this.#bindings;
    let doc = this.ownerDocument;
    this.#buttons = Object.fromEntries([...this.querySelectorAll('button')].map((button) => [
      button.dataset.action,
      button,
    ]));
    if (!this.hasAttribute('variant')) this.setAttribute('variant', 'tab');
    this.dataset.open = 'true';
    this.sub('variant', () => this.#paintGrip(), false);
    bindGrip(this, this.#buttons.toggle, (open) => this.openMenu(open), signal);
    this.addEventListener('click', (event) => {
      if (!(event.target instanceof Element)) return;
      let button = event.target.closest('button');
      if (!button || button.disabled) return;
      if (button.hasAttribute('data-action')) this.#activate(button.dataset.action);
      else if (this.#choice) {
        let action = this.#choice;
        this.#dismiss(true);
        this.#emit(action, button.value);
      }
    }, { signal });
    this.ref.tray.addEventListener('pointerleave', () => this.#dim(), { signal });
    this.ref.tray.addEventListener('pointermove', (event) => {
      if (event.pointerType === 'touch' || !this.#state?.playing || this.#open) return;
      this.#dim();
      this.ref.tray.toggleAttribute('data-awake', true);
      this.#fade = setTimeout(() => this.#dim(), 1600);
    }, { signal });
    doc.addEventListener('keydown', (event) => this.#key(event), { signal });
    doc.addEventListener('fullscreenchange', () => this.#paintFull(), { signal });
    doc.addEventListener('pointerdown', (event) => {
      if (!(event.target instanceof Node) || this.contains(event.target)) return;
      if (this.#choice) this.#dismiss(false);
      else if (this.#open) this.openMenu(false);
    }, { signal });
    if (this.#state) this.#render(true);
  }

  destroyCallback() {
    clearTimeout(this.#fade);
    this.#bindings?.abort();
    this.#buttons = null;
  }

  #dim() {
    clearTimeout(this.#fade);
    this.ref.tray.removeAttribute('data-awake');
  }

  /** @param {SceneMenuState} state Full current state, also accepted before the first render. */
  updateMenu(state) {
    let previous = this.#state;
    this.#state = state;
    if (this.#buttons) this.#render(!previous || previous.playing !== state.playing);
  }

  #render(transition) {
    let { labels, playing, running, busy, sound, light, language, extra } = this.#state;
    let buttons = this.#buttons;
    this.ref.tray.hidden = false;
    this.ref.tray.setAttribute('aria-label', labels.group);
    this.dataset.running = String(running);
    this.toggleAttribute('data-playing', playing);
    paintButton(buttons.primary, playing ? 'pause' : 'play', playing ? labels.pause : running ? labels.resume : labels.play);
    buttons.primary.disabled = Boolean(busy);
    buttons.replay.hidden = buttons.exit.hidden = !running;
    buttons.replay.disabled = Boolean(busy);
    paintButton(buttons.replay, 'replay', labels.replay);
    paintButton(buttons.exit, 'exit', labels.exit);
    buttons.sound.hidden = sound == null;
    paintButton(buttons.sound, sound ? 'sound' : 'muted', sound ? labels.soundOn : labels.soundOff);
    buttons.sound.setAttribute('aria-pressed', String(Boolean(sound)));
    paintButton(buttons.close, 'close', labels.close);
    this.#paintFull();

    buttons.language.hidden = !language;
    buttons.light.hidden = !light;
    buttons.extra.hidden = !extra;
    if (language) {
      let name = labels.languages[language];
      if (language === 'auto' && labels.languages[labels.locale]) name += ' · ' + labels.languages[labels.locale];
      paintButton(buttons.language, 'language', labels.language + ' · ' + name);
    }
    if (light) {
      let icon = LIGHT_ICONS[light] ?? 'light';
      paintButton(buttons.light, icon, labels.time + ' · ' + labels.lights[light]);
    }
    if (extra) paintButton(buttons.extra, 'settings', extra.label);
    this.#arrangeTools();
    if (transition) this.openMenu(!playing);
    else if (this.#choice) this.#show(this.#choice);
    this.#paintGrip();
  }

  #arrangeTools() {
    let tools = [...this.ref.tools.children].filter((item) => !item.hidden);
    let count = tools.length;
    this.ref.tools.hidden = !count;
    this.#buttons.toggle.hidden = !count;
    this.ref.tools.style.setProperty('--steps', String(Math.max(1, count - 1)));
    for (let [index, item] of tools.entries()) {
      item.style.setProperty('--index', String(index));
    }
  }

  #paintGrip() {
    if (!this.#buttons || !this.#state) return;
    let variant = this.getAttribute('variant');
    /** @type {Parameters<typeof paintButton>[1]} */
    let icon = this.#open ? 'down' : 'up';
    if (variant === 'side') icon = this.#open ? 'right' : 'left';
    if (variant === 'fan') icon = this.#open ? 'close' : 'fan';
    let labels = this.#state.labels;
    this.#buttons.toggle.setAttribute('aria-expanded', String(this.#open));
    paintButton(this.#buttons.toggle, icon, this.#open ? labels.collapse : labels.open);
  }

  /** Report the enclosing player's display state when it owns fullscreen.
   * @param {boolean | undefined} active Omit to restore native control.
   */
  setExpanded(active) {
    this.#expanded = active;
    if (!this.#buttons || !this.#state) return;
    this.#paintFull();
    this.#arrangeTools();
  }

  #paintFull() {
    if (!this.#state) return;
    let doc = this.ownerDocument;
    let full = this.#expanded ?? Boolean(doc.fullscreenElement);
    let labels = this.#state.labels;
    this.#buttons.full.hidden = this.#expanded == null && (!doc.fullscreenEnabled || this.#denied);
    paintButton(this.#buttons.full, full ? 'shrink' : 'full', full ? labels.shrink : labels.full);
  }

  /** @param {boolean} open */
  openMenu(open) {
    if (!this.#buttons) return;
    this.#dismiss(false);
    this.#dim();
    this.dataset.open = String(open);
    if (!open && this.ref.tools.contains(this.ownerDocument.activeElement)) this.#buttons.toggle.focus();
    this.ref.tools.inert = !open;
    this.#paintGrip();
  }

  #show(action) {
    let { labels, language, light, extra } = this.#state;
    let group = {
      language: {
        label: labels.language,
        value: language,
        options: labels.languages,
      },
      light: {
        label: labels.time,
        value: light,
        options: labels.lights,
      },
      extra,
    }[action];
    if (!group?.value || !Object.keys(group.options).length) return this.#dismiss(false);
    this.#choice = action;
    let { panel, heading, options, tray } = this.ref;
    this.#buttons[action].setAttribute('aria-expanded', 'true');
    tray.inert = true;
    panel.hidden = false;
    heading.textContent = group.label;
    panel.setAttribute('aria-label', group.label);
    let focus = this.ownerDocument.activeElement;
    let current = focus instanceof HTMLButtonElement && options.contains(focus) ? focus.value : group.value;
    let buttons = Object.entries(group.options).map(([id, label]) => {
      let button = this.ownerDocument.createElement('button');
      button.type = 'button';
      button.textContent = label;
      button.value = id;
      if (action === 'language' && id !== 'auto') button.lang = id;
      button.setAttribute('aria-pressed', String(id === group.value));
      return button;
    });
    options.replaceChildren(...buttons);
    let selected = buttons.find((button) => button.value === current);
    (selected ?? this.#buttons.close).focus({ preventScroll: true });
  }

  #dismiss(restore) {
    if (!this.#choice) return;
    let button = this.#buttons[this.#choice];
    this.#choice = null;
    button.setAttribute('aria-expanded', 'false');
    this.ref.panel.hidden = true;
    this.ref.tray.inert = false;
    if (restore) button.focus({ preventScroll: true });
  }

  #key(event) {
    if (!this.#state || event.altKey || event.metaKey || event.ctrlKey || event.defaultPrevented || event.repeat) return;
    let target = event.target;
    if (!this.contains(target)) {
      if (target.closest?.('button,a,input,textarea,select,[contenteditable]')) return;
      if (!this.getClientRects().length || getComputedStyle(this).visibility === 'hidden') return;
      if (this.ownerDocument.querySelectorAll('robla-scene-menu').length > 1) return;
    }
    if (event.key === 'Tab' && this.#choice) {
      let items = [...this.ref.panel.querySelectorAll('button')];
      let next = items.indexOf(target) + (event.shiftKey ? -1 : 1);
      items[(next + items.length) % items.length].focus();
    } else if (event.key === 'Escape') {
      if (this.#choice) this.#dismiss(true);
      else if (this.#open) {
        this.openMenu(false);
        this.#buttons.toggle.focus();
      } else if (this.#expanded || this.ownerDocument.fullscreenElement) return;
      else if (this.#state.running) this.#emit('exit');
      else return;
    } else if (this.#choice) {
      let keys = ['ArrowLeft', 'ArrowUp', 'ArrowRight', 'ArrowDown'];
      if (!keys.includes(event.key)) return;
      let items = [...this.ref.options.children];
      let step = keys.indexOf(event.key) < 2 ? -1 : 1;
      items[(items.indexOf(target) + items.length + step) % items.length]?.focus();
    } else {
      let id = SHORTCUTS[event.code];
      if (!id || (event.code === 'Space' && target.closest?.('button'))) return;
      this.#activate(id);
    }
    event.preventDefault();
  }

  #activate(id) {
    let { running, playing, sound } = this.#state;
    let button = this.#buttons[id];
    if (button.disabled || button.hidden) return;
    switch (id) {
      case 'toggle':
        return this.openMenu(!this.#open);
      case 'close':
        return this.#dismiss(true);
      case 'language':
      case 'light':
      case 'extra':
        return this.#show(id);
      case 'primary':
        return this.#emit(playing ? 'pause' : running ? 'resume' : 'play');
      case 'sound':
        return this.#emit(id, !sound);
      case 'full': {
        if (this.#expanded != null) return this.#emit('full', !this.#expanded);
        let doc = this.ownerDocument;
        let change = doc.fullscreenElement ? doc.exitFullscreen() : this.parentElement.requestFullscreen();
        change.catch(() => {
          if (!this.isConnected || doc.fullscreenElement) return;
          this.#denied = true;
          this.setExpanded(undefined);
          this.#buttons.toggle.focus();
          this.#emit('fullscreen-denied');
        });
        return;
      }
      default:
        this.openMenu(false);
        this.#emit(id);
    }
  }

  #emit(action, value = undefined) {
    this.dispatchEvent(new CustomEvent('robla-menu', {
      bubbles: true,
      detail: {
        action,
        value,
      },
    }));
  }
}

RoblaSceneMenu.bindAttributes({ variant: 'variant' });
RoblaSceneMenu.template = html`
  <div class="menu-inset">
    <div ref="tray" class="tray" role="group" hidden>
      <button type="button" data-action="toggle"></button>
      <button type="button" data-action="primary"></button>
      <div ref="tools" class="tools">
        <button type="button" data-action="language" aria-haspopup="dialog"></button>
        <button type="button" data-action="light" aria-haspopup="dialog"></button>
        <button type="button" data-action="extra" aria-haspopup="dialog"></button>
        <button type="button" data-action="sound"></button>
        <button type="button" data-action="full"></button>
        <button type="button" data-action="replay"></button>
        <button type="button" data-action="exit"></button>
      </div>
    </div>
    <div ref="panel" class="settings" role="dialog" hidden>
      <div class="settings-head"><b ref="heading"></b><button type="button" data-action="close"></button></div>
      <div ref="options" class="options"></div>
    </div>
  </div>
`;
RoblaSceneMenu.rootStyles = sceneMenuStyles;
RoblaSceneMenu.reg('robla-scene-menu');
