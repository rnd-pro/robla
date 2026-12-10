/** A gesture shortened to make room for the next one still reads at this length. */
const MIN_GESTURE_MS = 800;

const move = (event, startMs, endMs) => {
  event.startMs = startMs;
  event.endMs = endMs;
  event.gestureDurationMs = endMs - startMs;
};

/**
 * Makes room between the gestures one hand has to perform in an exclusive domain. A hand takes them in their authored
 * order: the earlier one is cut short, down to its shortest readable length, and the next one starts when it ends.
 * Gestures that do not overlap keep their times. A gesture that could only start after its own line is over keeps
 * them too, so the overlap is still reported.
 * @param {Array<{ turnId: string | null, hand: string, collisionDomainId: string | null,
 *   startMs: number, endMs: number, gestureDurationMs: number }>} events in authored order; moved in place
 * @param {{ collisionDomains: Array<{ id: string, exclusive?: boolean }>,
 *   turnEndOf: (turnId: string | null) => number }} options
 */
export function fitGestures(events, { collisionDomains, turnEndOf }) {
  let exclusive = new Set(collisionDomains.filter((domain) => domain.exclusive).map((domain) => domain.id));
  let busy = new Map();
  for (let event of events) {
    if (!exclusive.has(event.collisionDomainId)) continue;
    let key = `${event.collisionDomainId}\u0000${event.hand}`;
    let before = busy.get(key);
    if (before && event.startMs < before.endMs && event.endMs > before.startMs) {
      let cutMs = Math.min(before.endMs, Math.max(before.startMs + Math.min(before.gestureDurationMs, MIN_GESTURE_MS), event.startMs));
      let startMs = Math.max(event.startMs, cutMs);
      if (startMs < turnEndOf(event.turnId)) {
        move(before, before.startMs, cutMs);
        move(event, startMs, startMs + event.gestureDurationMs);
      }
    }
    if (!before || event.endMs > busy.get(key).endMs) busy.set(key, event);
  }
}
