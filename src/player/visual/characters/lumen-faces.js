// The Lumen Jellyfish's face plates: the glow that blooms inside the bell while it speaks, 42 x 24 body units over the
// face, with two moving eyes marked `data-eye`. `travel` is how far (px at body scale 1) the eyes may move.

export const LUMEN_VIOLET = '#5b2a86';
export const LUMEN_EYE = '#3a1458';
// Where the eyes sit on the plate; the bare face under it draws its resting eyes at the same points.
export const LUMEN_EYES = Object.freeze([
  {
    side: 'l',
    x: 11,
  },
  {
    side: 'r',
    x: 31,
  },
]);
export const LUMEN_EYE_Y = 12;

const EYE = 'transform-box:fill-box;transform-origin:center';
const GLOW = `
    <ellipse cx="21" cy="12.5" rx="19" ry="10.5" fill="#ecfeff" fill-opacity=".55" style="filter:blur(1.6px)"/>
    <ellipse cx="5.5" cy="18" rx="3.4" ry="1.9" fill="#ff9fd0" fill-opacity=".45"/>
    <ellipse cx="36.5" cy="18" rx="3.4" ry="1.9" fill="#ff9fd0" fill-opacity=".45"/>`;

const eyes = (draw) => LUMEN_EYES.map(({ side, x }) => `<g data-eye="${side}" style="${EYE}">${draw(x, LUMEN_EYE_Y)}</g>`).join('');

/** Round dark eyes with two catchlights, as in the concept. */
const glossyEye = (x, y) => `<circle cx="${x}" cy="${y}" r="3.9" fill="${LUMEN_EYE}"/>
      <circle cx="${x - 1.3}" cy="${y - 1.4}" r="1.35" fill="#fff"/><circle cx="${x + 1.3}" cy="${y + 1.2}" r=".6" fill="#fff"/>`;

/** Tall oval eyes: a curious look. */
const ovalEye = (x, y) => `<ellipse cx="${x}" cy="${y}" rx="2.7" ry="4.3" fill="${LUMEN_EYE}"/>
      <ellipse cx="${x - .8}" cy="${y - 1.9}" rx="1" ry="1.4" fill="#fff"/>`;

/** Dark eyes with a four-point spark of light in each. */
const sparkEye = (x, y) => `<circle cx="${x}" cy="${y}" r="3.8" fill="${LUMEN_EYE}" stroke="#7ff3fb" stroke-width=".8"/>
      <path d="M${x} ${y - 2.6} L${x + .7} ${y - .7} L${x + 2.6} ${y} L${x + .7} ${y + .7} L${x} ${y + 2.6} L${x - .7} ${y + .7} L${x - 2.6} ${y} L${x - .7} ${y - .7} Z" fill="#e9feff"/>`;

export const LUMEN_FACES = Object.freeze({
  glossy: {
    label: 'Глянец',
    travel: 2.4,
    svg: `${GLOW}
    ${eyes(glossyEye)}`,
  },
  oval: {
    label: 'Овалы',
    travel: 2.2,
    svg: `${GLOW}
    ${eyes(ovalEye)}`,
  },
  spark: {
    label: 'Искры',
    travel: 2.6,
    svg: `${GLOW}
    ${eyes(sparkEye)}`,
  },
});
export const LUMEN_FACE_ORDER = Object.freeze(Object.keys(LUMEN_FACES));
export const LUMEN_DEFAULT_FACE = 'glossy';
