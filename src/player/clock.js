/**
 * Media clock for recorded narration (`audio` and pre-rendered TTS).
 *
 * One media element plays the narration turns in order. The tour position is
 * the current turn's start plus the element's `currentTime`, so the presentation
 * follows the real audio, not an estimate. A turn's lead-in (`leadInMs`, the
 * scene setup before its narration) runs by wall time before its clip starts.
 *
 * When the last clip ends but the timeline still has cues (a cue after the last
 * turn), the clock keeps the position moving by wall time until the timeline ends.
 * When the browser blocks playback, `onBlocked` fires so the player can pause.
 * Browser APIs only; no Node imports.
 */

/** @returns {{ src: string, currentTime: number, playbackRate: number, play: () => unknown, pause: () => void, addEventListener: Function }} */
function defaultAudio() {
  return new globalThis.Audio();
}

const defaultNow = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());

/**
 * @param {{
 *   timeline: { turns: { id: string, startMs: number, leadInMs?: number, durationMs: number, words?: Array<{ text: string, startMs: number, endMs: number }> }[], durationMs: number },
 *   sources: Record<string, string>,
 *   createAudio?: () => any,
 *   now?: () => number,
 *   onBlocked?: (error: unknown) => void,
 * }} options `sources` maps every turn id to the clip URL that narrates it
 */
export function createMediaClock({
  timeline,
  sources,
  createAudio = defaultAudio,
  now = defaultNow,
  onBlocked = null,
} = {}) {
  const turns = timeline.turns;
  const missing = turns.filter((turn) => !sources?.[turn.id]).map((turn) => turn.id);
  if (missing.length) throw new Error(`media clock has no audio source for turns: ${missing.join(', ')}`);

  const audio = createAudio();
  let index = -1;
  let playing = false;
  let rate = 1;
  let onEnded = null;
  let playAttempt = 0;
  // After the last clip ends: where the tail starts (timeline ms) and the wall time it started at.
  let tail = null;
  // Before a clip with a lead-in starts: the position it started from and the wall time.
  let lead = null;

  const turnIndexAt = (ms) => {
    let found = 0;
    for (let i = 0; i < turns.length; i += 1) {
      if (turns[i].startMs - (turns[i].leadInMs ?? 0) <= ms) found = i;
    }
    return found;
  };

  const load = (next, offsetMs) => {
    tail = null;
    if (next !== index) {
      index = next;
      // An element given with its clip loaded already keeps it, instead of loading it again.
      if (audio.src !== sources[turns[next].id]) audio.src = sources[turns[next].id];
      audio.playbackRate = rate;
    }
    audio.currentTime = Math.max(0, offsetMs) / 1000;
    lead = offsetMs < 0 ? { fromMs: turns[next].startMs + offsetMs, at: now() } : null;
    if (lead) audio.pause();
  };

  const leadPosition = () => lead.fromMs + (playing ? Math.max(0, (now() - lead.at) * rate) : 0);

  const startAudio = () => {
    if (lead) return;
    const attempt = ++playAttempt;
    const result = audio.play();
    if (result && typeof result.catch === 'function') {
      result.catch((error) => {
        if (attempt !== playAttempt || !playing) return;
        playing = false;
        tail = null;
        onBlocked?.(error);
      });
    }
  };

  const handleEnded = () => {
    if (!playing) return;
    if (index + 1 < turns.length) {
      load(index + 1, -(turns[index + 1].leadInMs ?? 0));
      startAudio();
      return;
    }
    const last = turns[index];
    tail = { fromMs: last.startMs + last.durationMs, at: now() };
    onEnded?.();
  };
  const handleError = () => {
    if (!playing || !audio.error) return;
    playing = false;
    tail = null;
    onBlocked?.(new Error(audio.error.message || 'Recorded narration could not be played'));
  };
  audio.addEventListener('ended', handleEnded);
  audio.addEventListener('error', handleError);

  return {
    /** Position on the tour timeline, in ms. */
    position() {
      if (index < 0) return 0;
      if (tail) {
        return Math.min(timeline.durationMs, tail.fromMs + Math.max(0, (now() - tail.at) * rate));
      }
      const turn = turns[index];
      if (lead) {
        const at = leadPosition();
        if (at < turn.startMs) return at;
        lead = null;
        startAudio();
        return turn.startMs;
      }
      return turn.startMs + Math.min(turn.durationMs, audio.currentTime * 1000);
    },

    /** The same media position and aligned words used to dispatch tour cues. */
    speechSnapshot() {
      if (index < 0 || tail) return null;
      const turn = turns[index];
      return {
        turnId: turn.id,
        words: turn.words ?? [],
        positionMs: this.position(),
        playing: playing && !lead && !audio.paused && !audio.seeking && !audio.ended
          && (audio.readyState ?? 3) >= 3,
      };
    },

    /** Starts playback from a tour position. */
    start(ms) {
      const next = turnIndexAt(ms);
      playing = true;
      load(next, ms - turns[next].startMs);
      startAudio();
    },

    stop() {
      playAttempt += 1;
      if (lead) lead = { fromMs: leadPosition(), at: now() };
      playing = false;
      tail = null;
      audio.pause();
    },

    /** Moves to a tour position; keeps playing if the clock was playing. */
    seek(ms) {
      const target = Math.max(0, Math.min(timeline.durationMs, Number(ms) || 0));
      const next = turnIndexAt(target);
      const silent = next !== index || lead !== null;
      load(next, target - turns[next].startMs);
      if (playing && silent) startAudio();
    },

    setRate(nextRate) {
      if (tail) {
        // Keep the tail position continuous when the rate changes.
        const at = this.position();
        rate = nextRate;
        tail = { fromMs: at, at: now() };
      } else {
        if (lead) lead = { fromMs: leadPosition(), at: now() };
        rate = nextRate;
      }
      audio.playbackRate = nextRate;
    },

    /** Called once when the last clip ends. */
    onEnded(callback) {
      onEnded = callback;
    },

    /** Called when the browser refuses to play (for example, autoplay policy). */
    onBlocked(callback) {
      onBlocked = callback;
    },

    destroy() {
      playAttempt += 1;
      playing = false;
      tail = null;
      audio.pause();
      audio.removeEventListener?.('ended', handleEnded);
      audio.removeEventListener?.('error', handleError);
      onEnded = null;
      onBlocked = null;
    },
  };
}

