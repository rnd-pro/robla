// A living skeletal avatar on a canvas: rig + idle life + look-at + physics + lip movement from the speech clock,
// drawn with WebGL2. The returned object fits `createShowMdRuntime({ avatarAdapter })`. Node-safe at import.
import { createAvatarCoordinates } from './coordinates.js';
import { findBottomCuts } from './cut.js';
import { createGrooveDriver } from './groove.js';
import { createIdleDriver } from './idle.js';
import { gestureValues, resolveGestures, resolveMoods } from './moods.js';
import { limitInputs, LOOK_REACH, resolveMotion, STEERED } from './motion.js';
import { mouthFormForState, mouthOpenForClock, smileShare, speechHoldsSmile } from './mouth.js';
import { applyOverrides, avatarSha256 } from './overrides.js';
import { createPhysics } from './physics.js';
import { createAvatarRenderer } from './renderer.js';
import { createRig } from './rig.js';

/** Every parameter the avatar drives; a rig that does not declare one never shows that motion. */
export const AVATAR_INPUTS = Object.freeze(['breath', 'eyes.open', ...Object.keys(STEERED)]);

export { AVATAR_MOODS } from './moods.js';

/** Whether the speech clock is on a greeting word, within `holdMs` of its start. */
function greets(clock, greeting) {
  if (!clock?.playing || !clock.words) return false;
  return clock.words.some((word) => clock.positionMs >= word.startMs && clock.positionMs < word.startMs + greeting.holdMs
    && greeting.words.includes(String(word.text).toLowerCase().replace(/[^\p{L}]/gu, '')));
}

/**
 * The atlas image to load for a given size on screen: of the images the texture limit allows (`atlas` and its
 * `variants`), the least dense one that still has a texel for every device pixel, or the densest when none has or
 * the size is unknown. When even the smallest is over the limit, the smallest.
 *
 * @param {any} atlas the `atlas` entry of `avatar.json`
 * @param {{ pixelsPerUnit?: number, maxTextureSize?: number }} [target] device pixels per canvas unit, and the
 *   largest texture side
 * @returns {{ file: string, width: number, height: number, density?: number }}
 */
export function pickAtlas(atlas, { pixelsPerUnit, maxTextureSize = Infinity } = {}) {
  if (!atlas.variants?.length) return atlas;
  const images = [atlas, ...atlas.variants].sort((a, b) => a.density - b.density);
  const fitting = images.filter((image) => Math.max(image.width, image.height) <= maxTextureSize);
  if (!fitting.length) return images[0];
  return (pixelsPerUnit > 0 && fitting.find((image) => image.density >= pixelsPerUnit)) || fitting.at(-1);
}

/** The largest texture side WebGL2 takes here; unlimited where it cannot be asked. */
function textureLimit() {
  const gl = globalThis.document?.createElement('canvas').getContext('webgl2');
  if (!gl) return Infinity;
  const limit = gl.getParameter(gl.MAX_TEXTURE_SIZE);
  gl.getExtension('WEBGL_lose_context')?.loseContext();
  return limit;
}

/**
 * Loads `avatar.json` and its atlas image. An avatar with atlas `variants` loads the one `pickAtlas` chooses for the
 * size it will be drawn at; the choice is made once, here. The returned `avatar` keeps the full atlas size, which its
 * frames are measured in; `sha256` is the hash of the avatar.json bytes, which overrides are pinned to (null without
 * WebCrypto). An atlas on another origin needs CORS headers.
 *
 * @param {string} url of `avatar.json`
 * @param {{ pixelsPerUnit?: number | ((avatar: any) => number), maxTextureSize?: number }} [options]
 *   `pixelsPerUnit`: device pixels per canvas unit on screen, or a function of the parsed avatar that returns it
 *   (without it the densest atlas that fits is loaded); `maxTextureSize` defaults to the WebGL2 limit
 * @returns {Promise<{ avatar: any, atlas: HTMLImageElement, sha256: string | null }>}
 */
export async function loadAvatar(url, { pixelsPerUnit, maxTextureSize } = {}) {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`avatar ${url}: HTTP ${response.status}`);
  const bytes = await response.arrayBuffer();
  const avatar = JSON.parse(new TextDecoder().decode(bytes));
  const sha256 = await avatarSha256(bytes);
  const { file } = avatar.atlas.variants?.length
    ? pickAtlas(avatar.atlas, {
      pixelsPerUnit: typeof pixelsPerUnit === 'function' ? pixelsPerUnit(avatar) : pixelsPerUnit,
      maxTextureSize: maxTextureSize ?? textureLimit(),
    })
    : avatar.atlas;
  const atlas = new Image();
  atlas.crossOrigin = 'anonymous';
  atlas.src = new URL(file, response.url).href;
  await atlas.decode();
  return { avatar, atlas, sha256 };
}

