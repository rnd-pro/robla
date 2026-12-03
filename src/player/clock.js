/**
 * Media clock for recorded narration (`audio` and pre-rendered TTS).
 *
 * One media element plays the narration turns in order. The tour position is
 * the current turn's start plus the element's `currentTime`, so the presentation
 * follows the real audio, not an estimate. Browser APIs only; no Node imports.
 */

/** @returns {{ src: string, currentTime: number, playbackRate: number, play: () => unknown, pause: () => void, addEventListener: Function }} */
function defaultAudio() {
  return new globalThis.Audio();
}

/**
 * @param {{
 *   timeline: { turns: { id: string, startMs: number, durationMs: number }[], durationMs: number },
 *   sources: Record<string, string>,
 *   createAudio?: () => any,
 *   onBlocked?: (error: unknown) => void,
 * }} options `sources` maps every turn id to the clip URL that narrates it
 */
export function createMediaClock({ timeline, sources, createAudio = defaultAudio, onBlocked } = {}) {
  const turns = timeline.turns;
  const missing = turns.filter((turn) => !sources?.[turn.id]).map((turn) => turn.id);
  if (missing.length) throw new Error(`media clock has no audio source for turns: ${missing.join(', ')}`);

  const audio = createAudio();
  let index = -1;
  let playing = false;
  let rate = 1;
  let onEnded = null;

  const turnIndexAt = (ms) => {
    let found = 0;
    for (let i = 0; i < turns.length; i += 1) {
      if (turns[i].startMs <= ms) found = i;
    }
    return found;
  };

  const load = (next, offsetMs) => {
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
    playing = false;
    onEnded?.();
  });

  return {
    /** Position on the tour timeline, in ms. */
    position() {
      if (index < 0) return 0;
      const turn = turns[index];
      return turn.startMs + Math.min(turn.durationMs, audio.currentTime * 1000);
    },

    /** Starts playback from a tour position. */
    start(ms) {
      load(turnIndexAt(ms), ms - turns[turnIndexAt(ms)].startMs);
      playing = true;
      startAudio();
    },

    stop() {
      playing = false;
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
      rate = nextRate;
      audio.playbackRate = nextRate;
    },

    /** Called once when the last turn finishes. */
    onEnded(callback) {
      onEnded = callback;
    },

    destroy() {
      playing = false;
      audio.pause();
      onEnded = null;
    },
  };
}
