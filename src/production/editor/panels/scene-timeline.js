import Symbiote, { html } from '@symbiotejs/symbiote';
import 'symbiote-ui/display/EmptyState/EmptyState.js';
import 'symbiote-ui/timeline/editor';
import { EDITOR_TEXT } from '../editor-text.js';
import { frameOf, msOf, parseKey } from '../scene-edits.js';
import { sceneEditor } from '../scene-session.js';
import { timelineOf } from '../scene-views.js';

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

/**
 * `<robla-scene-timeline>`: the scene's time (symbiote-ui's sn-timeline-editor at 60 frames a second; the document
 * keeps milliseconds): the camera keys, the keys of each layer that moves, each actor's cues, a row per sound source
 * (its window, or the times of an `at` source), and the rest frame.
 * The scene player is the clock: the transport plays, pauses and stops it, and the playhead follows it; moving the
 * playhead shows the scene at that time (no gesture or line replayed). Choosing a key goes to its time and selects
 * its camera or layer; choosing a cue or a sound selects it; dragging any of them moves it in time.
 */
export class RoblaSceneTimeline extends Symbiote {
  init$ = {
    'SCENE/hasScene': false,
  };

  #load() {
    let state = sceneEditor.active?.state;
    if (!state?.doc) return;
    let timeline = this.ref.timeline;
    timeline.loadTimeline({
      ...timelineOf(state.doc, state.composition, {
        camera: TEXT.cameraTrack,
        rest: TEXT.rest,
        cueKinds: TEXT.cueKinds,
      }),
      selectedClipId: /^(cue|sound):/u.test(state.selected) ? state.selected : undefined,
    });
    timeline.setFrame(frameOf(state.playheadMs), {
      silent: true,
    });
    timeline.setPlaybackState(state.playing);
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
    timeline.addEventListener('playhead-change', (event) => sceneEditor.active?.seek(msOf(/** @type {CustomEvent} */ (event).detail.frame)));
    timeline.addEventListener('clip-select', (event) => this.#onSelect(/** @type {CustomEvent} */ (event)));
    timeline.addEventListener('clip-move', (event) => {
      let { clipId, deltaFrames } = /** @type {CustomEvent} */ (event).detail;
      sceneEditor.active?.moveTimed(clipId, msOf(deltaFrames));
    });
    this.sub('SCENE/shown', () => this.#load());
    this.sub('SCENE/playheadMs', (ms) => timeline.setFrame(frameOf(ms), {
      silent: true,
    }), false);
    this.sub('SCENE/playing', (playing) => timeline.setPlaybackState(playing), false);
    this.sub('SCENE/activeId', () => this.#load(), false);
  }
}

RoblaSceneTimeline.template = html`
  <sn-timeline-editor ref="timeline" ${{'@hidden': '!SCENE/hasScene'}}></sn-timeline-editor>
  <sn-empty-state ${{'@hidden': 'SCENE/hasScene'}}>${TEXT.noScene}</sn-empty-state>
`;

RoblaSceneTimeline.reg('robla-scene-timeline');
