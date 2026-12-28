import Symbiote, { html } from '@symbiotejs/symbiote';
import 'symbiote-ui/control/button';
import 'symbiote-ui/control/segmented-control';
import 'symbiote-ui/display/EmptyState/EmptyState.js';
import 'symbiote-ui/display/Progress/Progress.js';
import { placed } from '../../../scene/format.js';
import { actorRect, layerRect, pivotPoint, stageFit, turnPoint } from '../../../scene/geometry.js';
import { createScenePlayer } from '../../../scene/player.js';
import { isSceneSoundOn, saveSceneSound } from '../../../scene/sound.js';
import { stateAt } from '../../../scene/timeline.js';
import { EDITOR_TEXT } from '../editor-text.js';
import { sceneContext, sceneEditor } from '../scene-session.js';
import { moveSound, soundMarkers } from '../scene-sound-edits.js';
import { keptParameters } from '../scene-parameter-fields.js';
import { previewSize, shownOf } from '../scene-rehearsal.js';

const TEXT = EDITOR_TEXT.scene;
/** How much one wheel step scales the selected item. */
const WHEEL_SCALE = 0.0015;

/**
 * What the outline and the hit test read: the stage's document, or, while the session has validation errors, the
 * document as it is, since a parameter it names may be undeclared and the parameters cannot be applied to it.
 *
 * @param {import('../scene-session.js').SceneSession} session
 */
function displayedOf(session) {
  let doc = session.state.doc;
  return session.state.errors.length ? doc : shownOf(doc, keptParameters(session));
}

/**
 * The rectangles of the layers and actors at a time, in stage units, nearest first (the order a click finds them).
 * A layer's rectangle is unturned; its `turn` gives the swing rotation and the pivot it turns about.
 *
 * @param {any} doc
 * @param {'desktop' | 'portrait'} name
 * @param {number} timeMs
 * @param {any[]} avatars scene.avatars
 * @param {number[] | null} screen
 */
function itemRects(doc, name, timeMs, avatars, screen) {
  let state = stateAt(doc, name, timeMs);
  let [width, height] = previewSize(doc, name, screen);
  let fit = stageFit(doc.compositions[name].stage, width, height);
  let layers = doc.layers.map((layer) => {
    let rect = layerRect(doc, name, layer, state, fit);
    return {
      key: `layer:${layer.id}`,
      depth: placed(doc, name, layer).depth,
      rect,
      turn: {
        rotation: state.layers[layer.id]?.rotation ?? 0,
        share: layer.swing?.pivot ?? [0.5, 0],
        centre: pivotPoint(rect, layer.swing?.pivot),
      },
    };
  });
  let actors = doc.actors.flatMap((actor) => {
    let canvas = avatars.find((entry) => entry.source === 'scene' && entry.src === actor.src)?.canvas;
    return canvas ? [{
      key: `actor:${actor.id}`,
      depth: actor.depth,
      rect: actorRect(doc, name, actor, canvas, state),
      turn: null,
    }] : [];
  });
  // At equal depths the compositor draws the last item over its siblings.
  return [...layers, ...actors].sort((a, b) => b.depth - a.depth).reverse();
}

/**
 * @param {HTMLElement} element
 * @param {{ x: number, y: number, width: number, height: number } | null} rect
 * @param {{ width: number, height: number }} stage
 */
function outline(element, rect, stage, turn = null) {
  element.hidden = !rect;
  if (!rect) return;
  Object.assign(element.style, {
    left: `${(rect.x / stage.width) * 100}%`,
    top: `${(rect.y / stage.height) * 100}%`,
    width: `${(rect.width / stage.width) * 100}%`,
    height: `${(rect.height / stage.height) * 100}%`,
    transformOrigin: turn ? `${turn.share[0] * 100}% ${turn.share[1] * 100}%` : '',
    transform: turn?.rotation ? `rotate(${turn.rotation}rad)` : '',
  });
}

/**
 * The first item (in click order) whose unturned rectangle holds the point once the point is turned back about the
 * item's pivot by its swing.
 *
 * @param {ReturnType<typeof itemRects>} items
 * @param {{ x: number, y: number }} point
 */
