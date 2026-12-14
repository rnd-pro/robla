import Symbiote, { html } from '@symbiotejs/symbiote';
import 'symbiote-ui/control/button';
import { peakLevels } from '../../../scene/sound-peaks.js';
import { EDITOR_TEXT } from '../editor-text.js';
import { laneCues, peaksByClip, soundLanes } from '../scene-sound-lanes.js';
import { sceneContext, sceneEditor } from '../scene-session.js';

const TEXT = EDITOR_TEXT.scene.soundLanes;
const RULER_PX = 16;
const CUES_PX = 18;
const LANE_PX = 26;
const MAX_ZOOM = 16;
/** The selections the lanes show for: a sound, a track, the sound group, or a cue the sounds are heard with. */
const SHOWN_FOR = /^(sound|track|cue):|^group:sound$/u;

/**
 * `<robla-scene-sound-lanes>`: the scene's sound over time as the player plays its first pass: a lane per source with
 * each play's clip drawn as its waveform (loops tiled, one-shots at their seeded times, a gesture source after its
 * actor's gesture cues), below the line and gesture cues, with the playhead. It fits its width (narrow panels and
 * portrait) and zooms around the playhead. Choosing a play selects its source and moves the playhead to it; choosing
 * a cue selects it; the ruler moves the playhead. Shown while a sound, a track or a cue is selected.
 */
export class RoblaSceneSoundLanes extends Symbiote {
  init$ = {
    shown: false,
    onZoomIn: () => this.#zoomBy(2),
    onZoomOut: () => this.#zoomBy(0.5),
    onFit: () => this.#zoomBy(0),
  };

  #zoom = 1;
  /** @type {import('../scene-sound-lanes.js').SoundLane[]} */
  #lanes = [];
  /** @type {import('../scene-sound-lanes.js').SoundLaneCue[]} */
  #cues = [];
  #durationMs = 1;
  /** @type {{ x: number, y: number, w: number, h: number, key: string, atMs: number }[]} */
  #hits = [];
  /** @type {Map<string, number[]>} */
  #levels = new Map();

