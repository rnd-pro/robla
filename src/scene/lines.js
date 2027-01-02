// Runtime lines of a scene: an ordered list of text lines that a page supplies while the scene plays. Each line is
// spoken by the browser voice through the same media clock, live element and avatar bridge as a tour's live line cue;
// the list's clock is the scene clock, so camera keys and cues advance with speech. The rules and the plan are in
// line-plan.js, the running state of a list in line-run.js.
import { createAvatarBridge } from '../player/avatar-bridge.js';
import { createMediaClock } from '../player/clock.js';
import { createLiveVoiceAudio } from '../player/live-voice.js';
import { createLineSynth } from './line-synth.js';
import { lineErrors, lineSources, planLines } from './line-plan.js';
import { createLineRun } from './line-run.js';

/** A list start or replay that moves the scene clock by more than this is a jump (see the scene documentation). */
const JUMP_MS = 1;

/**
 * How long a line whose voice is still speaking may hold the list once its estimate has passed and the clock has not
 * moved. A browser can start an utterance and never send its end; the list then moves on from the estimate.
 */
const STALL_MS = 15000;

/**
 * Where a paused list continues. While the voice runs past the line's estimate the clock holds at the estimate's end,
 * which is past the last word's start, and the voice can not resume from there: it would start again from its first
 * word. Such a resume starts at the last word's start; the scene time does not go back (the list keeps its held time).
 *
 * @param {{ position: () => number, speechSnapshot: () => any }} clock
 */
function resumePoint(clock) {
  let position = clock.position();
  let last = clock.speechSnapshot()?.words?.at(-1);
  return last && position > last.startMs ? last.startMs : position;
}

/**
 * The runtime line list of one scene player. `actorOf(id)` gives an actor's live avatar, or null. Events go to `emit`:
 * start, word, end, cancel and no-voice (see the scene documentation). The list is driven by `step`, once per frame.
 * `onJump({ from, to })` is called when a start or a replay moves the scene clock by more than a millisecond.
 *
 * @param {{
 *   actorOf: (id: string) => any,
 *   emit: (event: object) => void,
 *   onEnd?: (ms: number) => void,
 *   onJump?: (jump: { from: number, to: number }) => void,
 *   synth?: any,
 *   createAudio?: (entries: Map<string, object>, onStandIn: (reason: string) => void) => any,
 *   createClock?: typeof createMediaClock,
 *   createBridge?: typeof createAvatarBridge,
 * }} options
 */
