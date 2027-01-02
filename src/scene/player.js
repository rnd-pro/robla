// Playback of a scene without any authoring code: loads a `robla-scene-v1` document and its files, hosts its actors in
// the compositor's one WebGL2 context and runs one frame loop. Play, pause and seek move the scene clock; seeking is
// pure state at that time (camera, layers, moods, looks), with no gesture replayed and no line spoken. Its sound, when
// asked for, follows the same clock. An editor shows each change of the document at once with setScene.
import { createActorHost } from './actor-host.js';
import { createAmbientClock, createMotionClock } from './ambient.js';
import { createSceneCompositor } from './compositor.js';
import { createFocusEase } from './focus.js';
import { createSceneRuntime } from './scene-runtime.js';
import { planLines } from './line-plan.js';
import { stageFit } from './geometry.js';
import { compositionFor, validateScene } from './format.js';
import { createPlateCache } from './plates.js';
import { createPointerSteer } from './pointer-steer.js';
import { sceneView } from './scene-view.js';
import { createShotEase, createShotReturn } from './shot-return.js';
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
 *   resolveAsset?: (path: string) => string,
 *   followSpeech?: boolean,
 *   speechTiming?: 'auto' | 'sync' | 'async',
 *   finishPush?: boolean,
 *   defaultAperture?: number,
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
 *   each drawn frame with the CPU time of its update and draw. With `followSpeech: false` the scene keeps its own
 *   clock through speech corrections. Auto uses aligned recording time for clips and smooth, speech-triggered
 *   movement for browser lines. `finishPush` accelerates the final camera move before easing to its endpoint.
 *   `resolveAsset` maps the document's relative paths to packaged resources.
 *   `defaultAperture` applies only when a composition omits its own setting.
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
  resolveAsset,
  followSpeech = true,
  speechTiming = 'auto',
  finishPush = false,
  defaultAperture = 0,
  reducedMotion = prefersReducedMotion(),
  autoplay = true,
  voice: voiceOptions = null,
  sound: soundOptions = null,
  lostTimeoutMs = 3000,
  onFail,
  onFrame,
}) {
  if (!['auto', 'sync', 'async'].includes(speechTiming)) throw new RangeError('Unknown scene speech timing.');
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
  let url = resolveAsset ?? ((path) => new URL(path, base).href);
  let transition = createShotReturn();
  let shot = createShotEase({ finishPush });
  let shotName = name;
  let cutAtMs;
  let settling = false;

  let resetShot = () => {
    shot.reset();
    settling = false;
  };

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
  let motion = createMotionClock();
  let runtime = createSceneRuntime({
    scene,
    reducedMotion,
    actorOf: (id) => actorById.get(id)?.live ?? null,
    onEnd: (ms) => {
      if (!followSpeech) return;
      position = ms;
      if (playing) anchor = performance.now() - position;
    },
    onJump: ({ from, to }) => {
      if (!followSpeech) return;
      ambient.jump(from, to);
      motion.reset();
      resetShot();
      firedTo = to;
      applyStates(sceneTime(scene, to));
    },
  });
  let sound = soundOptions ? createSceneSound(scene, {
    base, resolveAsset, parameterLevel: (id) => runtime.parameterLevel(id),
    ...soundOptions,
  }) : null;
  let liveOf = (id) => actorById.get(id)?.live;
  let lineTurns = (doc) => doc.cues.filter((cue) => cue.kind === 'line').map((cue) => cue.turn);
  let focus = createFocusEase({
    depth: scene.compositions[name].camera.focusDepth,
  }, () => scene.compositions[name].camera.aperture ?? defaultAperture);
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
    lens: () => player,
    restDepth: () => scene.compositions[name].camera.focusDepth,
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

  let recordingAt = 0;
  let timing = () => {
    if (!followSpeech) return 'timeline';
    if (runtime.lines.active()) return speechTiming === 'auto' ? 'async' : speechTiming;
    if (voice?.speaker()) return speechTiming === 'auto' ? 'sync' : speechTiming;
    return 'timeline';
  };
  /** Elapsed scene time, counting each pass of a looping scene. */
  let elapsed = (now) => {
    if (followSpeech && runtime.lines.active()) return runtime.lines.positionMs();
    if (!playing) return position;
    if (voice && timing() === 'sync') {
      // Do not re-fire the triggering cue while the decoder starts. Hand off
      // continuously to the scene clock when this turn ends or is blocked.
      let at = Math.max(firedTo, recordingAt + voice.positionMs());
      anchor = now - at;
      return at;
    }
    return now - anchor;
  };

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

  let perform = (cue, pass) => {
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
        line: () => {
          if (runtime.lines.active() || !voice) return;
          recordingAt = pass + cue.atMs;
          if (speechTiming !== 'async' && followSpeech) {
            resetShot();
            motion.reset();
          }
          voice.say(cue, live, () => {
            live.setState(actorStatesAt(scene, sceneTime(scene, elapsed(performance.now())))[actor.id].mood);
          });
        },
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
      for (let cue of cuesBetween(scene, start - pass, end - pass)) perform(cue, pass);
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
      voice?.stop();
      playing = false;
      position = scene.durationMs;
      ran = position;
    } else if (playing) {
      fire(firedTo, ran);
      firedTo = ran;
    }
    voice?.step();
    let timeMs = sceneTime(scene, ran);
    let inShot = playing || (timeMs > 0 && timeMs < scene.durationMs);
    steerer.steer(dt, inShot || transition.active());
    ambient.step(ran, dt * 1000, followSpeech && playing && runtime.lines.active() && !runtime.lines.paused());
    let ambientMs = ambient.at(ran);
    if (scene.loop) ambientMs = sceneTime(scene, ambientMs);
    let tracking = timing() === 'async';
    let advancing = playing || (!scene.loop && ran >= scene.durationMs);
    let motionElapsed = motion.step(ran, advancing ? dt * 1000 : 0, tracking);
    // Keep a cut behind both its spoken cue and the action it concludes.
    let frameMs = sceneTime(scene, Math.min(ran, motionElapsed));
    let motionMs = sceneTime(scene, motionElapsed);
    let state = stateAt(scene, name, frameMs, { reducedMotion, ambientMs, motionMs });
    state.practicalSeconds = reducedMotion ? 0 : now / 1000;
    if (name !== shotName || state.cutAtMs !== cutAtMs || transition.active()) resetShot();
    shotName = name;
    cutAtMs = state.cutAtMs;
    if (!reducedMotion && (tracking || settling)) {
      let steady = shot.step(state, scene.compositions[name].camera, playing || !inShot ? dt : 0);
      settling = tracking || inShot || !steady;
      if (!settling) shot.reset();
    }
    state.camera.x += steerer.sway.x;
    state.camera.y += steerer.sway.y;
    transition.frame(state, name, dt);
    state.focus = focus.step(dt, reducedMotion || !dt, inShot ? state.shotDepth : undefined);
    compositor.draw(state, name, now);
    sound?.step({
      elapsedMs: motionElapsed,
      motionRate: motion.rate(),
      timeMs: motionMs,
      playing,
      composition: name,
      camera: state.camera,
      speaking: Boolean(voice?.speaking()) || runtime.lines.audible(),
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
    // A return must resolve even if the compositor never draws another frame.
    transition.cancel();
    globalThis.clearTimeout(lostTimer);
    lostTimer = globalThis.setTimeout(() => onFail?.('lost'), lostTimeoutMs);
  };
  let onRestored = () => globalThis.clearTimeout(lostTimer);
  let onVisibility = () => {
    if (document.hidden) {
      transition.cancel();
      globalThis.cancelAnimationFrame(frame);
      frame = 0;
      if (playing) position = elapsed(performance.now());
      runtime.lines.pause();
      voice?.pause();
      sound?.halt();
    } else if (!frame) {
      if (playing) anchor = performance.now() - position;
      if (playing) {
        runtime.lines.resume(lineContext());
        voice?.resume();
      }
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
      transition.cancel();
      if (!scene.loop && position >= scene.durationMs) player.seek(0);
      playing = true;
      anchor = performance.now() - position;
      firedTo = position;
      if (!document.hidden) {
        runtime.lines.resume(lineContext());
        voice?.resume();
      }
    },
    pause() {
      if (!playing) return;
      position = elapsed(performance.now());
      playing = false;
      runtime.lines.pause();
      voice?.pause();
      sound?.halt();
    },
    /**
     * Shows the scene at a time: the camera, layers and each actor's mood and look as they are then.
     *
     * @param {number} timeMs
     */
    seek(timeMs) {
      if (runtime.lines.active()) return;
      transition.cancel();
      resetShot();
      position = sceneTime(scene, timeMs);
      anchor = performance.now() - position;
      firedTo = position;
      ambient.reset(position);
      motion.reset();
      voice?.stop();
      sound?.halt();
      applyStates(position);
    },
    /** Stop speech and ease the camera and props from the displayed frame to the resting composition. */
    returnToRest(durationMs = 850) {
      player.pause();
      player.stopLines();
      player.seek(scene.compositions[name].restAtMs ?? 0);
      focus.set({ depth: scene.compositions[name].camera.focusDepth });
      return transition.start(reducedMotion || compositor.lost() || document.hidden ? 0 : durationMs);
    },
    /** The scene time now, in ms. */
    position: () => sceneTime(scene, elapsed(performance.now())),
    playing: () => playing,
    /** Current clock selection, including an ordinary timeline without voice. */
    speechTiming: timing,
    /** The composition in use: `desktop` or `portrait`. */
    composition: () => name,
    /** The hosted avatar of an actor, by id. */
    actor: (id) => actorById.get(id)?.live ?? null,
    /** The ids of the actors whose avatars have no bottom cut (see checkSceneFolder's `uncut`). */
    uncut: () => actors.filter((actor) => actor.uncut()).map((actor) => actor.id),
    /**
     * Depth of field: focuses on a scene depth, and opens or closes the aperture (blur radius in stage units of what
     * lies far behind the focus). Zero turns it off, null follows the active camera again.
     */
    setFocus: focus.set,
    /** The focus asked for last: `{ depth, aperture }`. */
    focus: focus.goal,
    setAutoFocus: steerer.setAutoFocus,
    ...sceneView(canvas, compositor, dpr),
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
      voice?.stop();
      resetShot();
      motion.reset();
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
    /** Returns the same timed words and line starts that speak() uses, from scene time zero. */
    planLines: (script) => planLines(script, 0, scene),
    /** Speaks runtime lines (lines.js): resolves `{ status }`, or `{ status: 'refused', errors }`. */
    speak: (script) => (voice?.stop(), runtime.lines.speak(script, lineContext())),
    /** Cancels the line in progress and ends the list; the scene keeps playing. */
    stopLines: (reason = 'stopped') => runtime.lines.stop(reason),
    /** Restarts the line in progress (or the last line of a list that ended). */
    replay: () => runtime.lines.replay(lineContext()),
    /** Mutes or unmutes the lines' voice; their captions and timing go on. */
    setMuted: (muted) => runtime.lines.setMuted(muted),
    /** The text currently being voiced, excluding silent estimates and lead-ins. */
    audibleLine: () => runtime.lines.audibleLine(),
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
      transition.cancel();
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
