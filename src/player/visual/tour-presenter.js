/**
 * Presenter for a compiled tour: turns cue events into attention requests for the
 * cursor, the same modes the ShowMD runtime uses.
 *
 *   focus:frame          -> attention mode `frame` around the target
 *   interaction:click    -> attention mode `click`
 *   interaction:select   -> attention mode `native-selection` (quote when the cue has one)
 *   annotation           -> attention mode `marker` (shape and intent from the cue)
 *   interaction:scroll   -> smooth scroll so the target is centred
 *   interaction:navigate -> left to the host (routing is not a presenter action)
 *
 * The click is only drawn; `onClick` tells the host when the press lands, so it can
 * activate the control. The press lands when the drawn halo shows, or at the latest when the click
 * gesture completes: a throttled tab that draws no frame inside the short halo window still presses. With `animatedScroll`, drawn marks are erased once the page moves.
 *
 * `scrollAnchor` names what a scroll brings into view for a target, for example the section around it; the gesture
 * still points at the target. Let the presenter do all of a tour's scrolling: a page that scrolls on its own moves
 * against the presenter's scroll.
 *
 * Plug it into `createTourPlayer({ presenter })`. The player calls `perform(event)`
 * for every cue and `clear()` on seek and stop.
 */
import { ShowAttentionController } from './attention.js';
import { createPresenterCursor } from './cursor.js';
import { scrollContainers, scrollSpaceIntoView } from './scroll.js';

/** The presenter scroll running in each document: a page moves one way at a time, whichever performer moves it. */
const scrolling = new WeakMap();

/** How far from the top of the visible area a tall scroll anchor may rest. */
const ANCHOR_TOLERANCE_PX = 16;

/**
 * @param {{
 *   document?: Document,
 *   resolveTarget?: (targetId: string) => Element | null,
 *   visibleArea?: () => ({ left: number, top: number, right: number, bottom: number } | null),
 *   cursorOptions?: object,
 *   animatedScroll?: boolean,
 *   scrollBoundary?: Element,
 *   scrollAnchor?: ((target: Element) => Element | null) | null,
 *   onClick?: (target: Element, event: object) => void,
 *   onError?: (error: unknown, event: object) => void,
 * }} [options]
 */
