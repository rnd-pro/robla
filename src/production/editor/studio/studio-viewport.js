import Symbiote, { html } from '@symbiotejs/symbiote';
import { slotProcessor } from '@symbiotejs/symbiote/core/slotProcessor.js';
import 'symbiote-ui/control/button';
import 'symbiote-ui/control/segmented-control';
import { Zoom } from 'symbiote-ui/interactions/Zoom.js';
import { STUDIO_TEXT } from './studio-text.js';
import styles from './studio-viewport.css.js';
import { centredView, contentPoint, fitView, keepInView, panBy, ZOOM_STEP, zoomAt } from './studio-view-math.js';

const TEXT = STUDIO_TEXT.viewport;

/**
 * @param {Record<string, string>} labels
 */
function segmentButtons(labels) {
  return Object.entries(labels).map(([value, label]) => Object.assign(document.createElement('button'), {
    type: 'button',
    value,
    textContent: label,
  }));
}

/**
 * @param {EventTarget | null} target
 */
function isTyping(target) {
  return Boolean(/** @type {HTMLElement | null} */ (target)?.closest?.('input, textarea, select, [contenteditable]'));
}

/**
 * `<robla-studio-viewport>`: a view of its children (a stage canvas, an avatar) at a zoom: fit, 100%, zoom in and out
 * by step or around the cursor (Ctrl/Cmd+wheel, a pinch, a double click), pan (hold Space and drag, drag with the
 * middle button, or the pan button), guides (thirds, centre lines and the safe area), the background around and
 * behind the content, a visual comparison with a reference image (swipe, overlay or difference) and full screen.
 * The children are laid out at the zoomed size, so a canvas that follows its size draws sharp at any zoom.
 *
 * Properties: `contentWidth`, `contentHeight` (content units: CSS pixels at 100%), `safe` (a rectangle in content
 * units, or null), `compareSrc` (an image of the same aspect, or ''). Methods: `fit()`, `actual()`, `zoomBy(factor)`,
 * `contentPointAt(clientX, clientY)`. Emits `studio-view-change` (`detail`: scale, x, y, fitted). A plain wheel is
 * left to the children (the stage scales its selected item with it).
 */
export class RoblaStudioViewport extends Symbiote {
  init$ = {
    zoomText: TEXT.percent(1),
    guides: false,
    panMode: false,
    panning: false,
    compareMode: 'off',
    hasCompare: false,
    noSwipe: true,
    fullscreen: false,
    fullscreenTitle: TEXT.fullscreen,
    onFit: () => this.fit(),
    onActual: () => this.actual(),
    onZoomIn: () => this.zoomBy(ZOOM_STEP),
    onZoomOut: () => this.zoomBy(1 / ZOOM_STEP),
    onGuides: () => {
      this.$.guides = !this.$.guides;
    },
    onPanMode: () => {
      this.$.panMode = !this.$.panMode;
    },
    onSplit: () => this.ref.content.style.setProperty('--split', `${this.ref.split.value}%`),
    onFullscreen: () => {
      if (document.fullscreenElement === this) document.exitFullscreen();
      else this.requestFullscreen?.().catch(() => {});
    },
  };

