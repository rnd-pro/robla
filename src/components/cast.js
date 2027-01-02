import { startCastGaze } from './cast-gaze.js';
import { createPhraseCaptions } from './phrase-captions.js';

/**
 * The performers of a narrated tour. Each line names its performer (`persona` of its scene): a member,
 * `robot` (the tour's own presenter) or `all` (the whole cast and the robot). A line of anyone else is the
 * lead's. The cast hands speech, moods, music and each line's `gesture` to its avatars, shows each line in its
 * performer's caption box and steers where they look.
 *
 * ```js
 * let members = { host: { avatar, place, captions }, crow: { avatar: crow, captions: crowCaptions } };
 * let cast = createCast({ project, members });
 * let tour = createNarratedTour({ project, anchor, ...cast.tourOptions });
 * cast.attach(tour);
 * ```
 * @param {Object} options
 * @param {any} options.project The compiled project.
 * @param {Record<string, { avatar: any, place?: Element, captions?: HTMLElement }>} options.members
 *   By performer name: `avatar` is a `<robla-avatar>`, `place` where it stands when the element covers more
 *   than that.
 * @param {string} [options.lead] The member who holds the wand; by default the lead of the project's `@cast`.
 */
export function createCast({ project, members, lead = project.cast?.find((member) => member.lead)?.id }) {
  if (!members[lead]) throw new TypeError(`A cast needs its lead among the members, not "${lead}"`);
  let personas = new Map(project.cells
    .filter((cell) => cell.turn)
    .map((cell) => [cell.turn.id, cell.turn.persona]));
  let gestures = new Map(project.cells
    .filter((cell) => cell.turn?.gesture)
    .map((cell) => [cell.turn.id, cell.turn.gesture]));
  let performerOf = (turnId) => {
    let persona = personas.get(turnId);
    if (persona === 'robot' || members[persona]) return persona;
    return lead;
  };
  let sings = (turnId, name) => personas.get(turnId) === 'all' || performerOf(turnId) === name;
  let robotPerforms = (turnId) => ['robot', 'all'].includes(personas.get(turnId));

  let tour = null;
  let state = 'idle';
  let subtitles = true;
  let shownTurn = null;

  // Keep the paused word available to captions, but let every performer rest.
  let playingSpeech = () => tour?.player.state().playing ? tour.getSpeechClock() : null;

  let setStates = () => {
    let turnId = tour?.getSpeechClock()?.turnId;
    let mood = tour?.player.timeline.turns.find((turn) => turn.id === turnId)?.mood || 'speaking';
    for (let [name, { avatar }] of Object.entries(members)) {
      if (state === 'idle') avatar.setState('idle');
      else avatar.setState(turnId && sings(turnId, name) ? mood : 'listening');
    }
  };

  let avatarAdapter = {
    // The tour's own clock hears one of two performers at a time; each member takes its lines from the whole
    // of it.
    setSpeechClock() {
      for (let [name, { avatar }] of Object.entries(members)) {
        avatar.setSpeechClock(() => {
          let speech = playingSpeech();
          return speech && sings(speech.turnId, name) ? speech : null;
        });
        let beats = project.track?.beats;
        if (beats) {
          avatar.setMusicClock(() => {
            let { playing = false, position = 0 } = tour?.player.state() ?? {};
            return { playing, positionMs: position, beats };
          });
        }
      }
    },
    setState(next) {
      state = next;
      setStates();
    },
    // The cast's gaze is its own (see cast-gaze.js): two sources of gaze fight for a frame on every gesture.
    onCue() {},
    onCueEnd() {},
  };

  let boxes = [...new Set(Object.values(members).map((member) => member.captions).filter(Boolean))];
  let robotCloud = (turnId) => tour.cursor?.setSubtitles(subtitles && personas.get(turnId) === 'robot');

  return {
    tourOptions: { avatarAdapter, robotPerforms, together: true },
    performerOf,
    /** @param {boolean} on Shows or hides the captions and the robot's speech cloud. */
    setSubtitles(on) {
      subtitles = on;
      for (let box of boxes) box.style.visibility = on ? '' : 'hidden';
      if (tour) robotCloud(tour.getSpeechClock()?.turnId);
    },
    /**
     * Starts the captions and the gaze on the tour.
     * @param {any} narrated The tour made with `tourOptions`.
     * @returns {() => void} Stops them.
     */
    attach(narrated) {
      tour = narrated;
      let showCaption = createPhraseCaptions({
        boxes,
        boxOf: (turnId) => members[personas.get(turnId) === 'all' ? lead : performerOf(turnId)]?.captions,
        getSpeechClock: () => tour.getSpeechClock(),
      });
      let unsubscribe = tour.player.subscribe(({ type }) => {
        if (!['time', 'state', 'end'].includes(type)) return;
        showCaption();
        let turnId = playingSpeech()?.turnId;
        if (!turnId || turnId === shownTurn) return;
        shownTurn = turnId;
        // A new line may pass between performers while the playback state stays the same.
        setStates();
        robotCloud(turnId);
        // Its performers play the line's gesture as it starts, those who have it.
        let gesture = gestures.get(turnId);
        if (!gesture) return;
        for (let [name, { avatar }] of Object.entries(members)) {
          if (sings(turnId, name)) avatar.playGesture(gesture);
        }
      });
      let stopGaze = startCastGaze({ tour, members, lead, performerOf, sings });
      return () => {
        unsubscribe();
        stopGaze();
      };
    },
  };
}
