// Playback of a scene without any authoring code: loads a `robla-scene-v1` document and its files, hosts its actors in
// the compositor's one WebGL2 context and runs one frame loop. Play, pause and seek move the scene clock; seeking is
// pure state at that time (camera, layers, moods, looks), with no gesture replayed and no line spoken. Its sound, when
// asked for, follows the same clock. An editor shows each change of the document at once with setScene.
import { createActorHost } from './actor-host.js';
import { createAmbientClock } from './ambient.js';
import { createSceneCompositor } from './compositor.js';
import { createFocusEase } from './focus.js';
import { createSceneRuntime } from './scene-runtime.js';
import { stageFit } from './geometry.js';
import { compositionFor, validateScene } from './format.js';
import { createPlateCache } from './plates.js';
import { createPointerSteer } from './pointer-steer.js';
import { createSceneSound } from './sound.js';
import { actorStatesAt, cuesBetween, sceneTime, stateAt } from './timeline.js';
import { createSceneVoice } from './voice.js';

/** Milliseconds a canvas size must stay unchanged before its SVG plates are drawn again at that size. */
const RASTER_SETTLE_MS = 200;

const prefersReducedMotion = () => Boolean(globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches);

export { loadScene } from './load.js';

/**
 * @typedef {{
 *   base: string | URL,
 *   reducedMotion?: boolean,
 *   autoplay?: boolean,
 *   voice?: import('./voice.js').SceneVoiceOptions | null,
 *   sound?: { muted?: boolean, createContext?: () => BaseAudioContext, onTrace?: (type: string, detail: any) => void } | null,
 *   lostTimeoutMs?: number,
 *   onFail?: (reason: 'lost') => void,
 *   onFrame?: (frame: { nowMs: number, cpuMs: number, timeMs: number, composition: string }) => void,
 * }} ScenePlayerOptions `base` resolves the scene's file references; `voice` speaks its line cues (without it they
 *   are skipped); `sound` plays the scene's sound part (see createSceneSound; silent until `player.sound.unlock()` from a
 *   gesture); `onFail` is called when a lost context has not come back after `lostTimeoutMs`; `onFrame` reports
 *   each drawn frame with the CPU time of its update and draw.
 */

/**
 * Plays a scene on a canvas sized by the page's CSS. Resolves to null where WebGL2 is not available, so the page
 * keeps its poster. The composition follows the canvas's aspect ratio; with reduced motion the parts that
 * `motion.reduced` keeps at rest hold the composition's rest frame and the avatars hold still but for their blinks
 * and speech, and a `wave` cue waves (smaller) only while its actor speaks a line.
 *
 * @param {HTMLCanvasElement} canvas
 * @param {import('./format.js').SceneDocument} scene a valid scene (see loadScene)
 * @param {ScenePlayerOptions} options
 */
