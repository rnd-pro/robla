/**
 * Serialises the browser speech queue for one scene's line lists. A speak that follows a cancel is held until the
 * cancelled utterance has ended (or a cap passes) and then a short settle delay has passed, because a speak sent
 * straight after a cancel can be dropped. Only the latest held utterance is sent. A speak with no cancel still
 * settling goes to the browser at once, so the click gesture and today's behaviour are kept. Disposing the wrapper
 * drops any held utterance, so no speech starts after it.
 *
 * @param {any} synth the browser speech synthesis object, or a stand-in with the same methods
 * @param {{
 *   setTimer?: (run: () => void, ms: number) => any,
 *   clearTimer?: (timer: any) => void,
 *   settleMs?: number,
 *   capMs?: number,
 * }} [options]
 *   settleMs: delay after the cancelled utterance ends before a held speak is sent
 *   capMs: longest wait for the cancelled utterance to end
 * @returns {any} the wrapper, or null when there is no speech synthesis
 */
export function createLineSynth(synth, {
  setTimer = (run, ms) => globalThis.setTimeout(run, ms),
  clearTimer = (timer) => globalThis.clearTimeout(timer),
  settleMs = 150,
  capMs = 500,
} = {}) {
  if (!synth) return null;

  let inFlight = null;
  let settling = false;
  let held = null;
  let timer = null;

  const clear = () => {
    if (timer !== null) clearTimer(timer);
    timer = null;
  };

  const flush = () => {
    clear();
    settling = false;
    if (!held) return;
    let next = held;
    held = null;
    send(next);
  };

  const later = () => {
    clear();
    timer = setTimer(flush, settleMs);
  };

  const send = (utterance) => {
    inFlight = utterance;
    utterance.addEventListener?.('end', () => done(utterance));
    utterance.addEventListener?.('error', () => done(utterance));
    synth.speak(utterance);
  };

  const done = (utterance) => {
    if (utterance === inFlight) inFlight = null;
    if (settling) later();
  };

  return {
    /** @param {any} utterance */
    speak(utterance) {
      if (settling) {
        held = utterance;
        return;
      }
      send(utterance);
    },
    cancel() {
      held = null;
      const cancelled = inFlight;
      synth.cancel();
      if (!cancelled) return;
      settling = true;
      clear();
      timer = setTimer(later, capMs);
    },
    getVoices() {
      return synth.getVoices?.() ?? [];
    },
    dispose() {
      clear();
      held = null;
      settling = false;
      inFlight = null;
    },
  };
}
