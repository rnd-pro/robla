/** A press that its drawn gesture has not landed this long after the gesture's end is done without it. */
const LATE_PRESS_MS = 1000;

/**
 * What the tour's clicks have done to the page, kept in step with the position: seeking back undoes them,
 * seeking forward does the skipped ones, and a click `until:<turn>` is undone when that turn starts.
 * @param {Object} options
 * @param {any} options.timeline The main timeline, without detail branches.
 * @param {(id: string) => Element | null} options.resolveTarget
 * @param {(target: Element) => void} options.press Does a click's action.
 * @param {(target: Element) => void} options.release Takes it back.
 */
export function createPageState({ timeline, resolveTarget, press, release }) {
  let clicks = timeline.events.filter((event) => event.kind === 'interaction:click' && event.targetId);
  let expiries = new Map(clicks.map((event) => {
    let turn = timeline.turns.find((item) => item.id === event.cue?.interaction?.until);
    return [event.cellId, turn ? turn.startMs - turn.leadInMs : Infinity];
  }));
  // Keyed by cell: the player schedules the same cells on a timeline of its own.
  let done = new Map();
  let position = 0;
  let expired = (event) => expiries.get(event.cellId) <= position;
  let apply = (target, event) => {
    if (!target || done.has(event.cellId) || expired(event)) return;
    done.set(event.cellId, { event, target });
    press(target);
  };
  let undoWhere = (stale) => {
    for (let { event, target } of [...done.values()].reverse()) {
      if (!stale(event)) continue;
      done.delete(event.cellId);
      release(target);
    }
  };
  let doBefore = (endMs) => {
    for (let event of clicks) {
      if (event.endMs > endMs || done.has(event.cellId) || expired(event)) continue;
      apply(resolveTarget(event.targetId), event);
    }
  };

  return {
    /** The presenter's press has landed on `target`. */
    press: apply,
    /** @param {number} positionMs where the tour jumped to, or came back to from a detail branch */
    seek(positionMs) {
      position = positionMs;
      // A click that starts at or after the position is yet to be drawn again; a branch's click ends with it.
      undoWhere((event) => event.startMs >= position || expired(event) || !expiries.has(event.cellId));
      doBefore(position);
    },
    /** @param {number} positionMs where the tour plays now */
    time(positionMs) {
      position = positionMs;
      undoWhere(expired);
      doBefore(position - LATE_PRESS_MS);
    },
  };
}
