// Playback of a scene without any authoring code: loads a `robla-scene-v0` document and its files, hosts its actors in
// the compositor's one WebGL2 context and runs one frame loop. Play, pause and seek move the scene clock; seeking is
// pure state at that time (camera, layers, moods, looks), with no gesture replayed and no line spoken. An editor
// shows each change of the document at once with setScene, without starting the player again.
import { atlasAlpha, createSkeletalAvatar, loadAvatar } from '../avatar/avatar.js';
import { findBottomCuts } from '../avatar/cut.js';
import { avatarSha256 } from '../avatar/overrides.js';
import { createSceneCompositor } from './compositor.js';
import { createFocusEase } from './focus.js';
import { nearestScale, plateChoices, stageFit } from './geometry.js';
import { compositionFor, placed, validateScene } from './format.js';
import { actorStatesAt, cuesBetween, reducedMotionOf, sceneTime, stateAt } from './timeline.js';
import { watchTilt } from './tilt.js';
import { createSceneVoice } from './voice.js';

/** Seconds the camera takes to follow the pointer or the tilt (about 63% of the way). */
const SWAY_S = 0.2;

const prefersReducedMotion = () => Boolean(globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches);

/**
 * Loads and validates a scene document. `sha256` is the hash of its bytes (its revision; null without WebCrypto) and
 * `base` the URL its file references resolve against.
 *
 * @param {string | URL} url of scene.json
 * @returns {Promise<{ scene: import('./format.js').SceneDocument, sha256: string | null, base: URL }>}
 */
export async function loadScene(url) {
  let response = await fetch(url);
  if (!response.ok) throw new Error(`scene ${url}: HTTP ${response.status}`);
  let bytes = await response.arrayBuffer();
  let scene = JSON.parse(new TextDecoder().decode(bytes));
  let { valid, errors } = validateScene(scene);
  if (!valid) throw new Error(`scene ${url}: ${errors.join('; ')}`);
  return {
    scene,
    sha256: await avatarSha256(bytes),
    base: new URL(response.url || String(url), globalThis.location?.href),
  };
}

/** @param {string} url */
async function loadImage(url) {
  let image = new Image();
  image.crossOrigin = 'anonymous';
  image.src = url;
  await image.decode();
  return image;
}

