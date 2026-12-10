/**
 * The show brings a target into view the way a hand would: the claw lands on the page, closes and pushes the content,
 * so the page moves exactly as far as the hand does, in a few pushes if need be. Over a long way it flicks the page
 * once and lets it glide to the target. Every scrollable box
 * that holds the target moves with it (article, panel, the window), and the readable area of the lesson (below a
 * sticky header, above a dock) decides where the target is centred. Ported from the CV tour player
 * (src/static-pages/js/tour-player/targetResolution.js).
 */

const HAND_MIN_BUDGET_MS = 600;
/** A way longer than this many heights of the scrolled box is flicked instead of pushed. */
const FLICK_FROM_HEIGHTS = 1.5;
/** How far the hand holds the page in a flick and how far it flies on after letting go, in heights of the box. */
const FLICK_REACH = 0.6;
const FLICK_FOLLOW = 0.12;
const FLICK_FOLLOW_MS = 260;
/** A flick quicker than this is not seen as one; a slower one is a push. */
const FLICK_PUSH_MS = Object.freeze([80, 200]);
/** How the speed builds up under the hand and dies away after it. */
const FLICK_RISE = 3;
const FLICK_FADE = 2.5;

function abortError(signal) {
  if (signal?.reason instanceof Error) return signal.reason;
  const error = new Error('Show scroll was aborted');
  error.name = 'AbortError';
  return error;
}

/** A tall target's heading and instruction stay visible: it starts at the top of the area instead of its middle. */
export function resolveScrollAnchor(target) {
  if (!target?.classList?.contains?.('portfolio-tour-target')) return target;
  if ((Number(target.offsetHeight) || 0) > 0) return target;
  const block = target.nextElementSibling;
  if (!block || block.classList?.contains?.('portfolio-tour-target')) return target;
  return (Number(block.offsetHeight) || 0) > 0 ? block : target;
}

/** Every box between the target and the window that can scroll, the window last. */
export function scrollContainers(target, document) {
  let view = document?.defaultView || globalThis;
  let root = document?.scrollingElement || document?.documentElement || null;
  let containers = [];
  let seen = new Set();
  let canScrollAxis = (styleValue) => styleValue === 'auto' || styleValue === 'scroll' || styleValue === 'overlay';
  let add = (element) => {
    if (!element || seen.has(element)) return;
    let style = element !== root && typeof view?.getComputedStyle === 'function'
      ? view.getComputedStyle(element)
      : null;
    let scrollableY = Number(element.scrollHeight) > Number(element.clientHeight) + 1
      && (!style || canScrollAxis(style.overflowY));
    let scrollableX = Number(element.scrollWidth) > Number(element.clientWidth) + 1
      && (!style || canScrollAxis(style.overflowX));
    if (!scrollableY && !scrollableX) return;
    seen.add(element);
    containers.push(element);
  };
  let current = target?.parentElement || target?.getRootNode?.()?.host || null;
  while (current) {
    add(current);
    let next = current.parentElement || current.getRootNode?.()?.host || null;
    if (next === current) break;
    current = next;
  }
  add(root);
  return containers;
}

function offsets(containers) {
  return containers.map((element) => ({
    element,
    left: Number(element.scrollLeft) || 0,
    top: Number(element.scrollTop) || 0,
  }));
}

function applyOffsets(rows, progress) {
  for (const row of rows) {
    row.element.scrollLeft = row.startLeft + (row.endLeft - row.startLeft) * progress;
    row.element.scrollTop = row.startTop + (row.endTop - row.startTop) * progress;
  }
}

function easeInOutCubic(progress) {
  return progress < 0.5
    ? 4 * progress * progress * progress
    : 1 - ((-2 * progress + 2) ** 3) / 2;
}

const easeInOutSine = (progress) => -(Math.cos(Math.PI * progress) - 1) / 2;

/**
 * Where the target should sit: the centre of the readable area, or its top for a target taller than the area.
 * `area` is { top, bottom, headroom? } in viewport coordinates, `headroom` the space left above a tall target
 * (default 12); null means the whole window.
 */
