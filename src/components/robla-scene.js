import Symbiote, { html, css } from '@symbiotejs/symbiote';
import { DEFAULT_APERTURE } from '../scene/focus.js';
import { compositionFor } from '../scene/format.js';
import { createScenePlayer, loadScene } from '../scene/player.js';
import { isSceneSoundOn } from '../scene/sound.js';

/**
 * `<robla-scene>`: a `robla-scene-v1` scene played on one WebGL2 canvas, sized by the page's CSS. Attributes: `src`
 * (scene.json), `still` (reduced motion whatever the reader's preference) and `label-scene` (its accessible name).
 * The poster of the composition that fits the element's aspect shows first, and the stage's files load after it; the
 * live stage replaces it after its first frame (attribute `live`). Without WebGL2, when the scene cannot load, or
 * after a lost context that does not come back, the poster stays (attribute `fallback`). Either way it dispatches
 * `robla-ready` with `detail.live`. `voice` (`{ recordings, project }`, see createSceneVoice) speaks the scene's line
 * cues; set it before `src`. `player` is the scene player (play, pause, seek, position, onCue). `depth-of-field` blurs
 * what lies away from the focus, which starts on the camera's focus depth; `focusAt(clientX, clientY)` moves the
 * focus to the depth of what the scene shows at that point (it eases there) and returns it, or null for nothing.
 * `sound` plays the scene's own sound (its `sound` part), muted when the visitor's saved choice is off
 * (isSceneSoundOn): it stays silent until `unlockSound()` is called from the visitor's gesture, and
 * `setSoundMuted(muted)` switches it. `parameters` (`{ id: value }`) sets the scene's run-time parameters, before or after
 * `src`; `speak(script)`, `stopLines(reason)`, `replay()` and `setMuted(muted)` drive runtime lines (see lines.js; `setMuted` may come before the scene is live), and
 * each line event bubbles as `robla-line`. The attribute `captions` shows the line being spoken with its current word
 * marked (`span[current]`); the caption is not a live region, so the words are not announced one by one.
 */
export class RoblaScene extends Symbiote {
  init$ = {
    '@label-scene': '',
    posterSrc: '',
    noPoster: true,
  };

  #loads = 0;
  #player = null;
  #scene = null;
  #base = null;
  #voice = null;
  #resize = null;
  #soundMuted = !isSceneSoundOn();
  #parameters = null;
  #linesMuted = false;

  /** The scene player once live: `play`, `pause`, `seek`, `position`, `onCue`, ... */
  get player() {
    return this.#player;
  }

  /** The loaded scene document. */
  get scene() {
    return this.#scene;
  }

  /** The run-time parameter values set on the element, `{ id: value }`. */
  get parameters() {
    return this.#parameters;
  }

  set parameters(values) {
    this.#parameters = values;
    this.#player?.setParameters(values);
  }

