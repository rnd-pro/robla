/**
 * Observe the entire stage, including its controls. A child can handle a drag without hiding it from the actors.
 * Only leaving the stage itself releases the gaze. Focus changes within the page do not count as window blur.
 *
 * @param {Element} stage
 * @param {(event: PointerEvent) => void} move
 * @param {(event: PointerEvent | FocusEvent) => void} leave
 * @returns {() => void} Stops observing the stage.
 */
export function watchGazePointer(stage, move, leave) {
  let controller = new AbortController();
  let signal = controller.signal;
  let capture = {
    capture: true,
    passive: true,
    signal,
  };
  stage.addEventListener('pointermove', move, capture);
  stage.addEventListener('pointercancel', leave, capture);
  stage.addEventListener('pointerleave', leave, {
    signal,
  });
  stage.ownerDocument?.defaultView?.addEventListener('blur', leave, {
    signal,
  });
  return () => controller.abort();
}
