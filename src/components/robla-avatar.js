import Symbiote, { html, css } from '@symbiotejs/symbiote';
import { createSkeletalAvatar, loadAvatar } from '../avatar/avatar.js';
import { standAvatar } from '../avatar/layout.js';
import { measureStance } from '../avatar/stance.js';
import { createAvatarBridge } from '../player/avatar-bridge.js';
import { defaultResolveTarget } from '../player/presenter.js';
import { followGaze } from './avatar-gaze.js';

/**
 * @param {string} text `x y width height` in the avatar's canvas units
 */
function parseView(text) {
  let [x, y, width, height] = String(text).trim().split(/[\s,]+/u).map(Number);
  return [x, y, width, height].every(Number.isFinite) && width > 0 && height > 0 ? {
    x,
    y,
    width,
    height,
  } : null;
}

/**
 * `<robla-avatar>`: a living skeletal avatar on a WebGL2 canvas, sized by the page's CSS.
 * Attributes: `src` (avatar.json), `view` (the region shown, `x y width height` in the avatar's canvas units; default
 * the whole canvas), `mood` (its state while no tour drives it), `gaze` (follows the pointer, and the device's tilt),
 * `face` (height of the eyes as a share of the element, for an avatar whose rig gives no eyes), `still` (held at
 * rest: no breath, blinks, drift or physics) and `label-avatar`. `hiddenLayers` leaves layers out by id. `eyes()`,
 * `eyeLevel()` and `aim(point)` give where its eyes are drawn and how it turns to a point of the viewport.
 * The `framing` property, `(avatar, { width, height }) => view`, frames it from its own size instead, again on every
 * resize, or when `reframe()` is called. A partial-body avatar given a `stance` (see `standAvatar`) stands on the
 * element's bottom edge instead, as large as its head's reach allows, as its `placement` settings say (see
 * `resolvePlacement`: horizontal fit, vertical anchor, eye target, clearance, bottom offset, scale, zoom limit), and the
 * `fit` attribute, when set, chooses the horizontal fit over them: `contain` (the default) keeps the stance's whole
 * width in view, `crop` enlarges it around the eyes and lets the body pass the sides; `stand` measures the stance from the loaded avatar itself (see `measureStance`: up to a couple of seconds of
 * the main thread, once per load), standing it on its lowest bottom cut, for a page that keeps none. The atlas is
 * loaded at the density the element shows it at, or the densest with `full-atlas` (for a recording). With a `ctx`
 * shared with a `<robla-player>` (or its `player` property set to an engine player) it speaks the tour's lines, takes
 * its moods and turns to each gesture's target. It is also an `avatarAdapter` for a narrated tour (`setState`, `setSpeechClock`, `onCue`,
 * `onCueEnd`, `playGesture`): once a tour performs with it, it stops following a player itself. When drawn it gets the `ready`
 * attribute and dispatches `robla-ready`. `overrides` (a `robla-avatar-overrides` file) tunes the loaded avatar's
 * physics, parallax, effects and moods; the `robla-overrides` event tells whether they were applied or refused (a
 * hash or bounds mismatch, with the reasons). `applyOverrides(overrides)` does the same live.
 */
export class RoblaAvatar extends Symbiote {
  init$ = {
    '@label-avatar': '',
  };

  #loads = 0;
  #avatar = null;
  #adapter = null;
  #view = null;
  /** A reframe was asked for while the avatar loaded (its view is chosen before its atlas loads). */
  #reframeAsked = false;
  #framing = null;
  #stance = null;
  #measuredStance = null;
  /** @type {Partial<import('../avatar/placement.js').PlacementSettings>} */
  #placement = {};
  #player = null;
  #unfollow = null;
  #stopGaze = null;
  #cueHeld = false;
  #resize = null;
  #performance = null;
  #sha256 = null;
  #musicClock = null;
  #atlas = null;
  #hiddenLayers = [];

  /** The skeletal avatar (`createSkeletalAvatar`) once loaded: `lookAt`, `setState`, `setParameter`, ... */
  get adapter() {
    return this.#adapter;
  }

  /** The engine player it follows. */
  get player() {
    return this.#player;
  }

  set player(player) {
    this.#player = player;
    this.#follow();
  }