/**
 * Media clock for a continuous track, as a song: one element plays it whole, and the tour position is the element's
 * own `currentTime`, so the presentation can not drift from what is heard. When the track ends before the timeline
 * does, the position keeps moving by wall time. Browser APIs only.
 * @param {{
 *   timeline: { turns: { id: string, startMs: number, durationMs: number, words?: object[] }[], durationMs: number },
 *   url: string,
 *   endMs: number,
 *   createAudio?: () => any,
 *   now?: () => number,
 *   onBlocked?: (error: unknown) => void,
 * }} options `endMs` is the length of the track
 */
export function createTrackClock({
  timeline,
  url,
  endMs,
  createAudio = defaultAudio,
  now = defaultNow,
  onBlocked = null,
}) {
  let audio = createAudio();
  audio.preload = 'auto';
  audio.src = url;
  let loaded = false;
  let playing = false;
  let rate = 1;
  let onEnded = null;
  let playAttempt = 0;
  let tail = null;

  let position = () => {
    if (!loaded) return 0;
    if (tail) {
      let moved = playing ? Math.max(0, (now() - tail.at) * rate) : 0;
      return Math.min(timeline.durationMs, tail.fromMs + moved);
    }
    return Math.min(endMs, audio.currentTime * 1000);
  };

  let startAudio = () => {
    let attempt = ++playAttempt;
    let result = audio.play();
    if (result && typeof result.catch === 'function') {
      result.catch((error) => {
        if (attempt !== playAttempt || !playing) return;
        playing = false;
        onBlocked?.(error);
      });
    }
  };

  let seek = (ms) => {
    let target = Math.max(0, Math.min(timeline.durationMs, Number(ms) || 0));
    loaded = true;
    if (target >= endMs) {
      tail = { fromMs: target, at: now() };
      audio.pause();
      return;
    }
    tail = null;
    audio.currentTime = target / 1000;
    if (playing && audio.paused) startAudio();
  };

  let handleEnded = () => {
    if (!playing) return;
    tail = { fromMs: endMs, at: now() };
    onEnded?.();
  };
  let handleError = () => {
    if (!playing || !audio.error) return;
    playing = false;
    onBlocked?.(new Error(audio.error.message || 'The track could not be played'));
  };
  audio.addEventListener('ended', handleEnded);
  audio.addEventListener('error', handleError);

  return {
    position,

    speechSnapshot() {
      if (!loaded || tail) return null;
      let positionMs = position();
      let turn = timeline.turns.find((item) => positionMs < item.startMs + item.durationMs) ?? timeline.turns.at(-1);
      return {
        turnId: turn.id,
        words: turn.words ?? [],
        positionMs,
        playing: playing && !audio.paused && !audio.seeking && !audio.ended && (audio.readyState ?? 3) >= 3,
      };
    },

    start(ms) {
      seek(ms);
      playing = true;
      if (tail) tail.at = now();
      else startAudio();
    },

    stop() {
      playAttempt += 1;
      if (tail) tail = { fromMs: position(), at: now() };
      playing = false;
      audio.pause();
    },

    seek,

    setRate(nextRate) {
      if (tail) tail = { fromMs: position(), at: now() };
      rate = nextRate;
      audio.playbackRate = nextRate;
    },

    onEnded(callback) {
      onEnded = callback;
    },

    onBlocked(callback) {
      onBlocked = callback;
    },

    destroy() {
      playAttempt += 1;
      playing = false;
      audio.pause();
      audio.removeEventListener?.('ended', handleEnded);
      audio.removeEventListener?.('error', handleError);
      onEnded = null;
      onBlocked = null;
    },
  };
}
