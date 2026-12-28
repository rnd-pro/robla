// A scene's `line` cues spoken by its actors: each line is a ShowMD turn with a recording, played through the media
// clock and the avatar bridge of robla/player, so the mouth follows the aligned words as it does in a tour.
import { createAvatarBridge } from '../player/avatar-bridge.js';
import { createMediaClock } from '../player/clock.js';
import { timingFromAlignedSequence } from '../player/schedule.js';
import { turnIdOf } from './format.js';

/**
 * @typedef {{
 *   recordings: Record<string, { url: string, alignment: any }>,
 *   project?: any,
 *   createAudio?: () => any,
 * }} SceneVoiceOptions `recordings` maps a turn id to its clip and aligned sequence (as for `createNarratedTour`);
 *   `project` is the compiled tour, whose turns give each line's mood and gesture.
 */

/**
 * @param {SceneVoiceOptions} options
 */
export function createSceneVoice({ recordings, project = null, createAudio }) {
  let speaking = null;
  /**
   * Lines made ready by preload, by turn id: the clip in memory (an object URL) and a media element that has loaded
   * it, so a line starts without a request or a decoder start when its cue comes.
   *
   * @type {Map<string, { url: string, audio: any }>}
   */
  let held = new Map();
  let loading = new Map();
  let newAudio = createAudio ?? (() => new Audio());
  let turnOf = (id) => project?.cells?.find((cell) => cell.kind === 'narration' && cell.turn?.id === id)?.turn ?? null;

  let stop = () => {
    if (!speaking) return;
    let { clock, bridge, adapter, restore } = speaking;
    speaking = null;
    clock.destroy();
    bridge.dispose();
    adapter.setSpeechClock?.(null);
    restore?.();
  };

  return {
    /**
     * Speaks a line cue with an actor's avatar, in place of a line in progress. Returns false when the turn has no
     * recording. `restore` gives the actor its scene state back when the line ends or stops.
     *
     * @param {import('./format.js').SceneCue} cue
     * @param {any} adapter the actor's skeletal avatar
     * @param {() => void} [restore]
     */
    say(cue, adapter, restore) {
      stop();
      let id = turnIdOf(cue.turn);
      let recording = recordings[id];
      if (!recording) return false;
      let timing = timingFromAlignedSequence(recording.alignment);
      let turn = {
        id,
        startMs: 0,
        durationMs: timing.durationMs,
        words: timing.words,
      };
      let line = turnOf(id);
      let clock = createMediaClock({
        timeline: {
          turns: [turn],
          durationMs: turn.durationMs,
        },
        sources: { [id]: held.get(id)?.url ?? recording.url },
        createAudio: held.has(id) ? () => held.get(id).audio : newAudio,
        onBlocked: () => stop(),
      });
      let bridge = createAvatarBridge({
        adapter,
        speechClock: () => clock.speechSnapshot(),
        moodOf: () => line?.mood ?? null,
        lineOf: () => ({
          id,
          gesture: line?.gesture ?? null,
        }),
      });
      speaking = {
        paused: false,
        clock,
        bridge,
        adapter,
        restore,
      };
      clock.onEnded(stop);
      clock.start(0);
      bridge.state(true);
      return true;
    },
    /** Moves the line in progress on: called once per frame by the scene player. */
    step() {
      speaking?.bridge.time(speaking.clock.position());
    },
    /** Position within the recorded turn, from the same media clock as the mouth. */
    positionMs: () => speaking?.clock.position() ?? null,
    pause() {
      if (!speaking || speaking.paused) return;
      speaking.paused = true;
      speaking.clock.stop();
    },
    resume() {
      if (!speaking?.paused) return;
      speaking.paused = false;
      speaking.clock.start(speaking.clock.position());
    },
    /** The turn id being spoken, or null. */
    speaking: () => speaking?.paused ? null : speaking?.clock.speechSnapshot()?.turnId ?? null,
    /** The avatar speaking a line, or null. */
    speaker: () => speaking?.adapter ?? null,
    stop,
    /**
     * Fetches the clips of these line cues' turns into memory and loads each into a media element of its own, once.
     * A clip that fails to load plays from its URL when its cue comes.
     *
     * @param {string[]} turns turn ids or folder names (see turnIdOf)
     */
    preload(turns) {
      return Promise.all(turns.map(turnIdOf).filter((id) => recordings[id]).map((id) => {
        if (!loading.has(id)) {
          loading.set(id, fetch(recordings[id].url)
            .then((response) => (response.ok ? response.blob() : null))
            .then((blob) => {
              if (!blob || !loading.has(id)) return;
              let url = URL.createObjectURL(blob);
              let audio = newAudio();
              audio.preload = 'auto';
              audio.src = url;
              audio.load?.();
              held.set(id, {
                url,
                audio,
              });
            }, () => {}));
        }
        return loading.get(id);
      }));
    },
    /** Stops the line in progress and lets go of the clips held in memory. */
    dispose() {
      stop();
      for (let { url } of held.values()) URL.revokeObjectURL(url);
      held.clear();
      loading.clear();
    },
  };
}
