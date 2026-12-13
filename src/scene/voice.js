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
        sources: { [id]: recording.url },
        createAudio,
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
    /** The turn id being spoken, or null. */
    speaking: () => speaking?.clock.speechSnapshot()?.turnId ?? null,
    stop,
  };
}
