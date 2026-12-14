const clamp = (value, min, max) => Math.max(min, Math.min(max, value));

/** How far the body keeps from the edge of its layer, past its drawing. */
export const EDGE_MARGIN = 10;

/**
 * How far the body's centre keeps from each edge of its layer: its drawn extent at the body's scale, never less than its
 * collision radius, plus the margin.
 *
 * @param {{ collision: number, extent: import('./rig-character.js').PresenterExtent }} placement
 * @param {number} scale
 * @returns {import('./rig-character.js').PresenterExtent}
 */
export function edgeKeepOut({ collision, extent }, scale) {
  let side = (reach) => Math.max(collision, reach * scale) + EDGE_MARGIN;
  return {
    left: side(extent.left),
    right: side(extent.right),
    top: side(extent.top),
    bottom: side(extent.bottom),
  };
}

/**
 * @param {{ x: number, y: number }} point
 * @param {{ width: number, height: number }} view
 * @param {import('./rig-character.js').PresenterExtent} edges from `edgeKeepOut`
 */
export const keepInside = (point, view, edges) => ({
  x: clamp(point.x, edges.left, view.width - edges.right),
  y: clamp(point.y, edges.top, view.height - edges.bottom),
});

/**
 * Where the presenter's body may perch: beside the claw, inside its layer, off the player, outside the selection frame
 * being presented; and what it is marking right now, which its cloud must not cover.
 *
 * @param {{ doc: Document, win: Window, overlay: HTMLElement, resolvePlayer: () => Element | null,
 *   viewport: () => { width: number, height: number }, placement: import('./rig-character.js').PresenterPlacement,
 *   bodySize: () => number, state: any }} rig `state` holds the rig's `outward`, `reachNow`, `perchSign`,
 *   `selectionSide` and `plan`
 */
