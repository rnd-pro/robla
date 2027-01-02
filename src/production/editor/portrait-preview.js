import Symbiote, { html } from '@symbiotejs/symbiote';
import { samplePortraitTakes } from './portrait-takes.js';
import { loadPortraitRig } from '../../avatar/portrait/performance.js';
import { EXPRESSIONS, EXPRESSION_LEVELS } from '../portrait-rehearsal.js';

const poses = {
  Rest: {},
  Left: {
    yaw: -.24,
  },
  Right: {
    yaw: .24,
  },
  Speaking: {
    open: .72,
  },
  Blink: {
    blink: 1,
  },
  'Left + speech': {
    yaw: -.24,
    pitch: -.14,
    open: .84,
    form: -.7,
  },
  'Right + blink': {
    yaw: .24,
    pitch: .14,
    blink: 1,
    open: .6,
  },
};

let fill = (field, items) => {
  for (let label of items) field.add(new Option(label, label));
};

/** The same pose clock and GPU renderer that draw the guide in a tour. */
/** Interactive review of an assembled portrait in the editor viewport. */
export class RoblaPortraitPreview extends Symbiote {
  #take;
  #loading;
  #key;
  #request;
  #controller;
  #rig;
  #start;
  #running = false;

  renderCallback() {
    let {
      expression,
      level,
      pose,
      view,
    } = this.ref;
    fill(expression, [
      'Neutral',
      ...EXPRESSIONS,
    ]);
    fill(level, EXPRESSION_LEVELS.map(weight => Math.round(weight * 100) + '%'));
    level.selectedIndex = 2;
    fill(pose, [
      'Live',
      ...Object.keys(poses),
    ]);
    fill(view, [
      'Portrait',
      'Mobility',
      'Muscles',
      'Normals',
      'Strain',
    ]);
    this.ref.controls.onchange = () => this.#draw(performance.now());
  }

  #draw = now => {
    cancelAnimationFrame(this.#request);
    if (!this.#running || !this.#rig || this.#take) return;
    let {
      pose,
      level,
      expression,
      view,
      help,
    } = this.ref;
    let {
      lines,
    } = this.#rig;
    let turnId = Object.keys(lines)[0];
    let line = lines[turnId];
    let elapsed = (now - this.#start) % (line.samples.length * 10);
    let manual = poses[pose.value];
    let index = expression.selectedIndex - 1;
    level.disabled = index < 0;
    let weight = index < 0 ? 0 : EXPRESSION_LEVELS[level.selectedIndex];
    let clock = manual ? null : {
      playing: true,
      words: line.words,
      turnId,
      positionMs: elapsed,
      origin: line.first,
    };
    help.hidden = view.selectedIndex !== 4;
    // A still must not inherit the previous take's jaw or hair velocity.
    if (manual) this.#rig.reset();
    this.#rig.draw(now, {
      clock,
      reduced: Boolean(manual),
      expressions: [
        Math.max(index, 0),
        weight,
        0,
        0,
      ],
    }, manual ? {
      yaw: 0,
      pitch: 0,
      roll: 0,
      blink: 0,
      open: 0,
      form: 0,
      x: 0,
      y: 0,
      brow: 0,
      smile: 0,
      ...manual,
    } : null, view.selectedIndex);
    if (!manual) this.#request = requestAnimationFrame(this.#draw);
  };

  /**
   * @param {string} directory
   * @param {string} revision
   * @param {boolean} active
   */
  async show(directory, revision, active) {
    this.#running = active;
    this.hidden = !active;
    cancelAnimationFrame(this.#request);
    let key = directory + revision;
    if (key !== this.#key) this.#clear();
    if (!active) {
      this.#take?.abort();
      return;
    }
    if (this.#key === key) {
      this.#draw(performance.now());
      return;
    }
    this.#key = key;
    this.#controller = new AbortController();
    let {
      signal,
    } = this.#controller;
    let {
      canvas,
      message,
    } = this.ref;
    message.textContent = 'Loading portrait…';
    canvas.hidden = true;
    try {
      this.#loading = loadPortraitRig(canvas, directory, signal);
      let rig = await this.#loading;
      if (signal.aborted) return rig.dispose();
      this.#rig = rig;
      this.ref.fit.textContent = 'Neck overlap ' + rig.joint.overlap + ' px · fit +' + rig.joint.lift + ' px';
      canvas.hidden = false;
      message.textContent = '';
      this.#start = performance.now();
      this.#draw(this.#start);
    } catch (error) {
      if (signal.aborted) return;
      this.#clear();
      message.textContent = error.message;
    }
  }

  /** Return only the currently displayed portrait after texture upload. */
  async readyCanvas() {
    await this.#loading;
    return this.#running && this.#rig ? this.ref.canvas : null;
  }

  /** Rehearse without recording a judgement or overwriting a trace. */
  async rehearse() {
    if (!this.#running || !this.#rig || this.#take) throw new Error('Portrait unavailable or busy');
    let controller = new AbortController();
    this.#take = controller;
    let rig = this.#rig;
    let tick = () => new Promise(resolve => requestAnimationFrame(resolve));
    try {
      let report = await samplePortraitTakes(rig, tick, controller.signal);
      controller.signal.throwIfAborted();
      return {
        ...report,
        joint: rig.joint,
      };
    } finally {
      if (controller === this.#take) {
        this.#take = null;
        rig.reset();
        this.#start = performance.now();
        this.#draw(this.#start);
      }
    }
  }

  #clear() {
    this.#take?.abort();
    this.#take = null;
    this.#loading = null;
    this.#controller?.abort();
    cancelAnimationFrame(this.#request);
    this.#rig?.dispose();
    this.#rig = null;
    this.#key = null;
  }

  destroyCallback() {
    this.#clear();
  }
}

RoblaPortraitPreview.template = html`
  <div ref="controls" class="pose-picker">
    <select aria-label="Pose" ref="pose"></select>
    <select aria-label="Emotion" ref="expression"></select>
    <select aria-label="Intensity" ref="level"></select>
    <select aria-label="Surface view" ref="view"></select>
  </div>
  <small hidden ref="help">Red · fold · Amber · area outside 50–200%<br><span ref="fit"></span></small>
  <span ref="message" role="status"></span>
  <div class="portrait-frame">
    <canvas width="768" height="768" ref="canvas" aria-label="Live portrait"></canvas>
  </div>
`;

RoblaPortraitPreview.reg('robla-portrait-preview');
