// The running state of one line list: each line's progress on the list clock, its start, word and end events, the cues
// of its start and words, and the avatar bridge of each actor that speaks. The control of the list (speak, pause,
// resume, replay, stop) is in lines.js.

/**
 * @param {{
 *   plan: ReturnType<typeof import('./line-plan.js').planLines>,
 *   clock: { position: () => number, speechSnapshot: () => any },
 *   actorOf: (id: string) => any,
 *   emit: (event: object) => void,
 *   createBridge: (options: { adapter: any, speechClock: () => any }) => any,
 *   overrun?: () => number,
 *   isMuted: () => boolean,
 *   synth: any,
 * }} options
 */
export function createLineRun({ plan, clock, actorOf, emit, createBridge, isMuted, synth, overrun = () => 0 }) {
  const states = plan.map((line) => ({
    line,
    started: false,
    ended: false,
    nextWord: 0,
  }));
  const bridges = new Map();
  const estimated = new Set();
  let gone = false;

  const cueActor = (actor, cue) => {
    const moves = {
      mood: () => actor?.setState?.(cue.value),
      gesture: () => actor?.playGesture?.(cue.value),
      look: () => actor?.lookAt?.(cue.value[0], cue.value[1]),
    };
    moves[cue.kind]?.();
  };

  /** The speech of the clock while the turn it speaks is a line of actor `id`; otherwise null, so the mouth stays closed. */
  const speechOf = (id) => {
    const snapshot = clock.speechSnapshot();
    const owner = states.find((state) => state.line.id === snapshot?.turnId)?.line.actor;
    if (owner !== id) return null;
    const extra = overrun();
    if (!extra || !snapshot.playing || !snapshot.words.length) return snapshot;
    // No new word boundaries: reuse the final syllables only for the mouth.
    // The next boundary immediately restores the real word position.
    const start = (snapshot.words.at(-3) ?? snapshot.words[0]).startMs;
    const span = snapshot.words.at(-1).endMs - start;
    return span > 0 ? { ...snapshot, positionMs: start + extra % span } : snapshot;
  };

  /** Whether the clock still speaks this line: its estimate has passed, but its voice has not ended. */
  const speaking = (state) => clock.speechSnapshot()?.turnId === state.line.id;

  /**
   * Whether a line due now waits for the line the clock still speaks: that line's estimate has not ended by the time this
   * line's `atMs` comes, so starting now would cut its speech. An overlap before that estimate starts at once.
   */
  const waitsFor = (state) => {
    const turnId = clock.speechSnapshot()?.turnId;
    const earlier = states.find((other) => other.line.id === turnId);
    return Boolean(earlier && earlier !== state && !earlier.ended && state.line.atMs >= earlier.line.atMs + earlier.line.durationMs);
  };

  const bridgeOf = (id) => {
    if (!bridges.has(id)) {
      const adapter = actorOf(id) ?? null;
      bridges.set(id, adapter ? createBridge({
        adapter,
        speechClock: () => speechOf(id),
      }) : null);
    }
    return bridges.get(id);
  };

  const closeLine = (state, type, extra = {}) => {
    state.ended = true;
    bridgeOf(state.line.actor)?.state(false);
    emit({
      type,
      id: state.line.id,
      ...extra,
    });
  };

  const startLine = (state) => {
    const { line } = state;
    state.started = true;
    const snapshot = clock.speechSnapshot();
    for (const other of states) {
      if (other === state || !other.started || other.ended) continue;
      if (snapshot?.turnId === other.line.id) closeLine(other, 'cancel', { reason: 'replaced' });
      else closeLine(other, 'end');
    }
    if (gone) return;
    if (snapshot && snapshot.turnId !== line.id) clock.seek(Math.max(clock.position(), line.atMs));
    const timing = isMuted() || !synth || estimated.has(line.id) ? 'estimate' : 'voice';
    bridgeOf(line.actor)?.state(true);
    emit({
      type: 'start',
      id: line.id,
      timing,
      text: line.text,
    });
    for (const cue of line.cues) if (cue.at === 'start') cueActor(actorOf(line.actor), cue);
  };

  const emitWords = (state, at) => {
    const { line } = state;
    while (state.nextWord < line.words.length && at >= line.words[state.nextWord].startMs) {
      const index = state.nextWord;
      state.nextWord += 1;
      emit({
        type: 'word',
        id: line.id,
        index,
        text: line.words[index].text,
      });
      for (const cue of line.cues) if (cue.at?.word === index) cueActor(actorOf(line.actor), cue);
    }
  };

  return {
    /**
     * Advances every line to the list clock's time `at`: starts and ends lines, emits words and fires the cues of each
     * word and start, then moves the avatars' bridges to `at`.
     *
     * @param {number} at
     */
    step(at) {
      let blocked = false;
      for (const state of states) {
        if (state.ended || gone) continue;
        const { line } = state;
        if (!state.started) {
          if (blocked || at < line.atMs) continue;
          if (waitsFor(state)) {
            blocked = true;
            continue;
          }
          startLine(state);
          if (gone) return;
        }
        emitWords(state, at);
        if (at >= line.atMs + line.durationMs && !speaking(state)) closeLine(state, 'end');
        if (gone) return;
      }
      for (const bridge of bridges.values()) bridge?.time(at);
    },
    /** Marks a line as estimated: it plays with no voice and its timing is an estimate. */
    estimate: (id) => estimated.add(id),
    /** The line that a replay starts again: the one in progress, else the first (its state is rewound). */
    rewind() {
      const current = states.findLast((state) => state.started) ?? states[0];
      current.started = false;
      current.ended = false;
      current.nextWord = 0;
      return current.line;
    },
    /** Whether a line still to speak or speaking belongs to one of the actors `ids`. */
    pending: (ids) => states.some((state) => !state.ended && ids.includes(state.line.actor)),
    /** Ends the lines that have started, each with `end`. */
    endOpen() {
      for (const state of states) {
        if (state.started && !state.ended) closeLine(state, 'end');
      }
    },
    /** Cancels the line in progress with `reason` and marks every line as ended. */
    cancelOpen(reason) {
      const open = states.find((state) => state.started && !state.ended);
      if (open) closeLine(open, 'cancel', { reason });
      for (const state of states) state.ended = true;
    },
    dispose() {
      gone = true;
      for (const bridge of bridges.values()) bridge?.dispose();
    },
  };
}