export function aimFor(rect, area, view) {
  const top = area ? area.top : 0;
  const bottom = area ? area.bottom : (view?.innerHeight || 720);
  // A section made to the area's height sits flush in it, with no strip of its neighbour above.
  if (Math.abs(rect.height - (bottom - top)) <= 1) return { current: rect.top, aim: top };
  const tall = rect.height > (bottom - top) - 24;
  return {
    current: tall ? rect.top : rect.top + rect.height / 2,
    aim: tall ? top + (area?.headroom ?? 12) : (top + bottom) / 2,
  };
}

/**
 * Plans the scroll by starting with native centering, then applying the readable-area
 * correction from the innermost scroll container outward.
 */
function planRows(anchor, { document, area, scrollBoundary }) {
  if (scrollBoundary) {
    if (!scrollBoundary.contains(anchor)) return [];
    const { current, aim } = aimFor(anchor.getBoundingClientRect(), area ?? scrollBoundary.getBoundingClientRect(), document?.defaultView);
    const { scrollLeft, scrollTop } = scrollBoundary;
    const maxTop = Math.max(0, scrollBoundary.scrollHeight - scrollBoundary.clientHeight);
    return [{
      element: scrollBoundary,
      startLeft: scrollLeft,
      endLeft: scrollLeft,
      startTop: scrollTop,
      endTop: Math.max(0, Math.min(maxTop, scrollTop + current - aim)),
    }];
  }
  const view = document?.defaultView || globalThis;
  const containers = scrollContainers(anchor, document);
  if (!containers.length) return [];
  const before = offsets(containers);
  anchor.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' });
  const after = offsets(containers);
  const rect = anchor.getBoundingClientRect();
  const { current, aim } = aimFor(rect, area, view);
  let remaining = current - aim;
  const rows = before.map((row, index) => {
    let nativeTop = after[index]?.top ?? row.top;
    let maxTop = Math.max(0, row.element.scrollHeight - row.element.clientHeight);
    let endTop = Math.min(maxTop, Math.max(0, nativeTop + remaining));
    remaining -= endTop - nativeTop;
    return {
      element: row.element,
      startLeft: row.left,
      startTop: row.top,
      endLeft: after[index]?.left ?? row.left,
      endTop,
    };
  });
  applyOffsets(rows, 0);
  return rows;
}

/**
 * One flick of the page: the hand speeds up, lets go at full speed, and the page glides on, ever slower, until it
 * stops on the target. The page leaves the hand at the hand's own speed, unless the way is too long for the time.
 *
 * @param {{ distance: number, height: number, durationMs: number }} options `height` is the scrolled box's
 * @returns {{ stroke: number, pushMs: number, durationMs: number, at: (ms: number) => { page: number, hand: number } }}
 *   `at` gives how far the page and the hand have moved; a short glide ends before the time given
 */
export function planFlick({ distance, height, durationMs }) {
  const stroke = Math.min(distance / 2, height * FLICK_REACH);
  const rest = distance - stroke;
  // Equal speeds at release: FLICK_RISE * stroke / pushMs = FLICK_FADE * rest / glideMs.
  const glidePerPush = (FLICK_FADE * rest) / (FLICK_RISE * stroke);
  const [shortest, longest] = FLICK_PUSH_MS;
  const pushMs = Math.max(shortest, Math.min(longest, durationMs / (1 + glidePerPush)));
  const glideMs = Math.max(1, Math.min(durationMs - pushMs, pushMs * glidePerPush));
  return {
    stroke,
    pushMs,
    durationMs: pushMs + glideMs,
    at(ms) {
      if (ms < pushMs) {
        const moved = stroke * Math.max(0, ms / pushMs) ** FLICK_RISE;
        return { page: moved, hand: moved };
      }
      const glided = Math.min(1, (ms - pushMs) / glideMs);
      const followed = Math.min(1, (ms - pushMs) / FLICK_FOLLOW_MS);
      return {
        page: stroke + rest * (1 - (1 - glided) ** FLICK_FADE),
        hand: stroke + height * FLICK_FOLLOW * (1 - (1 - followed) ** 2),
      };
    },
  };
}

