// Browser integration for recording a compiled, audio-aligned tour.
import { fitNarrationTimings } from '../word-align.js';
import { createExportSpeechClock, createSoundRecorder, renderExportSounds } from './frame-export.js';
import { createMediaClock } from './clock.js';
import { createLiveVoiceAudio } from './live-voice.js';
import { createTourPlayer } from './player.js';
import { assertNoCollisions, buildTimeline, timingFromAlignedSequence } from './schedule.js';
import { createShowSoundscape } from './visual/soundscape.js';
import { watchPresenterCues } from './visual/soundscape-cues.js';
import { createTourPresenter } from './visual/tour-presenter.js';

const ALIGNMENT_VERSION = 'workspace-aligned-sequence-v3';
const MIN_MATCHED_WORDS = 0.8;
const ARM_SOUNDS = Object.freeze({ 'start-event': 'arm-out', 'retire-arm': 'arm-in' });
const activeRecordings = new WeakSet();
/** The live-voice narration of a tour's player, kept so a recording can switch it to the recorded lines. */
const liveVoices = new WeakMap();

function readRecording({ id, text }, entry) {
  const sequence = entry?.alignment;
  const durationMs = sequence?.media?.durationMs;
  if ((!entry?.live && (typeof entry?.url !== 'string' || !entry.url)) || sequence?.contractVersion !== ALIGNMENT_VERSION
    || !Number.isFinite(durationMs) || durationMs <= 0 || !Array.isArray(sequence.turns)) {
    throw new Error(`Narration "${id}" needs an audio URL and a measured ${ALIGNMENT_VERSION}`);
  }
  const words = sequence.turns.flatMap((turn) => turn.words ?? []);
  let end = 0;
  for (const word of words) {
    if (typeof word.text !== 'string' || !word.text.trim() || !Number.isFinite(word.startMs)
      || !Number.isFinite(word.endMs) || word.startMs < end
      || word.endMs <= word.startMs || word.endMs > durationMs) {
      throw new Error(`Narration "${id}" has invalid word timing`);
    }
    end = word.endMs;
  }
  if (!words.length) throw new Error(`Narration "${id}" has no measured words`);
  let timing = timingFromAlignedSequence(sequence);
  let locale = String(sequence.media.locale || 'en').split('-')[0];
  let fitted = fitNarrationTimings(text, timing.words, locale);
  if (fitted.matched < MIN_MATCHED_WORDS) {
    throw new Error(`Narration "${id}" does not match the script: ${Math.round(fitted.matched * 100)}% `
      + 'of its words were heard in the recording');
  }
  return { durationMs: timing.durationMs, words: fitted.words };
}