  /** The packed avatar as loaded, without overrides. */
  get avatar() {
    return this.#avatar;
  }

  /** The atlas image it draws from (one of the avatar's atlas sizes), once loaded. */
  get atlas() {
    return this.#atlas;
  }

  /** Ids of the layers it does not draw (for looking through a rig); empty draws them all. */
  get hiddenLayers() {
    return this.#hiddenLayers;
  }

  set hiddenLayers(ids) {
    this.#hiddenLayers = [...ids];
    this.#adapter?.setHiddenLayers(this.#hiddenLayers);
  }

  /** SHA-256 of the loaded avatar.json, which overrides are pinned to. */
  get avatarSha256() {
    return this.#sha256;
  }

  /**
   * Tunes the loaded avatar live; `null` returns to the packed avatar.
   *
   * @param {any} overrides
   * @returns {{ valid: boolean, errors: string[] }}
   */
  applyOverrides(overrides) {
    if (!this.#adapter) return {
      valid: false,
      errors: ['the avatar is not loaded yet'],
    };
    return this.#adapter.applyOverrides(overrides);
  }

  get framing() {
    return this.#framing;
  }

  set framing(framing) {
    this.#framing = framing;
    this.reframe();
  }

  /**
   * How the avatar stands on the element's bottom edge (see `standAvatar`), as given or as `stand` measured it; null
   * shows its `view` as it is.
   *
   * @returns {import('../avatar/layout.js').AvatarStance | null}
   */
  get stance() {
    return this.#stance ?? this.#measuredStance;
  }

  set stance(stance) {
    this.#stance = stance ?? null;
    this.reframe();
  }

  /**
   * How a standing avatar is presented (see `resolvePlacement`), over the engine defaults.
   *
   * @returns {Partial<import('../avatar/placement.js').PlacementSettings>}
   */
  get placement() {
    return this.#placement;
  }

