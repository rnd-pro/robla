// A scene's sound played with Web Audio: its loops, its seeded one-shots, and the strokes of a gesture, each source
// placed by the camera (pan, gain and air) and its tracks ducked under speech. Nothing is made before `unlock`, which
// a page calls from the reader's gesture, and nothing is made, fetched or heard while muted. The scene player drives
// it once per frame (`step`) and stops it on pause, seek and hidden pages (`halt`). The next playing frame restores
// loops and sustained backing tracks at scene time without replaying missed sound effects.
import { SOUND_DEFAULTS } from './sound-format.js';
import { hearing, loopOffsetMs, loopsAt, soundPlaysBetween, sourcePoint } from './sound-timeline.js';

/** The visitor's saved sound choice, under the key the Robla site keeps it ('off' mutes; anything else is on). */
export const SCENE_SOUND_KEY = 'robla.scene-sound.v1';

/** Whether the saved choice lets a scene sound; true where storage is unavailable. */
export function isSceneSoundOn() {
  try {
    return globalThis.localStorage?.getItem(SCENE_SOUND_KEY) !== 'off';
  } catch {
    return true;
  }
}

/** @param {boolean} on */
export function saveSceneSound(on) {
  try {
    globalThis.localStorage?.setItem(SCENE_SOUND_KEY, on ? 'on' : 'off');
  } catch {}
}

/** One-shots are scheduled this far ahead of the frame, at their exact times. */
const AHEAD_MS = 120;
/** Only unplaced, timed clips lasting at least this long in seconds can resume mid-phrase. */
const BACKING_MIN_S = 5;
/** How fast voices stop on a halt or a mute. */
const STOP_S = 0.08;
/** The time constant of the per-frame moves of pan, gain and air. */
const SMOOTH_S = 0.06;
/** The greeting hand is up above this, and a stroke of its wrist sounds when it turns after moving this far. */
const RAISED = 0.5;
const STROKE_MIN = 0.04;
/** A full stroke of the default greeting wave (twice its 0.15 swing): a stroke this long plays at the source's gain. */
const FULL_STROKE = 0.3;

/**
 * @typedef {{
 *   elapsedMs: number,
 *   motionRate?: number,
 *   timeMs: number,
 *   playing: boolean,
 *   composition: 'desktop' | 'portrait',
 *   camera: { x: number, y: number, z: number, focusDepth: number },
 *   speaking: boolean,
 *   actor: (id: string) => any,
 * }} SceneSoundFrame what the player shows at a frame: elapsed (not wrapped) and scene time, the camera with its
 *   sway, whether a line is being spoken, and the hosted avatar of an actor by id
 */

/**
 * @param {import('./format.js').SceneDocument} scene
 * @param {{
 *   base: string | URL,
 *   resolveAsset?: (path: string) => string,
 *   muted?: boolean,
 *   createContext?: () => BaseAudioContext,
 *   onTrace?: (type: string, detail: Record<string, unknown>) => void,
 * }} options `base` resolves the clips' files; `createContext` makes the audio context (an OfflineAudioContext
 *   renders the same graph without a sound device)
 */
