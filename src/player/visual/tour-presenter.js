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
 * Plug it into `createTourPlayer({ presenter })`. The player calls `perform(event)`
 * for every cue and `clear()` on seek and stop.
 */
import { ShowAttentionController } from './attention.js';
import { createPresenterCursor } from './cursor.js';
import { scrollContainers, scrollSpaceIntoView } from './scroll.js';

/**
 * @param {{
 *   document?: Document,
 *   resolveTarget?: (targetId: string) => Element | null,
 *   visibleArea?: () => ({ left: number, top: number, right: number, bottom: number } | null),
 *   cursorOptions?: object,
 *   animatedScroll?: boolean,
 *   onClick?: (target: Element, event: object) => void,
 *   onError?: (error: unknown, event: object) => void,
 * }} [options]
 */
export function createTourPresenter(options = {}) {
  const doc = options.document ?? globalThis.document;
  const resolve = options.resolveTarget ?? ((id) => defaultTarget(id, doc));
  const panelTargets = () => [...doc.querySelectorAll('[data-robla-panel-target]')];
  const cursor = createPresenterCursor(doc, options.cursorOptions ?? {});
  const attention = new ShowAttentionController({ cursor, resolveTarget: (target) => target });
  let scroll = null;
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
    return { viewport: { ...area, width: globalThis.innerWidth, height: globalThis.innerHeight } };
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
          if (options.animatedScroll) {
            scroll?.abort();
            const controller = new AbortController();
            scroll = controller;
            // Marks are drawn in viewport space: once the content moves they point at nothing.
            const eraseMarks = () => cursor.clearAccumulatedAnnotations();
            doc.addEventListener('scroll', eraseMarks, { capture: true, once: true });
            void scrollSpaceIntoView(target, {
              document: doc,
              cursor,
              signal: controller.signal,
              area: visibleArea(target),
              budgetMs: event.gestureDurationMs || 1_000,
            }).catch((error) => {
              if (!controller.signal.aborted) options.onError?.(error, event);
            }).finally(() => {
              // The browser dispatches `scroll` in the next frame: a short scroll that is already done has not
              // reported yet, so the listener stays one more frame.
              const stop = () => doc.removeEventListener('scroll', eraseMarks, { capture: true });
              const view = doc.defaultView ?? globalThis;
              if (view.requestAnimationFrame) view.requestAnimationFrame(stop);
              else stop();
              if (scroll === controller) scroll = null;
            });
            return;
          }
          target.scrollIntoView?.({ block: 'center', behavior: 'smooth' });
          return;
        case 'focus:frame': {
          scroll?.abort();
          scroll = null;
          let focus = () => request(event, { mode: 'frame', target, frame: frame(target) });
          let area = focusScrollArea(target);
          if (!area) {
            focus();
            return;
          }
          let controller = new AbortController();
          scroll = controller;
          cursor.clearAccumulatedAnnotations();
          void scrollSpaceIntoView(target, {
            document: doc,
            cursor,
            signal: controller.signal,
            area,
            budgetMs: event.gestureDurationMs || 1_000,
          }).then(() => {
            if (!controller.signal.aborted) focus();
          }).catch((error) => {
            if (!controller.signal.aborted) options.onError?.(error, event);
          }).finally(() => {
            if (scroll === controller) scroll = null;
          });
          return;
        }
        case 'interaction:click': {
          const press = { target, event };
          pressed = press;
          request(event, { mode: 'click', target, frame: frame(target) });
          void attention.whenSettled().then((terminal) => {
            if (terminal?.status === 'completed') land(press);
          });
          return;
        }
        case 'interaction:select': {
          const quote = cue.quote ?? event.refinements?.quote;
          request(event, { mode: 'native-selection', target, ...(quote ? { quote } : {}) });
          return;
        }
        case 'annotation': {
          const annotation = cue.annotation ?? {};
          request(event, {
            mode: 'marker',
            marker: annotation.marker || 'underline',
            intent: annotation.intent || 'emphasize',
            target,
            frame: frame(target),
          });
          return;
        }
        default:
          return;
      }
    },

    clear() {
      pressed = null;
      scroll?.abort();
      attention.clearTransient('cleared', { preserveInk: false, preserveCursor: true });
    },

    destroy() {
      pressed = null;
      stopPressWatch();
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