  /** @type {import('./studio-view-math.js').View} */
  #view = {
    scale: 1,
    x: 0,
    y: 0,
  };
  /** Fitted until a person zooms or pans: a fitted view fits again when the area or content changes size. */
  #fitted = true;
  #content = {
    width: 0,
    height: 0,
  };
  /** @type {{ x: number, y: number, width: number, height: number } | null} */
  #safe = null;
  #spaceDown = false;
  /** @type {{ id: number, x: number, y: number } | null} */
  #drag = null;
  #zoom = new Zoom(0.1);
  #compareSrc = '';
  /** Whether the template is in place: properties set before it are applied then. */
  #rendered = false;
  /** @type {ResizeObserver | null} */
  #resize = null;

  constructor() {
    super();
    this.templateProcessors.add(slotProcessor);
  }

  get contentWidth() {
    return this.#content.width;
  }

  set contentWidth(width) {
    this.#setContent({
      ...this.#content,
      width: Number(width) || 0,
    });
  }

  get contentHeight() {
    return this.#content.height;
  }

  set contentHeight(height) {
    this.#setContent({
      ...this.#content,
      height: Number(height) || 0,
    });
  }

  get safe() {
    return this.#safe;
  }

  set safe(rect) {
    this.#safe = rect ?? null;
    this.#placeSafe();
  }

  get compareSrc() {
    return this.#compareSrc;
  }

  set compareSrc(src) {
    this.#compareSrc = src ?? '';
    this.#showCompare();
  }

  #showCompare() {
    if (!this.#rendered) return;
    let src = this.#compareSrc;
    if (src) this.ref.compare.setAttribute('src', src);
    else this.ref.compare.removeAttribute('src');
    this.$.hasCompare = Boolean(src);
    if (!src) this.$.compareMode = 'off';
  }

  get view() {
    return {
      ...this.#view,
    };
  }

  /**
   * @param {{ width: number, height: number }} content
   */
  #setContent(content) {
    this.#content = content;
    if (!this.#rendered) return;
    if (this.#fitted) this.fit();
    else this.#apply(this.#view);
    this.#placeSafe();
  }

  #area() {
    let { width, height } = this.ref.area.getBoundingClientRect();
    return {
      width,
      height,
    };
  }

  fit() {
    this.#fitted = true;
    this.#apply(fitView(this.#content, this.#area()));
  }

  actual() {
    this.#fitted = false;
    this.#apply(centredView(this.#content, this.#area(), 1));
  }

  /**
   * Zoom around the centre of the area.
   *
   * @param {number} factor
   */
  zoomBy(factor) {
    let area = this.#area();
    this.#fitted = false;
    this.#apply(zoomAt(this.#view, factor, {
      x: area.width / 2,
      y: area.height / 2,
    }));
  }

  /**
   * The content point under a client point, in content units (for a drop onto the stage).
   *
   * @param {number} clientX
   * @param {number} clientY
   */
  contentPointAt(clientX, clientY) {
    let box = this.ref.area.getBoundingClientRect();
    return contentPoint(this.#view, {
      x: clientX - box.left,
      y: clientY - box.top,
    });
  }

  /**
   * @param {import('./studio-view-math.js').View} view
   */
  #apply(view) {
    let kept = this.#fitted ? view : keepInView(view, this.#content, this.#area());
    this.#view = kept;
    let content = this.ref.content;
    content.style.width = `${this.#content.width * kept.scale}px`;
    content.style.height = `${this.#content.height * kept.scale}px`;
    content.style.transform = `translate(${kept.x}px, ${kept.y}px)`;
    this.$.zoomText = TEXT.percent(kept.scale);
    this.dispatchEvent(new CustomEvent('studio-view-change', {
      bubbles: true,
      detail: {
        ...kept,
        fitted: this.#fitted,
      },
    }));
  }

  #placeSafe() {
    let safe = this.#safe;
    let { width, height } = this.#content;
    let element = this.ref.safe;
    if (!element) return;
    element.hidden = !safe || !width || !height;
    if (element.hidden) return;
    element.style.left = `${(safe.x / width) * 100}%`;
    element.style.top = `${(safe.y / height) * 100}%`;
    element.style.width = `${(safe.width / width) * 100}%`;
    element.style.height = `${(safe.height / height) * 100}%`;
  }

  /**
   * Panning takes the pointer before the children see it.
   *
   * @param {PointerEvent} event
   */
  #onDown = (event) => {
    if (!(this.#spaceDown || this.$.panMode || event.button === 1)) return;
    event.preventDefault();
    event.stopPropagation();
    this.ref.area.setPointerCapture(event.pointerId);
    this.#drag = {
      id: event.pointerId,
      x: event.clientX,
      y: event.clientY,
    };
    this.$.panning = true;
  };

  /**
   * @param {PointerEvent} event
   */
  #onMove = (event) => {
    let drag = this.#drag;
    if (!drag || drag.id !== event.pointerId) return;
    event.stopPropagation();
    this.#fitted = false;
    this.#apply(panBy(this.#view, event.clientX - drag.x, event.clientY - drag.y));
    drag.x = event.clientX;
    drag.y = event.clientY;
  };

  #onUp = () => {
    this.#drag = null;
    this.$.panning = false;
  };

  /**
   * @param {KeyboardEvent} event
   */
  #onKey = (event) => {
    if (isTyping(event.target) || event.ctrlKey || event.metaKey || event.altKey) return;
    let keys = {
      '+': () => this.zoomBy(ZOOM_STEP),
      '=': () => this.zoomBy(ZOOM_STEP),
      '-': () => this.zoomBy(1 / ZOOM_STEP),
      '!': () => this.fit(),
      ')': () => this.actual(),
    };
    // Shift+1 and Shift+0 by their key codes, whatever the keyboard layout prints on them.
    let action = event.shiftKey && event.code === 'Digit1' ? keys['!'] : event.shiftKey && event.code === 'Digit0' ? keys[')'] : keys[event.key];
    if (event.code === 'Space') {
      event.preventDefault();
      this.#spaceDown = true;
      this.toggleAttribute('data-space', true);
      return;
    }
    if (!action) return;
    event.preventDefault();
    action();
  };

  /**
   * @param {KeyboardEvent | FocusEvent} event
   */
  #onKeyUp = (event) => {
    if (event instanceof KeyboardEvent && event.code !== 'Space') return;
    this.#spaceDown = false;
    this.removeAttribute('data-space');
  };

  renderCallback() {
    this.ref.background.replaceChildren(...segmentButtons(TEXT.backgrounds));
    this.ref.background.addEventListener('sn-segmented-change', () => {
      this.ref.area.setAttribute('background', this.ref.background.value);
    });
    this.ref.compareMode.replaceChildren(...segmentButtons(TEXT.compareModes));
    this.ref.compareMode.addEventListener('sn-segmented-change', () => {
      this.$.compareMode = this.ref.compareMode.value;
    });
    this.sub('compareMode', (mode) => {
      this.ref.compareMode.value = mode;
      this.ref.content.setAttribute('compare', mode);
      this.$.noSwipe = mode !== 'swipe';
    });
    this.sub('guides', (on) => this.ref.content.toggleAttribute('data-guides', on));
    this.sub('panning', (on) => this.toggleAttribute('data-panning', on));
    this.sub('panMode', (on) => this.toggleAttribute('data-pan-mode', on));
    let area = this.ref.area;
    area.addEventListener('pointerdown', this.#onDown, {
      capture: true,
    });
    area.addEventListener('pointermove', this.#onMove, {
      capture: true,
    });
    area.addEventListener('pointerup', this.#onUp);
    area.addEventListener('pointercancel', this.#onUp);
    this.addEventListener('keydown', this.#onKey);
    this.addEventListener('keyup', this.#onKeyUp);
    this.#zoom.initialize(area, this.ref.content, (delta, ox, oy) => {
      if (!delta) return;
      this.#fitted = false;
      // The cursor point, from the offsets Zoom reports against the content's top-left corner (getTransform).
      this.#apply(zoomAt(this.#view, 1 + delta, {
        x: this.#view.x - ox / delta,
        y: this.#view.y - oy / delta,
      }));
    }, () => ({
      x: this.#view.x,
      y: this.#view.y,
    }), {
      shouldHandleWheel: (event) => event.ctrlKey || event.metaKey,
    });
    this.#resize = new ResizeObserver(() => {
      if (this.#fitted) this.fit();
    });
    this.#resize.observe(area);
    document.addEventListener('fullscreenchange', this.#onFullscreen);
    this.addEventListener('focusout', this.#onKeyUp);
    this.#rendered = true;
    this.#showCompare();
    this.#setContent(this.#content);
  }

  #onFullscreen = () => {
    this.$.fullscreen = document.fullscreenElement === this;
    this.$.fullscreenTitle = this.$.fullscreen ? TEXT.exitFullscreen : TEXT.fullscreen;
  };

  destroyCallback() {
    this.#zoom.destroy();
    this.#resize?.disconnect();
    document.removeEventListener('fullscreenchange', this.#onFullscreen);
  }
}