/**
 * Reads the alpha of an atlas image through a 2D canvas (see cut.js); null where it cannot be read: without a canvas,
 * or for an image from another origin without CORS.
 *
 * @param {TexImageSource} atlas
 * @returns {import('./cut.js').AlphaReader}
 */
export function atlasAlpha(atlas) {
  let canvas = globalThis.OffscreenCanvas ? new globalThis.OffscreenCanvas(1, 1) : globalThis.document?.createElement('canvas');
  let context = canvas?.getContext('2d', { willReadFrequently: true });
  if (!context) return () => null;
  return (x, y, width, height) => {
    canvas.width = width;
    canvas.height = height;
    try {
      context.drawImage(atlas, x, y, width, height, 0, 0, width, height);
      return {
        data: context.getImageData(0, 0, width, height).data,
        stride: 4,
      };
    } catch {
      return null;
    }
  };
}

const prefersReducedMotion = () => Boolean(globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches);

/** With reduced motion a raised hand still waves, at this share of the greeting's wave. */
const REDUCED_WAVE = 0.35;

/**
 * The avatar drives `breath`, `eyes.open`, `mouth.open`, the head and gaze parameters (`head.yaw`, `head.pitch`,
 * `head.roll`, `body.yaw`, `gaze.x`, `gaze.y`), the face of its state (`eyes.smile`, `brows.y`, `brows.angle`,
 * `mouth.form`; see `setState`), its hands (`arm.l.wave`, `arm.r.wave`), the arm of a spoken greeting (`arm.r`) and the outputs of its physics, when the rig declares them. The head
 * and eyes follow `lookAt` smoothly and drift a little at rest. Given a music clock, it dances in its own `groove` on
 * top of all that. With reduced motion it does not breathe, blink (unless `blinkWhenStill`), drift, dance or simulate
 * physics, and a raised hand waves smaller; the mouth still follows speech and the head still follows `lookAt`. The frame loop runs only while the canvas is on screen; a
 * parameter override redraws at once even while paused. Moods, the greeting and the speech beat come from the
 * avatar's own `moods` and `gestures` over the engine defaults; `playGesture` plays one of its own gestures and `wave`
 * the greeting without speech. `applyOverrides`
 * tunes physics, parallax, effects, moods and motion live (see overrides.js); it needs `sha256`, the hash of the
 * avatar.json. The avatar's `motion` (see motion.js) sets how fast it steers each input and how far the engine may turn
 * its head and body; a mood's `speakingSmile` lets speech and smile take turns (see mouth.js).
 * `toClient`, `eyes` and `aimAt` give its coordinates in the viewport through the renderer's own placement (see
 * placeAvatar), so they follow the view, the element's size and a partial-body figure lowered onto the bottom edge.
 *
 * @param {{
 *   canvas?: HTMLCanvasElement,
 *   gl?: WebGL2RenderingContext,
 *   avatar: any,
 *   atlas: TexImageSource,
 *   reducedMotion?: boolean,
 *   blinkWhenStill?: boolean,
 *   random?: () => number,
 *   view?: { x: number, y: number, width: number, height: number },
 *   sha256?: string | null,
 *   mask?: () => { texture: WebGLTexture, framebuffer: WebGLFramebuffer },
 *   target?: () => WebGLFramebuffer | null,
 * }} options `view` is the region of the avatar shown, in its canvas units (default: its whole canvas); see
 *   createAvatarRenderer. `setView` shows another region later, for a page that lays the avatar out anew. `gl` hosts
 *   the avatar in a context shared with a scene (see createAvatarRenderer): it then runs no frame loop and no observers
 *   of its own, and its host calls `drawFrame(timeMs)` at the avatar's place in the scene's draw order and
 *   `setBufferSize(width, height)` with the size of its drawing buffer; a change shows at the host's next frame.
 *   `mask` is the host's mask buffer for clip layers (see createAvatarRenderer), shared by the avatars it hosts, and
 *   `target` the framebuffer the host has it drawn into. `blinkWhenStill` keeps the blinks with reduced motion.
 */