function itemAt(items, point) {
  return items.find(({ rect, turn }) => {
    let at = turn?.rotation ? turnPoint(point, turn.centre, -turn.rotation) : point;
    return at.x >= rect.x && at.x <= rect.x + rect.width && at.y >= rect.y && at.y <= rect.y + rect.height;
  });
}

/**
 * `<robla-scene-stage>`: the scene in front as it plays, drawn by the runtime player (robla/scene) on the page's only
 * WebGL2 context in this workspace, in the aspect of the composition chosen, with its safe area and the selected item
 * outlined, and a marker on each placed sound. A click selects the nearest layer or actor under it, or a sound by its
 * marker; dragging moves the selected one (a sound that follows an item moves with it), the wheel scales it. Every
 * valid edit of the page's copy shows at once; the save button writes it. The scene's sound plays with it once the
 * timeline's play is pressed, unless the Sound switch (saved as the Robla site saves it) is off. While the player
 * loads a scene (a tab, workspace or composition switch) a progress bar runs over the stage.
 */
export class RoblaSceneStage extends Symbiote {
  init$ = {
    'SCENE/hasScene': false,
    'SCENE/writable': false,
    'SCENE/dirty': false,
    'SCENE/statusText': '',
    'SCENE/saveText': '',
    'SCENE/saveState': '',
    canCreate: false,
    canSave: false,
    opening: true,
    loading: false,
    stageText: '',
    soundOn: isSceneSoundOn(),
    onSound: () => {
      let on = !this.$.soundOn;
      this.$.soundOn = on;
      saveSceneSound(on);
      this.#player?.sound?.setMuted(!on);
      if (on) this.#player?.sound?.unlock();
    },
    onSave: () => sceneEditor.active?.save().catch(() => {}),
    onCreate: () => sceneEditor.active?.create().catch(() => {}),
  };

  /** @type {any} */
  #player = null;
  /** @type {import('../scene-session.js').SceneSession | null} */
  #session = null;
  /** Counts player builds, so a slower build for an older scene is dropped. */
  #build = 0;
  #frame = 0;
  /** The item being dragged: where the drag began, how far it has moved it, and stage units per pixel at its depth. */
  /** @type {{ key: string, x: number, y: number, dx: number, dy: number, unit: number } | null} */
  #drag = null;

