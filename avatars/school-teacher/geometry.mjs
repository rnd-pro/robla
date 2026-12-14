// The School Teacher's geometry, measured on his master (canvas units): the bands each edit may change, the jaw and
// neck, the ears, the hair levels, the decal ellipses, the head turn and the neck bend (./build.mjs).

export const CANVAS = {
  width: 1024,
  height: 1536,
};
/** Measured on the master: the band each edit may change, as an ellipse [cx, cy, rx, ry]. */
export const EYE_BAND = [516, 594, 132, 25];
export const MOUTH_BAND = [520, 750, 90, 50];
/** The middle of the lips, where the mouth region of each frame starts. */
export const MOUTH_CENTRE = [520, 748];
/** The collar's highest point: above it, light pixels are the beard's edge, not the shirt. */
export const SHIRT_TOP = 840;
/** The lowest jaw line beside the neck, just above the shirt collar's tips. */
export const SIDE_JAW = 832;
/** The neck between its outlines: beyond them the head owns everything down to `SIDE_JAW`. */
export const NECK_COLUMNS = [380, 660];
/** The base of the nose: the mouth's warps leave everything above it still. */
export const NOSE_BASE = 712;
export const JAW = {
  chinX: 520,
  neck: [366, 676],
  from: 930,
  to: 690,
  earLine: 722,
};
/** The beard's hair tips below the jaw line belong to the head: within `FRINGE` px all of it, down to `HAIR_TIPS` px
 * whatever is neither skin nor shirt. */
export const FRINGE = 10;
export const HAIR_TIPS = 50;
/** The skin reaches this many px under the clothes, up to the neck-open edit's own outline of the neck there. */
export const UNDER_COLLAR = 24;
/** The neck stays this many px inside the master's silhouette, so it never shows at rest. */
export const NECK_HIDDEN = 3;

/**
 * The neck's skin, as a polygon: from under the chin and behind the ear lobes, where the beard hides it, down its
 * outlines into the collar, which hides it again, and into the open collar on the chest.
 */
export const NECK = [
  [366, 708], [402, 760], [452, 796], [520, 806], [588, 796], [638, 760], [672, 708],
  [670, 760], [663, 800], [657, 840], [654, 880], [664, 930], [676, 990], [600, 1130], [520, 1180], [440, 1130],
  [364, 990], [376, 930], [385, 880], [381, 840], [375, 800], [369, 760],
];
/** The boxes of the ears, outside the face's outline at the temples and cheeks: the ear is what the ear-off edit
 * changes inside them, and the side of the head it shows there is the hidden area behind the ear. */
export const EARS = [
  [[371, 574], [300, 574], [300, 728], [371, 728]],
  [[665, 574], [740, 574], [740, 728], [665, 728]],
];
/** How far each ear layer reaches under the face, so a turn never uncovers its cut. */
export const EAR_UNDER = 8;
/** The hair at the sides of the head, behind the face: what the hairless edit changes outside the temples, above the
 * ears. */
export const HAIR_SIDES = [
  [[372, 360], [250, 360], [250, 600], [370, 600], [368, 520]],
  [[662, 360], [780, 360], [780, 600], [666, 600], [666, 520]],
];
/** The rim of the hair at the top of the head: within this many px of the silhouette, above `RIM_BOTTOM`. */
export const RIM = 22;
export const RIM_BOTTOM = 470;
/** The front hairline a little into the forehead, [x, y]: the crown reaches down to it and does not move there. */
export const HAIRLINE = [[330, 600], [372, 520], [388, 488], [430, 462], [520, 442], [600, 452], [646, 482], [666, 520], [710, 600]];
/** Where the hairless edit's change is hair: above the brows, and beside the face down to the jaw. */
export const HAIR_ZONE = (x, y) => y < 540 || (y < 760 && (x < 385 || x > 655));
/** The curls of the front hairline (an ellipse), the eyes and the nose (ellipses around the tip and the bridge). */
export const FRONT_HAIR = [520, 432, 150, 46];
export const EYE_DECALS = [
  [447, 594, 58, 30],
  [588, 594, 58, 30],
];
export const NOSE_TIP = [520, 672, 54, 44];
export const NOSE_BRIDGE = [520, 622, 24, 42];
export const HEAD = {
  center: [516, 594],
  half: 200,
  muzzle: [520, 750, 110],
  pivot: [516, 895],
};
/**
 * The head turns as a rigid rotation of its proxy (headRotation in rig-nodes.mjs): degrees at a full input, the brow
 * line, the skull's top under the hair and the chin. The nose decal stands out as far as the nose painted under it.
 */
export const ROTATION = {
  yaw: 7,
  pitch: 3.5,
  width: 0.7,
  sharpness: 4,
  roundness: 1,
  brow: 520,
  top: 360,
  chin: 845,
  recede: 0.2,
  bodyFollow: 0.1,
  groups: {
    head: {
      follow: 1,
      lift: 0,
      muzzle: 0.25,
    },
    nose: {
      follow: 1,
      lift: 0,
      muzzle: 0.55,
    },
  },
};
/** The neck bends from the jaw (it turns with the head there) down to the collar, which the body holds. */
export const NECK_BEND = {
  x: 520,
  half: 140,
  top: 820,
  base: 980,
};
/** The rotation group of each depth layer: it moves by its group's depth less the face's under it. */
export const DEPTH_GROUP = {
  'hair.rear': 'hairSide',
  ears: 'ear',
  'hair.middle': 'hair',
  eyes: 'eyes',
  irises: 'irises',
  nose: 'nose',
  'hair.front': 'hair',
  // The sides of the head stay with the ears that sit on them.
  'head.back': 'ear',
};
/**
 * The blink's lids by eyes.open: closed below the first step, then half and quarter lowered lids, open from the last.
 * Engine blinks close in 70 ms and open in 130 ms, so at 60 frames a second each way passes the half and quarter lids.
 */
export const LID_STEPS = {
  half: 0.2,
  quarter: 0.5,
  open: 0.85,
};
/**
 * The lowered lids (bust-face.mjs loweredLids): `band` px of lid skin above each opening, fading over its upper `fade`
 * px, with `lash` px of the lash line; their tone is matched (radius `toneRadius`) to the master's skin in a ring `ring`
 * px wide around the band.
 */
export const LID_BAND = {
  band: 14,
  fade: 6,
  lash: 2,
  ring: 6,
  toneRadius: 12,
};
