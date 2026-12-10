/**
 * Headless tour player: transport clock, event dispatch, seeking and rate.
 * No DOM access here. Presentation is delegated to `presenter` and `onEvent`.
 */
import { createTrackClock } from './clock.js';
import { buildTimeline } from './schedule.js';

export const PLAYBACK_RATES = Object.freeze([1, 1.3, 1.5, 2]);

/**
 * @typedef {{
 *   now: () => number,
 *   requestFrame: (callback: () => void) => unknown,
 *   cancelFrame: (handle: unknown) => void,
 * }} PlayerDriver
 *
 * @typedef {{
 *   perform: (event: object, context: { player: object }) => void,
 *   clear: () => void,
 * }} Presenter
 *
 * @typedef {{
 *   project: object,
 *   presenter?: Presenter | null,
 *   onEvent?: (type: string, detail: object) => void,
 *   driver?: PlayerDriver,
 *   wordsPerMinute?: number,
 *   rate?: number,
 *   clock?: MediaClock | null,
 *   branchClocks?: Record<string, MediaClock>,
 *   timings?: Record<string, object>,
 *   handOf?: (turn: object) => string,
 * }} TourPlayerOptions
 *
 * @typedef {{
 *   position: () => number,
 *   start: (ms: number) => void,
 *   stop: () => void,
 *   seek: (ms: number) => void,
 *   setRate: (rate: number) => void,
 *   onEnded: (callback: () => void) => void,
 *   destroy: () => void,
 * }} MediaClock
 */

/** @returns {PlayerDriver} */
export function browserDriver() {
  return {
    now: () => (typeof performance !== 'undefined' ? performance.now() : Date.now()),
    requestFrame: (callback) => (typeof requestAnimationFrame === 'function'
      ? requestAnimationFrame(callback)
      : setTimeout(callback, 16)),
    cancelFrame: (handle) => (typeof cancelAnimationFrame === 'function'
      ? cancelAnimationFrame(handle)
      : clearTimeout(handle)),
  };
}

/**
 * @param {TourPlayerOptions} options
 */
