// A fixed performance of the presenter rig, played on a frame clock the caller owns, so that two runs (two versions of
// the rig, or one character against another) can be compared frame by frame. The script drives the rig's own surface
// (present, setTarget, move, grip, click, speech, faces, pause, waiting dial, drag, away, hide) the way the cursor and
// the hosts do; it needs nothing from the page but the hooks in `env`. Every character plays the same script: the faces
// it is given are its own second and third face plates.
import { DEFAULT_PRESENTER_CHARACTER, PRESENTER_CHARACTERS } from '../../src/player/visual/rig-character.js';

export const RIG_FRAME_MS = 16;

const WORDS = [
  ['Привет,', 0, 420],
  ['я', 470, 560],
  ['робот', 600, 1010],
  ['Robla.', 1050, 1530],
  ['Watch', 1900, 2210],
  ['the', 2240, 2330],
  ['claw', 2360, 2700],
  ['grip', 2740, 3020],
  ['this', 3060, 3260],
  ['frame,', 3290, 3700],
  ['then', 3760, 3960],
  ['wave!', 4000, 4500],
].map(([text, startMs, endMs]) => ({
  text,
  startMs,
  endMs,
}));

const PLAYER = {
  left: 1040,
  top: 720,
  width: 200,
  height: 48,
};

/**
 * A small deterministic random source, so the blink schedule is the same in every run.
 *
 * @param {number} seed
 */