/** A plain animated scroll: the target moves to the centre of the readable area. */
export function animateScrollIntoView(target, { document, signal, durationMs = 300, area = null, scrollBoundary = null } = {}) {
  if (!target?.scrollIntoView) return Promise.resolve();
  if (signal?.aborted) return Promise.reject(abortError(signal));
  const anchor = resolveScrollAnchor(target);
  const view = document?.defaultView || globalThis;
  const requestFrame = view?.requestAnimationFrame?.bind(view);
  const cancelFrame = view?.cancelAnimationFrame?.bind(view) || (() => {});
  const rows = planRows(anchor, { document, area, scrollBoundary });
  const reducedMotion = view?.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches === true;
  const duration = reducedMotion ? 0 : Math.max(0, Number(durationMs) || 0);
  if (!requestFrame || !duration || rows.every((row) => row.startLeft === row.endLeft && row.startTop === row.endTop)) {
    applyOffsets(rows, 1);
    return Promise.resolve();
  }
  return new Promise((resolve, reject) => {
    let frameId = null;
    let startedAt = null;
    const cleanup = () => signal?.removeEventListener?.('abort', onAbort);
    const onAbort = () => {
      if (frameId !== null) cancelFrame(frameId);
      cleanup();
      reject(abortError(signal));
    };
    const step = (timestamp) => {
      if (signal?.aborted) return onAbort();
      if (startedAt === null) startedAt = timestamp;
      const progress = Math.min(1, Math.max(0, (timestamp - startedAt) / duration));
      applyOffsets(rows, easeInOutCubic(progress));
      if (progress < 1) {
        frameId = requestFrame(step);
        return;
      }
      cleanup();
      resolve();
    };
    signal?.addEventListener?.('abort', onAbort, { once: true });
    frameId = requestFrame(step);
  });
}

/**
 * The claw pushes the page: it lands on the page, grips, pushes the content by its own stroke, lets go and lifts back
 * for the next push. A long way takes one flick instead (see `planFlick`). Anything the hand cannot do (no presenter, reduced motion, a short distance) falls back to the
 * plain animated scroll.
 */