export function createTourPlayer(options) {
  const driver = options.driver ?? browserDriver();
  let timeline = buildTimeline(options.project, {
    wordsPerMinute: options.wordsPerMinute,
    timings: options.timings,
    handOf: options.handOf,
  });
  // With a media clock, the position comes from the recorded audio; the frame loop only reads it.
  let clock = options.clock ?? (options.project.track && globalThis.Audio
    ? createTrackClock({ timeline, url: options.project.track.url, endMs: options.project.track.durationMs })
    : null);
  const listeners = new Set();
  const emit = (type, detail = {}) => {
    options.onEvent?.(type, detail);
    for (const listener of listeners) listener({ type, ...detail });
  };

  let playing = false;
  let rate = PLAYBACK_RATES.includes(options.rate) ? options.rate : PLAYBACK_RATES[options.project.track ? 0 : 1];
  let baseMs = 0;
  let anchorNow = 0;
  let frame = null;
  let nextEvent = 0;
  let branchReturn = null;

  const elapsedNow = () => {
    if (!playing) return baseMs;
    if (clock) return clock.position();
    return baseMs + (driver.now() - anchorNow) * rate;
  };

  const currentTurn = (ms) => timeline.turns.find((turn) => ms >= turn.startMs && ms < turn.startMs + turn.durationMs)
    ?? (ms >= timeline.durationMs ? timeline.turns[timeline.turns.length - 1] ?? null : null);

  const currentWord = (ms) => {
    const turn = currentTurn(ms);
    if (!turn) return null;
    return turn.words.find((word) => ms >= word.startMs && ms < word.endMs) ?? null;
  };

  const activeEvents = (ms) => timeline.events.filter((event) => ms >= event.startMs && ms < event.endMs);

  // Every cue goes to the presenter; each presenter decides which kinds it draws.
  const dispatch = (event) => {
    options.presenter?.perform(event, { player: api });
    emit('cue', { event });
  };

  const syncTo = (ms) => {
    // Re-fire only the cues that are active at the new position; skip the past.
    options.presenter?.clear();
    nextEvent = timeline.events.findIndex((event) => event.startMs > ms);
    if (nextEvent < 0) nextEvent = timeline.events.length;
    for (const event of activeEvents(ms)) dispatch(event);
  };

  const returnFromBranch = () => {
    if (!branchReturn) return;
    clock?.stop();
    const saved = branchReturn;
    branchReturn = null;
    timeline = saved.timeline;
    clock = saved.clock;
    baseMs = saved.position;
    playing = false;
    clock?.seek(baseMs);
    options.presenter?.clear();
    nextEvent = timeline.events.findIndex((event) => event.startMs >= baseMs);
    if (nextEvent < 0) nextEvent = timeline.events.length;
    emit('branch-return', { branchId: saved.branchId, position: baseMs });
    emit('time', { position: baseMs });
    emit('state', { state: api.state() });
  };

  const tick = () => {
    frame = null;
    if (!playing) return;
    const ms = Math.min(elapsedNow(), timeline.durationMs);
    // Dispatch everything due before the end check, so cues that start near the end still run.
    while (nextEvent < timeline.events.length && timeline.events[nextEvent].startMs <= ms) {
      dispatch(timeline.events[nextEvent]);
      nextEvent += 1;
    }
    if (ms >= timeline.durationMs) {
      baseMs = timeline.durationMs;
      playing = false;
      clock?.stop();
      if (branchReturn) {
        returnFromBranch();
        return;
      }
      emit('time', { position: baseMs });
      emit('end', { position: baseMs });
      emit('state', { state: api.state() });
      return;
    }
    emit('time', { position: ms });
    frame = driver.requestFrame(tick);
  };

  const api = {
    get timeline() {
      return timeline;
    },

    play() {
      if (playing) return;
      if (baseMs >= timeline.durationMs) {
        baseMs = 0;
        emit('seek', { position: 0 });
        syncTo(0);
      }
      playing = true;
      anchorNow = driver.now();
      if (clock) clock.start(baseMs);
      emit('state', { state: api.state() });
      frame = driver.requestFrame(tick);
    },

    pause() {
      if (!playing) return;
      baseMs = elapsedNow();
      playing = false;
      clock?.stop();
      if (frame !== null) driver.cancelFrame(frame);
      frame = null;
      emit('state', { state: api.state() });
    },

    toggle() {
      if (playing) api.pause();
      else api.play();
    },

    enterBranch(branchId) {
      if (branchReturn) throw new Error('A tour branch is already active');
      const parentTurn = currentTurn(elapsedNow());
      const branch = parentTurn && timeline.branches[parentTurn.id];
      if (!branch || branch.id !== String(branchId)) {
        throw new RangeError(`Branch "${branchId}" is not available from the current turn`);
      }
      const nextTurn = timeline.turns[timeline.turns.indexOf(parentTurn) + 1];
      const position = nextTurn ? nextTurn.startMs - nextTurn.leadInMs : timeline.durationMs;
      const branchTimeline = buildTimeline(options.project, {
        wordsPerMinute: options.wordsPerMinute,
        timings: options.timings,
        handOf: options.handOf,
        branchId,
      });
      if (playing) api.pause();
      const savedTimeline = timeline;
      const savedClock = clock;
      branchReturn = { branchId: String(branchId), position, timeline: savedTimeline, clock: savedClock };
      timeline = branchTimeline;
      clock = options.branchClocks?.[branchId] ?? null;
      clock?.setRate(rate);
      baseMs = 0;
      syncTo(0);
      emit('branch-enter', { branchId: String(branchId), label: branch.label });
      api.play();
    },

    returnFromBranch,

    /** Seeks to a position in ms (clamped to the tour). */
    seek(ms) {
      const target = Math.max(0, Math.min(timeline.durationMs, Number(ms) || 0));
      baseMs = target;
      if (playing) anchorNow = driver.now();
      clock?.seek(target);
      emit('seek', { position: target });
      syncTo(target);
      emit('time', { position: target });
    },

    /** Jumps to the start of the next (+1) or previous (-1) narration turn. */
    seekTurn(direction) {
      const position = elapsedNow();
      const turns = timeline.turns;
      if (direction > 0) {
        const next = turns.find((turn) => turn.startMs - turn.leadInMs > position + 1);
        api.seek(next ? next.startMs - next.leadInMs : timeline.durationMs);
      } else {
        const currentIndex = turns.findLastIndex((turn) => Math.max(0, turn.startMs - turn.leadInMs) <= position);
        const previous = turns[Math.max(0, currentIndex - 1)];
        api.seek(previous ? previous.startMs - previous.leadInMs : 0);
      }
    },

    setRate(nextRate) {
      if (!PLAYBACK_RATES.includes(nextRate)) throw new RangeError(`unsupported rate ${nextRate}`);
      if (playing) {
        baseMs = elapsedNow();
        anchorNow = driver.now();
      }
      rate = nextRate;
      clock?.setRate(nextRate);
      emit('state', { state: api.state() });
    },

    state() {
      const position = elapsedNow();
      return {
        playing,
        rate,
        position,
        duration: timeline.durationMs,
        turn: currentTurn(position)?.id ?? null,
        word: currentWord(position)?.text ?? null,
      };
    },

    /** Returns the current turn's text and word highlight for the subtitle view. */
    subtitle() {
      const position = elapsedNow();
      const turn = currentTurn(position);
      if (!turn) return { turn: null, text: '', words: [], wordIndex: -1 };
      const wordIndex = turn.words.findIndex((word) => position >= word.startMs && position < word.endMs);
      // Words come from the timing source (estimate or aligned audio), so the highlight index always matches.
      return { turn: turn.id, text: turn.text, words: turn.words.map((word) => word.text), wordIndex };
    },

    /**
     * The speech clock of the line being spoken, for lip-sync (`setSpeechClock` of an avatar): its turn, words and
     * the position, or null between lines. A media clock answers itself, since it knows when its audio is heard.
     */
    speech() {
      if (clock?.speechSnapshot) return clock.speechSnapshot();
      const position = elapsedNow();
      const turn = timeline.turns.find((item) => position >= item.startMs && position < item.startMs + item.durationMs);
      return turn ? { turnId: turn.id, words: turn.words, positionMs: position, playing } : null;
    },

    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },

    destroy() {
      if (frame !== null) driver.cancelFrame(frame);
      frame = null;
      playing = false;
      clock?.stop();
      options.presenter?.clear();
      listeners.clear();
    },
  };

  // Autoplay or voice errors from the clock stop the tour instead of leaving it "playing" in silence.
  // The clock starts at its own default rate; push the player's rate so the audio matches the panel.
  clock?.setRate(rate);

  // NotAllowedError is the autoplay policy; anything else is a source or decoder failure.
  clock?.onBlocked?.((error) => {
    if (!playing) return;
    api.pause();
    if (error?.name === 'NotAllowedError') emit('blocked', {});
    else emit('error', { name: error?.name ?? 'Error', message: error?.message ?? '' });
  });

  return api;
}