/**
 * Play a compiled ShowMD tour, using the same audio position for cues, captions and the robot.
 * Recordings are keyed by the narration turn ID in the compiled project.
 * @param {{
 *   project: object,
 *   recordings: Record<string, { url?: string, alignment: object, live?: boolean | { voice?: string } }>,
 *   anchor: Element,
 *   resolveTarget?: (id: string) => Element | null,
 *   resolveVisibleArea?: () => object | null,
 *   rig?: object,
 *   onClick?: (target: Element, event: object) => void,
 *   soundOptions?: object,
 *   onEvent?: (type: string, detail: object) => void,
 *   onPresenterError?: (error: unknown, event: object) => void,
 *   avatarAdapter?: object | null,
 *   robotPerforms?: ((turnId: string) => boolean) | null,
 *   onPerformer?: (performer: 'robot' | 'avatar', turnId: string) => void,
 *   together?: boolean,
 *   wandInk?: string,
 *   resolveWandScale?: () => number,
 *   marks?: 'turn' | 'keep',
 *   scrollAnchor?: ((target: Element) => Element | null) | null,
 * }} options A recording with `live` is spoken by the browser voice as the tour plays (`live.voice` names one of
 *   `speechSynthesis.getVoices()`), timed by its `alignment`; its `url`, if given, plays when the browser cannot
 *   speak and while the tour is recorded. `avatarAdapter` replaces the robot: the presenter's hand becomes a free wand, and the avatar is told
 *   about speech, state and each gesture (see `createAvatarBridge`). The robot's speech cloud goes with it, so the
 *   page shows captions itself from `player.subtitle()`. The page keeps owning the avatar and disposes it.
 *   With `robotPerforms` too, they take turns, one on stage at a time: the robot performs the turns the function
 *   returns true for, the avatar (with the wand) the others. At each change the leaving performer's marks are cleared
 *   and its overlay hidden, and `onPerformer` tells the page, which shows or hides its avatar. With `together`
 *   both stay on stage instead, each making the gestures of its own turns (the avatar with the wand): the avatar
 *   listens during the robot's turns and watches each control it shows, and the robot flies back to its rest point
 *   while the avatar has the stage, off the page it marks. The layer of the performer on stage lies
 *   over the other's, so a new mark is never drawn under an older one.
 *   `scrollAnchor` names what to bring into view for a target (see `createTourPresenter`).
 *   `wandInk` is a CSS colour for the marks the wand draws, so they read as the avatar's and not the robot's.
 *   `marks` is how long a mark stays: `turn` (the default with `together`) fades the marks of earlier turns out
 *   once the next turn makes its first gesture other than a scroll, so a question stays up until the answer
 *   starts showing; `keep` (the default otherwise) leaves them until the page scrolls.
 */