function seededRandom(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * @typedef {object} RigScriptEnv
 * @property {Window} win
 * @property {HTMLElement} overlay the layer the rig draws in
 * @property {(options: object) => any} createRig `createPresenterRig(overlay, resolvePlayer, options)` of the version
 *   under test; the script supplies `resolvePlayer` through the options' `player` element
 * @property {(ms: number) => void} advance runs the frame callbacks due after `ms`
 * @property {() => number} now
 * @property {(element: Element, rect: { left: number, top: number, width: number, height: number }) => void} place
 *   puts a script-owned element on the page at `rect` (layout in a browser, a stubbed box elsewhere)
 * @property {string} [character] the id of the character that plays; the default character when absent
 */

/**
 * Plays every scenario and yields after each frame. A yielded `mark` names a frame worth a screenshot.
 *
 * @param {RigScriptEnv} env
 * @returns {Generator<{ scenario: string, frame: number, time: number, mark: string, traces: object[] }>}
 */
export function* playPresenterRigScript(env) {
  yield* scenario(env, 'tour', tourScenario);
  yield* scenario(env, 'card', cardScenario);
  yield* scenario(env, 'reduced-motion', reducedScenario);
}

function* scenario(env, name, body) {
  let { win, overlay } = env;
  let doc = win.document;
  let random = Math.random;
  let matchMedia = win.matchMedia;
  Math.random = seededRandom(0x5eed);
  let player = doc.createElement('div');
  player.className = 'rig-script-player';
  doc.body.appendChild(player);
  env.place(player, PLAYER);
  let traces = [];
  let frame = 0;
  let state = {
    paused: false,
    waiting: false,
    played: 0,
    speech: null,
  };
  let speechClock = () => {
    if (!state.speech) return null;
    let { from, at, playing } = state.speech;
    return {
      turnId: name,
      words: WORDS,
      positionMs: playing ? env.now() - from : at,
      playing,
    };
  };
  let options = {
    isPaused: () => state.paused,
    isWaiting: () => state.waiting,
    onPlay: () => { state.played += 1; },
    onMaskChange: (mask) => traces.push({
      type: 'mask-change',
      mask,
    }),
    onTrace: (type, data) => {
      // The call chain of a trace names the rig's own functions, which a refactor may rename; it is not drawn.
      let { via, ...rest } = data ?? {};
      traces.push({
        type,
        ...rest,
      });
    },
    speechClock,
  };
  let rig = null;
  let character = env.character ?? DEFAULT_PRESENTER_CHARACTER;
  let ctx = {
    env,
    doc,
    state,
    options,
    player,
    character,
    faces: PRESENTER_CHARACTERS[character].faces.order,
    create(extra = {}) {
      rig = env.createRig({
        ...options,
        character,
        ...extra,
        resolvePlayer: () => player,
      });
      return rig;
    },
    get rig() { return rig; },
    body: () => overlay.querySelector('.pc-rig-body'),
    speak(on) {
      if (on) {
        state.speech = {
          from: env.now(),
          at: 0,
          playing: true,
        };
      } else if (state.speech) {
        state.speech = {
          ...state.speech,
          at: env.now() - state.speech.from,
          playing: false,
        };
      }
    },
    pointer(type, x, y) {
      let event = new win.Event(type, {
        bubbles: true,
        cancelable: true,
      });
      Object.defineProperties(event, {
        clientX: { value: x },
        clientY: { value: y },
        pointerId: { value: 7 },
        button: { value: 0 },
      });
      ctx.body().dispatchEvent(event);
    },
  };
  /** Runs frames for `ms`; `each(time)` acts before every frame. */
  ctx.run = function* run(ms, each = null, mark = '') {
    let frames = Math.round(ms / RIG_FRAME_MS);
    for (let index = 0; index < frames; index += 1) {
      each?.(env.now());
      env.advance(RIG_FRAME_MS);
      frame += 1;
      yield {
        scenario: name,
        frame,
        time: env.now(),
        mark: index === frames - 1 ? mark : '',
        traces: traces.splice(0),
      };
    }
  };
  try {
    yield* body(ctx);
  } finally {
    rig?.dispose();
    player.remove();
    Math.random = random;
    win.matchMedia = matchMedia;
  }
}

/** A straight cursor path from `from` to `to` over `ms`, sampled every frame. */
function path(ctx, from, to, ms) {
  let start = null;
  return (time) => {
    start ??= time;
    let t = Math.min(1, (time - start) / ms);
    ctx.rig.move(from.x + (to.x - from.x) * t, from.y + (to.y - from.y) * t);
  };
}

function marquee(ctx, rect) {
  let frame = ctx.doc.createElement('div');
  frame.className = 'pc-marquee';
  ctx.env.overlay.appendChild(frame);
  ctx.env.place(frame, rect);
  return frame;
}

function inkStroke(ctx, d, rect) {
  let svg = ctx.doc.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('class', 'pc-ink');
  svg.setAttribute('style', 'position:absolute;inset:0;width:100%;height:100%;overflow:visible;pointer-events:none');
  let stroke = ctx.doc.createElementNS('http://www.w3.org/2000/svg', 'path');
  stroke.setAttribute('d', d);
  stroke.setAttribute('fill', 'none');
  stroke.setAttribute('stroke', 'var(--robla-marker, #e5484d)');
  stroke.setAttribute('stroke-width', '4');
  svg.appendChild(stroke);
  ctx.env.overlay.appendChild(svg);
  ctx.env.place(stroke, rect);
  return svg;
}

// A narrated tour at body scale 1: entrance, a framed target with a grip and a click, speech with the visor down, a
// selection frame and ink the body and cloud keep clear of, a far target for the other arm, retract, pause and the play
// face, a face change by double click, the waiting dial, subtitles off, a drag with a flick, away and back, hide.
function* tourScenario(ctx) {
  let rig = ctx.create({ captionsFromClock: true });
  rig.present();
  yield* ctx.run(640, null, 'entrance');
  rig.setTarget({
    x: 820,
    y: 300,
  }, {
    left: 780,
    top: 270,
    right: 860,
    bottom: 330,
    width: 80,
    height: 60,
  });
  yield* ctx.run(480, path(ctx, {
    x: 980,
    y: 640,
  }, {
    x: 820,
    y: 300,
  }, 420), 'reach');
  rig.setGrip(true);
  yield* ctx.run(320, null, 'grip');
  rig.setGrip(false);
  rig.presentClick(820, 300, 0);
  rig.click(820, 300);
  yield* ctx.run(240, null, 'click');
  rig.endClick();
  ctx.speak(true);
  yield* ctx.run(1600, path(ctx, {
    x: 820,
    y: 300,
  }, {
    x: 700,
    y: 360,
  }, 1200), 'speech');
  let frame = marquee(ctx, {
    left: 520,
    top: 330,
    width: 260,
    height: 90,
  });
  let ink = inkStroke(ctx, 'M530 430 C600 450 690 450 770 428', {
    left: 530,
    top: 424,
    width: 240,
    height: 22,
  });
  yield* ctx.run(1400, path(ctx, {
    x: 700,
    y: 360,
  }, {
    x: 640,
    y: 380,
  }, 1000), 'selection');
  rig.setTarget({
    x: 240,
    y: 560,
  }, null);
  yield* ctx.run(1400, path(ctx, {
    x: 640,
    y: 380,
  }, {
    x: 240,
    y: 560,
  }, 600), 'far-target');
  frame.remove();
  ink.remove();
  rig.returnHome();
  yield* ctx.run(1500, null, 'retracted');
  ctx.speak(false);
  ctx.state.paused = true;
  yield* ctx.run(700, null, 'paused');
  ctx.body().dispatchEvent(new ctx.env.win.Event('click', { bubbles: true }));
  ctx.body().dispatchEvent(new ctx.env.win.Event('dblclick', { bubbles: true }));
  yield* ctx.run(500, null, 'face-change');
  ctx.state.paused = false;
  yield* ctx.run(700);
  ctx.state.waiting = true;
  yield* ctx.run(2300, null, 'waiting-dial');
  ctx.state.waiting = false;
  rig.setSubtitles(false);
  ctx.speak(true);
  yield* ctx.run(600, null, 'subtitles-off');
  rig.setSubtitles(true);
  rig.setMask(ctx.faces[2]);
  yield* ctx.run(500, null, 'mask-set');
  ctx.speak(false);
  ctx.pointer('pointerdown', 600, 400);
  yield* ctx.run(80);
  let step = 0;
  yield* ctx.run(320, () => {
    step += 1;
    ctx.pointer('pointermove', 600 + step * 14, 400 - step * 6);
  });
  ctx.pointer('pointerup', 600 + step * 14, 400 - step * 6);
  yield* ctx.run(900, null, 'flick');
  rig.setAway(true);
  yield* ctx.run(1200, null, 'away');
  rig.setAway(false);
  yield* ctx.run(600, path(ctx, {
    x: 900,
    y: 200,
  }, {
    x: 960,
    y: 240,
  }, 600), 'back');
  rig.returnHome();
  yield* ctx.run(1200);
  rig.hide();
  yield* ctx.run(160, null, 'hidden');
}

// The card: a larger body (1.5), coordinates local to the layer, another face, a photo face, and speech read from the
// caption highlight instead of a clock.
function* cardScenario(ctx) {
  let photo = 'data:image/svg+xml,%3Csvg xmlns=%22http://www.w3.org/2000/svg%22 viewBox=%220 0 4 4%22%3E%3Crect width=%224%22 height=%224%22 fill=%22%23c96%22/%3E%3C/svg%3E';
  let rig = ctx.create({
    resolveBodyScale: () => 1.5,
    localCoordinates: true,
    mask: ctx.faces[1],
    avatarSrc: photo,
    speechClock: null,
  });
  rig.present();
  yield* ctx.run(560, null, 'entrance');
  let words = WORDS.slice(4).map((word) => {
    let node = ctx.doc.createElement('span');
    node.className = 'chat-show-caption-word';
    node.textContent = word.text;
    ctx.doc.body.appendChild(node);
    return node;
  });
  let spoken = 0;
  let highlight = (time) => {
    let index = Math.min(words.length - 1, Math.floor((time - started) / 260));
    if (index === spoken) return;
    words[spoken]?.removeAttribute('active');
    spoken = index;
    words[spoken].setAttribute('active', '');
  };
  let started = ctx.env.now();
  words[0].setAttribute('active', '');
  yield* ctx.run(1300, (time) => {
    highlight(time);
    rig.move(300, 260);
  }, 'caption-speech');
  rig.setGrip(true);
  yield* ctx.run(600, highlight, 'hold');
  rig.setGrip(false);
  words.forEach((node) => node.remove());
  rig.returnHome();
  yield* ctx.run(1600, null, 'quiet');
}

// Reduced motion: springs settle at once and hover, roll, mouth and beads stand still.
function* reducedScenario(ctx) {
  ctx.env.win.matchMedia = () => ({ matches: true });
  let rig = ctx.create({ captionsFromClock: true });
  rig.present();
  yield* ctx.run(320, null, 'entrance');
  ctx.speak(true);
  rig.setTarget({
    x: 500,
    y: 220,
  }, null);
  yield* ctx.run(900, path(ctx, {
    x: 900,
    y: 600,
  }, {
    x: 500,
    y: 220,
  }, 300), 'speech');
  rig.returnHome();
  ctx.speak(false);
  yield* ctx.run(1300, null, 'rest');
}
