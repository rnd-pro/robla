/**
 * Speech clock for browser TTS (`speechSynthesis`). Each narration turn is spoken as one
 * utterance, in order. The browser gives no playback clock, so the position is:
 *   last known word start (from `boundary` events) + wall time elapsed since then × rate.
 * Without boundary events (some voices do not send them) the position follows the
 * timeline estimate. Browser APIs only; no Node imports.
 *
 * A turn's lead-in (`leadInMs`, the scene setup before its narration) runs by
 * wall time before the turn is spoken.
 *
 * Limits of the browser API:
 *   - an utterance cannot start mid-sentence, so seeking restarts the turn it lands in;
 *   - the rate applies from the next narration turn;
 *   - pause is a cancel, and resume starts the current turn again.
 */

/**
 * @param {{
 *   timeline: { turns: { id: string, startMs: number, leadInMs?: number, durationMs: number, text: string, words: { text: string, startMs: number, endMs: number, charStart: number }[] }[], durationMs: number },
 *   synth?: { speak: (utterance: any) => void, cancel: () => void },
 *   createUtterance?: (text: string) => any,
 *   voice?: unknown,
 *   now?: () => number,
 *   onEnded?: () => void,
 *   onBlocked?: (error: unknown) => void,
 * }} options
 */
export function createSpeechClock({
  timeline,
  synth = globalThis.speechSynthesis,
  createUtterance = (text) => new globalThis.SpeechSynthesisUtterance(text),
  voice = null,
  now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now()),
  onEnded = null,
  onBlocked = null,
} = {}) {
  const turns = timeline.turns;
  let index = -1;
  let playing = false;
  let rate = 1;
  let current = null;
  // Last known position in the timeline, and the wall time it was taken at.
  let anchorMs = 0;
  let anchorAt = 0;
  // The turn still waits for its lead-in to run out before it is spoken.
  let waiting = false;

  const turnIndexAt = (ms) => {
    let found = 0;
    for (let i = 0; i < turns.length; i += 1) {
      if (turns[i].startMs - (turns[i].leadInMs ?? 0) <= ms) found = i;
    }
    return found;
  };

  const wordAt = (turn, charIndex) => {
    let found = null;
    for (const word of turn.words) {
      if (word.charStart <= charIndex) found = word;
      else break;
    }
    return found;
  };

  const enterTurn = (next, fromMs) => {
    index = next;
    current = null;
    anchorMs = Math.min(fromMs, turns[next].startMs);
    anchorAt = now();
    waiting = anchorMs < turns[next].startMs;
    if (!waiting) speakTurn(next);
  };

  const speakTurn = (next) => {
    const turn = turns[next];
    anchorMs = turn.startMs;
    anchorAt = now();
    waiting = false;
    // Speak the timed words, so the char offsets from the browser match the timeline.
    const text = turn.words.map((word) => word.text).join(' ') || turn.text;
    const utterance = createUtterance(text);
    utterance.rate = rate;
    if (voice) utterance.voice = voice;
    utterance.onboundary = (event) => {
      if (current !== utterance) return;
      if (event.name && event.name !== 'word') return;
      const word = wordAt(turn, Number(event.charIndex) || 0);
      if (!word) return;
      anchorMs = word.startMs;
      anchorAt = now();
    };
    utterance.onend = () => {
      if (current !== utterance) return;
      current = null;
      if (!playing) return;
      if (next + 1 < turns.length) {
        enterTurn(next + 1, turns[next + 1].startMs - (turns[next + 1].leadInMs ?? 0));
      } else {
        playing = false;
        onEnded?.();
      }
    };
    utterance.onerror = (error) => {
      if (current !== utterance) return;
      current = null;
      playing = false;
      onBlocked?.(error);
    };
    current = utterance;
    synth.speak(utterance);
  };

  return {
    /** Position on the tour timeline, in ms. */
    position() {
      if (index < 0) return 0;
      const turn = turns[index];
      const elapsed = playing ? (now() - anchorAt) * rate : 0;
      if (waiting) {
        const at = anchorMs + Math.max(0, elapsed);
        if (at < turn.startMs) return at;
        speakTurn(index);
        return turn.startMs;
      }
      return Math.min(turn.startMs + turn.durationMs, anchorMs + Math.max(0, elapsed));
    },

    start(ms) {
      synth.cancel();
      playing = true;
      enterTurn(turnIndexAt(ms), ms);
    },

    stop() {
      if (waiting) {
        anchorMs = this.position();
        anchorAt = now();
      }
      playing = false;
      current = null;
      synth.cancel();
    },

    /** Moves to a tour position. While playing, the turn it lands in starts again. */
    seek(ms) {
      const target = Math.max(0, Math.min(timeline.durationMs, Number(ms) || 0));
      const next = turnIndexAt(target);
      if (playing) {
        synth.cancel();
        enterTurn(next, target);
      } else {
        index = next;
        anchorMs = Math.min(target, turns[next].startMs);
        anchorAt = now();
        waiting = anchorMs < turns[next].startMs;
      }
    },

    /** Applies from the next narration turn. */
    setRate(nextRate) {
      rate = nextRate;
    },

    onEnded(callback) {
      onEnded = callback;
    },

    /** Called when the browser refuses to speak. */
    onBlocked(callback) {
      onBlocked = callback;
    },

    destroy() {
      playing = false;
      current = null;
      synth.cancel();
    },
  };
}