export function createSkeletalAvatar({ canvas: own, gl, avatar, atlas, view, sha256 = null, reducedMotion = prefersReducedMotion(), blinkWhenStill = false, random, mask, target }) {
  const hosted = Boolean(gl);
  const canvas = own ?? /** @type {HTMLCanvasElement} */ (gl.canvas);
  // Overrides keep the topology, so the renderer keeps its buffers; the rig, physics and moods are rebuilt.
  let rig = createRig(avatar);
  const image = /** @type {any} */ (atlas);
  const cuts = findBottomCuts(avatar, {
    width: image.naturalWidth || image.width,
    height: image.naturalHeight || image.height,
  }, atlasAlpha(atlas));
  const renderer = createAvatarRenderer({ canvas, gl, rig, size: avatar.canvas, atlas, view, cuts, mask, target });
  const coordinates = createAvatarCoordinates({ canvas, avatar, rig, renderer });
  const idle = createIdleDriver({ random });
  let physics = createPhysics(avatar);
  let moods = resolveMoods(avatar);
  let gestures = resolveGestures(avatar);
  let motion = resolveMotion(avatar);
  const groove = createGrooveDriver(avatar.groove);
  const declared = new Set(rig.parameters.map((p) => p.id));
  const overrides = {};
  const held = { has: (id) => Object.hasOwn(overrides, id) };
  const steered = Object.fromEntries(Object.keys(STEERED).filter((id) => declared.has(id)).map((id) => [id, 0]));
  let look = null;
  let eyes = null;
  let speechClock = null;
  let musicClock = null;
  let state = 'idle';
  let values = {};
  let frame = 0;
  let last = null;
  let visible = true;
  let disposed = false;
  let region = view;
  let hidden = new Set();
  /** The custom gesture in progress: its name and start time (set on its first frame). */
  let performing = null;
  /** The greeting wave asked for with `wave`: its start time (set on its first frame), or null. */
  let waving = null;
  /** When speech last held the mood's smile back (see speechHoldsSmile), or null. */
  let smileHeldAt = null;

  /** Whether the greeting hand is up: on a spoken greeting word, or while a wave asked for lasts. */
  const raisedAt = (clock, timeMs) => {
    if (waving) {
      waving.startMs ??= timeMs;
      if (timeMs - waving.startMs >= gestures.greeting.holdMs) waving = null;
    }
    return Boolean(waving) || greets(clock, gestures.greeting);
  };

  const arm = (mood, clock, timeMs) => {
    const raised = raisedAt(clock, timeMs);
    const beat = (periodMs, phase) => (clock?.playing && !reducedMotion ? gestures.speechBeat * Math.sin(timeMs / periodMs + phase) : 0);
    const [left, right] = mood.arms;
    return {
      'arm.r': raised ? 1 : 0,
      'arm.l.wave': left + beat(430, 0),
      // A raised hand keeps waving on the wrist.
      'arm.r.wave': right + (raised ? Math.sin(timeMs / 320) * gestures.greeting.wave * (reducedMotion ? REDUCED_WAVE : 1) : beat(510, 1.7)),
    };
  };

  const targets = (drift, clock, timeMs) => {
    const [x, y] = look ?? [0, 0];
    const [gazeX, gazeY] = eyes ?? [x, y];
    const mood = moods[state] ?? moods.idle;
    // Speech and smile take turns: while a phrase plays the mood keeps only its `speakingSmile` share of the smile.
    const share = smileShare(mood, smileHeldAt === null ? Infinity : timeMs - smileHeldAt);
    return {
      'head.yaw': LOOK_REACH['head.yaw'] * x + drift.yaw,
      'head.pitch': -LOOK_REACH['head.pitch'] * y + drift.pitch,
      'head.roll': -LOOK_REACH['head.roll'] * x + drift.roll + mood.roll,
      'body.yaw': LOOK_REACH['body.yaw'] * x + 0.5 * drift.yaw,
      'gaze.x': gazeX,
      'gaze.y': gazeY,
      'eyes.smile': mood['eyes.smile'] * share,
      'brows.y': mood['brows.y'],
      'brows.angle': mood['brows.angle'],
      // While it speaks, the vowels shape the mouth (wide for i/e, round for o/u) in every state; otherwise the state does.
      'mouth.open': clock?.playing ? mouthOpenForClock(clock) : 0,
      'mouth.form': clock?.playing ? mouthFormForState(state, clock, mood.lean > 0 ? mood.lean * share : mood.lean) : mood['mouth.form'],
      ...arm(mood, clock, timeMs),
    };
  };

  const render = (timeMs) => {
    const dt = last === null ? 0 : Math.min(100, timeMs - last);
    last = timeMs;
    const life = idle.at(timeMs);
    const next = reducedMotion ? (blinkWhenStill ? { 'eyes.open': life['eyes.open'] } : {}) : { breath: life.breath, 'eyes.open': life['eyes.open'] };
    const clock = speechClock?.();
    if (speechHoldsSmile(clock)) smileHeldAt = timeMs;
    const goal = limitInputs(targets(reducedMotion ? { yaw: 0, pitch: 0, roll: 0 } : life.drift, clock, timeMs), motion.limits);
    for (const id of Object.keys(steered)) {
      const k = dt > 0 ? 1 - Math.exp(-dt / 1000 / motion.steering[id]) : 1;
      steered[id] += (goal[id] - steered[id]) * k;
      next[id] = steered[id];
    }
    if (musicClock && !reducedMotion) {
      // Added after the easing, which would carry a landing past its beat.
      const raised = Boolean(waving) || greets(clock, gestures.greeting);
      for (const [id, offset] of Object.entries(groove.at(musicClock(), { singing: Boolean(clock?.playing), dtMs: dt }))) {
        if (id in next && !(raised && id === 'arm.r.wave')) next[id] += offset;
      }
    }
    const gesture = performing && gestures.custom[performing.name];
    if (gesture) {
      performing.startMs ??= timeMs;
      const elapsed = timeMs - performing.startMs;
      Object.assign(next, limitInputs(gestureValues(gesture, elapsed), motion.limits));
      if (elapsed >= gesture.durationMs) performing = null;
    } else {
      performing = null;
    }
    values = Object.assign(next, overrides);
    if (!reducedMotion) physics.step(values, dt, held);
    // Reduced motion holds effect time still too, so a steam plume shows as a still wisp.
    const outputs = rig.evaluate(values);
    const drawn = hidden.size ? outputs.map((out) => (hidden.has(out.id) ? { ...out, opacity: 0 } : out)) : outputs;
    renderer.draw(drawn, reducedMotion ? 0 : timeMs * 0.001);
  };
  const loop = (timeMs) => {
    frame = 0;
    if (disposed || !visible) return;
    render(timeMs);
    frame = globalThis.requestAnimationFrame(loop);
  };
  const start = () => {
    if (!hosted && !frame && !disposed && visible) frame = globalThis.requestAnimationFrame(loop);
  };
  /** Shows a change at once while no frame loop runs. */
  const redraw = () => {
    if (!hosted && !frame && !disposed) render(globalThis.performance?.now() ?? 0);
  };
  const stop = () => {
    if (frame) globalThis.cancelAnimationFrame(frame);
    frame = 0;
    last = null;
  };

  // Size: the drawing buffer follows the displayed size times the device pixel ratio.
  const sizeTo = () => {
    const dpr = globalThis.devicePixelRatio || 1;
    const shown = region ?? avatar.canvas;
    const width = Math.max(1, Math.round((canvas.clientWidth || shown.width) * dpr));
    const height = Math.max(1, Math.round((canvas.clientHeight || shown.height) * dpr));
    renderer.resize(width, height);
  };
  if (!hosted) sizeTo();
  const resizeObserver = !hosted && globalThis.ResizeObserver ? new globalThis.ResizeObserver(sizeTo) : null;
  resizeObserver?.observe(canvas);
  // One callback may hold several changes of the canvas, oldest first (hidden at creation, then shown): the last counts.
  const visibility = !hosted && globalThis.IntersectionObserver ? new globalThis.IntersectionObserver((entries) => {
    visible = entries[entries.length - 1].isIntersecting;
    if (visible) start();
    else stop();
  }) : null;
  visibility?.observe(canvas);
  start();

  const within = (value) => Math.max(-1, Math.min(1, value));

  return {
    /** Shows another region of the avatar (`view`, in its canvas units). */
    setView(next) {
      region = next;
      renderer.setView(next);
      redraw();
    },
    /** Hides layers by id, for a person looking through the rig; an empty list shows them all again. */
    setHiddenLayers(ids) {
      hidden = new Set(ids);
      redraw();
    },
    /**
     * Holds the avatar at rest (as with reduced motion: no breath, blinks, drift, dance or physics) or lets it live;
     * `null` follows the reader's reduced-motion preference again.
     */
    setReducedMotion(value) {
      reducedMotion = value ?? prefersReducedMotion();
    },
    /** Holds a parameter at a value; `null` gives it back to the avatar's own life. */
    setParameter(id, value) {
      if (value == null) delete overrides[id];
      else overrides[id] = value;
      redraw();
    },
    /**
     * Turns the head and eyes towards a point: `x` and `y` in -1..1 from its eyes (y down), in `GAZE_REACH` units
     * (`aimAt` gives them for a point of the viewport); `null` returns to looking ahead. `gaze` gives the eyes their
     * own point `[x, y]`, for a caller that moves the head slowly while the eyes go straight to what they watch.
     */
    lookAt(x, y, gaze) {
      look = x == null ? null : [within(x), within(y ?? 0)];
      eyes = look && gaze ? [within(gaze[0]), within(gaze[1])] : null;
    },
    /**
     * `idle`, `listening`, `speaking`, `happy`, `hint`, `wrong` or a state of the avatar's own `moods`: the face
     * eases into the state's expression. An unknown state is idle.
     */
    setState(next) {
      state = Object.hasOwn(moods, next) ? next : 'idle';
    },
    /**
     * Tunes the avatar live with overrides pinned to its avatar.json (`robla-avatar-overrides` v1); `null` returns
     * to the packed avatar. Refused overrides (wrong hash, out of bounds) change nothing.
     *
     * @param {import('./overrides.js').AvatarOverrides | null} overrides
     * @returns {{ valid: boolean, errors: string[] }}
     */
    applyOverrides(overrides) {
      const result = applyOverrides(avatar, overrides, { sha256 });
      if (!result.valid) return { valid: false, errors: result.errors };
      rig = createRig(result.avatar);
      physics = createPhysics(result.avatar);
      moods = resolveMoods(result.avatar);
      gestures = resolveGestures(result.avatar);
      motion = resolveMotion(result.avatar);
      if (!Object.hasOwn(moods, state)) state = 'idle';
      redraw();
      return { valid: true, errors: [] };
    },
    /** The states the avatar can show: the engine's and its own. */
    states: () => Object.keys(moods),
    /** The avatar's own gestures (`gestures.custom`), by name. */
    gestures: () => Object.keys(gestures.custom),
    /**
     * Plays one of the avatar's own gestures from its start, in place of one in progress; an unknown name plays nothing.
     * Returns its length in ms, or 0. It moves the avatar even with reduced motion, since it is asked for.
     *
     * @param {string} name
     */
    playGesture(name) {
      const gesture = Object.hasOwn(gestures.custom, name) ? gestures.custom[name] : null;
      performing = gesture ? { name, startMs: null } : null;
      return gesture ? gesture.durationMs : 0;
    },
    /** Whether it can wave: its rig raises the hand of the spoken greeting (`arm.r`). */
    canWave: () => declared.has('arm.r'),
    /**
     * Raises and waves the hand of the spoken greeting for its `holdMs`, as a greeting word does, without speech; from
     * the start again when it already waves. Returns its length in ms, or 0 for a rig without `arm.r`. Like a gesture
     * asked for, it waves even with reduced motion, smaller.
     */
    wave() {
      if (!declared.has('arm.r')) return 0;
      waving = { startMs: null };
      return gestures.greeting.holdMs;
    },
    setSpeechClock(clockFn) {
      speechClock = clockFn;
    },
    /**
     * The music the avatar moves to: `() => ({ playing, positionMs, beats })` with the `beats` of `robla/music`, or
     * `null` for none. How it moves is its own `groove`; it sings while its speech clock plays and listens otherwise.
     */
    setMusicClock(clockFn) {
      musicClock = clockFn;
    },
    toClient: coordinates.toClient,
    eyes: coordinates.eyes,
    aimAt: coordinates.aimAt,
    /** The rest height of its lowest bottom cut (see cut.js), in canvas units: null for a figure without one. */
    bottomCut: () => (cuts.size ? Math.max(...[...cuts.values()].map((cut) => cut.bottom)) : null),
    /** A cue points at a control: the avatar looks at the control's centre. */
    onCue(cue) {
      const rect = cue?.rect;
      const aim = rect && coordinates.aimAt({
        x: rect.left + rect.width / 2,
        y: rect.top + rect.height / 2,
      });
      if (!aim) return;
      look = [aim.x, aim.y];
      eyes = null;
    },
    onCueEnd() {
      look = null;
      eyes = null;
    },
    getRendererInfo: () => ({ renderer: 'webgl2', state, values: { ...values } }),
    /**
     * A hosted avatar (see `gl`): steps its life to `timeMs` and draws it into the shared context now.
     *
     * @param {number} timeMs
     */
    drawFrame(timeMs) {
      if (hosted && !disposed) render(timeMs);
    },
    /**
     * A hosted avatar: the size of its host's drawing buffer, in pixels.
     *
     * @param {number} width
     * @param {number} height
     */
    setBufferSize(width, height) {
      if (hosted) renderer.resize(width, height);
    },
    dispose() {
      disposed = true;
      stop();
      resizeObserver?.disconnect();
      visibility?.disconnect();
      renderer.dispose();
    },
  };
}
