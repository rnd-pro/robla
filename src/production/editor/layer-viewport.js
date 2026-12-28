import Symbiote, { html, css } from '@symbiotejs/symbiote';

/** How long each side of the A/B flip stays on screen. */
const FLIP_MS = 600;
/** Opacity of the parent under the layer in onion mode. */
const ONION_PARENT_ALPHA = 0.35;

/**
 * `<robla-layer-viewport>`: one layer variant on the avatar canvas, placed by its registration.
 * Attribute `mode`: `layer` (the layer alone), `onion` (over its faded parent) or `flip` (alternating with the
 * `compare` image). The page styles the canvas background.
 * Properties: `view` (a `variantView()` or `packedLayerView()` result), `compare` (a placed image for the flip;
 * default the parent) and `baseUrl` (where the character's files are served). A placed image with a `url` is read
 * from there, and one with a `crop` (`[x, y, width, height]` of its image) draws that part at its `width` and
 * `height`. The `loading` attribute is set while the images of a view are on their way.
 */
export class RoblaLayerViewport extends Symbiote {
  init$ = {
    mode: 'onion',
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
   * @param {{ file: string, url?: string }} placed
   * @returns {Promise<HTMLImageElement>}
   */
  #load(placed) {
    let url = placed.url ?? `${this.baseUrl}${placed.file.split('/').map(encodeURIComponent).join('/')}`;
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
      this.toggleAttribute('loading', false);
      context.clearRect(0, 0, canvas.width, canvas.height);
      return;
    }
    let layers = this.#layers();
    this.toggleAttribute('loading', true);
    let images = await Promise.all(layers.map(([placed]) => this.#load(placed))).catch(() => null);
    if (draw !== this.#draws) return;
    this.toggleAttribute('loading', false);
    canvas.width = view.canvas.width;
    canvas.height = view.canvas.height;
    context.clearRect(0, 0, canvas.width, canvas.height);
    if (!images) return;
    layers.forEach(([placed, alpha], index) => {
      let image = images[index];
      context.globalAlpha = alpha;
      if (placed.crop) context.drawImage(image, ...placed.crop, placed.x, placed.y, placed.width, placed.height);
      else {
        let width = image.naturalWidth * placed.scale;
        let height = image.naturalHeight * (placed.scaleY ?? placed.scale);
        context.drawImage(image, placed.x, placed.y, width, height);
      }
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
});

RoblaLayerViewport.template = html`
  <canvas ref="canvas"></canvas>
`;

RoblaLayerViewport.rootStyles = css`
  robla-layer-viewport {
    display: grid;
    grid-template: minmax(0, 1fr) / minmax(0, 1fr);
    place-items: center;
    min-height: 0;
    overflow: hidden;

    & canvas {
      max-width: 100%;
      max-height: 100%;
    }
  }
`;

RoblaLayerViewport.reg('robla-layer-viewport');
