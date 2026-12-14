// The Origami Crane's face plates: a paper flap of 18 x 15 body units that folds down over its face while it speaks,
// with two moving eyes marked `data-eye`. `travel` is how far (px at body scale 1) the eyes may move.

export const ORIGAMI_PAPER = '#fbf7ef';
export const ORIGAMI_INK = '#2b2420';
export const ORIGAMI_RED = '#e5473b';
// Where the eyes sit on the flap; the bare face under it draws its resting eyes at the same points.
export const ORIGAMI_EYES = Object.freeze([
  {
    side: 'l',
    x: 4.8,
  },
  {
    side: 'r',
    x: 13.2,
  },
]);
export const ORIGAMI_EYE_Y = 6;

const EYE = 'transform-box:fill-box;transform-origin:center';
// The flap: paper with the fold's crease along its top edge and two red cheek marks.
const FLAP = `
    <rect width="18" height="15" fill="${ORIGAMI_PAPER}"/>
    <path d="M0 .7 H18" stroke="#ddd4c4" stroke-width="1.1"/>
    <ellipse cx="2.6" cy="9.6" rx="1.5" ry=".8" fill="${ORIGAMI_RED}" fill-opacity=".5"/>
    <ellipse cx="15.4" cy="9.6" rx="1.5" ry=".8" fill="${ORIGAMI_RED}" fill-opacity=".5"/>`;

const eyes = (draw) => ORIGAMI_EYES.map(({ side, x }) => `<g data-eye="${side}" style="${EYE}">${draw(x, ORIGAMI_EYE_Y)}</g>`).join('');

const dotEye = (x, y) => `<circle cx="${x}" cy="${y}" r="1.9" fill="${ORIGAMI_INK}"/><circle cx="${x - .6}" cy="${y - .7}" r=".6" fill="#fff"/>`;
const ovalEye = (x, y) => `<ellipse cx="${x}" cy="${y}" rx="1.4" ry="2.4" fill="${ORIGAMI_INK}"/><circle cx="${x - .4}" cy="${y - 1}" r=".5" fill="#fff"/>`;
/** A folded diamond: an eye cut from paper. */
const diamondEye = (x, y) => `<path d="M${x} ${y - 2.3} L${x + 1.8} ${y} L${x} ${y + 2.3} L${x - 1.8} ${y} Z" fill="${ORIGAMI_INK}"/>`;

export const ORIGAMI_FACES = Object.freeze({
  dots: {
    label: 'Точки',
    travel: 1.6,
    svg: `${FLAP}
    ${eyes(dotEye)}`,
  },
  oval: {
    label: 'Овалы',
    travel: 1.8,
    svg: `${FLAP}
    ${eyes(ovalEye)}`,
  },
  diamond: {
    label: 'Ромбы',
    travel: 1.6,
    svg: `${FLAP}
    ${eyes(diamondEye)}`,
  },
});
export const ORIGAMI_FACE_ORDER = Object.freeze(Object.keys(ORIGAMI_FACES));
export const ORIGAMI_DEFAULT_FACE = 'dots';
