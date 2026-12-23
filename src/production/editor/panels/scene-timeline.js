import Symbiote, { html } from '@symbiotejs/symbiote';
import 'symbiote-ui/display/EmptyState/EmptyState.js';
import 'symbiote-ui/timeline/editor';
import { EDITOR_TEXT } from '../editor-text.js';
import { parseKey } from '../scene-edits.js';
import { sceneEditor } from '../scene-session.js';
import { markFramesAt, rulerTicks, TIMELINE_VIEW_FPS, timelineOf, viewFrameOf, viewMsOf } from '../scene-views.js';

const TEXT = EDITOR_TEXT.scene;

/** The timeline's text attributes and the editor text each takes. */
const TIMELINE_TEXT = {
  'skip-start-label': TEXT.timeline.skipStart,
  'play-label': TEXT.timeline.play,
  'stop-label': TEXT.timeline.stop,
  'skip-end-label': TEXT.timeline.skipEnd,
  'zoom-out-label': TEXT.timeline.zoomOut,
  'zoom-in-label': TEXT.timeline.zoomIn,
  'fit-label': TEXT.timeline.fit,
  'tracks-label': TEXT.timeline.tracks,
  'empty-text': TEXT.timeline.empty,
  'mute-label': TEXT.timeline.mute,
  'mute-track-label': TEXT.timeline.muteTrack,
  'clip-label': TEXT.timeline.clip,
  'move-clip-label': TEXT.timeline.moveClip,
};

/** sn-timeline-editor's zoom: its first scale and the factor of one zoom button press. */
const ZOOM = {
  initial: 4,
  step: 1.4,
};
/** How many animation frames the first fit waits for the timeline to be laid out. */
const LAYOUT_FRAMES = 60;

/**
 * `<robla-scene-timeline>`: the scene's time (symbiote-ui's sn-timeline-editor in frames of TIMELINE_VIEW_FPS; the
 * document keeps milliseconds): the camera keys, the keys of each layer that moves, each actor's cues, a row per sound
 * source (its window, or the times of an `at` source), and the rest frame. The scene player is the clock: the
 * transport plays, pauses and stops it, and the playhead follows it; moving the playhead shows the scene at that time
 * (no gesture or line replayed). Choosing a key goes to its time and selects its camera or layer; choosing a cue or a
 * sound selects it; dragging any of them moves it in time. A scene opens fitted to the panel; a zoom chosen with the
 * zoom buttons is kept for that scene, also when the panel is made again. Keys and cues stay wide enough to choose at
 * any zoom. The ruler is drawn here, over the timeline's own (which labels every 20 s once a scene of 24 s is fitted):
 * its ticks and labels follow the zoom.
 */
export class RoblaSceneTimeline extends Symbiote {
  init$ = {
    'SCENE/hasScene': false,
    'SCENE/statusText': '',
  };

  #pixelsPerFrame = ZOOM.initial;
  /** The scene whose first zoom this panel has set: fitted, or the zoom chosen for it before. */
  #zoomedFor = '';
  /** True while this panel presses the zoom buttons itself, which is not a zoom a person chose. */
  #zooming = false;
  /** @type {HTMLElement | null} */
  #viewport = null;