export function createRigPerch({ doc, win, overlay, resolvePlayer, viewport, placement, bodySize, state }) {
  // The body perches, and keeps off the player and the selection frame, by its collision circle; the edges keep its
  // whole drawing on screen.
  let radius = placement.collision;
  const PERCH_GAP_PX = radius + 14;
  let edges = () => edgeKeepOut(placement, bodySize());
  // Keep the body inside the viewport and off the player; when the preferred
  // side is blocked, perch on the other side of the cursor.
  let fit = (point) => {
    let view = viewport();
    let player = resolvePlayer()?.getBoundingClientRect();
    let place = (sign) => keepInside({
      x: point.x + state.outward.x * sign * state.reachNow,
      y: point.y + state.outward.y * sign * state.reachNow,
    }, view, edges());
    let blocked = (spot) => player
      && spot.x + radius > player.left - 12 && spot.x - radius < player.right + 12
      && spot.y + radius > player.top - 12 && spot.y - radius < player.bottom + 12;
    // Hysteresis: keep the current side until it is actually unusable, so a
    // perch evaluated every frame never flickers between the two sides.
    let unusable = (candidate) => blocked(candidate)
      || Math.hypot(candidate.x - point.x, candidate.y - point.y) < radius + 60;
    let spot = place(state.perchSign);
    if (unusable(spot)) {
      let other = place(-state.perchSign);
      if (!unusable(other)) {
        spot = other;
        state.perchSign = -state.perchSign;
      }
    }
    return clearOfSelection(spot, view);
  };

  // The selection frame holds the text being presented: the body perches
  // outside it, on whichever side needs the least flight.
  let selectionRect = () => {
    for (let frame of doc.querySelectorAll('.pc-marquee')) {
      if (frame.classList.contains('pc-marquee-faded')) continue;
      let rect = frame.getBoundingClientRect();
      if (rect.width > 4 && rect.height > 4 && win.getComputedStyle(frame).opacity !== '0') return rect;
    }
    return null;
  };
  let clearOfSelection = (spot, view) => {
    let rect = selectionRect();
    if (!rect) return spot;
    let gap = radius + 14;
    let box = { left: rect.left - gap, right: rect.right + gap, top: rect.top - gap, bottom: rect.bottom + gap };
    if (spot.x <= box.left || spot.x >= box.right || spot.y <= box.top || spot.y >= box.bottom) return spot;
    let inside = (candidate) => candidate.x > box.left && candidate.x < box.right && candidate.y > box.top && candidate.y < box.bottom;
    let candidates = [
      { x: box.left, y: spot.y }, { x: box.right, y: spot.y },
      { x: spot.x, y: box.top }, { x: spot.x, y: box.bottom },
    ].map((candidate) => keepInside(candidate, view, edges()));
    // Nearest free side, but the side already in use wins unless another is
    // clearly (80px) shorter, so the body does not hop around the frame.
    let cost = (candidate, index) => (inside(candidate) ? Infinity
      : Math.hypot(candidate.x - spot.x, candidate.y - spot.y) - (index === state.selectionSide ? 80 : 0));
    let best = -1;
    candidates.forEach((candidate, index) => {
      if (cost(candidate, index) < (best < 0 ? Infinity : cost(candidates[best], best))) best = index;
    });
    if (best < 0) return spot;
    state.selectionSide = best;
    return candidates[best];
  };

  // Where the body perches for a given side of the (final) selection rect: just
  // outside it, level with the claw, kept inside the viewport.
  let sidePerch = (side, rect, point) => {
    let view = viewport();
    let reachNow = state.reachNow;
    // Beside the claw at the default arm length (the end of the selection), but
    // never closer to the frame than the body gap.
    let raw = side === 'right' ? { x: Math.max(rect.right + PERCH_GAP_PX, point.x + reachNow), y: clamp(point.y, rect.top, rect.bottom) }
      : side === 'left' ? { x: Math.min(rect.left - PERCH_GAP_PX, point.x - reachNow), y: clamp(point.y, rect.top, rect.bottom) }
        : side === 'top' ? { x: clamp(point.x, rect.left, rect.right), y: Math.min(rect.top - PERCH_GAP_PX, point.y - reachNow) }
          : { x: clamp(point.x, rect.left, rect.right), y: Math.max(rect.bottom + PERCH_GAP_PX, point.y + reachNow) };
    let spot = keepInside(raw, view, edges());
    let player = resolvePlayer()?.getBoundingClientRect();
    let blocked = Boolean(player
      && spot.x + radius > player.left - 12 && spot.x - radius < player.right + 12
      && spot.y + radius > player.top - 12 && spot.y - radius < player.bottom + 12);
    return { ...spot, shift: Math.hypot(spot.x - raw.x, spot.y - raw.y), blocked };
  };
  // The body settles in free space beside the final selection (right of it in
  // the usual case) and reaches with the arm on that side, so the arm never
  // crosses the body.
  let choosePlan = (point, box) => {
    let rect = box && box.width > 1 && box.height > 1 ? box
      : { left: point.x - 20, right: point.x + 20, top: point.y - 20, bottom: point.y + 20 };
    let best = null;
    for (let side of ['right', 'left', 'top', 'bottom']) {
      let spot = sidePerch(side, rect, point);
      let score = spot.shift + (spot.blocked ? 1000 : 0);
      if (!best || score < best.score - 1e-6) best = { side, spot, score };
      if (score < 8) break;
    }
    let workArm = best.side === 'right' ? 0 : best.side === 'left' ? 1 : (point.x <= best.spot.x ? 0 : 1);
    return { rect, hasBox: Boolean(box && box.width > 1 && box.height > 1), side: best.side, workArm, perch: { x: best.spot.x, y: best.spot.y } };
  };
  // The frame the body must not cross: what is drawn so far plus the final frame. The frame grows while it is drawn
  // and the body trails its perch, so the union keeps the body out of the part that is still to be selected.
  let planFrame = () => {
    let { plan } = state;
    let live = selectionRect();
    let rect = live || (plan && plan.hasBox ? plan.rect : null);
    if (live && plan && plan.hasBox) {
      rect = {
        left: Math.min(live.left, plan.rect.left), top: Math.min(live.top, plan.rect.top),
        right: Math.max(live.right, plan.rect.right), bottom: Math.max(live.bottom, plan.rect.bottom),
      };
    }
    return rect;
  };
  // Live perch: tracks the actual selection frame once it is on screen.
  let planPerch = (point) => {
    let spot = sidePerch(state.plan.side, planFrame() || state.plan.rect, point);
    return clearOfSelection({ x: spot.x, y: spot.y }, viewport());
  };

  // What the presenter is marking right now (the selection frame and the ink
  // stroke): the speech cloud must not cover it. Cached for a few frames.
  let focusCache = { at: -1e9, zones: [] };
  let focusZones = (time) => {
    if (time - focusCache.at < 100) return focusCache.zones;
    let zones = [];
    let frame = selectionRect();
    if (frame) zones.push({ left: frame.left, top: frame.top, right: frame.right, bottom: frame.bottom });
    for (let path of overlay.querySelectorAll('.pc-ink path')) {
      if (!path.getAttribute('d')) continue;
      let box = path.getBoundingClientRect();
      if (box.width > 4 || box.height > 4) zones.push({ left: box.left, top: box.top, right: box.right, bottom: box.bottom });
    }
    focusCache = { at: time, zones };
    return zones;
  };

  return {
    edges,
    fit,
    selectionRect,
    clearOfSelection,
    choosePlan,
    planPerch,
    planFrame,
    focusZones,
  };
}
