import Symbiote, { html } from '@symbiotejs/symbiote';

// The list items are named components rather than inline itemize templates: an inline template registers an
// automatic `sym-<n>` tag, and another Symbiote copy on the page (a separately bundled entry) may hold that name.

class InspectorRow extends Symbiote {
  init$ = {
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
  <label>
    <span>{{key}}</span>
    <sn-slider ${{'@name': 'path', '@min': 'min', '@max': 'max', '@step': 'step', '@value': 'value', '@aria-label': 'key'}}></sn-slider>
    <output ${{'@data-changed': 'changed'}}>{{valueText}}</output>
  </label>
`;

InspectorRow.reg('robla-avatar-inspector-row');

/**
 * One body part, layer or mood: a disclosure with a picture of the layer it moves beside its name, and its rows.
 */
class InspectorGroup extends Symbiote {
  init$ = {
    label: '',
    thumb: null,
    effect: false,
    changed: false,
    open: false,
    flat: false,
    rows: [],
  };

  /**
   * @param {{ image: CanvasImageSource, rect: number[] } | null} thumb
   */
  #draw(thumb) {
    let canvas = /** @type {HTMLCanvasElement} */ (this.ref.thumb);
    canvas.hidden = !thumb;
    if (!thumb) return;
    let size = canvas.clientWidth || canvas.width;
    let ratio = globalThis.devicePixelRatio || 1;
    canvas.width = Math.round(size * ratio);
    canvas.height = canvas.width;
    let [x, y, width, height] = thumb.rect;
    let fit = canvas.width / Math.max(width, height);
    let context = canvas.getContext('2d');
    context.clearRect(0, 0, canvas.width, canvas.height);
    context.drawImage(thumb.image, x, y, width, height, (canvas.width - width * fit) / 2, (canvas.height - height * fit) / 2, width * fit, height * fit);
  }

  renderCallback() {
    this.sub('thumb', (thumb) => this.#draw(thumb));
  }
}

InspectorGroup.template = html`
  <details ${{'@open': 'open', '@data-flat': 'flat'}}>
    <summary ${{'@data-changed': 'changed'}}>
      <canvas ref="thumb" width="40" height="40" hidden ${{'@data-effect': 'effect'}}></canvas>
      <span>{{label}}</span>
    </summary>
    <div itemize="rows" item-tag="robla-avatar-inspector-row"></div>
  </details>
`;

InspectorGroup.reg('robla-avatar-inspector-group');

class InspectorNote extends Symbiote {
  init$ = {
    check: '',
    message: '',
  };
}

InspectorNote.template = html`<code ${{'@hidden': '!check'}}>{{check}}</code> {{message}}`;

InspectorNote.reg('robla-avatar-inspector-note');

/** A button that plays one of the avatar's own gestures. */
class InspectorGesture extends Symbiote {
  init$ = {
    name: '',
    onPlay: () => {},
  };
}

InspectorGesture.template = html`
  <sn-button size="sm" process-inner-html="false" ${{onclick: 'onPlay'}}>{{name}}</sn-button>
`;

InspectorGesture.reg('robla-avatar-inspector-gesture');
