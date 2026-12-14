// The Scout Robla Robot's face plates: LED-matrix screens of 44x30 with two moving eyes marked `data-eye`, lit in the
// Scout's signal green. `travel` is how far (px at body scale 1) the eyes may move.

export const SCOUT_GREEN = '#39ff6a';

const GLOW = `filter:drop-shadow(0 0 1.4px ${SCOUT_GREEN})`;
const EYE = 'transform-box:fill-box;transform-origin:center';
// The dark glass of the screen with a few faint scan lines.
const SCREEN = `
    <rect width="44" height="30" rx="10" fill="#050807"/>
    <path d="M4 7.5 H40 M3 12.5 H41 M3 17.5 H41 M4 22.5 H40" stroke="${SCOUT_GREEN}" stroke-opacity=".07" stroke-width=".8"/>`;

/** A square pixel ring: the eye of the concept. */
const ringEye = (side, x) => `<g data-eye="${side}" style="${EYE}"><path fill-rule="evenodd" fill="${SCOUT_GREEN}" style="${GLOW}"
      d="M${x - 4.5} 6.5 h9 v9 h-9 Z M${x - 2} 9 h4 v4 h-4 Z"/></g>`;

/** A plus of five pixels: a round eye on a coarse matrix. */
const dotEye = (side, x) => `<g data-eye="${side}" style="${EYE}"><path fill="${SCOUT_GREEN}" style="${GLOW}"
      d="M${x - 1.5} 6.5 h3 v3 h-3 Z M${x - 4.5} 9.5 h3 v3 h-3 Z M${x - 1.5} 9.5 h3 v3 h-3 Z M${x + 1.5} 9.5 h3 v3 h-3 Z M${x - 1.5} 12.5 h3 v3 h-3 Z"/></g>`;

const pixel = () => ({
  label: 'Пиксели',
  travel: 2.4,
  svg: `${SCREEN}
    ${ringEye('l', 13)}
    ${ringEye('r', 31)}`,
});

const scan = () => ({
  label: 'Сканер',
  travel: 3.2,
  svg: `${SCREEN}
    <rect x="4" y="6.5" width="36" height="9" rx="4.5" fill="${SCOUT_GREEN}" fill-opacity=".12"/>
    <g data-eye="l" style="${EYE}"><rect x="8" y="9" width="10" height="4" rx="1" fill="${SCOUT_GREEN}" style="${GLOW}"/></g>
    <g data-eye="r" style="${EYE}"><rect x="26" y="9" width="10" height="4" rx="1" fill="${SCOUT_GREEN}" style="${GLOW}"/></g>`,
});

const dot = () => ({
  label: 'Точки',
  travel: 2.2,
  svg: `${SCREEN}
    ${dotEye('l', 13)}
    ${dotEye('r', 31)}`,
});

export const SCOUT_FACES = Object.freeze({
  pixel: pixel(),
  scan: scan(),
  dot: dot(),
});
export const SCOUT_FACE_ORDER = Object.freeze(Object.keys(SCOUT_FACES));
export const SCOUT_DEFAULT_FACE = 'pixel';