export function createSceneSound(scene, { base, resolveAsset, muted = false, createContext, onTrace, parameterLevel = () => 1 }) {
  /** @type {any} */
  let ctx = null;
  let master = null;
  /** @type {Map<string, AudioBuffer>} */
  let buffers = new Map();
  /** @type {Set<string>} clips that may have missed their cue while loading */
  let decoded = new Set();
  /** @type {Map<string, Promise<void>>} the fetches under way, by clip */
  let fetching = new Map();
  let pending = new Set();
  /** Whether the page asked for the sound (`unlock`): a muted scene makes and fetches nothing until it is on. */
  let wanted = false;
  /** @type {Map<string, { gain: GainNode, duck: GainNode }>} */
  let tracks = new Map();
  /** @type {Map<string, { input: AudioNode, filter?: BiquadFilterNode, panner?: StereoPannerNode, gain?: GainNode }>} */
  let buses = new Map();
  /** @type {Map<string, { node: AudioBufferSourceNode, gain: GainNode, at: number }>} */
  let loops = new Map();
  /** @type {Set<{ node: AudioBufferSourceNode, gain: GainNode, at: number }>} */
  let shots = new Set();
  /** @type {Map<string, { up: boolean, last: number, direction: number, from: number }>} */
  let strokes = new Map();
  let scheduledTo = null;
  let speaking = false;
  let disposed = false;
  let live = () => typeof ctx?.startRendering !== 'function';
  let trace = (type, detail) => onTrace?.(type, detail);
  let sound = () => scene.sound;
  let duck = () => ({
    ...SOUND_DEFAULTS.duck,
    ...sound()?.duck,
  });
  let masterLevel = () => (muted ? 0 : sound()?.gain ?? SOUND_DEFAULTS.gain);

  let makeContext = () => {
    if (createContext) return createContext();
    let Context = globalThis.AudioContext || /** @type {any} */ (globalThis).webkitAudioContext;
    return Context ? new Context({ latencyHint: 'playback' }) : null;
  };

  /** The tracks and the source buses of the scene in use; a source with a place gets air, pan and distance gain. */
  let wire = () => {
    for (let { gain } of tracks.values()) gain.disconnect();
    for (let bus of buses.values()) bus.input.disconnect();
    tracks.clear();
    buses.clear();
    for (let track of sound()?.tracks ?? []) {
      let gain = ctx.createGain();
      let ducker = ctx.createGain();
      gain.gain.value = track.muted ? 0 : track.gain ?? 1;
      ducker.gain.value = track.duck && speaking ? track.duckGain ?? duck().gain : 1;
      gain.connect(ducker).connect(master);
      tracks.set(track.id, {
        gain,
        duck: ducker,
      });
    }
    for (let source of sound()?.sources ?? []) {
      let out = tracks.get(source.track)?.gain;
      if (!out) continue;
      if (!source.at && source.bind === undefined) {
        let input = ctx.createGain();
        input.connect(out);
        buses.set(source.id, { input });
        continue;
      }
      let filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      let panner = ctx.createStereoPanner();
      let gain = ctx.createGain();
      filter.connect(panner).connect(gain).connect(out);
      buses.set(source.id, {
        input: filter,
        filter,
        panner,
        gain,
      });
    }
  };

  let build = () => {
    ctx = makeContext();
    if (!ctx) return false;
    master = ctx.createGain();
    master.gain.value = masterLevel();
    master.connect(ctx.destination);
    wire();
    return true;
  };

  /** Fetches and decodes the clips the scene in use names, each once: decoded already or on its way is not asked again. */
  let load = () => Promise.all((sound()?.clips ?? []).filter((clip) => !buffers.has(clip.id)).map((clip) => {
    if (!fetching.has(clip.id)) {
      fetching.set(clip.id, (async () => {
        let controller = new AbortController();
        pending.add(controller);
        let timer = globalThis.setTimeout(() => controller.abort(), 15000);
        let { signal } = controller;
        try {
          let decode = async () => {
            let response = await fetch(resolveAsset?.(clip.src) ?? new URL(clip.src, base), { signal });
            if (!response.ok) throw new Error(`HTTP ${response.status}`);
            return ctx.decodeAudioData(await response.arrayBuffer());
          };
          // decodeAudioData itself cannot be aborted. Ignore a late decode.
          let timeout = new Promise((_, reject) => {
            signal.addEventListener('abort', () => reject(new Error('Clip load timed out')), { once: true });
          });
          let buffer = await Promise.race([decode(), timeout]);
          if (!disposed) {
            buffers.set(clip.id, buffer);
            decoded.add(clip.id);
          }
        } catch (error) {
          if (!disposed) trace('clip-error', {
            clip: clip.id,
            message: String(error?.message ?? error),
          });
        } finally {
          globalThis.clearTimeout(timer);
          pending.delete(controller);
          fetching.delete(clip.id);
        }
      })());
    }
    return fetching.get(clip.id);
  })).then(() => {});

  /** Makes the context and loads the clips once the sound is asked for and on; resolves when they are decoded. */
  let start = () => {
    if (disposed || !wanted || muted) return Promise.resolve();
    if (!ctx && !build()) return Promise.resolve();
    master.gain.setTargetAtTime(masterLevel(), ctx.currentTime, SMOOTH_S);
    if (live()) ctx.resume?.()?.catch(() => {});
    return load();
  };

  let stopVoice = (voice, seconds = STOP_S) => {
    let now = ctx.currentTime;
    if (voice.at > now) {
      voice.node.stop(now);
      return;
    }
    voice.gain.gain.cancelScheduledValues(now);
    voice.gain.gain.setValueAtTime(voice.gain.gain.value, now);
    voice.gain.gain.linearRampToValueAtTime(0, now + seconds);
    try {
      voice.node.stop(now + seconds + 0.01);
    } catch {}
  };

  /**
   * Starts a clip on a source's bus.
   *
   * @param {string} sourceId
   * @param {string} clipId
   * @param {{ at: number, gain: number, rate?: number, loop?: boolean, offsetS?: number, fadeS?: number }} play
   */
  let voice = (sourceId, clipId, { at, gain, rate = 1, loop = false, offsetS = 0, fadeS = 0 }) => {
    let buffer = buffers.get(clipId);
    let bus = buses.get(sourceId);
    if (!buffer || !bus) return null;
    let clip = sound().clips.find((item) => item.id === clipId);
    let node = ctx.createBufferSource();
    node.buffer = buffer;
    node.playbackRate.value = rate;
    let level = ctx.createGain();
    level.gain.setValueAtTime(fadeS ? 0 : gain, at);
    if (fadeS) level.gain.linearRampToValueAtTime(gain, at + fadeS);
    if (loop) {
      node.loop = true;
      node.loopStart = 0;
      // The clip's own length: an encoder's padding after it never plays.
      node.loopEnd = Math.min(buffer.duration, clip.durationMs / 1000);
    }
    node.connect(level).connect(bus.input);
    node.start(at, offsetS);
    let made = {
      node,
      gain: level,
      at,
    };
    trace('play', {
      source: sourceId,
      clip: clipId,
      at,
      gain,
      rate,
      loop,
      offsetS,
    });
    return made;
  };

  let shot = (sourceId, clipId, play) => {
    let made = voice(sourceId, clipId, play);
    if (!made) return;
    shots.add(made);
    made.node.onended = () => shots.delete(made);
  };

  /** Starts the loops that should sound and stops those that should not; keeps each one's level on its window's. */
  let reconcile = (frame) => {
    let heard = loopsAt(scene, frame.timeMs).filter(({ source }) => !sound().tracks.find((track) => track.id === source.track)?.muted);
    let wanted = new Map(heard.map(({ source, level }) => [source.id, {
      source,
      level,
    }]));
    for (let [id, running] of loops) {
      if (wanted.has(id)) continue;
      let source = sound()?.sources.find((item) => item.id === id);
      stopVoice(running, (source?.fadeOutMs ?? SOUND_DEFAULTS.fadeOutMs) / 1000);
      loops.delete(id);
    }
    for (let [id, { source, level }] of wanted) {
      let gain = (source.gain ?? 1) * level * (source.gainParameter === undefined ? 1 : parameterLevel(source.gainParameter));
      let running = loops.get(id);
      if (running) {
        running.gain.gain.setTargetAtTime(gain, ctx.currentTime, SMOOTH_S);
        continue;
      }
      let clip = sound().clips.find((item) => item.id === source.clips[0]);
      if (!clip || !buffers.has(clip.id)) continue;
      let made = voice(id, clip.id, {
        at: ctx.currentTime,
        gain,
        loop: true,
        offsetS: loopOffsetMs(scene, source, frame.elapsedMs, clip.durationMs) / 1000,
        fadeS: (source.fadeInMs ?? SOUND_DEFAULTS.fadeInMs) / 1000,
      });
      if (made) loops.set(id, made);
    }
  };

  /** Schedules the one-shots from where the last frame left off to a little ahead, pass by pass, at their times. */
  let schedule = (frame) => {
    // Predict only the contact time. A moving clock must never change a clip's pitch.
    let speed = Math.max(.1, frame.motionRate ?? 1);
    let to = frame.elapsedMs + Math.min(1, speed) * AHEAD_MS;
    let from = scheduledTo ?? frame.elapsedMs;
    let length = scene.durationMs;
    while (from < to) {
      let pass = scene.loop ? Math.floor(from / length) : 0;
      let offset = pass * length;
      let end = scene.loop ? Math.min(to, offset + length) : to;
      // Only revisit earlier cues in this pass after a halt or a decode. Never duplicate a scheduled voice.
      let first = scheduledTo === null || decoded.size ? 0 : from - offset;
      for (let play of soundPlaysBetween(scene, first, end - offset, pass)) {
        if (play.gain === 0) continue;
        let cue = play.atMs + offset;
        if (cue < from && scheduledTo !== null && !decoded.has(play.clip)) continue;
        let source = sound().sources.find((item) => item.id === play.source);
        if (!tracks.has(source.track) || sound().tracks.find((track) => track.id === source.track)?.muted) continue;
        let delay = (cue - frame.elapsedMs) / 1000;
        let offsetS = 0;
        if (cue < from && delay < 0) {
          if (source.at || source.bind !== undefined || source.trigger === 'random') continue;
          let buffer = buffers.get(play.clip);
          offsetS = -delay * play.rate;
          if (!buffer || buffer.duration / play.rate < BACKING_MIN_S || offsetS >= buffer.duration) continue;
        }
        shot(play.source, play.clip, {
          at: ctx.currentTime + Math.max(0, delay / speed),
          gain: play.gain,
          rate: play.rate,
          offsetS,
          fadeS: offsetS ? SMOOTH_S : 0,
        });
      }
      if (!scene.loop) break;
      from = end;
    }
    scheduledTo = Math.max(scheduledTo ?? to, to);
    decoded.clear();
  };

  /**
   * The strokes of each gesture source's actor, read from what its avatar drew: the greeting hand going up, then each
   * turn of its wrist, louder for a longer stroke. A gesture that is not played moves nothing, so it makes no sound.
   */
  let gestures = (frame) => {
    for (let source of sound()?.sources ?? []) {
      if (source.trigger !== 'gesture') continue;
      let values = frame.actor(source.bind)?.getRendererInfo?.().values;
      if (!values) continue;
      let wrist = values['arm.r.wave'] ?? 0;
      let up = (values['arm.r'] ?? 0) > RAISED;
      let seen = strokes.get(source.id) ?? {
        up,
        last: wrist,
        direction: 0,
        from: wrist,
      };
      let play = (share, reason) => {
        let pick = Math.floor(Math.random() * source.clips.length);
        shot(source.id, source.clips[pick], {
          at: ctx.currentTime,
          gain: (source.gain ?? 1) * Math.min(1, share),
          rate: 0.96 + Math.random() * 0.08,
        });
        trace('stroke', {
          source: source.id,
          reason,
          share,
        });
      };
      if (up && !seen.up) {
        play(1, 'raise');
        seen.from = wrist;
        seen.direction = 0;
      }
      let direction = Math.sign(wrist - seen.last);
      if (up && direction && seen.direction && direction !== seen.direction && Math.abs(seen.last - seen.from) >= STROKE_MIN) {
        play(Math.abs(seen.last - seen.from) / FULL_STROKE, 'stroke');
        seen.from = seen.last;
      }
      if (direction) seen.direction = direction;
      seen.last = wrist;
      seen.up = up;
      strokes.set(source.id, seen);
    }
  };

  /** Pan, gain and air of each placed source as the camera hears it now. */
  let place = (frame) => {
    let stage = scene.compositions[frame.composition].stage;
    for (let source of sound()?.sources ?? []) {
      let bus = buses.get(source.id);
      if (!bus?.panner) continue;
      let heard = hearing(sourcePoint(scene, frame.composition, source), frame.camera, stage, source.range);
      let now = ctx.currentTime;
      bus.panner.pan.setTargetAtTime(heard.pan, now, SMOOTH_S);
      bus.gain.gain.setTargetAtTime(heard.gain, now, SMOOTH_S);
      bus.filter.frequency.setTargetAtTime(heard.airHz, now, SMOOTH_S);
    }
  };

  /** Ducked tracks go down while a line is spoken and come back after it. */
  let ducking = (next) => {
    if (next === speaking) return;
    speaking = next;
    let { gain, attackMs, releaseMs } = duck();
    for (let track of sound()?.tracks ?? []) {
      if (!track.duck) continue;
      tracks.get(track.id)?.duck.gain.setTargetAtTime(speaking ? track.duckGain ?? gain : 1, ctx.currentTime, (speaking ? attackMs : releaseMs) / 3000);
    }
    trace('duck', {
      speaking,
    });
  };

  let halt = () => {
    if (!ctx) return;
    for (let running of loops.values()) stopVoice(running);
    for (let made of shots) stopVoice(made);
    loops.clear();
    shots.clear();
    strokes.clear();
    scheduledTo = null;
  };

  return {
    /**
     * Asks for the sound: makes the audio context and loads the clips. Call it from the reader's gesture (a click on
     * Play): browsers start sound only then. While muted nothing is made or fetched; `setMuted(false)`, from the click
     * that turns the sound on, starts it then. Resolves when the clips are decoded.
     */
    unlock() {
      wanted = true;
      return start();
    },
    unlocked: () => Boolean(ctx),
    /**
     * Mutes or unmutes the scene's sound at once; a muted scene schedules nothing and its context is suspended.
     * Unmuting a scene whose sound was asked for starts it as `unlock` does (call it from the reader's click).
     *
     * @param {boolean} next
     */
    setMuted(next) {
      muted = Boolean(next);
      if (!muted) return start();
      if (!ctx) return Promise.resolve();
      master.gain.setTargetAtTime(masterLevel(), ctx.currentTime, SMOOTH_S);
      halt();
      if (live()) globalThis.setTimeout(() => muted && ctx?.state === 'running' && ctx.suspend(), (STOP_S + 0.1) * 1000);
      return Promise.resolve();
    },
    muted: () => muted,
    /**
     * Moves the sound on to a frame of the player.
     *
     * @param {SceneSoundFrame} frame
     */
    step(frame) {
      if (!ctx || disposed) return;
      ducking(frame.speaking);
      if (muted || !frame.playing || (live() && ctx.state !== 'running')) {
        if (loops.size || shots.size) halt();
        return;
      }
      place(frame);
      reconcile(frame);
      schedule(frame);
      gestures(frame);
    },
    /** Stops every voice at once (pause, seek, a hidden page); the next playing frame starts what should sound. */
    halt,
    /**
     * Plays another version of the scene from the next frame: its tracks and sources are wired again and its new
     * clips load.
     *
     * @param {import('./format.js').SceneDocument} next
     */
    setScene(next) {
      halt();
      scene = next;
      if (!ctx) return;
      master.gain.setTargetAtTime(masterLevel(), ctx.currentTime, SMOOTH_S);
      wire();
      if (!muted) load();
    },
    /** What is going on, for checks: the context's state, voices sounding, clips decoded. */
    stats: () => ({
      state: ctx?.state ?? 'none',
      muted,
      loops: [...loops.keys()],
      shots: shots.size,
      clips: buffers.size,
      fetching: fetching.size,
    }),
    /** The audio context, once unlocked. */
    context: () => ctx,
    /** The output node every track goes through. */
    output: () => master,
    dispose() {
      if (disposed) return;
      halt();
      disposed = true;
      for (let controller of pending) controller.abort();
      for (let running of loops.values()) running.node.disconnect();
      master?.disconnect();
      if (live()) ctx?.close?.().catch(() => {});
      buffers.clear();
      decoded.clear();
      buses.clear();
      tracks.clear();
      ctx = null;
    },
  };
}