export function createNarratedTour({
  project, recordings, anchor, resolveTarget, resolveVisibleArea, rig = {}, soundOptions = {},
  onClick, onEvent, onPresenterError, avatarAdapter = null, robotPerforms = null, onPerformer, together = false,
  wandInk, resolveWandScale, marks = together ? 'turn' : 'keep', scrollAnchor, frameExport = false,
}) {
  const doc = anchor?.ownerDocument;
  if (!doc?.body || !anchor.isConnected) throw new TypeError('Connect a presenter anchor to the page first');
  const { turns } = buildTimeline(project);
  if (!turns.length) throw new Error('A narrated tour needs at least one narration turn');
  const timings = Object.fromEntries(turns.map((turn) => [turn.id, readRecording(turn, recordings?.[turn.id])]));
  const sources = Object.fromEntries(turns.map(({ id }) => [id, recordings[id].live ? `live:${id}` : recordings[id].url]));
  const liveLines = new Map(turns.filter(({ id }) => recordings[id].live).map(({ id }) => [sources[id], {
    words: timings[id].words,
    durationMs: timings[id].durationMs,
    lang: recordings[id].alignment.media.locale,
    voice: recordings[id].live.voice,
    recording: recordings[id].url ?? null,
  }]));
  const timeline = buildTimeline(project, { timings });
  assertNoCollisions(timeline);
  const view = doc.defaultView;
  const liveVoice = !frameExport && liveLines.size ? createLiveVoiceAudio({
    audio: doc.createElement('audio'),
    lines: liveLines,
    synth: view.speechSynthesis,
    createUtterance: (text) => new view.SpeechSynthesisUtterance(text),
  }) : null;
  const clock = frameExport ? createExportSpeechClock(timeline, () => view.performance.now()) : createMediaClock({
    timeline,
    sources,
    createAudio: () => liveVoice ?? doc.createElement('audio'),
  });
  const sound = frameExport ? createSoundRecorder(() => view.performance.now()) : createShowSoundscape(soundOptions);
  const duet = Boolean(avatarAdapter && robotPerforms);
  /** The narration clock as one of the two performers hears it: in a duet, only during its own turns. */
  const speechOf = (robot) => () => {
    const speech = clock.speechSnapshot();
    if (!duet || !speech) return speech;
    return Boolean(robotPerforms(speech.turnId)) === robot ? speech : null;
  };
  let player;
  const makePresenter = (robot) => createTourPresenter({
    document: doc,
    resolveTarget,
    visibleArea: resolveVisibleArea,
    animatedScroll: true,
    scrollAnchor,
    onClick(target, event) {
      sound.cue('click');
      onClick?.(target, event);
    },
    onError(error, event) {
      onPresenterError?.(error, event);
    },
    cursorOptions: robot ? {
      resolveHoseAnchor: () => anchor,
      presenterRig: {
        ...rig,
        onTrace(type, detail) {
          if (Object.hasOwn(ARM_SOUNDS, type)) {
            sound.cue(ARM_SOUNDS[type], { pan: detail?.arm === 0 ? -0.6 : 0.6 });
          }
          rig.onTrace?.(type, detail);
        },
        speechClock: speechOf(true),
        captionsFromClock: true,
        isPaused: () => !player?.state().playing,
        // Together, the robot waits while the avatar has the stage: its face counts the time.
        isWaiting: () => together && performer === 'avatar' && Boolean(player?.state().playing),
        onPlay: () => player?.play(),
      },
    } : {
      resolveHoseAnchor: () => null,
      presenterRig: null,
      hoseOptions: { ...WAND_HOSE_OPTIONS, resolveScale: resolveWandScale },
    },
  });
  const robotPresenter = !avatarAdapter || duet ? makePresenter(true) : null;
  const wandPresenter = avatarAdapter ? makePresenter(false) : null;
  if (wandPresenter && wandInk) wandPresenter.cursor.getOverlay()?.style.setProperty('--sn-presenter-marker', wandInk);
  const presenters = [robotPresenter, wandPresenter].filter(Boolean);
  let onStage = presenters[0];
  // Off stage, a performer's layer is hidden; together, it only rests, so its marks stay on the page.
  const setVisible = (presenter, visible) => {
    const overlay = presenter.cursor.getOverlay();
    if (together) presenter.cursor.setResting?.(!visible);
    else if (overlay) overlay.style.visibility = visible ? '' : 'hidden';
  };
  const held = createHeldTarget();
  let performer = null;
  let returnTimer = null;
  /** In a duet, brings the performer of a turn on stage and takes the other one off. */
  const enter = (turnId) => {
    if (!duet || !turnId) return;
    const next = robotPerforms(turnId) ? 'robot' : 'avatar';
    if (next === performer) return;
    performer = next;
    if (!together) {
      held.release();
      onStage.clear();
    }
    onStage = next === 'robot' ? robotPresenter : wandPresenter;
    // Together, the robot stays in view and the wand shows only in the avatar's hand. The performer on stage draws
    // on the top layer, over the other's marks.
    for (const presenter of presenters) {
      setVisible(presenter, presenter === onStage || (together && presenter === robotPresenter));
      const overlay = presenter.cursor.getOverlay();
      if (overlay) overlay.style.zIndex = String(presenter === onStage ? PRESENTER_LAYER_Z : PRESENTER_LAYER_Z - 1);
    }
    // Let the last gesture settle before leaving; a new robot turn cancels the return.
    if (together) {
      view.clearTimeout(returnTimer);
      returnTimer = null;
      robotPresenter?.cursor.setAway?.(false);
      if (next === 'avatar') {
        returnTimer = view.setTimeout(() => {
          returnTimer = null;
          robotPresenter?.cursor.setAway?.(true);
        }, 1200);
      }
    }
    onPerformer?.(next, turnId);
  };
  enter(turns[0].id);
  // With `marks: 'turn'`, the first gesture of a turn (a scroll aside: it erases marks itself once the page moves)
  // fades out what earlier turns drew, before it draws its own.
  let marksTurn = null;
  const retireMarks = (event) => {
    if (marks !== 'turn' || !event.turnId || event.turnId === marksTurn || event.kind === 'interaction:scroll') return;
    marksTurn = event.turnId;
    for (const each of presenters) each.cursor.fadeAccumulatedAnnotations?.();
  };
  const presenter = {
    perform(event, context) {
      enter(event.turnId);
      if (held.repeats(event)) return;
      retireMarks(event);
      onStage.perform(event, context);
    },
    clear() {
      held.release();
      for (const each of presenters) each.clear();
    },
    destroy() {
      for (const each of presenters) each.destroy();
    },
  };
  const watchers = presenters.map((each) => watchPresenterCues(
    each.cursor.getOverlay(),
    (kind, detail) => sound.cue(kind, detail),
    (kind, value, detail) => sound.sustain(kind, value, detail),
    (kind, detail) => sound.release(kind, detail),
  ));
  const bridge = createAvatarBridge({
    adapter: avatarAdapter,
    speechClock: speechOf(false),
    listens: () => duet && Boolean(robotPerforms(clock.speechSnapshot()?.turnId ?? '')),
    moodOf: () => timeline.turns.find((turn) => turn.id === clock.speechSnapshot()?.turnId)?.mood,
    resolveTarget,
  });
  player = createTourPlayer({
    project,
    timings,
    clock,
    presenter,
    rate: 1,
    onEvent(type, detail) {
      if (type === 'state') {
        sound.setPlaying(detail.state.playing);
        bridge.state(detail.state.playing);
      } else if (type === 'cue') {
        if (!duet || together || !robotPerforms(detail.event.turnId)) bridge.cue(detail.event);
      } else if (type === 'time') {
        enter(clock.speechSnapshot()?.turnId);
        bridge.time(detail.position);
      } else if (type === 'end') {
        bridge.end();
      }
      onEvent?.(type, detail);
    },
  });
  let disposed = false;
  const lifetime = new AbortController();
  // Marks are drawn in viewport space: once the page moves, they point at nothing. The tour's own scrolls erase them
  // in the presenter; here the viewer's scrolling (a wheel, touch, key or scrollbar drag a moment before the scroll)
  // erases every performer's marks, while the late `scroll` event of a tour scroll that has already ended does not
  // wipe a mark just drawn.
  let viewerInputAt = -Infinity;
  const noteInput = () => { viewerInputAt = view.performance?.now?.() ?? Date.now(); };
  for (const type of ['wheel', 'touchmove', 'keydown', 'pointerdown']) {
    doc.addEventListener(type, noteInput, { capture: true, passive: true, signal: lifetime.signal });
  }
  doc.addEventListener('scroll', () => {
    if ((view.performance?.now?.() ?? Date.now()) - viewerInputAt > 800) return;
    held.release();
    for (const each of presenters) each.cursor.clearAccumulatedAnnotations?.();
  }, { capture: true, passive: true, signal: lifetime.signal });
  if (liveVoice) liveVoices.set(player, { audio: liveVoice, silent: [...liveLines.values()].some((line) => !line.recording) });
  return {
    player,
    ...(frameExport && { exportSounds: () => renderExportSounds(sound.events, Math.max(...timeline.turns.map((turn) => turn.startMs + turn.durationMs)) + 1000, soundOptions) }),
    ...(frameExport && { exportAudio: timeline.turns.map(({ id, startMs, durationMs }) => {
      const url = recordings[id].url;
      if (!url) throw new Error(`Frame export needs a recorded clip for "${id}"`);
      return { url: new URL(url, doc.baseURI).href, startMs, durationMs };
    }) }),
    cursor: presenters[0].cursor,
    getSpeechClock: () => clock.speechSnapshot(),
    get signal() { return lifetime.signal; },
    destroy() {
      if (disposed) return;
      disposed = true;
      view.clearTimeout(returnTimer);
      lifetime.abort(new Error('The narrated tour was destroyed'));
      player.destroy();
      clock.destroy();
      for (const stop of watchers) stop();
      presenter.destroy();
      sound.dispose();
      bridge.dispose();
    },
  };
}