  #load() {
    let session = sceneEditor.active;
    let state = session?.state;
    if (!state?.doc) {
      this.#drawRuler();
      return;
    }
    let timeline = this.ref.timeline;
    timeline.loadTimeline({
      ...timelineOf(state.doc, state.composition, {
        camera: TEXT.cameraTrack,
        rest: TEXT.rest,
        cueKinds: TEXT.cueKinds,
      }, markFramesAt(this.#pixelsPerFrame)),
      selectedClipId: /^(cue|sound):/u.test(state.selected) ? state.selected : undefined,
    });
    timeline.setFrame(viewFrameOf(state.playheadMs), {
      silent: true,
    });
    timeline.setPlaybackState(state.playing);
    this.#firstZoom(session);
    requestAnimationFrame(() => this.#drawRuler());
  }

  /**
   * Press a zoom button of the timeline (sn-timeline-editor has no zoom method of its own).
   *
   * @param {'fit' | 'zoom-in' | 'zoom-out'} action
   */
  #press(action) {
    this.#zooming = true;
    try {
      this.ref.timeline.querySelector(`[data-action="${action}"]`)?.click();
    } finally {
      this.#zooming = false;
    }
  }

  /**
   * The first time this panel shows a scene: fit the whole scene, then step to the zoom chosen for it before.
   *
   * @param {import('../scene-session.js').SceneSession} session
   */
  async #firstZoom(session) {
    if (this.#zoomedFor === session.id) return;
    this.#zoomedFor = session.id;
    for (let frame = 0; frame < LAYOUT_FRAMES && !this.#viewportWidth(); frame += 1) {
      await new Promise((resolve) => requestAnimationFrame(resolve));
    }
    if (sceneEditor.active !== session || !this.#viewportWidth()) return;
    this.#press('fit');
    if (!session.timelineZoom) return;
    let steps = Math.round(Math.log(session.timelineZoom / this.#pixelsPerFrame) / Math.log(ZOOM.step));
    for (let step = 0; step < Math.abs(steps); step += 1) this.#press(steps > 0 ? 'zoom-in' : 'zoom-out');
  }

  /** The width of the timeline's scrolling viewport; the ruler follows its scrolling once it is there. */
  #viewportWidth() {
    if (!this.#viewport) {
      this.#viewport = this.ref.timeline.ref?.timelineScroll ?? null;
      this.#viewport?.addEventListener('scroll', () => this.#drawRuler(), {
        passive: true,
      });
      if (this.#viewport) new ResizeObserver(() => this.#refitUnzoomed()).observe(this.#viewport);
    }
    return this.#viewport?.clientWidth ?? 0;
  }

  #refitUnzoomed() {
    let session = sceneEditor.active;
    if (!session || session.timelineZoom || !this.#viewportWidth()) return;
    this.#press('fit');
  }

  /**
   * @param {number} pixelsPerFrame
   */
  #onZoom(pixelsPerFrame) {
    this.#pixelsPerFrame = pixelsPerFrame;
    let session = sceneEditor.active;
    if (session && !this.#zooming) session.timelineZoom = pixelsPerFrame;
    this.#load();
  }

  /** The ruler over the timeline's own: ticks and labels in seconds, the rest frame and the playhead. */
  #drawRuler() {
    let canvas = this.ref.ruler;
    let state = sceneEditor.active?.state;
    let width = this.#viewportWidth();
    canvas.hidden = !state?.doc || !width;
    if (canvas.hidden) return;
    let style = getComputedStyle(this.ref.timeline);
    let color = (name) => style.getPropertyValue(name).trim();
    let height = Number.parseFloat(color('--te-ruler-height')) || 28;
    let host = this.getBoundingClientRect();
    let box = this.#viewport.getBoundingClientRect();
    Object.assign(canvas.style, {
      left: `${box.left - host.left}px`,
      top: `${box.top - host.top}px`,
      width: `${width}px`,
      height: `${height}px`,
    });
    let ratio = globalThis.devicePixelRatio || 1;
    canvas.width = Math.round(width * ratio);
    canvas.height = Math.round(height * ratio);
    let context = canvas.getContext('2d');
    context.setTransform(ratio, 0, 0, ratio, 0, 0);
    context.fillStyle = color('--sn-sys-surface-panel');
    context.fillRect(0, 0, width, height);
    context.fillStyle = color('--sn-sys-on-surface-dim');
    context.strokeStyle = color('--te-border');
    context.font = `10px ${color('--sn-font-mono') || 'monospace'}`;
    context.textBaseline = 'top';
    let line = (x, top) => {
      context.beginPath();
      context.moveTo(Math.round(x) + 0.5, top);
      context.lineTo(Math.round(x) + 0.5, height);
      context.stroke();
    };
    let scroll = this.#viewport.scrollLeft;
    for (let tick of rulerTicks(this.#pixelsPerFrame * TIMELINE_VIEW_FPS, scroll, width, state.doc.durationMs)) {
      line(tick.x, tick.label ? height / 3 : (height * 2) / 3);
      if (tick.label) context.fillText(tick.label, tick.x + 3, 2);
    }
    context.strokeStyle = color('--te-marker-color');
    line(viewFrameOf(state.doc.compositions[state.composition].restAtMs ?? 0) * this.#pixelsPerFrame - scroll, 0);
    context.strokeStyle = color('--te-playhead-color');
    context.lineWidth = 2;
    line(viewFrameOf(state.playheadMs) * this.#pixelsPerFrame - scroll, 0);
  }

  /**
   * The transport moves the scene player, not the timeline's own clock.
   *
   * @param {MouseEvent} event
   */
  #onTransport(event) {
    let action = /** @type {HTMLElement} */ (event.target).closest?.('[data-action]')?.getAttribute('data-action');
    let session = sceneEditor.active;
    let actions = {
      play: () => session.togglePlay(),
      stop: () => session.stopAt(0),
      'skip-start': () => session.seek(0),
      'skip-end': () => session.seek(session.state.doc.durationMs),
    };
    if (!session?.state.doc || !actions[action]) return;
    event.stopPropagation();
    actions[action]();
  }

  /**
   * @param {CustomEvent} event
   */
  #onSelect(event) {
    let session = sceneEditor.active;
    let { clipId } = event.detail;
    if (!session || !clipId) return;
    let { kind, id, rest } = parseKey(clipId);
    if (kind === 'key') {
      let keys = id === 'camera' ? session.state.doc.compositions[session.state.composition].camera.keys : session.state.doc.layers.find((layer) => layer.id === rest[1])?.keys;
      let key = keys?.[Number(rest.at(-1))];
      if (key) session.seek(key.atMs);
      session.select(id === 'camera' ? 'camera' : `layer:${rest[1]}`);
      return;
    }
    session.select(kind === 'sound' ? `sound:${id}` : clipId);
  }

  renderCallback() {
    let timeline = this.ref.timeline;
    for (let [name, text] of Object.entries(TIMELINE_TEXT)) timeline.setAttribute(name, text);
    this.addEventListener('click', (event) => this.#onTransport(event), true);
    timeline.addEventListener('playhead-change', (event) => sceneEditor.active?.seek(viewMsOf(/** @type {CustomEvent} */ (event).detail.frame)));
    timeline.addEventListener('clip-select', (event) => this.#onSelect(/** @type {CustomEvent} */ (event)));
    timeline.addEventListener('clip-move', (event) => {
      let { clipId, deltaFrames } = /** @type {CustomEvent} */ (event).detail;
      sceneEditor.active?.moveTimed(clipId, viewMsOf(deltaFrames));
    });
    timeline.addEventListener('zoom-change', (event) => this.#onZoom(/** @type {CustomEvent} */ (event).detail.pixelsPerFrame));
    new ResizeObserver(() => this.#drawRuler()).observe(this);
    this.sub('SCENE/shown', () => this.#load());
    this.sub('SCENE/playheadMs', (ms) => {
      timeline.setFrame(viewFrameOf(ms), {
        silent: true,
      });
      this.#drawRuler();
    }, false);
    this.sub('SCENE/playing', (playing) => timeline.setPlaybackState(playing), false);
    this.sub('SCENE/activeId', () => this.#load(), false);
  }
}

RoblaSceneTimeline.template = html`
  <sn-timeline-editor ref="timeline" ${{'@hidden': '!SCENE/hasScene'}}></sn-timeline-editor>
  <canvas class="ruler" ref="ruler" aria-hidden="true" hidden></canvas>
  <sn-empty-state ${{'@hidden': 'SCENE/hasScene'}}>{{SCENE/statusText}}</sn-empty-state>
`;

RoblaSceneTimeline.reg('robla-scene-timeline');
