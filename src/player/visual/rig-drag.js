import { keepInside } from './rig-perch.js';

const clamp = (value, min, max) => Math.max(min, Math.min(max, value));

/**
 * The presenter can be grabbed and dragged; it stays where it is dropped until the show sends it to the next event.
 *
 * @param {{ body: HTMLElement, edges: () => import('./rig-character.js').PresenterExtent, state: any,
 *   viewport: () => { width: number, height: number }, now: () => number, ensureLoop: () => void }} rig `edges` is how
 *   far the body's centre keeps from each edge; `state` holds the rig's `drag`, `pos`, `goal`, `docked`, `disposed` and
 *   `pinned`
 */
export function attachRigDrag({ body, edges, state, viewport, now, ensureLoop }) {
  body.style.cursor = 'grab';
  body.style.touchAction = 'none';
  body.style.userSelect = 'none';
  let dragTarget = (event) => keepInside({
    x: event.clientX + state.drag.dx,
    y: event.clientY + state.drag.dy,
  }, viewport(), edges());
  body.addEventListener('pointerdown', (event) => {
    let { pos } = state;
    if (state.disposed || state.docked || !pos || (event.button || 0) !== 0) return;
    event.preventDefault();
    event.stopPropagation();
    try { body.setPointerCapture?.(event.pointerId); } catch { /* synthetic or already-ended pointer */ }
    state.drag = { id: event.pointerId, dx: pos.x - event.clientX, dy: pos.y - event.clientY, vx: 0, vy: 0, at: now(), x: event.clientX, y: event.clientY };
    state.goal = state.goal || { x: pos.x, y: pos.y };
    state.goal.x = pos.x;
    state.goal.y = pos.y;
    body.style.cursor = 'grabbing';
    ensureLoop();
  });
  body.addEventListener('pointermove', (event) => {
    let { drag, goal } = state;
    if (!drag || event.pointerId !== drag.id) return;
    event.stopPropagation();
    let target = dragTarget(event);
    goal.x = target.x;
    goal.y = target.y;
    let t = now();
    let elapsed = Math.max(1, t - drag.at) / 1000;
    drag.vx += ((event.clientX - drag.x) / elapsed - drag.vx) * 0.4;
    drag.vy += ((event.clientY - drag.y) / elapsed - drag.vy) * 0.4;
    drag.at = t;
    drag.x = event.clientX;
    drag.y = event.clientY;
    ensureLoop();
  });
  let endDrag = (event) => {
    let { drag, pos, goal } = state;
    if (!drag || event.pointerId !== drag.id) return;
    event.stopPropagation();
    // A flick keeps gliding a little, like something floating in water; a
    // pointer that rested before release carries no flick.
    if (now() - drag.at > 90) { drag.vx = 0; drag.vy = 0; }
    pos.vx += clamp(drag.vx * 0.35, -500, 500);
    pos.vy += clamp(drag.vy * 0.35, -500, 500);
    Object.assign(goal, keepInside({
      x: goal.x + clamp(drag.vx * 0.12, -160, 160),
      y: goal.y + clamp(drag.vy * 0.12, -160, 160),
    }, viewport(), edges()));
    try { body.releasePointerCapture?.(drag.id); } catch { /* already released */ }
    state.drag = null;
    state.pinned = true;
    body.style.cursor = 'grab';
    ensureLoop();
  };
  body.addEventListener('pointerup', endDrag);
  body.addEventListener('pointercancel', endDrag);
  body.addEventListener('click', (event) => event.stopPropagation());
}