export function createSceneLines({
  actorOf,
  emit,
  onEnd = () => {},
  onJump = () => {},
  synth = globalThis.speechSynthesis,
  createAudio = null,
  createClock = createMediaClock,
  createBridge = createAvatarBridge,
}) {
  let list = null;
  let muted = false;
  const lineSynth = createLineSynth(synth);
  const makeAudio = createAudio ?? ((entries, onStandIn) => createLiveVoiceAudio({
    audio: new globalThis.Audio(),
    lines: entries,
    synth: lineSynth,
    onStandIn,
  }));
  let lastLine = null;

  const jumped = (from, to) => {
    if (from !== null && Math.abs(to - from) > JUMP_MS) onJump({ from, to });
  };

  /** The scene time of a started list: the furthest position its clock showed since the last deliberate move. */
  const heldOf = (current) => current.held ?? current.clock.position();

  const teardown = () => {
    if (!list) return;
    const { clock, voice, run } = list;
    list = null;
    clock.destroy();
    voice.dispose();
    run.dispose();
  };

  const leave = () => {
    const at = list.begun ? heldOf(list) : null;
    teardown();
    if (at !== null) onEnd(at);
  };

  const finish = () => {
    if (!list) return;
    // The last audio end can arrive between frames, well before the estimate.
    // Continue with just the authored tail, as we do between adjacent lines.
    list.held = Math.max(heldOf(list), list.clock.position());
    list.run.endOpen();
    leave();
  };

  const stop = (reason = 'stopped') => {
    if (!list) return;
    list.run.cancelOpen(reason);
    leave();
  };

  /**
   * Releases a line whose voice has stalled: its estimate has passed, the clock still speaks it, and the clock has not
   * moved for STALL_MS. The last line ends the list; another line hands over to the next line's turn. A lead-in moves
   * the clock, so it does not count as a stall.
   */
  const releaseStall = () => {
    const position = list.clock.position();
    const turnId = list.clock.speechSnapshot()?.turnId;
    const index = list.plan.findIndex((item) => item.id === turnId);
    const line = list.plan[index];
    const at = performance.now();
    if (!line || position < line.atMs + line.durationMs || position !== list.stall?.position) {
      list.stall = { position, since: at };
      return;
    }
    if (at - list.stall.since < STALL_MS) return;
    list.stall = null;
    if (index === list.plan.length - 1) {
      finish();
      return;
    }
    list.clock.stop();
    list.clock.start(line.atMs + line.durationMs);
  };

  const begin = (requested) => {
    const from = requested ?? list.origin;
    if (!list.begun && from !== list.origin) {
      const { script, scene } = list;
      teardown();
      arm(script, scene, from, false);
    }
    list.begun = true;
    list.paused = false;
    jumped(from, list.plan[0].atMs);
    list.held = null;
    list.clock.start(list.plan[0].atMs);
  };

  const arm = (script, scene, at, playing) => {
    const plan = planLines(script, at, scene);
    const { sources, entries, timeline } = lineSources(plan);
    const onStandIn = (reason) => {
      const turnId = list?.clock.speechSnapshot()?.turnId;
      const at = list?.clock.position() ?? 0;
      const line = plan.find((item) => item.id === turnId)
        ?? plan.findLast((item) => item.atMs <= at)
        ?? plan[0];
      list?.run.estimate(line.id);
      emit({
        type: 'no-voice',
        id: line.id,
        reason,
      });
    };
    const voice = makeAudio(entries, onStandIn);
    voice.setSilent?.(muted);
    const clock = createClock({
      timeline,
      sources,
      createAudio: () => voice,
      onBlocked: () => {},
    });
    clock.onEnded(finish);
    const run = createLineRun({
      plan,
      clock,
      actorOf,
      emit,
      createBridge,
      overrun: () => voice.overrunMs ?? 0,
      isMuted: () => muted,
      synth,
    });
    list = {
      plan,
      clock,
      voice,
      run,
      begun: false,
      held: at,
      paused: !playing,
      script,
      scene,
      origin: at,
    };
  };

  const self = {
    audible: () => Boolean(list?.begun && !list.paused && list.voice.audible),
    audibleLine() {
      if (!self.audible()) return null;
      return list.plan.find((line) => 'line:' + line.id === list.voice.src)?.text ?? null;
    },
    /**
     * Starts a script, replacing any list in progress (its current line is cancelled with reason `replaced`). Resolves
     * to { status: 'speaking' | 'queued' } or { status: 'refused', errors }. `playing` says whether the scene runs now:
     * when it does not, the list waits for `resume`.
     *
     * @param {any} script
     * @param {{ scene: { actors: { id: string }[], durationMs: number, loop?: boolean }, playing?: boolean, at?: number }} context
     */
    speak(script, { scene, playing = true, at = 0 }) {
      const errors = lineErrors(script, scene);
      if (errors.length) return { status: 'refused', errors };
      stop('replaced');
      lastLine = script.lines.at(-1);
      arm(script, scene, at, false);
      if (playing) begin(at);
      return { status: playing ? 'speaking' : 'queued' };
    },
    /** Advances the list to the clock's time. Called once per frame by the scene player while a list exists. */
    step() {
      if (!list?.begun || list.paused) {
        if (list) list.stall = null;
        return;
      }
      list.held = Math.max(list.held ?? list.clock.position(), list.clock.position());
      list.run.step(list.held);
      if (list) releaseStall();
    },
    /** Freezes the list at its current time; the scene holds its position too. */
    pause() {
      if (!list?.begun || list.paused) return;
      list.paused = true;
      list.clock.stop();
    },
    /**
     * Continues the list from the time it stopped at, on the same word; a queued list starts here (`at`: the scene time
     * now, a jump if the list starts elsewhere).
     *
     * @param {{ at?: number }} [context]
     */
    resume({ at = null } = {}) {
      if (!list || !list.paused) return;
      if (!list.begun) begin(at);
      else {
        list.paused = false;
        list.clock.start(resumePoint(list.clock));
      }
    },
    /**
     * Restarts the line in progress, or, once the list has ended, its last line from `at`. Its events come again. When
     * the scene is not playing (`playing` false) the line is rewound and waits for `resume`.
     *
     * @param {{ scene: { actors: { id: string }[], durationMs: number, loop?: boolean }, playing?: boolean, at?: number }} context
     */
    replay({ scene, playing = true, at = 0 } = {}) {
      if (!list) {
        if (!lastLine) return false;
        return self.speak({ lines: [{ ...lastLine, atMs: undefined }] }, { scene, playing, at }).status !== 'refused';
      }
      const line = list.run.rewind();
      if (!list.begun) return true;
      jumped(heldOf(list), line.atMs);
      list.held = line.atMs;
      list.paused = !playing;
      list.stall = null;
      if (playing) {
        list.clock.stop();
        list.clock.start(line.atMs);
      } else list.clock.seek(line.atMs);
      return true;
    },
    /**
     * Mutes or unmutes the voice. A line goes on with no sound on its estimate, and its position is kept.
     *
     * @param {boolean} on
     */
    setMuted(on) {
      muted = on === true;
      list?.voice.setSilent?.(muted);
    },
    /** Cancels the line in progress with `reason` and ends the list. */
    stop,
    /**
     * Cancels the list when a line still to speak or speaking is an actor that the scene no longer has.
     *
     * @param {string[]} ids
     */
    dropActors(ids) {
      if (list?.run.pending(ids)) stop('actor-removed');
    },
    /** The scene time of a list that has started (playing or paused), or null. */
    positionMs: () => (list?.begun ? heldOf(list) : null),
    /** Whether a list has started and not ended. */
    active: () => Boolean(list?.begun),
    /** Whether a started list is paused. */
    paused: () => Boolean(list?.begun && list.paused),
    dispose() {
      stop('disposed');
      lineSynth?.dispose();
    },
  };
  return self;
}