/** Gestures that lead the viewer's eyes to their target and leave them there. */
const HOLDING = new Set(['focus:frame', 'interaction:select', 'annotation']);

/**
 * Remembers where the last gesture led the viewer, so that a focus frame is not drawn on the same target again: the
 * viewer is already looking at it.
 */
export function createHeldTarget() {
  let held = null;
  return {
    /** @param {{ kind: string, targetId?: string | null }} event */
    repeats(event) {
      if (event.kind === 'focus:frame' && held !== null && held === event.targetId) return true;
      held = HOLDING.has(event.kind) ? event.targetId ?? null : null;
      return false;
    },
    release() {
      held = null;
    },
  };
}

/** The z-index of a presenter's layer (`robla/player/visual` cursor overlay). */
const PRESENTER_LAYER_Z = 2147483646;
const WAND_HOSE_OPTIONS = Object.freeze({ wandLength: 108, sagScale: 0 });

/** Timeline cue kinds in the gesture vocabulary of the `robla/lesson` avatar contract; other cues are not gestures. */
const AVATAR_CUE_TYPES = Object.freeze({
  'interaction:scroll': 'scroll',
  'focus:frame': 'focus',
  'interaction:click': 'click',
  'interaction:select': 'select',
  annotation: 'marker',
});

/**
 * Connects a tour to an external avatar (the `avatarAdapter` contract of `robla/lesson`): the avatar gets the speech
 * clock, the state of playback and each gesture (`scroll`, `focus`, `click`, `select`, `marker`) with the control it
 * points at, then `onCueEnd` once the gesture's time is over. The page owns the avatar: the bridge never disposes it.
 * Adapter failures never stop the tour.
 * @param {{
 *   adapter: null | { setState?: Function, setSpeechClock?: Function, onCue?: Function, onCueEnd?: Function },
 *   speechClock: () => object,
 *   resolveTarget?: (id: string) => Element | null,
 *   listens?: () => boolean,
 * }} options `listens` is true while someone else speaks the narration: the avatar then listens. `moodOf` names the
 *   state of the avatar's own line (the scene's `mood`), in place of `speaking`.
 */
