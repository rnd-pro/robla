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
 * Plug it into `createTourPlayer({ presenter })`. The player calls `perform(event)`
 * for every cue and `clear()` on seek and stop.
 */
import { ShowAttentionController } from './attention.js';
import { createPresenterCursor } from './cursor.js';

/**
 * @param {{
 *   document?: Document,
 *   resolveTarget?: (targetId: string) => Element | null,
 *   visibleArea?: () => ({ left: number, top: number, right: number, bottom: number } | null),
 *   cursorOptions?: object,
 *   onError?: (error: unknown, event: object) => void,
 * }} [options]
 */
export function createTourPresenter(options = {}) {
  const doc = options.document ?? globalThis.document;
  const resolve = options.resolveTarget ?? ((id) => defaultTarget(id, doc));
  const cursor = createPresenterCursor(doc, options.cursorOptions ?? {});
  const attention = new ShowAttentionController({ cursor, resolveTarget: (target) => target });

  const frame = () => {
    const area = options.visibleArea?.() ?? null;
    if (!area) return {};
    return { viewport: { ...area, width: globalThis.innerWidth, height: globalThis.innerHeight } };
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
    perform(event) {
      const target = event.targetId ? resolve(event.targetId) : null;
      if (!target) return;
      const cue = event.cue ?? {};
      switch (event.kind) {
        case 'interaction:scroll':
          target.scrollIntoView?.({ block: 'center', behavior: 'smooth' });
          return;
        case 'focus:frame':
          request(event, { mode: 'frame', target, frame: frame() });
          return;
        case 'interaction:click':
          request(event, { mode: 'click', target, frame: frame() });
          return;
        case 'interaction:select':
          request(event, { mode: 'native-selection', target, ...(cue.quote ? { quote: cue.quote } : {}) });
          return;
        case 'annotation': {
          const annotation = cue.annotation ?? {};
          request(event, {
            mode: 'marker',
            marker: annotation.marker || 'underline',
            intent: annotation.intent || 'emphasize',
            target,
            frame: frame(),
          });
          return;
        }
        default:
          return;
      }
    },

    clear() {
      attention.clearTransient('cleared', { preserveInk: false, preserveCursor: true });
    },

    destroy() {
      attention.dispose();
      cursor.dispose?.();
    },
  };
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
