import Symbiote, { html, css } from '@symbiotejs/symbiote';

/** How long each side of the A/B flip stays on screen. */
const FLIP_MS = 600;
/** Opacity of the parent under the layer in onion mode. */
const ONION_PARENT_ALPHA = 0.35;

/**
 * `<robla-layer-viewport>`: one layer variant on the avatar canvas, placed by its registration.
 * Attributes: `mode` (`layer`: the layer alone; `onion`: over its faded parent; `flip`: alternating with the
 * `compare` image) and `background` (`checker`, `light`, `dark`).
 * Properties: `view` (a `variantView()` result), `compare` (a placed image for the flip; default the parent) and
 * `baseUrl` (where the character's files are served).
 */
export class RoblaLayerViewport extends Symbiote {
  init$ = {
    mode: 'onion',
    background: 'checker',
  };

  baseUrl = '/character/';

  #view = null;
  #compare = null;
  #images = new Map();
  #draws = 0;
  #flipTimer = null;
  #flipShowsCompare = false;

  get view() {
    return this.#view;
  }

  set view(view) {
    this.#view = view;
    this.#draw();
  }

  get compare() {
    return this.#compare;
  }

  set compare(compare) {
    this.#compare = compare;
    this.#draw();
  }

  /**
   * @param {string} file
   * @returns {Promise<HTMLImageElement>}
   */
  #load(file) {
    let url = `${this.baseUrl}${file.split('/').map(encodeURIComponent).join('/')}`;
    if (!this.#images.has(url)) {
      let image = new Image();
      image.src = url;
      this.#images.set(url, image.decode().then(() => image));
    }
    return this.#images.get(url);
  }

  /** The placed images to draw now, bottom first, with their opacity. */
  #layers() {
    let view = this.#view;
    let mode = this.$.mode;
    if (mode === 'flip') {
      let other = this.#compare ?? view.parent;
      return [[this.#flipShowsCompare && other ? other : view.layer, 1]];
    }
    let layers = [];
    if (mode === 'onion' && view.parent) layers.push([view.parent, ONION_PARENT_ALPHA]);
    layers.push([view.layer, 1]);
    return layers;
  }

  async #draw() {
    let draw = ++this.#draws;
    let canvas = this.ref.canvas;
    let context = canvas?.getContext('2d');
    if (!context) return;
    let view = this.#view;
    if (!view) {
      context.clearRect(0, 0, canvas.width, canvas.height);
      return;
    }
    let layers = this.#layers();
    let images = await Promise.all(layers.map(([placed]) => this.#load(placed.file))).catch(() => null);
    if (draw !== this.#draws) return;
    canvas.width = view.canvas.width;
    canvas.height = view.canvas.height;
    context.clearRect(0, 0, canvas.width, canvas.height);
    if (!images) return;
    layers.forEach(([placed, alpha], index) => {
      let image = images[index];
      context.globalAlpha = alpha;
      context.drawImage(image, placed.x, placed.y, image.naturalWidth * placed.scale, image.naturalHeight * placed.scale);
    });
    context.globalAlpha = 1;
  }

  #restartFlip() {
    clearInterval(this.#flipTimer);
    this.#flipTimer = null;
    this.#flipShowsCompare = false;
    if (this.$.mode === 'flip') {
      this.#flipTimer = setInterval(() => {
        this.#flipShowsCompare = !this.#flipShowsCompare;
        this.#draw();
      }, FLIP_MS);
    }
    this.#draw();
  }

  renderCallback() {
    this.sub('mode', () => this.#restartFlip());
  }

  destroyCallback() {
    clearInterval(this.#flipTimer);
  }
}

RoblaLayerViewport.bindAttributes({
  mode: 'mode',
  background: 'background',
});

RoblaLayerViewport.template = html`
  <canvas ref="canvas"></canvas>
`;

RoblaLayerViewport.rootStyles = css`
  robla-layer-viewport {
    --checker-light: var(--sn-sys-surface-raised);
    --checker-dark: var(--sn-sys-surface-sunken);
    --checker-size: var(--sn-step-6);

    display: grid;
    grid-template: minmax(0, 1fr) / minmax(0, 1fr);
    place-items: center;
    min-height: 0;
    overflow: hidden;

    & canvas {
      max-width: 100%;
      max-height: 100%;
      background: repeating-conic-gradient(var(--checker-light) 0 25%, var(--checker-dark) 0 50%) 0 0 / var(--checker-size) var(--checker-size);
    }

    &[background='light'] canvas {
      background: #fff;
    }

    &[background='dark'] canvas {
      background: #111;
    }
  }
`;

RoblaLayerViewport.reg('robla-layer-viewport');