/**
 * @typedef {{
 *   base: string | URL,
 *   reducedMotion?: boolean,
 *   autoplay?: boolean,
 *   voice?: import('./voice.js').SceneVoiceOptions | null,
 *   lostTimeoutMs?: number,
 *   onFail?: (reason: 'lost') => void,
 *   onFrame?: (frame: { nowMs: number, cpuMs: number, timeMs: number, composition: string }) => void,
 * }} ScenePlayerOptions `base` resolves the scene's file references; `voice` speaks its line cues (without it they
 *   are skipped); `onFail` is called when a lost context has not come back after `lostTimeoutMs`; `onFrame` reports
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
  lostTimeoutMs = 3000,
  onFail,
  onFrame,
}) {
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
  /** Decoded plate images by URL, so a scene that changes keeps the ones it still shows. */
  let decoded = new Map();
  /**
   * The plate images a version of the scene needs for the composition in use, by asset id.
   *
   * @param {import('./format.js').SceneDocument} doc
   */
  let platesOf = async (doc) => {
    let choices = plateChoices(doc, name, stageFit(doc.compositions[name].stage, canvas.width, canvas.height), maxTextureSize);
    return new Map(await Promise.all([...choices].map(async ([id, image]) => {
      let href = url(image.src);
      if (!decoded.has(href)) decoded.set(href, loadImage(href));
      return [id, await decoded.get(href)];
    })));
  };
  /**
   * An actor's avatar hosted in this context, sized for the composition in use. `uncut()` is true when no layer of its
   * atlas ends in a bottom cut, so no nearer layer has to cover its bottom line; it reads the atlas pixels once, when
   * first asked (by an editor's checks), so playback never pays for it.
   *
   * @param {import('./format.js').SceneDocument} doc
   * @param {import('./format.js').SceneActor} actor
   */
  let host = async (doc, actor) => {
    let at = placed(doc, name, actor);
    let tall = at.height * fit.scale * nearestScale(doc.compositions[name], at.depth);
    let loaded = await loadAvatar(url(actor.src), {
      pixelsPerUnit: (avatar) => tall / avatar.canvas.height,
      maxTextureSize,
    });
    let live = createSkeletalAvatar({
      gl,
      avatar: loaded.avatar,
      atlas: loaded.atlas,
      sha256: loaded.sha256,
      reducedMotion,
      blinkWhenStill: true,
      mask: () => compositor.mask(),
      target: () => compositor.target(),
    });
    if (actor.overrides) {
      let response = await fetch(url(actor.overrides));
      if (response.ok) live.applyOverrides(await response.json());
    }
    let image = /** @type {any} */ (loaded.atlas);
    let uncut = null;
    return {
      id: actor.id,
      src: actor.src,
      gaze: actor.gaze ?? 'pointer',
      live,
      canvas: loaded.avatar.canvas,
      uncut: () => (uncut ??= findBottomCuts(loaded.avatar, {
        width: image.naturalWidth || image.width,
        height: image.naturalHeight || image.height,
      }, atlasAlpha(loaded.atlas)).size === 0),
    };
  };
  let [images, actors] = await Promise.all([
    platesOf(scene),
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
  let lineTurns = (doc) => doc.cues.filter((cue) => cue.kind === 'line').map((cue) => cue.turn);
  let focus = createFocusEase({
    depth: scene.compositions[name].camera.focusDepth,
  });
  let pointerReach = 0;
  let tiltReach = 0;
  let tilt = null;
  let readInteraction = () => {
    let reduced = reducedMotion ? reducedMotionOf(scene) : null;
    pointerReach = reduced?.pointer === 'off' ? 0 : scene.interaction?.pointer?.reach ?? 0;
    tiltReach = reduced?.tilt === 'off' ? 0 : scene.interaction?.tilt?.reach ?? 0;
    tilt ??= tiltReach ? watchTilt() : null;
  };
  readInteraction();
  /** Counts setScene calls, so a slower load of an older version never replaces a newer one. */
  let version = 0;

  let playing = false;
  let position = 0;
  let anchor = 0;
  let firedTo = 0;
  let frame = 0;
  let last = null;
  let looks = new Map();
  let listeners = new Set();
  let pointer = null;
  let sway = {
    x: 0,
    y: 0,
  };
  let firstFrame = null;
  let ready = new Promise((resolve) => {
    firstFrame = resolve;
  });
  // The line clips load after the first frame, so they never delay it.
  ready.then(() => voice?.preload(lineTurns(scene)));

  /** Elapsed scene time, not wrapped: a looping scene counts its passes. */
  let elapsed = (now) => (playing ? now - anchor : position);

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
        line: () => voice?.say(cue, live, () => {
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

  let onMove = (event) => {
    let box = canvas.getBoundingClientRect();
    pointer = {
      clientX: event.clientX,
      clientY: event.clientY,
      x: ((event.clientX - box.left) / box.width) * 2 - 1,
      y: ((event.clientY - box.top) / box.height) * 2 - 1,
    };
  };
  let onLeave = () => {
    pointer = null;
  };

  let steer = (dt) => {
    let tilted = tilt?.read(dt);
    let goal = {
      x: (pointer?.x ?? 0) * pointerReach + (tilted?.live ? tilted.x * tiltReach : 0),
      y: (pointer?.y ?? 0) * pointerReach + (tilted?.live ? tilted.y * tiltReach : 0),
    };
    let k = 1 - Math.exp(-dt / SWAY_S);
    sway.x += (goal.x - sway.x) * k;
    sway.y += (goal.y - sway.y) * k;
    for (let actor of actors) {
      let look = looks.get(actor.id);
      if (look) actor.live.lookAt(look[0], look[1]);
      else if (actor.gaze === 'pointer' && pointer && pointerReach) {
        let aim = actor.live.aimAt({
          x: pointer.clientX,
          y: pointer.clientY,
        });
        actor.live.lookAt(aim ? aim.x : null, aim?.y);
      } else actor.live.lookAt(null);
    }
  };

  let draw = (now) => {
    frame = globalThis.requestAnimationFrame(draw);
    if (compositor.lost()) return;
    let begin = performance.now();
    let dt = last === null ? 0 : Math.min(0.1, (now - last) / 1000);
    last = now;
    let [nextWidth, nextHeight] = bufferSize();
    compositor.resize(nextWidth, nextHeight);
    name = compositionFor(scene, canvas.clientWidth, canvas.clientHeight);
    let ran = elapsed(now);
    if (playing && !scene.loop && ran >= scene.durationMs) {
      fire(firedTo, scene.durationMs + 1);
      playing = false;
      position = scene.durationMs;
      ran = position;
    } else if (playing) {
      fire(firedTo, ran);
      firedTo = ran;
    }
    voice?.step();
    steer(dt);
    let timeMs = sceneTime(scene, ran);
    let state = stateAt(scene, name, timeMs, { reducedMotion });
    state.camera.x += sway.x;
    state.camera.y += sway.y;
    state.focus = focus.step(dt, reducedMotion);
    compositor.draw(state, name, now);
    let cpuMs = performance.now() - begin;
    firstFrame();
    onFrame?.({
      nowMs: now,
      cpuMs,
      timeMs,
      composition: name,
    });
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
      voice?.stop();
    } else if (!frame) {
      if (playing) anchor = performance.now() - position;
      last = null;
      frame = globalThis.requestAnimationFrame(draw);
    }
  };
  canvas.addEventListener('webglcontextlost', onLost);
  canvas.addEventListener('webglcontextrestored', onRestored);
  canvas.addEventListener('pointermove', onMove);
  canvas.addEventListener('pointerleave', onLeave);
  document.addEventListener('visibilitychange', onVisibility);
  applyStates(0);

  let player = {
    gl,
    compositor,
    /** Resolves when the first frame is drawn. */
    ready,
    /** Plays from the current position; a scene that ended starts again. */
    play() {
      if (playing) return;
      if (!scene.loop && position >= scene.durationMs) player.seek(0);
      playing = true;
      anchor = performance.now() - position;
      firedTo = position;
    },
    pause() {
      if (!playing) return;
      position = elapsed(performance.now());
      playing = false;
      voice?.stop();
    },
    /**
     * Shows the scene at a time: the camera, layers and each actor's mood and look as they are then.
     *
     * @param {number} timeMs
     */
    seek(timeMs) {
      position = sceneTime(scene, timeMs);
      anchor = performance.now() - position;
      firedTo = position;
      voice?.stop();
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
      let kept = new Map(actors.map((actor) => [actor.id, actor]));
      let [nextImages, nextActors] = await Promise.all([
        platesOf(next),
        Promise.all(next.actors.map((actor) => (kept.get(actor.id)?.src === actor.src ? kept.get(actor.id) : host(next, actor)))),
      ]);
      if (mine !== version) {
        for (let actor of nextActors) if (!actors.includes(actor)) actor.live.dispose();
        return false;
      }
      let at = sceneTime(next, elapsed(performance.now()));
      for (let actor of actors) if (!nextActors.includes(actor)) actor.live.dispose();
      scene = next;
      actors = nextActors;
      for (let actor of actors) actor.gaze = next.actors.find((item) => item.id === actor.id).gaze ?? 'pointer';
      actorById = new Map(actors.map((actor) => [actor.id, actor]));
      compositor.setScene(scene, nextImages, actors);
      readInteraction();
      voice?.preload(lineTurns(scene));
      position = at;
      anchor = performance.now() - at;
      firedTo = at;
      applyStates(at);
      return true;
    },
    /**
     * Calls `listener` with each cue as playback reaches it. Returns a function that stops it.
     *
     * @param {(cue: import('./format.js').SceneCue) => void} listener
     */
    onCue(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    dispose() {
      globalThis.cancelAnimationFrame(frame);
      globalThis.clearTimeout(lostTimer);
      canvas.removeEventListener('webglcontextlost', onLost);
      canvas.removeEventListener('webglcontextrestored', onRestored);
      canvas.removeEventListener('pointermove', onMove);
      canvas.removeEventListener('pointerleave', onLeave);
      document.removeEventListener('visibilitychange', onVisibility);
      voice?.dispose();
      tilt?.stop();
      listeners.clear();
      for (let actor of actors) actor.live.dispose();
      compositor.dispose();
    },
  };
  if (autoplay) player.play();
  frame = globalThis.requestAnimationFrame(draw);
  return player;
}
