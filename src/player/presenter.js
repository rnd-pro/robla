/**
 * Basic DOM presenter for stage 1: a focus frame and a scroll into view.
 * Richer presentation (cursor, route, text highlight) comes in a later stage.
 */

/**
 * Finds the element for a cue target id.
 * Order: `[data-tour="<id>"]`, then the id itself as a CSS selector.
 * Hosts can replace this with their own resolver via `resolveTarget`.
 * @param {string} targetId
 * @param {Document} [doc]
 * @returns {Element | null}
 */
export function defaultResolveTarget(targetId, doc = globalThis.document) {
  if (!targetId || !doc) return null;
  const escaped = String(targetId).replace(/["\\]/gu, '\\$&');
  const byAttribute = doc.querySelector(`[data-tour="${escaped}"]`);
  if (byAttribute) return byAttribute;
  try {
    return doc.querySelector(targetId);
  } catch {
    return null;
  }
}

/**
 * @param {{
 *   document?: Document,
 *   resolveTarget?: (targetId: string) => Element | null,
 *   frameClass?: string,
 * }} [options]
 */
export function createDomPresenter(options = {}) {
  const doc = options.document ?? globalThis.document;
  const resolve = options.resolveTarget ?? ((id) => defaultResolveTarget(id, doc));
  let layer = null;
  let frame = null;
  let hideTimer = null;

  const ensureLayer = () => {
    if (layer) return layer;
    layer = doc.createElement('div');
    layer.setAttribute('data-robla-presenter', '');
    Object.assign(layer.style, {
      position: 'fixed',
      inset: '0',
      pointerEvents: 'none',
      zIndex: '2147483000',
    });
    frame = doc.createElement('div');
    frame.className = options.frameClass ?? 'robla-focus-frame';
    Object.assign(frame.style, {
      position: 'fixed',
      border: '2px solid var(--robla-accent, #2b6cb0)',
      borderRadius: '6px',
      boxShadow: '0 0 0 9999px rgba(0, 0, 0, 0.0)',
      transition: 'top 200ms ease, left 200ms ease, width 200ms ease, height 200ms ease, opacity 200ms ease',
      opacity: '0',
      boxSizing: 'border-box',
    });
    layer.appendChild(frame);
    doc.body.appendChild(layer);
    return layer;
  };

  const hideFrame = () => {
    if (frame) frame.style.opacity = '0';
  };

  return {
    /**
     * @param {{ kind: string, targetId: string | null, gestureDurationMs: number }} event
     */
    perform(event) {
      const target = event.targetId ? resolve(event.targetId) : null;
      if (!target) return;
      if (event.kind === 'interaction:scroll') {
        target.scrollIntoView?.({ block: 'center', behavior: 'smooth' });
        return;
      }
      if (event.kind.startsWith('focus:')) {
        ensureLayer();
        const rect = target.getBoundingClientRect();
        const pad = 6;
        Object.assign(frame.style, {
          top: `${rect.top - pad}px`,
          left: `${rect.left - pad}px`,
          width: `${rect.width + pad * 2}px`,
          height: `${rect.height + pad * 2}px`,
          opacity: '1',
        });
        if (hideTimer) clearTimeout(hideTimer);
        hideTimer = setTimeout(hideFrame, Math.max(0, event.gestureDurationMs));
      }
    },

    clear() {
      if (hideTimer) clearTimeout(hideTimer);
      hideTimer = null;
      hideFrame();
    },

    destroy() {
      if (hideTimer) clearTimeout(hideTimer);
      hideTimer = null;
      layer?.remove();
      layer = null;
      frame = null;
    },
  };
}