  /** Speaks runtime lines on the live scene; resolves `{ status }`, or the refusal with its `errors`. */
  speak(script) {
    return this.#player?.speak(script) ?? {
      status: 'refused',
      errors: ['scene is not live'],
    };
  }

  /** @param {string} [reason] */
  stopLines(reason) {
    this.#player?.stopLines(reason);
  }

  replay() {
    return this.#player?.replay() ?? false;
  }

  /** @param {boolean} muted */
  setMuted(muted) {
    this.#linesMuted = muted === true;
    this.#player?.setMuted(this.#linesMuted);
  }

  /** Shows the line's text with its current word marked, when `captions` is set; line events bubble as `robla-line`. */
  #line(event) {
    let caption = this.ref.caption;
    if (event.type === 'start') {
      let words = event.text.split(/\s+/u).filter(Boolean);
      caption.replaceChildren(...words.map((word) => {
        let span = document.createElement('span');
        span.textContent = `${word} `;
        return span;
      }));
    } else if (event.type === 'word') {
      [...caption.children].forEach((span, index) => span.toggleAttribute('current', index === event.index));
    } else if (event.type === 'end' || event.type === 'cancel') {
      caption.replaceChildren();
    }
    caption.hidden = !this.hasAttribute('captions') || !caption.childElementCount;
    this.dispatchEvent(new CustomEvent('robla-line', {
      bubbles: true,
      detail: event,
    }));
  }

  get voice() {
    return this.#voice;
  }

  set voice(voice) {
    this.#voice = voice;
  }

  /** Shows the poster of the composition that fits the element now. */
  #poster() {
    if (!this.#scene) return;
    let { width, height } = this.getBoundingClientRect();
    let file = this.#scene.fallback?.posters?.[compositionFor(this.#scene, width, height)];
    this.$.posterSrc = file ? new URL(file, this.#base).href : '';
    this.$.noPoster = !file;
  }

  /** Resolves once the poster has loaded or failed, so the stage's files do not share the network with it. */
  #posterSettled() {
    let image = this.ref.poster;
    if (this.$.noPoster || image.complete) return Promise.resolve();
    return new Promise((resolve) => {
      for (let type of ['load', 'error']) {
        image.addEventListener(type, resolve, {
          once: true,
        });
      }
    });
  }

  /** Opens or closes the player's aperture as `depth-of-field` asks. */
  #applyFocus() {
    this.#player?.setFocus({
      aperture: this.hasAttribute('depth-of-field') ? null : 0,
    });
  }

  /**
   * Focuses on the depth of the plate or actor the scene shows at a point of the viewport.
   *
   * @param {number} clientX
   * @param {number} clientY
   * @returns {{ kind: 'plate' | 'actor', id: string, depth: number } | null}
   */
  focusAt(clientX, clientY) {
    let hit = this.#player?.pick(clientX, clientY) ?? null;
    if (hit) this.#player.setFocus({
      depth: hit.depth,
    });
    return hit;
  }

  /** Starts the scene's sound; call it from the visitor's gesture (a click on Play). */
  unlockSound() {
    return this.#player?.sound?.unlock() ?? Promise.resolve();
  }

  /** @param {boolean} muted */
  setSoundMuted(muted) {
    this.#soundMuted = muted;
    this.#player?.sound?.setMuted(muted);
  }

  #ready(live) {
    this.toggleAttribute('live', live);
    this.toggleAttribute('fallback', !live);
    this.dispatchEvent(new CustomEvent('robla-ready', {
      bubbles: true,
      detail: { live },
    }));
  }

  #fallback() {
    this.#player?.dispose();
    this.#player = null;
    this.#ready(false);
  }

  /** @param {string} url */
  async #load(url) {
    let load = ++this.#loads;
    this.#unload();
    if (!url) return;
    let current = () => load === this.#loads && this.isConnected;
    try {
      let { scene, base } = await loadScene(new URL(url, document.baseURI));
      if (!current()) return;
      this.#scene = scene;
      this.#base = base;
      this.#poster();
      await this.#posterSettled();
      if (!current()) return;
      let player = await createScenePlayer(this.ref.canvas, scene, {
        base,
        defaultAperture: DEFAULT_APERTURE,
        reducedMotion: this.hasAttribute('still') || undefined,
        voice: this.#voice,
        sound: this.hasAttribute('sound') ? {
          muted: this.#soundMuted,
        } : null,
        onFail: () => {
          if (current()) this.#fallback();
        },
      });
      if (!current()) {
        player?.dispose();
        return;
      }
      if (!player) {
        this.#ready(false);
        return;
      }
      this.#player = player;
      if (this.#parameters) player.setParameters(this.#parameters);
      player.setMuted(this.#linesMuted);
      player.onLine((event) => this.#line(event));
      this.#applyFocus();
      await player.ready;
      if (current() && this.#player === player) this.#ready(true);
    } catch {
      if (current()) this.#fallback();
    }
  }

  #unload() {
    this.#player?.dispose();
    this.#player = null;
    this.#scene = null;
    this.removeAttribute('live');
    this.removeAttribute('fallback');
  }

  renderCallback() {
    this.sub('src', (url) => this.#load(url));
    this.sub('still', () => this.#load(this.$.src), false);
    this.sub('depthOfField', () => this.#applyFocus(), false);
    this.#resize = new ResizeObserver(() => this.#poster());
    this.#resize.observe(this);
  }

  destroyCallback() {
    this.#loads += 1;
    this.#resize.disconnect();
    this.#unload();
  }
}

RoblaScene.bindAttributes({
  src: 'src',
  still: 'still',
  'depth-of-field': 'depthOfField',
});

RoblaScene.template = html`
  <img ref="poster" ${{src: 'posterSrc', '@alt': '@label-scene', '@hidden': 'noPoster'}}>
  <canvas ref="canvas" role="img" ${{'@aria-label': '@label-scene'}}></canvas>
  <p ref="caption" hidden></p>
`;

RoblaScene.rootStyles = css`
  robla-scene {
    display: block;
    position: relative;
    overflow: hidden;
    aspect-ratio: 16 / 9;

    & img,
    & canvas {
      position: absolute;
      inset: 0;
      display: block;
      width: 100%;
      height: 100%;
    }

    & img {
      object-fit: cover;

      &[hidden] {
        display: none;
      }
    }

    & canvas {
      opacity: 0;
    }

    &[live] canvas {
      opacity: 1;
    }

    &[live] img {
      visibility: hidden;
    }

    & p {
      position: absolute;
      inset-inline: 0;
      inset-block-end: 0;
      margin: 0;
      padding: 0.5em 1em;
      color: var(--robla-caption-colour, white);
      background: var(--robla-caption-background, rgb(0 0 0 / 0.55));
      text-align: center;

      &[hidden] {
        display: none;
      }

      & span[current] {
        font-weight: 700;
      }
    }
  }
`;

RoblaScene.reg('robla-scene');