  set placement(settings) {
    this.#placement = {
      ...settings,
    };
    this.reframe();
  }

  /** @param {string} state */
  setState(state) {
    this.#perform().state = state;
    this.#adapter?.setState(state);
  }

  /** @param {(() => object | null) | null} clock */
  setSpeechClock(clock) {
    this.#perform().clock = clock;
    this.#adapter?.setSpeechClock(clock);
  }

  /**
   * The music it dances to (see `setMusicClock` of `createSkeletalAvatar`), whoever drives its speech.
   * @param {(() => object | null) | null} clock
   */
  setMusicClock(clock) {
    this.#musicClock = clock;
    this.#adapter?.setMusicClock(clock);
  }

  /** @param {object} cue */
  onCue(cue) {
    this.#cueHeld = true;
    this.#adapter?.onCue(cue);
  }

  onCueEnd() {
    this.#cueHeld = false;
    this.#adapter?.onCueEnd();
  }

  /**
   * Plays one of the avatar's own gestures (`gestures.custom`); an unknown name, or an avatar not loaded yet, plays
   * nothing.
   * @param {string} name
   * @returns {number} Its length in ms, or 0.
   */
  playGesture(name) {
    return this.#adapter?.playGesture(name) ?? 0;
  }

  /**
   * Raises and waves the hand of the spoken greeting without speech (see `wave` of `createSkeletalAvatar`); an avatar
   * whose rig has no greeting hand, or one not loaded yet, does nothing.
   * @returns {number} Its length in ms, or 0.
   */
  wave() {
    return this.#adapter?.wave() ?? 0;
  }

  /** A tour drives the avatar from now on: what it set so far, to give an avatar that loads later. */
  #perform() {
    if (!this.#performance) {
      this.#performance = {
        state: 'idle',
        clock: null,
      };
      this.#unfollow?.();
      this.#unfollow = null;
    }
    return this.#performance;
  }

  #box() {
    let { width, height } = this.ref.canvas.getBoundingClientRect();
    return {
      width,
      height,
    };
  }

  #viewOf(avatar) {
    let stance = this.stance;
    let fit = this.$.fit ? {
      fit: this.$.fit === 'crop' ? 'crop' : 'contain',
    } : {};
    return this.#framing?.(avatar, this.#box()) ?? (stance && standAvatar(stance, this.#box(), {
      ...this.#placement,
      ...fit,
    })) ?? this.#ownView(avatar);
  }

  /** The region of its `view` attribute, or its whole canvas. */
  #ownView(avatar) {
    return parseView(this.$.view) ?? {
      x: 0,
      y: 0,
      ...avatar.canvas,
    };
  }

  /** With `stand`, the stance of the loaded avatar on its lowest bottom cut; null for a figure without one. */
  #measureStance() {
    let cut = this.#adapter?.bottomCut();
    let measured = this.hasAttribute('stand') && cut != null ? measureStance(this.#avatar) : null;
    if (!measured) {
      this.#measuredStance = null;
      return;
    }
    let view = this.#ownView(this.#avatar);
    this.#measuredStance = {
      view: {
        ...view,
        height: Math.min(view.y + view.height, cut) - view.y,
      },
      ...measured,
    };
  }

  /**
   * The point between its eyes in the viewport, where it is drawn now (see `avatarEyes`); `null` before it is loaded,
   * or for a rig that gives no eyes.
   * @returns {{ x: number, y: number } | null}
   */
  eyes() {
    return this.#adapter?.eyes() ?? null;
  }

  /**
   * Height of its eyes in the viewport; `null` before it is loaded, or for a rig that gives no eyes.
   * @returns {number | null}
   */
  eyeLevel() {
    return this.eyes()?.y ?? null;
  }

  /**
   * The `lookAt` coordinates that turn it to a point of the viewport (see `aimAt` of `createSkeletalAvatar`); straight
   * ahead before it is loaded.
   * @param {{ x: number, y: number }} point
   * @returns {{ x: number, y: number }}
   */
  aim(point) {
    let face = this.$.face ? Number(this.$.face) : undefined;
    return this.#adapter?.aimAt(point, face) ?? {
      x: 0,
      y: 0,
    };
  }

  /** @param {string} url */
  async #load(url) {
    let load = ++this.#loads;
    this.#unload();
    if (!url) return;
    let view = null;
    let loaded = await loadAvatar(url, {
      pixelsPerUnit: (avatar) => {
        view = this.#viewOf(avatar);
        this.#reframeAsked = false;
        if (this.hasAttribute('full-atlas')) return undefined;
        let box = this.#box();
        return Math.min(box.width / view.width, box.height / view.height) * devicePixelRatio || undefined;
      },
    });
    if (load !== this.#loads || !this.isConnected) return;
    this.#avatar = loaded.avatar;
    this.#sha256 = loaded.sha256;
    this.#atlas = loaded.atlas;
    this.#view = view ?? this.#viewOf(loaded.avatar);
    this.#adapter = createSkeletalAvatar({
      canvas: this.ref.canvas,
      ...loaded,
      view: this.#view,
    });
    this.#adapter.setHiddenLayers(this.#hiddenLayers);
    this.#measureStance();
    if (this.#reframeAsked || (this.#measuredStance && !this.#stance)) this.reframe();
    if (this.hasAttribute('still')) this.#adapter.setReducedMotion(true);
    await this.#loadOverrides(this.$.overrides, load);
    if (load !== this.#loads || !this.isConnected) return;
    this.#adapter.setState(this.#performance?.state ?? (this.$.mood || 'idle'));
    this.#adapter.setSpeechClock(this.#performance?.clock ?? null);
    this.#adapter.setMusicClock(this.#musicClock);
    this.#gaze();
    this.#follow();
    this.setAttribute('ready', '');
    this.dispatchEvent(new CustomEvent('robla-ready', {
      bubbles: true,
    }));
  }

  /**
   * @param {string} url
   * @param {number} [load] the avatar load it belongs to
   */
  async #loadOverrides(url, load = this.#loads) {
    if (!url || !this.#adapter) return;
    let result;
    try {
      let response = await fetch(url);
      if (!response.ok) throw new Error(`overrides ${url}: HTTP ${response.status}`);
      let overrides = await response.json();
      if (load !== this.#loads || !this.#adapter) return;
      result = this.#adapter.applyOverrides(overrides);
    } catch (error) {
      result = {
        valid: false,
        errors: [error.message],
      };
    }
    this.dispatchEvent(new CustomEvent('robla-overrides', {
      bubbles: true,
      detail: result,
    }));
  }

  #unload() {
    this.#stopGaze?.();
    this.#stopGaze = null;
    this.#unfollow?.();
    this.#unfollow = null;
    this.#adapter?.dispose();
    this.#adapter = null;
    this.#avatar = null;
    this.#sha256 = null;
    this.#measuredStance = null;
    this.removeAttribute('ready');
  }

  /** Frames the avatar again: for a `framing` that depends on more than the element's own size. */
  reframe() {
    if (!this.#adapter) {
      this.#reframeAsked = true;
      return;
    }
    this.#view = this.#viewOf(this.#avatar);
    this.#adapter.setView(this.#view);
  }

  #gaze() {
    this.#stopGaze?.();
    this.#stopGaze = null;
    if (!this.#adapter || !this.hasAttribute('gaze')) return;
    this.#stopGaze = followGaze({
      adapter: this.#adapter,
      aim: (point) => this.aim(point),
      held: () => this.#cueHeld,
    });
  }

  #follow() {
    this.#unfollow?.();
    this.#unfollow = null;
    let player = this.#player;
    let adapter = this.#adapter;
    if (!player || !adapter || this.#performance) return;
    let bridge = createAvatarBridge({
      adapter: {
        setState: (state) => adapter.setState(state),
        setSpeechClock: (clock) => adapter.setSpeechClock(clock),
        onCue: (cue) => {
          this.#cueHeld = true;
          adapter.onCue(cue);
        },
        onCueEnd: () => {
          this.#cueHeld = false;
          adapter.onCueEnd();
        },
      },
      speechClock: () => player.speech(),
      resolveTarget: (id) => defaultResolveTarget(id),
    });
    let tourEvents = {
      state: (event) => bridge.state(event.state.playing),
      cue: (event) => bridge.cue(event.event),
      time: (event) => bridge.time(event.position),
    };
    let unsubscribe = player.subscribe((event) => tourEvents[event.type]?.(event));
    bridge.state(player.state().playing);
    this.#unfollow = () => {
      unsubscribe();
      bridge.dispose();
      adapter.setSpeechClock(null);
      adapter.setState(this.$.mood || 'idle');
      this.#cueHeld = false;
    };
  }

  renderCallback() {
    if (this.ctxName) {
      this.sharedCtx.add('player', null);
      this.sub('*player', (player) => {
        this.player = player;
      });
    }
    this.sub('src', (url) => this.#load(url));
    this.sub('view', () => {
      this.#measureStance();
      this.reframe();
    }, false);
    this.sub('fit', () => this.reframe(), false);
    this.sub('stand', () => {
      this.#measureStance();
      this.reframe();
    }, false);
    this.sub('gaze', () => this.#gaze(), false);
    this.sub('still', () => this.#adapter?.setReducedMotion(this.hasAttribute('still') || null), false);
    this.sub('overrides', (url) => {
      if (url) this.#loadOverrides(url);
      else this.#adapter?.applyOverrides(null);
    }, false);
    this.sub('mood', (mood) => {
      if (!this.#player && !this.#performance) this.#adapter?.setState(mood || 'idle');
    }, false);
    this.#resize = new ResizeObserver(() => {
      if (this.#framing || this.stance) this.reframe();
    });
    this.#resize.observe(this);
  }

  destroyCallback() {
    this.#loads += 1;
    this.#resize.disconnect();
    this.#unload();
  }
}

RoblaAvatar.bindAttributes({
  src: 'src',
  view: 'view',
  fit: 'fit',
  stand: 'stand',
  face: 'face',
  mood: 'mood',
  gaze: 'gaze',
  still: 'still',
  overrides: 'overrides',
});

RoblaAvatar.template = html`
  <canvas ref="canvas" role="img" ${{'@aria-label': '@label-avatar'}}></canvas>
`;

RoblaAvatar.rootStyles = css`
  robla-avatar {
    display: block;
    aspect-ratio: 2 / 3;

    & canvas {
      display: block;
      width: 100%;
      height: 100%;
    }
  }
`;

RoblaAvatar.reg('robla-avatar');