  #build() {
    let state = sceneEditor.active?.state;
    let doc = state?.doc;
    let shown = Boolean(doc?.sound?.sources.length) && SHOWN_FOR.test(state.selected);
    this.$.shown = shown;
    if (!shown) return;
    let label = (id) => doc.sound.tracks.find((track) => track.id === id)?.label ?? id;
    this.#lanes = soundLanes(doc, peaksByClip(state.sounds), label);
    this.#cues = laneCues(doc);
    this.#durationMs = doc.durationMs;
    this.#draw();
  }

  /** @param {string} peaks */
  #levelsOf(peaks) {
    if (!this.#levels.has(peaks)) this.#levels.set(peaks, peakLevels(peaks));
    return this.#levels.get(peaks);
  }

  /** @param {number} factor 0 fits the width */
  #zoomBy(factor) {
    let box = this.ref.scroll;
    let playheadMs = sceneContext.read('playheadMs');
    let before = (playheadMs / this.#durationMs) * box.clientWidth * this.#zoom - box.scrollLeft;
    this.#zoom = factor ? Math.min(MAX_ZOOM, Math.max(1, this.#zoom * factor)) : 1;
    this.#draw();
    box.scrollLeft = (playheadMs / this.#durationMs) * box.clientWidth * this.#zoom - before;
  }

  #draw() {
    if (!this.$.shown) return;
    let box = this.ref.scroll;
    let canvas = this.ref.canvas;
    let width = Math.max(1, box.clientWidth * this.#zoom);
    let height = RULER_PX + CUES_PX + this.#lanes.length * LANE_PX;
    let ratio = globalThis.devicePixelRatio || 1;
    canvas.width = Math.round(width * ratio);
    canvas.height = Math.round(height * ratio);
    canvas.style.width = `${width}px`;
    canvas.style.height = `${height}px`;
    let ctx = canvas.getContext('2d');
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    let style = getComputedStyle(this);
    let colour = (name, fallback) => style.getPropertyValue(name).trim() || fallback;
    let ink = colour('--sn-sys-on-surface', '#ddd');
    let faint = colour('--sn-sys-on-surface-faint', '#888');
    let accent = colour('--sn-sys-accent', '#e9a23b');
    let sunken = colour('--sn-sys-surface-sunken', '#222');
    let font = colour('--sn-font-mono', 'monospace');
    let x = (ms) => (ms / this.#durationMs) * width;
    let selected = sceneContext.read('selected');
    let left = box.scrollLeft;
    this.#hits = [];

    // The ruler: a tick per second, labelled where there is room.
    let perSecond = x(1000);
    let every = Math.max(1, Math.ceil(36 / perSecond));
    ctx.font = `10px ${font}`;
    ctx.textBaseline = 'middle';
    for (let second = 0; second * 1000 <= this.#durationMs; second += 1) {
      ctx.fillStyle = faint;
      ctx.fillRect(Math.round(x(second * 1000)), RULER_PX - (second % every ? 4 : 8), 1, second % every ? 4 : 8);
      if (!(second % every)) ctx.fillText(`${second}s`, x(second * 1000) + 3, RULER_PX / 2 - 1);
    }

    // The cues, with a line down through the lanes so what sounds with them lines up.
    for (let cue of this.#cues) {
      let at = x(cue.atMs);
      ctx.fillStyle = cue.key === selected ? accent : faint;
      ctx.globalAlpha = 0.5;
      ctx.fillRect(Math.round(at), RULER_PX, 1, height - RULER_PX);
      ctx.globalAlpha = 1;
      let text = `${cue.kind === 'line' ? TEXT.line : TEXT.gesture} ${cue.label}`;
      let w = Math.min(ctx.measureText(text).width + 8, Math.max(24, width - at));
      ctx.fillStyle = cue.key === selected ? accent : sunken;
      ctx.fillRect(at, RULER_PX + 2, w, CUES_PX - 4);
      ctx.fillStyle = cue.key === selected ? sunken : ink;
      ctx.fillText(text, at + 4, RULER_PX + CUES_PX / 2, w - 6);
      this.#hits.push({
        x: at,
        y: RULER_PX,
        w,
        h: CUES_PX,
        key: cue.key,
        atMs: cue.atMs,
      });
    }

    this.#lanes.forEach((lane, index) => {
      let top = RULER_PX + CUES_PX + index * LANE_PX;
      let mine = lane.key === selected || selected === `track:${lane.track}`;
      ctx.fillStyle = sunken;
      ctx.globalAlpha = mine ? 1 : index % 2 ? 0.35 : 0.6;
      ctx.fillRect(0, top + 1, width, LANE_PX - 2);
      ctx.globalAlpha = 1;
      let middle = top + LANE_PX / 2;
      for (let play of lane.plays) {
        let from = x(play.atMs);
        let span = Math.max(2, Math.min(width, x(play.atMs + play.durationMs)) - from);
        ctx.fillStyle = accent;
        ctx.globalAlpha = mine ? 0.3 : 0.18;
        ctx.fillRect(from, top + 3, span, LANE_PX - 6);
        ctx.globalAlpha = mine ? 1 : 0.7;
        if (play.expected) {
          ctx.strokeStyle = accent;
          ctx.setLineDash([3, 3]);
          ctx.strokeRect(from + 0.5, top + 3.5, span - 1, LANE_PX - 7);
          ctx.setLineDash([]);
        } else if (play.peaks) {
          let levels = this.#levelsOf(play.peaks);
          for (let column = 0; column < span; column += 1) {
            let level = levels[Math.floor((column / span) * levels.length)] ?? 0;
            let reach = Math.max(0.5, level * Math.min(1, play.gain) * (LANE_PX / 2 - 4));
            ctx.fillRect(from + column, middle - reach, 1, reach * 2);
          }
        }
        ctx.globalAlpha = 1;
        this.#hits.push({
          x: from,
          y: top,
          w: span,
          h: LANE_PX,
          key: lane.key,
          atMs: play.atMs,
        });
      }
      // The lane's name stays at the left edge of what is in view.
      ctx.font = `10px ${font}`;
      let name = lane.label;
      let w = ctx.measureText(name).width + 6;
      ctx.fillStyle = sunken;
      ctx.globalAlpha = 0.85;
      ctx.fillRect(left + 2, top + 3, w, 12);
      ctx.globalAlpha = 1;
      ctx.fillStyle = mine ? accent : ink;
      ctx.fillText(name, left + 5, top + 9);
    });

    let playhead = x(sceneContext.read('playheadMs'));
    ctx.fillStyle = accent;
    ctx.fillRect(Math.round(playhead), 0, 1.5, height);
  }

  /** While playing, the playhead stays in view. */
  #follow() {
    let box = this.ref.scroll;
    if (!sceneContext.read('playing') || this.#zoom === 1) return;
    let at = (sceneContext.read('playheadMs') / this.#durationMs) * box.clientWidth * this.#zoom;
    if (at < box.scrollLeft || at > box.scrollLeft + box.clientWidth) box.scrollLeft = at - box.clientWidth * 0.1;
  }

  /** @param {MouseEvent} event */
  #onPick(event) {
    let session = sceneEditor.active;
    if (!session) return;
    let box = this.ref.canvas.getBoundingClientRect();
    let px = event.clientX - box.left;
    let py = event.clientY - box.top;
    let atMs = Math.round((px / box.width) * this.#durationMs);
    let hit = this.#hits.findLast((item) => px >= item.x && px <= item.x + item.w && py >= item.y && py <= item.y + item.h);
    if (hit) {
      session.select(hit.key);
      session.seek(hit.atMs);
      return;
    }
    let lane = this.#lanes[Math.floor((py - RULER_PX - CUES_PX) / LANE_PX)];
    if (lane && py > RULER_PX + CUES_PX) session.select(lane.key);
    session.seek(Math.min(this.#durationMs, Math.max(0, atMs)));
  }

  renderCallback() {
    for (let key of ['shown', 'sounds', 'selected']) this.sub(`SCENE/${key}`, () => this.#build(), false);
    this.sub('SCENE/playheadMs', () => {
      this.#follow();
      this.#draw();
    }, false);
    this.ref.canvas.addEventListener('click', (event) => this.#onPick(event));
    this.ref.scroll.addEventListener('scroll', () => this.#draw());
    new ResizeObserver(() => this.#draw()).observe(this.ref.scroll);
    this.#build();
  }
}

RoblaSceneSoundLanes.template = html`
  <section ${{'@hidden': '!shown'}}>
    <header>
      <h3>${TEXT.title}</h3>
      <sn-button size="sm" ${{onclick: 'onZoomOut'}}>${TEXT.zoomOut}</sn-button>
      <sn-button size="sm" ${{onclick: 'onFit'}}>${TEXT.fit}</sn-button>
      <sn-button size="sm" ${{onclick: 'onZoomIn'}}>${TEXT.zoomIn}</sn-button>
    </header>
    <p>${TEXT.hint}</p>
    <div class="scroll" ref="scroll">
      <canvas ref="canvas" role="img" aria-label="${TEXT.picture}"></canvas>
    </div>
  </section>
`;

RoblaSceneSoundLanes.rootStyles = /* css */ `
  robla-scene-sound-lanes {
    display: block;

    & header {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: var(--sn-space-xs);

      & h3 {
        flex: 1 1 100%;
        margin: 0;
      }
    }

    & p {
      margin: var(--sn-space-xs) 0;
      color: var(--sn-sys-on-surface-faint);
    }

    & .scroll {
      overflow-x: auto;
      overflow-y: hidden;
    }

    & canvas {
      display: block;
      cursor: pointer;
    }
  }
`;

RoblaSceneSoundLanes.reg('robla-scene-sound-lanes');
