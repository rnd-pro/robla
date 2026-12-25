// The run-time state a page drives on a playing scene: its parameters (eased, written into the player's copy of the
// document) and its runtime lines, with one listener list for the line events. The player owns the clock; this module
// reads the clock's time through `frame` and says what changed.
import { createParameters } from './parameters.js';
import { createSceneLines } from './lines.js';

/**
 * @param {{
 *   scene: import('./format.js').SceneDocument,
 *   reducedMotion: boolean,
 *   actorOf: (id: string) => any,
 *   onEnd: (ms: number) => void,
 *   onJump?: (jump: { from: number, to: number }) => void,
 * }} options `onEnd` receives the scene time at which a runtime list ended; `onJump` a list's start or replay that
 *   moves the scene clock (see lines.js).
 */
export function createSceneRuntime({ scene, reducedMotion, actorOf, onEnd, onJump }) {
  let parameters = createParameters(scene);
  let listeners = new Set();
  let ranMs = 0;
  parameters.write();
  let lines = createSceneLines({
    actorOf,
    emit: (event) => listeners.forEach((listener) => listener(event)),
    onEnd: (ms) => onEnd(ms),
    onJump,
  });
  return {
    lines,
    /**
     * Once per drawn frame: the scene time it shows, and the frame's length. Lines move the clock here; eased
     * parameters are written into the document when they have moved.
     *
     * @param {number} ms
     * @param {number} dtMs
     */
    frame(ms, dtMs) {
      ranMs = ms;
      lines.step();
      if (parameters.step(dtMs)) parameters.write();
    },
    /**
     * Continues with another version of the scene: parameters of the same range keep their values, and the lines of
     * actors that the new version does not have are cancelled.
     *
     * @param {import('./format.js').SceneDocument} next the copy the player shows
     * @param {string[]} removed ids of the actors the new version does not have
     */
    replaceScene(next, removed) {
      lines.dropActors(removed);
      parameters = createParameters(next, parameters);
      parameters.write();
    },
    /** Sets parameter values (see player.setParameters). */
    setParameters: (values) => parameters.set(values, reducedMotion),
    /** The values set now, by parameter id. */
    parameterValues: () => parameters.goals(),
    /** The normalised eased value of a declared parameter, 0..1 (sound gain reads it every frame). */
    parameterLevel: (id) => parameters.normalised(id),
    /** A listener for line events; returns a function that removes it. */
    onLine(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    dispose() {
      lines.dispose();
      listeners.clear();
    },
  };
}