export function animateScrollWithHand(target, { document, signal, durationMs = 1800, cursor = null, area = null, scrollBoundary = null } = {}) {
  const plain = () => animateScrollIntoView(target, { document, signal, durationMs: Math.min(700, durationMs), area, scrollBoundary });
  if (!target?.scrollIntoView) return Promise.resolve();
  if (signal?.aborted) return Promise.reject(abortError(signal));
  const view = document?.defaultView || globalThis;
  const requestFrame = view?.requestAnimationFrame?.bind(view);
  const cancelFrame = view?.cancelAnimationFrame?.bind(view) || (() => {});
  const reducedMotion = view?.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches === true;
  if (
    !requestFrame || reducedMotion
    || typeof cursor?.planApproach !== 'function'
    || typeof cursor?.presentCursorFrame !== 'function'
    || typeof cursor?.setGrip !== 'function'
  ) return plain();

  const anchor = resolveScrollAnchor(target);
  const rows = planRows(anchor, { document, area, scrollBoundary });
  const primary = rows.reduce((best, row) => (
    Math.abs(row.endTop - row.startTop) > Math.abs(best.endTop - best.startTop) ? row : best
  ), rows[0]);
  const delta = primary ? primary.endTop - primary.startTop : 0;
  if (!primary || Math.abs(delta) < 48) {
    applyOffsets(rows, 1);
    return Promise.resolve();
  }

  const root = document?.scrollingElement || document?.documentElement;
  const isPage = primary.element === root;
  const box = isPage
    ? { left: 0, top: 0, width: view.innerWidth, height: view.innerHeight }
    : primary.element.getBoundingClientRect();
  const direction = Math.sign(delta);
  const handX = box.left + box.width * 0.5;
  const total = Math.abs(delta);
  // Comfortable pushes cover about 58% of the panel; a short slot takes fewer, longer ones (at least ~240 ms per push).
  const byReach = Math.ceil(total / (box.height * 0.9));
  const comfortable = Math.ceil(total / (box.height * 0.58));
  const byTime = Math.max(1, Math.floor((durationMs * 0.66) / 240));
  const pushes = Math.max(byReach, Math.min(comfortable, byTime));
  const flicks = total > box.height * FLICK_FROM_HEIGHTS;
  const stroke = flicks ? box.height * FLICK_REACH : total / pushes;
  const handFrom = direction > 0
    ? Math.min(box.top + box.height * 0.96, box.top + box.height * 0.06 + stroke)
    : Math.max(box.top + box.height * 0.04, box.bottom - box.height * 0.06 - stroke);
  const surface = isPage ? anchor : primary.element;
  const point = (y) => cursor.presentCursorFrame?.(surface, { point: { x: handX, y }, preserveInk: true });

  return new Promise((resolve, reject) => {
    let frameId = null;
    let finished = false;
    const done = (settle, value) => {
      if (finished) return;
      finished = true;
      if (frameId !== null) cancelFrame(frameId);
      signal?.removeEventListener?.('abort', onAbort);
      try { cursor.setGrip?.(false); } catch { /* the claw is already gone */ }
      settle(value);
    };
    const onAbort = () => done(reject, abortError(signal));
    signal?.addEventListener?.('abort', onAbort, { once: true });

    // Timeline in ms: approach, then per push: grip, push, release, lift back (not after the last one).
    const approach = cursor.planApproach(surface, { cursor: { x: handX, y: handFrom } });
    const naturalApproachMs = Math.max(0, Number(approach?.durationMs) || 0);
    const approachMs = Math.min(naturalApproachMs, durationMs * 0.34);
    const approachSpeed = approachMs > 0 ? naturalApproachMs / approachMs : 1;
    const room = Math.max(160, durationMs - approachMs);
    const flick = flicks ? planFlick({ distance: total, height: box.height, durationMs: room }) : null;
    const liftMs = Math.min(160, durationMs * 0.1);
    const pushBudget = Math.max(150, room - (pushes - 1) * liftMs);
    const pushMs = Math.max(120, pushBudget / pushes);

    let phase = 'approach';
    let index = 0;
    let phaseStart = null;
    let covered = 0;
    const step = (timestamp) => {
      frameId = null;
      if (finished) return;
      if (signal?.aborted) return onAbort();
      if (phaseStart === null) phaseStart = timestamp;
      const elapsed = timestamp - phaseStart;
      if (phase === 'approach') {
        approach?.render?.(Math.min(elapsed, approachMs) * approachSpeed);
        if (elapsed >= approachMs) { phase = flick ? 'flick' : 'push'; phaseStart = timestamp; cursor.setGrip(true); }
      } else if (phase === 'flick') {
        const { page, hand } = flick.at(elapsed);
        if (elapsed >= flick.pushMs) cursor.setGrip(false);
        applyOffsets(rows, page / total);
        point(handFrom - direction * hand);
        if (elapsed >= flick.durationMs) return done(resolve);
      } else if (phase === 'push') {
        const progress = Math.min(1, elapsed / pushMs);
        const moved = stroke * easeInOutSine(progress);
        applyOffsets(rows, Math.min(1, (covered + moved) / total));
        point(handFrom - direction * moved);
        if (progress >= 1) {
          covered += stroke;
          index += 1;
          if (index >= pushes) return done(resolve);
          cursor.setGrip(false);
          phase = 'lift';
          phaseStart = timestamp;
        }
      } else {
        const progress = Math.min(1, elapsed / liftMs);
        point(handFrom - direction * stroke * (1 - easeInOutSine(progress)));
        if (progress >= 1) { phase = 'push'; phaseStart = timestamp; cursor.setGrip(true); }
      }
      frameId = requestFrame(step);
    };
    frameId = requestFrame(step);
  }).then(() => {
    // The claw stays on the page: the gesture that follows approaches from here.
    applyOffsets(rows, 1);
  });
}

/**
 * The one way the show brings anything into view: the claw pushes the page when the slot allows it, otherwise the
 * plain animated scroll.
 */
export function scrollSpaceIntoView(target, { document, signal, cursor = null, budgetMs = 0, durationMs = 300, area = null, scrollBoundary = null } = {}) {
  return Number(budgetMs) >= HAND_MIN_BUDGET_MS && cursor
    ? animateScrollWithHand(target, { document, signal, cursor, durationMs: Math.max(360, budgetMs - 350), area, scrollBoundary })
    : animateScrollIntoView(target, { document, signal, durationMs, area, scrollBoundary });
}

export { HAND_MIN_BUDGET_MS };