export async function createScenePlayer(canvas, scene, {
  base,
  reducedMotion = prefersReducedMotion(),
  autoplay = true,
  voice: voiceOptions = null,
  sound: soundOptions = null,
  lostTimeoutMs = 3000,
  onFail,
  onFrame,
}) {
  scene = structuredClone(scene);
  let gl = canvas.getContext('webgl2', {
    premultipliedAlpha: true,
    alpha: false,
    antialias: false,
  });
  if (!gl) return null;
  let dpr = globalThis.devicePixelRatio || 1;
  let bufferSize = () => [
    Math.max(1, Math.round(canvas.clientWidth * dpr)),
    Math.max(1, Math.round(canvas.clientHeight * dpr)),
  ];
  let [width, height] = bufferSize();
  canvas.width = width;
  canvas.height = height;
  let name = compositionFor(scene, canvas.clientWidth, canvas.clientHeight);
  let fit = stageFit(scene.compositions[name].stage, width, height);
  let maxTextureSize = gl.getParameter(gl.MAX_TEXTURE_SIZE);
  let url = (path) => new URL(path, base).href;

  let compositor = null;
  let plates = createPlateCache({
    url,
    maxTextureSize,
  });
  let host = createActorHost({
    gl,
    url,
    maxTextureSize,
    reducedMotion,
    compositor: () => compositor,
    layout: () => ({
      name,
      fit,
    }),
  });
  let [images, actors] = await Promise.all([
    plates.platesOf(scene, name, width, height),
    Promise.all(scene.actors.map((actor) => host(scene, actor))),
  ]);
  compositor = createSceneCompositor({
    gl,
    scene,
    images,
    actors,
  });
  let actorById = new Map(actors.map((actor) => [actor.id, actor]));
  let voice = voiceOptions ? createSceneVoice(voiceOptions) : null;
  let ambient = createAmbientClock();
  let runtime = createSceneRuntime({
    scene,
    reducedMotion,
    actorOf: (id) => actorById.get(id)?.live ?? null,
    onEnd: (ms) => {
      position = ms;
      if (playing) anchor = performance.now() - position;
    },
    onJump: ({ from, to }) => {
      ambient.jump(from, to);
      firedTo = to;
      applyStates(sceneTime(scene, to));
    },
  });
  let sound = soundOptions ? createSceneSound(scene, {
    base, parameterLevel: (id) => runtime.parameterLevel(id),
    ...soundOptions,
  }) : null;
  let liveOf = (id) => actorById.get(id)?.live;
  let lineTurns = (doc) => doc.cues.filter((cue) => cue.kind === 'line').map((cue) => cue.turn);
  let focus = createFocusEase({
    depth: scene.compositions[name].camera.focusDepth,
  });
  /** Counts setScene calls, so a slower load of an older version never replaces a newer one. */
  let version = 0;
  let resizes = 0;
  let rasterTimer = 0;
  let disposed = false;
  /** Draws again the SVG plates a larger canvas needs wider, once the canvas size has settled. */
  let replaceShortPlates = async () => {
    rasterTimer = 0;
    let seen = resizes;
    let shown = images;
    let replaced = await plates.reraster(scene, name, canvas.width, canvas.height, shown);
    if (disposed || seen !== resizes || images !== shown || !replaced.size) return;
    images = new Map([...images, ...replaced]);
    compositor.setScene(scene, images, actors);
  };
  let scheduleRaster = () => {
    globalThis.clearTimeout(rasterTimer);
    rasterTimer = globalThis.setTimeout(replaceShortPlates, RASTER_SETTLE_MS);
  };

  let playing = false;
  let position = 0;
  let anchor = 0;
  let firedTo = 0;
  let frame = 0;
  let last = null;
  let looks = new Map();
  let steerer = createPointerSteer({
    canvas,
    reducedMotion,
    looks,
    actors: () => actors,
  });
  steerer.read(scene);
  let listeners = new Set();
  /** Called after each drawn frame (see onDraw). */
  let drawListeners = new Set();
  let firstFrame = null;
  let ready = new Promise((resolve) => {
    firstFrame = resolve;
  });
  // The line clips load after the first frame, so they never delay it.
  ready.then(() => voice?.preload(lineTurns(scene)));

  /** Elapsed scene time, not wrapped: a looping scene counts its passes. */
  let elapsed = (now) => (runtime.lines.active() ? runtime.lines.positionMs() : playing ? now - anchor : position);

  let lineContext = () => ({
    scene,
    playing: playing && !document.hidden,
    at: elapsed(performance.now()),
  });

  let applyStates = (timeMs) => {
    for (let [id, state] of Object.entries(actorStatesAt(scene, timeMs))) {
      actorById.get(id)?.live.setState(state.mood);
      looks.set(id, state.look);
    }
  };

  let perform = (cue) => {
    let actor = actorById.get(cue.actor);
    if (actor) {
      let { live } = actor;
      let kinds = {
        mood: () => live.setState(cue.value),
        gesture: () => {
          if (cue.value !== 'wave') live.playGesture(cue.value);
          else if (!reducedMotion || voice?.speaker() === live) live.wave();
        },
        look: () => looks.set(actor.id, cue.value),
        line: () => runtime.lines.active() || voice?.say(cue, live, () => {
          live.setState(actorStatesAt(scene, sceneTime(scene, elapsed(performance.now())))[actor.id].mood);
        }),
      };
      kinds[cue.kind]?.();
    }
    for (let listener of listeners) listener(cue);
  };

  /** Performs the cues from one elapsed time to another, pass by pass for a looping scene. */
  let fire = (from, to) => {
    let length = scene.durationMs;
    let start = from;
    while (start < to) {
      let pass = scene.loop ? Math.floor(start / length) * length : 0;
      let end = scene.loop ? Math.min(to, pass + length) : to;
      for (let cue of cuesBetween(scene, start - pass, end - pass)) perform(cue);
      if (!scene.loop) break;
      start = end;
    }
  };

  let draw = (now) => {
    frame = globalThis.requestAnimationFrame(draw);
    if (compositor.lost()) return;
    let begin = performance.now();
    let dt = last === null ? 0 : Math.min(0.1, (now - last) / 1000);
    last = now;
    let [nextWidth, nextHeight] = bufferSize();
    if (nextWidth !== width || nextHeight !== height) {
      [width, height] = [nextWidth, nextHeight];
      resizes += 1;
      scheduleRaster();
    }
    compositor.resize(nextWidth, nextHeight);
    name = compositionFor(scene, canvas.clientWidth, canvas.clientHeight);
    let ran = elapsed(now);
    let holding = !scene.loop && runtime.lines.active() && ran >= scene.durationMs;
    if (holding) ran = scene.durationMs;
    runtime.frame(ran, dt * 1000);
    if (playing && !scene.loop && !holding && ran >= scene.durationMs) {
      fire(firedTo, scene.durationMs + 1);
      playing = false;
      position = scene.durationMs;
      ran = position;
    } else if (playing) {
      fire(firedTo, ran);
      firedTo = ran;
    }
    voice?.step();
    steerer.steer(dt);
    let timeMs = sceneTime(scene, ran);
    ambient.step(ran, dt * 1000, playing && runtime.lines.active() && !runtime.lines.paused());
    let ambientMs = ambient.at(ran);
    if (scene.loop) ambientMs = sceneTime(scene, ambientMs);
    let state = stateAt(scene, name, timeMs, { reducedMotion, ambientMs });
    state.camera.x += steerer.sway.x;
    state.camera.y += steerer.sway.y;
    state.focus = focus.step(dt, reducedMotion);
    compositor.draw(state, name, now);
    sound?.step({
      elapsedMs: ran,
      timeMs,
      playing,
      composition: name,
      camera: state.camera,
      speaking: Boolean(voice?.speaking()),
      actor: liveOf,
    });
    let cpuMs = performance.now() - begin;
    firstFrame();
    onFrame?.({
      nowMs: now,
      cpuMs,
      timeMs,
      composition: name,
    });
    for (let listener of drawListeners) listener();
  };

  let lostTimer = 0;
  let onLost = () => {
    globalThis.clearTimeout(lostTimer);
    lostTimer = globalThis.setTimeout(() => onFail?.('lost'), lostTimeoutMs);
  };
  let onRestored = () => globalThis.clearTimeout(lostTimer);
  let onVisibility = () => {
    if (document.hidden) {
      globalThis.cancelAnimationFrame(frame);
      frame = 0;
      if (playing) position = elapsed(performance.now());
      runtime.lines.pause();
      voice?.stop();
      sound?.halt();
    } else if (!frame) {
      if (playing) anchor = performance.now() - position;
      if (playing) runtime.lines.resume(lineContext());
      last = null;
      frame = globalThis.requestAnimationFrame(draw);
    }
  };
  canvas.addEventListener('webglcontextlost', onLost);
  canvas.addEventListener('webglcontextrestored', onRestored);
  document.addEventListener('visibilitychange', onVisibility);
  applyStates(0);

  let player = {
    gl,
    compositor,
    /** Resolves when the first frame is drawn. */
    ready,
    /** The scene's sound (createSceneSound), or null when not asked for: `unlock()` it from a gesture, `setMuted`. */
    sound,
    /** Plays from the current position; a scene that ended starts again. */
    play() {
      if (playing) return;
      if (!scene.loop && position >= scene.durationMs) player.seek(0);
      playing = true;
      anchor = performance.now() - position;
      firedTo = position;
      if (!document.hidden) runtime.lines.resume(lineContext());
    },
    pause() {
      if (!playing) return;
      position = elapsed(performance.now());
      playing = false;
      runtime.lines.pause();
      voice?.stop();
      sound?.halt();
    },
    /**
     * Shows the scene at a time: the camera, layers and each actor's mood and look as they are then.
     *
     * @param {number} timeMs
     */
    seek(timeMs) {
      if (runtime.lines.active()) return;
      position = sceneTime(scene, timeMs);
      anchor = performance.now() - position;
      firedTo = position;
      ambient.reset(position);
      voice?.stop();
      sound?.halt();
      applyStates(position);
    },
    /** The scene time now, in ms. */
    position: () => sceneTime(scene, elapsed(performance.now())),
    playing: () => playing,
    /** The composition in use: `desktop` or `portrait`. */
    composition: () => name,
    /** The hosted avatar of an actor, by id. */
    actor: (id) => actorById.get(id)?.live ?? null,
    /** The ids of the actors whose avatars have no bottom cut (see checkSceneFolder's `uncut`). */
    uncut: () => actors.filter((actor) => actor.uncut()).map((actor) => actor.id),
    /**
     * Depth of field: focuses on a scene depth, and opens or closes the aperture (blur radius in stage units of what
     * lies far behind the focus; 0 turns it off). The focus eases to it, or jumps with reduced motion.
     *
     * @param {Partial<import('./focus.js').SceneFocus>} next
     */
    setFocus(next) {
      focus.set(next);
    },
    /** The focus asked for last: `{ depth, aperture }`. */
    focus: () => focus.goal(),
    /**
     * What the last frame shows at a point of the viewport, near to far: a plate where it is not clear, or an actor
     * where its avatar draws; null for none (see pickItem).
     *
     * @param {number} clientX
     * @param {number} clientY
     * @returns {{ kind: 'plate' | 'actor', id: string, depth: number } | null}
     */
    pick(clientX, clientY) {
      let box = canvas.getBoundingClientRect();
      return compositor.pick(((clientX - box.left) / box.width) * canvas.width, ((clientY - box.top) / box.height) * canvas.height);
    },
    /**
     * Shows another version of the scene from the next frame on, at the same time: plates and actors it shares with
     * the one shown are kept, new ones are loaded first. Resolves false when a later call replaced this one.
     *
     * @param {import('./format.js').SceneDocument} next a valid scene with the same file base
     */
    async setScene(next) {
      let { valid, errors } = validateScene(next);
      if (!valid) throw new Error(`scene: ${errors.join('; ')}`);
      let mine = ++version;
      let sized = resizes;
      let kept = new Map(actors.map((actor) => [actor.id, actor]));
      let [nextImages, nextActors] = await Promise.all([
        plates.platesOf(next, name, canvas.width, canvas.height),
        Promise.all(next.actors.map((actor) => (kept.get(actor.id)?.src === actor.src ? kept.get(actor.id) : host(next, actor)))),
      ]);
      if (mine !== version) {
        for (let actor of nextActors) if (!actors.includes(actor)) actor.live.dispose();
        return false;
      }
      let at = sceneTime(next, elapsed(performance.now()));
      scene = structuredClone(next);
      runtime.replaceScene(scene, actors.filter((actor) => !nextActors.includes(actor)).map((actor) => actor.id));
      for (let actor of actors) if (!nextActors.includes(actor)) actor.live.dispose();
      actors = nextActors;
      for (let actor of actors) actor.gaze = next.actors.find((item) => item.id === actor.id).gaze ?? 'pointer';
      actorById = new Map(actors.map((actor) => [actor.id, actor]));
      compositor.setScene(scene, nextImages, actors);
      images = nextImages;
      if (sized !== resizes) scheduleRaster();
      sound?.setScene(scene);
      steerer.read(scene);
      voice?.preload(lineTurns(scene));
      position = at;
      anchor = performance.now() - at;
      firedTo = runtime.lines.active() ? elapsed(performance.now()) : at;
      applyStates(at);
      return true;
    },
    /** Sets run-time parameters, `{ id: value }`: applied, clamped, unknown and rejected (see parameters.js). */
    setParameters: (values) => runtime.setParameters(values),
    /** The values set now, by parameter id. */
    parameterValues: () => runtime.parameterValues(),
    /** Speaks runtime lines (lines.js): resolves `{ status }`, or `{ status: 'refused', errors }`. */
    speak: (script) => (voice?.stop(), runtime.lines.speak(script, lineContext())),
    /** Cancels the line in progress and ends the list; the scene keeps playing. */
    stopLines: (reason = 'stopped') => runtime.lines.stop(reason),
    /** Restarts the line in progress (or the last line of a list that ended). */
    replay: () => runtime.lines.replay(lineContext()),
    /** Mutes or unmutes the lines' voice; their captions and timing go on. */
    setMuted: (muted) => runtime.lines.setMuted(muted),
    /** Calls `listener` with each line event (start, word, end, cancel, no-voice); returns a stop function. */
    onLine: (listener) => runtime.onLine(listener),
    /**
     * Calls `listener` with each cue as playback reaches it. Returns a function that stops it.
     *
     * @param {(cue: import('./format.js').SceneCue) => void} listener
     */
    onCue(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    /**
     * Where a layer is drawn in the last frame, in CSS pixels of the canvas (top left origin): `x` and `y` the centre
     * after its swing, `width` and `height` the drawn size before it, `scale` CSS pixels per stage unit, `rotation`
     * in radians (clockwise), `opacity`, `visible`, `composition`. Null for an unknown id, before the first frame or
     * while the context is lost. Place page text with translate(x px, y px) translate(-50%, -50%) rotate(rotation rad).
     *
     * @param {string} id
     * @returns {{ x: number, y: number, width: number, height: number, scale: number, rotation: number, opacity: number, visible: boolean, composition: string } | null}
     */
    layerPlace(id) {
      let at = compositor.place(id);
      if (!at) return null;
      return {
        ...at,
        x: at.x / dpr,
        y: at.y / dpr,
        width: at.width / dpr,
        height: at.height / dpr,
        scale: at.scale / dpr,
      };
    },
    /**
     * Calls `listener` with no arguments after each frame is drawn, so a page can read layerPlace in step with the
     * scene. Returns a function that stops it. Without listeners a frame does no extra work.
     *
     * @param {() => void} listener
     * @returns {() => boolean}
     */
    onDraw(listener) {
      drawListeners.add(listener);
      return () => drawListeners.delete(listener);
    },
    dispose() {
      globalThis.cancelAnimationFrame(frame);
      globalThis.clearTimeout(lostTimer);
      disposed = true;
      drawListeners.clear();
      globalThis.clearTimeout(rasterTimer);
      canvas.removeEventListener('webglcontextlost', onLost);
      canvas.removeEventListener('webglcontextrestored', onRestored);
      document.removeEventListener('visibilitychange', onVisibility);
      voice?.dispose();
      runtime.dispose();
      sound?.dispose();
      steerer.dispose();
      listeners.clear();
      for (let actor of actors) actor.live.dispose();
      compositor.dispose();
    },
  };
  if (autoplay) player.play();
  frame = globalThis.requestAnimationFrame(draw);
  return player;
}