export function createAvatarBridge({ adapter, speechClock, resolveTarget = () => null, listens = () => false, moodOf = () => null }) {
  let active = null;
  let playing = false;
  let mood = 'idle';
  const call = (name, ...args) => {
    try { adapter?.[name]?.(...args); } catch { /* an avatar that fails does not stop the tour */ }
  };
  const end = () => {
    if (active === null) return;
    const { type } = active;
    active = null;
    call('onCueEnd', { type });
  };
  call('setSpeechClock', speechClock);
  call('setState', mood);
  const settle = () => {
    const next = !playing ? 'idle' : listens() ? 'listening' : moodOf() || 'speaking';
    if (next === mood) return;
    mood = next;
    call('setState', next);
  };
  return {
    state(next) {
      playing = next;
      settle();
    },
    cue(event) {
      const type = AVATAR_CUE_TYPES[event.kind];
      if (!type) return;
      end();
      const element = event.targetId ? resolveTarget(event.targetId) : null;
      const annotation = event.cue?.annotation ?? {};
      active = { type, endMs: event.endMs };
      call('onCue', {
        type,
        element,
        rect: element?.getBoundingClientRect?.() ?? null,
        shape: annotation.marker ?? '',
        label: annotation.label ?? '',
        quote: event.cue?.quote ?? event.refinements?.quote ?? annotation.quote ?? '',
      });
    },
    /** The playback position: a gesture whose time is over ends. */
    time(positionMs) {
      settle();
      if (active && Number.isFinite(active.endMs) && positionMs >= active.endMs) end();
    },
    end,
    dispose() {
      end();
      call('setState', 'idle');
    },
  };
}

function captureTab() {
  const devices = globalThis.navigator?.mediaDevices;
  if (!devices?.getDisplayMedia) throw new Error('This browser cannot record a tab with audio');
  return devices.getDisplayMedia({
    video: { displaySurface: 'browser' },
    audio: true,
    preferCurrentTab: true,
  });
}

