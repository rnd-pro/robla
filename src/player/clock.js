/**
 * Media clock for recorded narration (`audio` and pre-rendered TTS).
 *
 * One media element plays the narration turns in order. The tour position is
 * the current turn's start plus the element's `currentTime`, so the presentation
 * follows the real audio, not an estimate.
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
 *   timeline: { turns: { id: string, startMs: number, durationMs: number }[], durationMs: number },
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
  // After the last clip ends: where the tail starts (timeline ms) and the wall time it started at.
  let tail = null;

  const turnIndexAt = (ms) => {
    let found = 0;
    for (let i = 0; i < turns.length; i += 1) {
      if (turns[i].startMs <= ms) found = i;
    }
    return found;
  };

  const load = (next, offsetMs) => {
    tail = null;
    if (next !== index) {
      index = next;
      audio.src = sources[turns[next].id];
      audio.playbackRate = rate;
    }
    audio.currentTime = Math.max(0, offsetMs) / 1000;
  };

  const startAudio = () => {
    const result = audio.play();
    if (result && typeof result.catch === 'function') {
      result.catch((error) => {
        playing = false;
        tail = null;
        onBlocked?.(error);
      });
    }
  };

  audio.addEventListener('ended', () => {
    if (!playing) return;
    if (index + 1 < turns.length) {
      load(index + 1, 0);
      startAudio();
      return;
    }
    const last = turns[index];
    tail = { fromMs: last.startMs + last.durationMs, at: now() };
    onEnded?.();
  });

  return {
    /** Position on the tour timeline, in ms. */
    position() {
      if (index < 0) return 0;
      if (tail) {
        return Math.min(timeline.durationMs, tail.fromMs + Math.max(0, (now() - tail.at) * rate));
      }
      const turn = turns[index];
      return turn.startMs + Math.min(turn.durationMs, audio.currentTime * 1000);
    },

    /** Starts playback from a tour position. */
    start(ms) {
      const next = turnIndexAt(ms);
      load(next, ms - turns[next].startMs);
      playing = true;
      startAudio();
    },

    stop() {
      playing = false;
      tail = null;
      audio.pause();
    },

    /** Moves to a tour position; keeps playing if the clock was playing. */
    seek(ms) {
      const target = Math.max(0, Math.min(timeline.durationMs, Number(ms) || 0));
      const next = turnIndexAt(target);
      const changed = next !== index;
      load(next, target - turns[next].startMs);
      if (playing && changed) startAudio();
    },

    setRate(nextRate) {
      if (tail) {
        // Keep the tail position continuous when the rate changes.
        const at = this.position();
        rate = nextRate;
        tail = { fromMs: at, at: now() };
      } else {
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
      playing = false;
      tail = null;
      audio.pause();
      onEnded = null;
      onBlocked = null;
    },
  };
}
