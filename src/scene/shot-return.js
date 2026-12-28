// A directed return is a transition between two frames. Scrubbing remains exact and never animates.
import { cameraAt, ease } from './timeline.js';

/**
 * A key crossing selects the next shot. Once launched, the move runs on
 * frame time. Browser word corrections cannot change its speed or direction.
 * @param {{ finishPush?: boolean }} [options]
 */
export function createShotEase({ finishPush = false } = {}) {
  let index = -2;
  let shown;
  let move;
  let reset = () => {
    index = -2;
    shown = move = null;
  };
  return {
    reset,
    /** @param {import('./timeline.js').SceneState} state
     * @param {import('./format.js').SceneComposition['camera']} track
     * @param {number} seconds */
    step(state, track, seconds) {
      let { keys } = track;
      let current = keys.findLastIndex(key => key.atMs <= state.timeMs);
      if (current < index) reset();
      if (!shown) shown = { ...state.camera, depth: state.shotDepth };
      if (current !== index) {
        index = current;
        let next = keys[index + 1];
        let travel = next && !next.cut;
        let at = travel ? next.atMs : (keys[index]?.atMs ?? 0);
        let target = cameraAt(track, at);
        // An authored hold should let the last part of the move settle.
        let prior = move?.target;
        let holding = prior && target.shotDepth === prior.shotDepth
          && ['x', 'y', 'z'].every(axis => target.camera[axis] === prior.camera[axis]);
        if (!holding) {
          let finish = finishPush && travel && index === keys.length - 2;
          let span = travel ? at - state.timeMs : 350;
          move = {
            from: { ...shown }, target, finish, elapsed: 0,
            duration: Math.max(260, span * (finish ? .68 : .79)),
          };
        }
      }
      move.elapsed += Math.max(0, seconds) * 1000;
      let t = Math.min(1, move.elapsed / move.duration);
      // Back-load just the pullback, then brake to zero velocity at the wide shot.
      let mix = ease(move.finish ? t * t : t);
      let { from, target } = move;
      for (let axis of ['x', 'y', 'z']) {
        shown[axis] = from[axis] + (target.camera[axis] - from[axis]) * mix;
        state.camera[axis] = shown[axis];
      }
      if (from.depth && target.shotDepth) {
        shown.depth = 1 / ((1 - mix) / from.depth + mix / target.shotDepth);
        state.shotDepth = shown.depth;
      }
      return t === 1;
    },
  };
}

function blend(from, to, fields, u) {
  if (!from) return;
  for (let field of fields) {
    if (from[field] === undefined && to[field] === undefined) continue;
    let fallback = field === 'scaleY' ? 1 : 0;
    let a = from[field] ?? fallback;
    let delta = (to[field] ?? fallback) - a;
    if (field === 'rotation') delta = Math.atan2(Math.sin(delta), Math.cos(delta));
    to[field] = a + delta * u;
  }
}

/** Hold the last displayed frame for a return interrupted by neither a seek nor a composition switch. */
export function createShotReturn() {
  let displayed;
  let pending;
  let cancel = () => {
    pending?.finish();
    pending = null;
  };
  return {
    active: () => Boolean(pending),
    cancel,
    /** @param {number} durationMs */
    start(durationMs) {
      cancel();
      if (!displayed || !Number.isFinite(durationMs) || durationMs <= 0) return Promise.resolve();
      return new Promise((finish) => {
        pending = { ...displayed, elapsed: 0, durationMs, finish };
      });
    },
    /** Blend the projected objects, never the rendered pixels or the timeline clock. */
    frame(state, name, dt) {
      displayed = { state, name };
      if (!pending) return;
      pending.elapsed += dt * 1000;
      if (pending.name !== name || pending.elapsed >= pending.durationMs) return cancel();
      let t = pending.elapsed / pending.durationMs;
      let u = ease(t);
      let prior = pending.state;
      blend(prior.camera, state.camera, ['x', 'y', 'z'], u);
      for (let [id, layer] of Object.entries(state.layers)) {
        blend(prior.layers[id], layer, ['dx', 'dy', 'rotation', 'opacity', 'scaleY', 'reveal'], u);
      }
      for (let [id, actor] of Object.entries(state.actorOffsets)) {
        blend(prior.actorOffsets[id], actor, ['dx', 'dy'], u);
      }
    },
  };
}