RoblaStudioViewport.template = html`
  <div class="toolbar" role="toolbar" aria-label="${TEXT.controls}">
    <sn-button size="sm" title="${TEXT.fitHint}" ${{onclick: 'onFit'}}>${TEXT.fit}</sn-button>
    <sn-button size="sm" title="${TEXT.actualHint}" ${{onclick: 'onActual'}}>${TEXT.actual}</sn-button>
    <span class="zoom" role="group" aria-label="${TEXT.zoom}">
      <sn-button size="sm" variant="icon" title="${TEXT.zoomOut}" aria-label="${TEXT.zoomOut}" ${{onclick: 'onZoomOut'}}>
        <span class="material-symbols-outlined">zoom_out</span>
      </sn-button>
      <output aria-live="polite">{{zoomText}}</output>
      <sn-button size="sm" variant="icon" title="${TEXT.zoomIn}" aria-label="${TEXT.zoomIn}" ${{onclick: 'onZoomIn'}}>
        <span class="material-symbols-outlined">zoom_in</span>
      </sn-button>
    </span>
    <sn-button size="sm" variant="icon" title="${TEXT.pan}" aria-label="${TEXT.pan}" ${{onclick: 'onPanMode', pressed: 'panMode'}}>
      <span class="material-symbols-outlined">pan_tool</span>
    </sn-button>
    <sn-button size="sm" variant="icon" title="${TEXT.guidesHint}" aria-label="${TEXT.guides}" ${{onclick: 'onGuides', pressed: 'guides'}}>
      <span class="material-symbols-outlined">grid_guides</span>
    </sn-button>
    <sn-segmented-control ref="background" value="checker" aria-label="${TEXT.background}"></sn-segmented-control>
    <span class="compare-controls" ${{'@hidden': '!hasCompare'}}>
      <sn-segmented-control ref="compareMode" value="off" aria-label="${TEXT.compare}"></sn-segmented-control>
      <input ref="split" type="range" min="0" max="100" value="50" aria-label="${TEXT.split}" ${{'@hidden': 'noSwipe', oninput: 'onSplit'}}>
    </span>
    <sn-button size="sm" variant="icon" ${{onclick: 'onFullscreen', '@title': 'fullscreenTitle', '@aria-label': 'fullscreenTitle', pressed: 'fullscreen'}}>
      <span class="material-symbols-outlined">fullscreen</span>
    </sn-button>
  </div>
  <div class="area" ref="area" tabindex="0" background="checker">
    <div class="content" ref="content" compare="off">
      <slot></slot>
      <img class="compare" ref="compare" alt="">
      <div class="guides" aria-hidden="true">
        <span class="third v1"></span>
        <span class="third v2"></span>
        <span class="third h1"></span>
        <span class="third h2"></span>
        <span class="centre v"></span>
        <span class="centre h"></span>
        <span class="safe" ref="safe" hidden></span>
      </div>
    </div>
  </div>
`;

RoblaStudioViewport.rootStyles = styles;

RoblaStudioViewport.reg('robla-studio-viewport');
