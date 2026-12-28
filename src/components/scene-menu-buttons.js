const ICONS = {
  full: 'M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5',
  shrink: 'M9 4v5H4m11-5v5h5m-5 11v-5h5M9 20v-5H4',
  play: 'M7 4.8v14.4L19 12Z',
  pause: 'M6 5h3v14H6zM15 5h3v14h-3z',
  replay: 'M4 11a8 8 0 1 1 2 7M4 5v6h6',
  settings: 'M3 7h3m6 0h9M3 17h9m6 0h3M6 7a3 3 0 1 0 6 0a3 3 0 1 0-6 0M12 17a3 3 0 1 0 6 0a3 3 0 1 0-6 0',
  exit: 'M12 4H5v16h7M10 12h11m-4-4 4 4-4 4',
  close: 'M6 6l12 12m0-12L6 18',
  sound: 'M3 9h4l5-4v14l-5-4H3zM15.5 9a4 4 0 0 1 0 6M18 6.5a7.5 7.5 0 0 1 0 11',
  muted: 'M3 9h4l5-4v14l-5-4H3zM16 10l5 5m0-5-5 5',
  up: 'M5 14l7-6 7 6M6 19h12',
  down: 'M5 9l7 6 7-6M6 4h12',
  left: 'M14 5l-6 7 6 7M19 6v12',
  right: 'M9 5l6 7-6 7M4 6v12',
  fan: 'M4 14a10 10 0 0 1 10-10m-5 11a6 6 0 0 1 6-6m0 8a2 2 0 1 0 4 0a2 2 0 1 0-4 0',
  language: 'M3 12a9 9 0 1 0 18 0a9 9 0 1 0-18 0M3 12h18M12 3a15 15 0 0 0 0 18a15 15 0 0 0 0-18',
  clock: 'M12 5a7 7 0 1 1 0 14a7 7 0 1 1 0-14M12 1v1m0 20v1M1 12h1m20 0h1M4 4l1 1m14 14 1 1M4 20l1-1m14-14 1-1M12 9v3l2 1',
  dawn: 'M2 17h20M5 21h14M6 17a6 6 0 0 1 12 0M12 2v6M9 5l3-3 3 3M3 9l1 1m16 0 1-1',
  dusk: 'M2 17h20M5 21h14M6 17a6 6 0 0 1 12 0M12 2v6M9 5l3 3 3-3M3 9l1 1m16 0 1-1',
  light: 'M12 7a5 5 0 1 1 0 10a5 5 0 1 1 0-10M12 1v2m0 18v2M1 12h2m18 0h2M4 4l1.5 1.5m13 13L20 20M4 20l1.5-1.5m13-13L20 4',
  night: 'M20 15A9 9 0 0 1 9 4a9 9 0 1 0 11 11Z',
};

/**
 * Keep the same focusable button across playback and locale changes.
 * @param {HTMLButtonElement} button
 * @param {keyof typeof ICONS} icon
 * @param {string} title
 */
export function paintButton(button, icon, title) {
  if (button.dataset.icon !== icon) {
    let fill = icon === 'play' || icon === 'pause' ? 'currentColor' : 'none';
    button.dataset.icon = icon;
    button.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true" fill="${fill}" stroke="currentColor"
      stroke-width="2" stroke-linejoin="round" stroke-linecap="round"><path d="${ICONS[icon]}"/></svg>`;
  }
  if (button.title !== title) {
    button.title = title;
    button.setAttribute('aria-label', title);
  }
}

/**
 * Horizontal, vertical or radial pull. Only the grip captures a pointer.
 * @param {HTMLElement} host
 * @param {HTMLButtonElement} grip
 * @param {(open: boolean) => void} expand
 * @param {AbortSignal} signal
 */
export function bindGrip(host, grip, expand, signal) {
  let drag;
  let suppressClick = false;
  let isOpen = () => host.dataset.open === 'true';

  function release(event) {
    if (drag?.id !== event.pointerId) return;
    let target = drag.target;
    drag = null;
    target?.classList.remove('aim');
    if (target && isOpen() && event.type === 'pointerup') target.click();
  }

  grip.addEventListener('pointerdown', (event) => {
    if (!event.isPrimary || event.button !== 0) return;
    grip.setPointerCapture(event.pointerId);
    drag = {
      x: event.clientX,
      y: event.clientY,
      id: event.pointerId,
      started: isOpen(),
      variant: host.getAttribute('variant'),
    };
    suppressClick = false;
  }, { signal });
  grip.addEventListener('pointermove', (event) => {
    if (event.pointerId !== drag?.id) return;
    let x = drag.x - event.clientX;
    let y = drag.y - event.clientY;
    let fan = drag.variant === 'fan';
    let distance = fan ? (x + y) / Math.SQRT2 : drag.variant === 'side' ? x : y;
    if (Math.abs(distance) < 19 && !suppressClick) return;
    suppressClick = true;
    let visible = distance > 19 || (distance >= -19 && drag.started);
    if (visible !== isOpen()) expand(visible);
    if (!fan) return;
    drag.target?.classList.remove('aim');
    let hit = host.ownerDocument.elementFromPoint(event.clientX, event.clientY);
    let button = hit?.closest('.tools button:enabled');
    drag.target = visible && host.contains(button) ? button : null;
    drag.target?.classList.add('aim');
  }, { signal });
  grip.addEventListener('pointerup', release, { signal });
  grip.addEventListener('pointercancel', release, { signal });
  grip.addEventListener('lostpointercapture', release, { signal });
  grip.addEventListener('click', (event) => {
    if (suppressClick && event.detail) event.stopPropagation();
    suppressClick = false;
  }, { signal });
}