export function createTourPresenter(options = {}) {
  const doc = options.document ?? globalThis.document;
  const resolve = options.resolveTarget ?? ((id) => defaultTarget(id, doc));
  const anchorOf = (target) => options.scrollAnchor?.(target) ?? target;
  const panelTargets = () => [...doc.querySelectorAll('[data-robla-panel-target]')];
  const cursor = createPresenterCursor(doc, options.cursorOptions ?? {});
  const attention = new ShowAttentionController({ cursor, resolveTarget: (target) => target });
  let scroll = null;
  // A gesture held until a scroll already under way arrives.
  let waiting = null;
  // The control the next drawn press belongs to.
  let pressed = null;
  const land = (press) => {
    if (!pressed || (press && pressed !== press)) return;
    const { target, event } = pressed;
    pressed = null;
    options.onClick?.(target, event);
  };
  const stopPressWatch = options.onClick ? watchPress(cursor.getOverlay(), () => land()) : () => {};

  const visibleArea = (target) => {
    if (target.getRootNode().host?.hasAttribute('data-robla-panel-target')) return null;
    let view = doc.defaultView;
    let area = options.visibleArea?.() ?? null;
    if (!view) return area;
    let viewport = area ?? { left: 0, top: 0, right: view.innerWidth, bottom: view.innerHeight };
    let bounds = target.getBoundingClientRect();
    let bottom = viewport.bottom;
    for (let panel of panelTargets()) {
      let rect = panel.shadowRoot.querySelector('.panel').getBoundingClientRect();
      if (rect.height && rect.top > viewport.top && rect.top < bottom
        && rect.left < bounds.right && rect.right > bounds.left) {
        bottom = rect.top;
      }
    }
    // A DOMRect does not survive spreading: its edges are copied by name.
    return bottom === viewport.bottom ? area : { top: viewport.top, left: viewport.left, right: viewport.right, bottom };
  };

  const frame = (target) => {
    const area = visibleArea(target);
    if (!area) return {};
    const { left, top, right, bottom } = area;
    return { viewport: { left, top, right, bottom, width: globalThis.innerWidth, height: globalThis.innerHeight } };
  };

  const focusScrollArea = (target) => {
    let view = doc.defaultView;
    if (!view || !target.getClientRects?.().length) return;
    let area = visibleArea(target) ?? { top: 0, right: view.innerWidth, bottom: view.innerHeight, left: 0 };
    let rect = target.getBoundingClientRect();
    let visible = { top: area.top, right: area.right, bottom: area.bottom, left: area.left };
    for (let container of scrollContainers(target, doc)) {
      if (container === doc.scrollingElement) continue;
      let bounds = container.getBoundingClientRect();
      visible.top = Math.max(visible.top, bounds.top + container.clientTop);
      visible.left = Math.max(visible.left, bounds.left + container.clientLeft);
      visible.bottom = Math.min(visible.bottom, bounds.top + container.clientTop + container.clientHeight);
      visible.right = Math.min(visible.right, bounds.left + container.clientLeft + container.clientWidth);
    }
    let clippedWidth = Math.min(rect.right, visible.right) - Math.max(rect.left, visible.left);
    let clippedHeight = Math.min(rect.bottom, visible.bottom) - Math.max(rect.top, visible.top);
    if (clippedWidth + 1 >= Math.min(rect.width, visible.right - visible.left)
      && clippedHeight + 1 >= Math.min(rect.height, visible.bottom - visible.top)) return;
    return visible;
  };

  const request = (event, base) => {
    try {
      const result = attention.present({ ...base, gestureId: `${event.cellId}:${event.kind}` });
      if (result && typeof result.catch === 'function') result.catch((error) => options.onError?.(error, event));
    } catch (error) {
      options.onError?.(error, event);
    }
  };

  /** Starts a scroll of this presenter, ending the one any presenter of the document is still in. */
  const startScroll = (anchor, run) => {
    scrolling.get(doc)?.controller.abort();
    const controller = new AbortController();
    const running = { anchor, controller, done: null };
    scrolling.set(doc, running);
    scroll = controller;
    running.done = run(controller.signal).finally(() => {
      if (scrolling.get(doc) === running) scrolling.delete(doc);
      if (scroll === controller) scroll = null;
    });
    return running;
  };

  /** Draws a gesture once its target is in view, scrolling there first when it is clipped. */
  const inView = (target, event, gesture) => {
    waiting?.abort();
    waiting = null;
    const anchor = anchorOf(target);
    // A page already on its way there is left to finish: ending it at speed to start anew would stop it dead.
    const running = scrolling.get(doc);
    if (running?.anchor === anchor) {
      if (scroll !== running.controller) scroll?.abort();
      const held = new AbortController();
      waiting = held;
      void running.done.then(() => {
        if (!held.signal.aborted && !running.controller.signal.aborted) gesture();
      }).catch(() => {});
      return;
    }
    scroll?.abort();
    scroll = null;
    const area = focusScrollArea(anchor);
    // An anchor too tall to show whole is in place once it starts at the top and the target shows.
    const placed = area && anchor !== target && !focusScrollArea(target)
      && Math.abs(anchor.getBoundingClientRect().top - area.top) <= ANCHOR_TOLERANCE_PX;
    if (!area || placed) {
      gesture();
      return;
    }
    cursor.clearAccumulatedAnnotations();
    const { controller, done } = startScroll(anchor, (signal) => scrollSpaceIntoView(anchor, {
      document: doc,
      cursor,
      scrollBoundary: options.scrollBoundary,
      signal,
      // A tall anchor is a section with its own padding: it starts right at the top.
      area: anchor === target ? area : { ...area, headroom: 0 },
      budgetMs: event.gestureDurationMs || 1_000,
    }));
    void done.then(() => {
      if (!controller.signal.aborted) gesture();
    }).catch((error) => {
      if (!controller.signal.aborted) options.onError?.(error, event);
    });
  };

  // Show the arrow once the host page is laid out, as the ShowMD runtime does.
  globalThis.requestAnimationFrame?.(() => cursor.present?.());

  return {
    cursor,
    perform(event) {
      const target = event.targetId
        ? panelTargets().find((panel) => panel.getAttribute('data-robla-panel-target') === event.targetId)
          ?.shadowRoot.querySelector('.panel') ?? resolve(event.targetId)
        : null;
      if (!target) return;
      const cue = event.cue ?? {};
      switch (event.kind) {
        case 'interaction:scroll':
          if (options.animatedScroll || options.scrollBoundary) {
            // Marks are drawn in viewport space: once the content moves they point at nothing.
            const eraseMarks = () => cursor.clearAccumulatedAnnotations();
            doc.addEventListener('scroll', eraseMarks, { capture: true, once: true });
            const anchor = anchorOf(target);
            const { controller, done } = startScroll(anchor, (signal) => scrollSpaceIntoView(anchor, {
              document: doc,
              cursor,
              scrollBoundary: options.scrollBoundary,
              signal,
              area: visibleArea(target),
              budgetMs: event.gestureDurationMs || 1_000,
            }));
            void done.catch((error) => {
              if (!controller.signal.aborted) options.onError?.(error, event);
            }).finally(() => {
              // The browser dispatches `scroll` in the next frame: a short scroll that is already done has not
              // reported yet, so the listener stays one more frame.
              const stop = () => doc.removeEventListener('scroll', eraseMarks, { capture: true });
              const view = doc.defaultView ?? globalThis;
              if (view.requestAnimationFrame) view.requestAnimationFrame(stop);
              else stop();
            });
            return;
          }
          anchorOf(target).scrollIntoView?.({ block: 'center', behavior: 'smooth' });
          return;
        case 'focus:frame':
          inView(target, event, () => request(event, { mode: 'frame', target, frame: frame(target) }));
          return;
        case 'interaction:click': {
          inView(target, event, () => {
            const press = { target, event };
            pressed = press;
            request(event, { mode: 'click', target, frame: frame(target) });
            void attention.whenSettled().then((terminal) => {
              if (terminal?.status === 'completed') land(press);
            });
          });
          return;
        }
        case 'interaction:select': {
          const quote = cue.quote ?? event.refinements?.quote;
          inView(target, event, () => request(event, { mode: 'native-selection', target, ...(quote ? { quote } : {}) }));
          return;
        }
        case 'annotation': {
          const annotation = cue.annotation ?? {};
          inView(target, event, () => request(event, {
            mode: 'marker',
            marker: annotation.marker || 'underline',
            intent: annotation.intent || 'emphasize',
            target,
            frame: frame(target),
          }));
          return;
        }
        default:
          return;
      }
    },

    clear() {
      pressed = null;
      waiting?.abort();
      scroll?.abort();
      attention.clearTransient('cleared', { preserveInk: false, preserveCursor: true });
    },

    destroy() {
      pressed = null;
      stopPressWatch();
      waiting?.abort();
      scroll?.abort();
      attention.dispose();
      cursor.dispose?.();
    },
  };
}

/** Calls `onPress` each time the click ripple of the overlay appears. */
function watchPress(overlay, onPress) {
  const halo = overlay?.querySelector('.pc-click');
  const Observer = overlay?.ownerDocument?.defaultView?.MutationObserver
    ?? globalThis.MutationObserver;
  if (!halo || !Observer) return () => {};
  let shown = false;
  const observer = new Observer(() => {
    const visible = halo.style.display === 'block';
    if (visible && !shown) onPress();
    shown = visible;
  });
  observer.observe(halo, { attributes: true, attributeFilter: ['style'] });
  return () => observer.disconnect();
}

function defaultTarget(id, doc) {
  if (!id || !doc) return null;
  const escaped = String(id).replace(/["\\]/gu, '\\$&');
  return doc.querySelector(`[data-tour="${escaped}"]`) ?? (() => {
    try {
      return doc.querySelector(id);
    } catch {
      return null;
    }
  })();
}
