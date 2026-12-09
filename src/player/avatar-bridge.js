/** Timeline cue kinds in the gesture vocabulary of the `robla/lesson` avatar contract; other cues are not gestures. */
const AVATAR_CUE_TYPES = Object.freeze({
  'interaction:scroll': 'scroll',
  'focus:frame': 'focus',
  'interaction:click': 'click',
  'interaction:select': 'select',
  annotation: 'marker',
});

/**
 * Connects a tour to an external avatar (the `avatarAdapter` contract of `robla/lesson`): the avatar gets the speech
 * clock, the state of playback and each gesture (`scroll`, `focus`, `click`, `select`, `marker`) with the control it
 * points at, then `onCueEnd` once the gesture's time is over. The page owns the avatar: the bridge never disposes it.
 * Adapter failures never stop the tour.
 * @param {{
 *   adapter: null | { setState?: Function, setSpeechClock?: Function, onCue?: Function, onCueEnd?: Function },
 *   speechClock: () => object,
 *   resolveTarget?: (id: string) => Element | null,
 *   listens?: () => boolean,
 * }} options `listens` is true while someone else speaks the narration: the avatar then listens. `moodOf` names the
 *   state of the avatar's own line (the scene's `mood`), in place of `speaking`.
 */
export function createAvatarBridge({ adapter, speechClock, resolveTarget = () => null, listens = () => false, moodOf = () => null }) {
  let active = null;
  let playing = false;
  let mood = 'idle';
  const call = (name, ...args) => {
    try { adapter?.[name]?.(...args); } catch { /* an avatar that fails does not stop the tour */ }
  };
  const end = () => {
    if (active === null) return;
    const { type } = active;
    active = null;
    call('onCueEnd', { type });
  };
  call('setSpeechClock', speechClock);
  call('setState', mood);
  const settle = () => {
    const next = !playing ? 'idle' : listens() ? 'listening' : moodOf() || 'speaking';
    if (next === mood) return;
    mood = next;
    call('setState', next);
  };
  return {
    state(next) {
      playing = next;
      settle();
    },
    cue(event) {
      const type = AVATAR_CUE_TYPES[event.kind];
      if (!type) return;
      end();
      const element = event.targetId ? resolveTarget(event.targetId) : null;
      const annotation = event.cue?.annotation ?? {};
      active = { type, endMs: event.endMs };
      call('onCue', {
        type,
        element,
        rect: element?.getBoundingClientRect?.() ?? null,
        shape: annotation.marker ?? '',
        label: annotation.label ?? '',
        quote: event.cue?.quote ?? event.refinements?.quote ?? annotation.quote ?? '',
      });
    },
    /** The playback position: a gesture whose time is over ends. */
    time(positionMs) {
      settle();
      if (active && Number.isFinite(active.endMs) && positionMs >= active.endMs) end();
    },
    end,
    dispose() {
      end();
      call('setState', 'idle');
    },
  };
}
