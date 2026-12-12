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
 * points at, then `onCueEnd` once the gesture's time is over. As a line of its own starts, it plays the line's
 * `gesture` (the scene's), one of its own, with `playGesture`. The page owns the avatar: the bridge never disposes it.
 * Adapter failures never stop the tour.
 * @param {{
 *   adapter: null | {
 *     setState?: Function,
 *     setSpeechClock?: Function,
 *     onCue?: Function,
 *     onCueEnd?: Function,
 *     playGesture?: Function,
 *   },
 *   speechClock: () => object,
 *   resolveTarget?: (id: string) => Element | null,
 *   listens?: () => boolean,
 *   moodOf?: () => string | null | undefined,
 *   lineOf?: () => { id: string, gesture?: string | null } | null | undefined,
 * }} options `listens` is true while someone else speaks the narration: the avatar then listens. `moodOf` names the
 *   state of the avatar's own line (the scene's `mood`), in place of `speaking`. `lineOf` is the line being said.
 */
export function createAvatarBridge({
  adapter,
  speechClock,
  resolveTarget = () => null,
  listens = () => false,
  moodOf = () => null,
  lineOf = () => null,
}) {
  let active = null;
  let playing = false;
  let mood = 'idle';
  let performedLine = null;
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
    const listening = listens();
    const line = playing && !listening ? lineOf() : null;
    if (line && line.id !== performedLine) {
      performedLine = line.id;
      if (line.gesture) call('playGesture', line.gesture);
    }
    const next = !playing ? 'idle' : listening ? 'listening' : moodOf() || 'speaking';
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