  #stage() {
    let session = sceneEditor.active;
    let doc = session?.state.doc;
    return doc ? doc.compositions[session.state.composition].stage : null;
  }

  async #show() {
    let session = sceneEditor.active;
    let preview = session?.preview();
    let stage = this.#stage();
    if (stage) {
      let [width, height] = previewSize(session.state.doc, session.state.composition, session.state.screen);
      let fit = stageFit(stage, width, height);
      this.ref.frame.style.setProperty('--stage-aspect', `${width} / ${height}`);
      Object.assign(this.ref.overlays.style, {
        left: `${100 * fit.x / width}%`,
        top: `${100 * fit.y / height}%`,
        width: `${100 * stage.width * fit.scale / width}%`,
        height: `${100 * stage.height * fit.scale / height}%`,
      });
    }
    this.#outline();
    if (!preview || session.state.errors.length) return;
    if (this.#player && this.#session === session) {
      let build = this.#build;
      this.$.loading = true;
      await this.#player.setScene(preview).catch((error) => session.set({
        notice: error.message,
      }));
      if (build === this.#build) this.$.loading = false;
      return;
    }
    this.#dispose();
    let build = ++this.#build;
    this.$.loading = true;
    let player = await createScenePlayer(this.ref.canvas, preview, {
      base: session.state.filesUrl,
      autoplay: false,
      reducedMotion: false,
      sound: {
        muted: !this.$.soundOn,
      },
    }).catch((error) => {
      session.set({
        notice: error.message,
      });
      return undefined;
    });
    if (build !== this.#build) {
      player?.dispose();
      return;
    }
    this.$.loading = false;
    this.$.stageText = player === null ? TEXT.noWebGl : '';
    if (!player) return;
    this.#player = player;
    this.#session = session;
    session.player = player;
    let kept = keptParameters(session);
    if (Object.keys(kept).length) player.setParameters(kept);
    player.seek(session.state.playheadMs);
    this.#follow();
  }

  /** While the scene plays, the playhead follows it. */
  #follow() {
    let tick = () => {
      this.#frame = requestAnimationFrame(tick);
      let session = this.#session;
      if (!session?.state.playing || !this.#player) return;
      session.set({
        playheadMs: Math.round(this.#player.position()),
        playing: this.#player.playing(),
      });
    };
    cancelAnimationFrame(this.#frame);
    this.#frame = requestAnimationFrame(tick);
  }

  #dispose() {
    this.#build += 1;
    this.$.loading = false;
    cancelAnimationFrame(this.#frame);
    this.#player?.dispose();
    // A stage made again for the same scene may have given the session its own player already.
    if (this.#session?.player === this.#player) this.#session.player = null;
    this.#player = null;
    this.#session = null;
  }

  #outline() {
    let session = sceneEditor.active;
    let stage = this.#stage();
    if (!session || !stage) {
      this.ref.safe.hidden = true;
      this.ref.selection.hidden = true;
      return;
    }
    let { doc, composition, playheadMs, avatars, selected } = session.state;
    let item = itemRects(displayedOf(session), composition, playheadMs, avatars, session.state.screen).find((entry) => entry.key === selected);
    outline(this.ref.safe, doc.compositions[composition].safe ?? null, stage);
    outline(this.ref.selection, item?.rect ?? null, stage, item?.turn ?? null);
    this.ref.sounds.replaceChildren(...soundMarkers(doc, composition, playheadMs).map((marker) => {
      let button = document.createElement('button');
      button.type = 'button';
      button.dataset.sound = marker.key;
      button.toggleAttribute('data-selected', marker.key === selected);
      button.setAttribute('aria-label', TEXT.sound.marker(marker.key.slice('sound:'.length)));
      button.innerHTML = '<span class="material-symbols-outlined" aria-hidden="true">graphic_eq</span>';
      Object.assign(button.style, {
        left: `${(marker.x / stage.width) * 100}%`,
        top: `${(marker.y / stage.height) * 100}%`,
      });
      return button;
    }));
  }

  /**
   * The stage point under a pointer event, in stage units.
   *
   * @param {PointerEvent | WheelEvent} event
   */
  #pointAt(event) {
    let stage = this.#stage();
    let box = this.ref.overlays.getBoundingClientRect();
    return {
      x: ((event.clientX - box.left) / box.width) * stage.width,
      y: ((event.clientY - box.top) / box.height) * stage.height,
      perPixel: stage.width / box.width,
    };
  }

  /**
   * @param {PointerEvent} event
   */
  #onDown(event) {
    let session = sceneEditor.active;
    if (!session?.state.doc || event.button !== 0) return;
    let { doc, composition, playheadMs, avatars } = session.state;
    let point = this.#pointAt(event);
    let marker = /** @type {HTMLElement} */ (event.target).closest?.('[data-sound]');
    if (marker) {
      let key = marker.getAttribute('data-sound');
      session.select(key);
      if (!doc.sound.sources.find((source) => `sound:${source.id}` === key)?.at) return;
      this.ref.frame.setPointerCapture(event.pointerId);
      this.#drag = {
        key,
        x: event.clientX,
        y: event.clientY,
        dx: 0,
        dy: 0,
        unit: point.perPixel,
      };
      return;
    }
    let hit = itemAt(itemRects(displayedOf(session), composition, playheadMs, avatars, session.state.screen), point);
    session.select(hit?.key ?? 'scene');
    if (!hit) return;
    this.ref.frame.setPointerCapture(event.pointerId);
    let at = placed(doc, composition, doc.layers.find((layer) => `layer:${layer.id}` === hit.key) ?? doc.actors.find((actor) => `actor:${actor.id}` === hit.key));
    // A move on the screen is a smaller one at the item's own depth when the camera is nearer.
    let size = hit.key.startsWith('actor:') ? at.height : at.width;
    let screenSize = hit.key.startsWith('actor:') ? hit.rect.height : hit.rect.width;
    this.#drag = {
      key: hit.key,
      x: event.clientX,
      y: event.clientY,
      dx: 0,
      dy: 0,
      unit: point.perPixel * (size / screenSize),
    };
  }

  /**
   * @param {PointerEvent} event
   */
  #onMove(event) {
    let drag = this.#drag;
    if (!drag) return;
    let dx = Math.round((event.clientX - drag.x) * drag.unit);
    let dy = Math.round((event.clientY - drag.y) * drag.unit);
    if (dx === drag.dx && dy === drag.dy) return;
    let session = sceneEditor.active;
    if (drag.key.startsWith('sound:')) session?.edit((doc) => moveSound(doc, drag.key, dx - drag.dx, dy - drag.dy, session.state.composition));
    else session?.move(drag.key, dx - drag.dx, dy - drag.dy);
    drag.dx = dx;
    drag.dy = dy;
  }

  /**
   * @param {WheelEvent} event
   */
  #onWheel(event) {
    let session = sceneEditor.active;
    let { selected } = session?.state ?? {};
    if (!selected || !/^(layer|actor):/u.test(selected)) return;
    event.preventDefault();
    session.scale(selected, Math.exp(-event.deltaY * WHEEL_SCALE));
  }

  renderCallback() {
    let compositions = this.ref.composition;
    compositions.replaceChildren(...Object.entries(TEXT.compositions).map(([value, label]) => Object.assign(document.createElement('button'), {
      type: 'button',
      value,
      textContent: label,
    })));
    compositions.addEventListener('sn-segmented-change', () => sceneEditor.active?.showComposition(compositions.value));
    let frame = this.ref.frame;
    frame.addEventListener('pointerdown', (event) => this.#onDown(event));
    frame.addEventListener('pointermove', (event) => this.#onMove(event));
    frame.addEventListener('pointerup', () => {
      this.#drag = null;
    });
    frame.addEventListener('pointercancel', () => {
      this.#drag = null;
    });
    frame.addEventListener('wheel', (event) => this.#onWheel(event), {
      passive: false,
    });
    this.sub('SCENE/composition', (composition) => {
      compositions.value = composition;
    });
    this.sub('SCENE/shown', () => this.#show());
    this.sub('SCENE/selected', () => this.#outline(), false);
    this.sub('SCENE/playheadMs', () => this.#outline(), false);
    this.sub('SCENE/previewed', () => this.#outline(), false);
    let actions = () => {
      let writable = sceneContext.read('writable');
      this.$.canCreate = writable && sceneContext.read('phase') === 'empty';
      this.$.canSave = writable && sceneContext.read('phase') === 'ready';
      this.$.opening = sceneContext.read('phase') === 'loading';
    };
    for (let key of ['phase', 'writable']) this.sub(`SCENE/${key}`, actions);
  }

  destroyCallback() {
    this.#dispose();
  }
}

RoblaSceneStage.template = html`
  <div class="toolbar">
    <sn-segmented-control ref="composition" value="desktop" aria-label="${TEXT.composition}"></sn-segmented-control>
    <span class="status" ${{'@data-state': 'SCENE/saveState', '@title': 'SCENE/saveText'}}>{{SCENE/saveText}}</span>
    <sn-button size="sm" ${{onclick: 'onSound', '@aria-pressed': 'soundOn', '@hidden': '!SCENE/hasScene'}}>${TEXT.sound.toggle}</sn-button>
    <sn-button size="sm" ${{onclick: 'onSave', '@disabled': '!SCENE/dirty', '@hidden': '!canSave'}}>${TEXT.save}</sn-button>
  </div>
  <div class="area">
    <div class="frame" ref="frame" ${{'@hidden': '!SCENE/hasScene'}}>
      <canvas ref="canvas" aria-label="${TEXT.stage}"></canvas>
      <div class="stage-overlays" ref="overlays">
        <div class="safe" ref="safe" hidden></div>
        <div class="selection" ref="selection" hidden></div>
        <div class="sounds" ref="sounds"></div>
      </div>
      <sn-progress-bar indeterminate aria-label="${TEXT.loadingStage}" ${{'@hidden': '!loading'}}></sn-progress-bar>
    </div>
    <div class="empty" ${{'@hidden': 'SCENE/hasScene'}}>
      <sn-progress-bar indeterminate aria-label="${TEXT.loadingScene}" ${{'@hidden': '!opening'}}></sn-progress-bar>
      <sn-empty-state>{{SCENE/statusText}}</sn-empty-state>
      <sn-button size="sm" ${{onclick: 'onCreate', '@hidden': '!canCreate'}}>${TEXT.newScene}</sn-button>
    </div>
    <p ${{'@hidden': '!stageText'}}>{{stageText}}</p>
  </div>
`;

RoblaSceneStage.reg('robla-scene-stage');