function capturePlayback(player, recorder, stream, signals) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    const cleanups = [];
    let ended = false;
    let failure;
    const listen = (target, type, fn) => {
      target.addEventListener(type, fn);
      cleanups.push(() => target.removeEventListener(type, fn));
    };
    const settle = () => {
      for (const cleanup of cleanups) cleanup();
      if (failure) reject(failure);
      else if (!ended || !chunks.length) reject(new Error('The recording ended before the tour completed'));
      else resolve(new Blob(chunks, { type: recorder.mimeType || chunks[0].type }));
    };
    const stop = (error) => {
      failure ??= error;
      if (recorder.state !== 'inactive') recorder.stop();
      // MediaRecorder stops asynchronously; the final dataavailable precedes stop.
    };

    listen(recorder, 'dataavailable', ({ data }) => { if (data?.size) chunks.push(data); });
    listen(recorder, 'stop', settle);
    listen(recorder, 'error', (event) => stop(event.error ?? new Error('Tab recording failed')));
    for (const track of stream.getTracks()) {
      listen(track, 'ended', () => {
        if (!ended) stop(new Error('Tab capture stopped before the tour completed'));
      });
    }
    for (const signal of signals) {
      listen(signal, 'abort', () => stop(signal.reason ?? new Error('Tour recording was cancelled')));
    }
    cleanups.push(player.subscribe(({ type, message }) => {
      if (type === 'end') {
        ended = true;
        stop();
      } else if (type === 'blocked' || type === 'error') {
        stop(new Error(message || 'The browser blocked narration playback'));
      }
    }));

    try {
      recorder.start();
      if (player.state().position !== 0) player.seek(0);
      player.play();
    } catch (error) {
      if (recorder.state !== 'inactive') stop(error);
      else {
        failure = error;
        settle();
      }
    }
  });
}

/**
 * From a user gesture, select the current tab with tab audio enabled. Captured tracks
 * are owned by this operation and stopped even on error. Returns the browser's video Blob.
 * @param {ReturnType<typeof createNarratedTour>} tour
 * @param {{ signal?: AbortSignal, mimeType?: string, capture?: () => Promise<MediaStream> }} [options]
 */
export async function recordNarratedTour(tour, { signal, mimeType, capture = captureTab } = {}) {
  const { player } = tour;
  const signals = [tour.signal, signal].filter(Boolean);
  for (const current of signals) current.throwIfAborted();
  if (activeRecordings.has(tour) || player.state().playing) {
    throw new Error('Stop playback before starting a new recording');
  }
  if (typeof globalThis.MediaRecorder !== 'function') throw new Error('MediaRecorder is unavailable');
  const live = liveVoices.get(player);
  if (live?.silent) throw new Error('A tab recording cannot hear the browser voice: give every live line a recording url');
  activeRecordings.add(tour);
  // The captured tab does not carry the browser voice, so the video takes the live lines from their recordings.
  live?.audio.useRecordings(true);
  let stream;
  try {
    stream = await capture();
    for (const current of signals) current.throwIfAborted();
    const video = stream.getVideoTracks().find((track) => track.readyState === 'live');
    const hasAudio = stream.getAudioTracks().some((track) => track.readyState === 'live');
    const surface = video?.getSettings?.().displaySurface;
    if (!video || !hasAudio || (surface && surface !== 'browser')) {
      throw new Error('Select the current browser tab and enable tab audio');
    }
    if (player.state().playing) throw new Error('Playback started while selecting a tab');
    const recorder = new globalThis.MediaRecorder(stream, mimeType ? { mimeType } : {});
    return await capturePlayback(player, recorder, stream, signals);
  } finally {
    if (stream) for (const track of stream.getTracks()) track.stop();
    player.pause();
    live?.audio.useRecordings(false);
    activeRecordings.delete(tour);
  }
}
