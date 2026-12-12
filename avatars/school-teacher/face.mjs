// The School Teacher's moving face (avatars/tools/bust-face.mjs): his irises apart from the eye whites, the gaze that
// moves them under the lids, and the mood warps on the engine's mood inputs, measured on his master (canvas units).
// The moods move what the muscles move: the brows and the forehead above them (brows.y lifts both, brows.angle lifts
// the inner ends for a worried face or lowers and draws them together for a doubtful one), the lower lids and cheeks
// (eyes.smile narrows the eyes from below) and the mouth corners: a smile (eyes.smile) lifts both, a worried face
// (brows.angle below 0) pulls them down, a doubtful one (above 0) lifts one into a half smile, on every mouth frame;
// mouth.form widens or narrows the open mouth. The upper lids follow a raised brow by a few pixels, as skin does, and
// nothing above the nose base moves with the mouth (his mouth is anatomical).

import { faceWarp, insideWeight, lineAt, smooth } from '../tools/bust-face.mjs';

/** Each eye: the iris [cx, cy, r] and the opening just inside the lid lines, the upper lid first, from the outer
 * corner. "Left" is the eye on the viewer's left. */
export const EYES = [
  {
    iris: [447, 593.3, 12.8],
    opening: [
      [413, 597], [420, 590], [430, 586.3], [440, 585], [447, 584.8], [460, 585.6], [470, 587.6], [480, 592.4], [486, 598],
      [480, 601.5], [470, 602.8], [460, 603.6], [447, 604], [436, 603.2], [428, 601.8], [420, 599.6],
    ],
  },
  {
    iris: [588.5, 593.3, 13.1],
    opening: [
      [628, 598], [620, 591.4], [610, 587.2], [600, 585.5], [590, 585], [580, 586], [570, 588.2], [560, 592], [553, 596],
      [558, 598.5], [565, 600.6], [575, 602.6], [588, 603.6], [600, 602.6], [610, 601.6], [620, 600],
    ],
  },
];
/** How far the irises move at a full gaze: across, and up or down (the lids cover more of them up and down). */
const GAZE = [9, 3.5];
/** The middle of the face between the eyes. */
const MIDDLE = 519.5;
/** The brows from their outer to their inner ends, and the forehead above them that moves along. */
const BROWS = {
  left: [382, 492],
  right: [657, 547],
  forehead: [470, 535],
};
/** Brow motion at a full input: lift (brows.y), inner end down and outer end up (brows.angle), inner ends together. */
const BROW_MOTION = {
  lift: 9,
  inner: 7,
  outer: 3,
  together: 2.5,
};
/** The upper lid lines (and the corners between and beside the eyes): the brows' motion fades out above them. */
const UPPER_LIDS = lineAt([
  [380, 600], ...EYES[0].opening.slice(0, 9).reverse(), ...EYES[1].opening.slice(0, 9).reverse(), [660, 600],
].sort(([a], [b]) => a - b));
/** The lower lid lines: eyes.smile lifts them and the cheeks under them. */
const LOWER_LIDS = EYES.map(({ iris: [cx], opening }) => ({
  cx,
  line: lineAt([opening[0], ...opening.slice(9), opening[8]].sort(([a], [b]) => a - b)),
}));
/** The lower lids' lift at a full eyes.smile, and how far below them the cheeks follow. */
const SMILE = {
  lift: 6,
  cheek: 80,
  halfWidth: 44,
};
/** Mouth corners, viewer's left first. */
const CORNERS = [
  [464, 747],
  [576, 747],
];
/** The corners' motion at a full mood input: a smile (up and out), a worried mouth (down and in), a half smile (the
 * viewer's right corner up), and the reach of the pull around a corner [across, down]. */
const MOOD_MOUTH = {
  smile: [6, -15],
  worried: [-2, 9],
  half: [4, -11],
  radius: [46, 34],
};
/** mouth.form per unit from its rest (0.2): wider and a little up, or narrower and a little down. */
const FORM_MOUTH = {
  wide: [6, -7],
  narrow: [-8, 3],
  radius: [38, 28],
};
const FORM_REST = 0.2;

/**
 * The gaze: a bone that moves the irises by `gaze.x` and `gaze.y`.
 * @param {string} parent
 * @param {(id: string) => number[]} keysOf
 */
export function gazeBone(parent, keysOf) {
  let axes = ['gaze.x', 'gaze.y'];
  let centre = [MIDDLE, EYES[0].iris[1]];
  return {
    id: 'gaze',
    type: 'bone',
    parent,
    pivot: centre,
    axes,
    keyforms: keysOf('gaze.x').flatMap((x) => keysOf('gaze.y').map((y) => [0, GAZE[0] * x, GAZE[1] * y, 1, 1])),
  };
}

/**
 * The iris layers above the eyes: the openings (a clip, never drawn itself) on the eyes' warp, and the irises on the
 * gaze, shown through them while the eyes are open.
 * @param {string} eyesParent
 * @param {(id: string) => number[]} keysOf
 */
export function irisLayers(eyesParent, keysOf) {
  let eyesOpen = (shown) => ({
    axes: ['eyes.open'],
    keyforms: keysOf('eyes.open').map((value) => [shown && value >= 0.2 ? 1 : 0]),
  });
  return [
    {
      id: 'art.eye.opening',
      parent: eyesParent,
      opacity: eyesOpen(false),
    },
    {
      id: 'art.eye.irises',
      parent: 'gaze',
      clip: 'art.eye.opening',
      opacity: eyesOpen(true),
    },
  ];
}

/**
 * The upper face's moods: brows and forehead, lower lids and cheeks.
 * @param {string} parent
 * @param {(id: string) => number[]} keysOf
 */
export function moodWarp(parent, keysOf) {
  let rect = [350, 450, 340, 280];
  let inside = insideWeight(rect, 12);
  let across = (x) => smooth(362, 392, x) * (1 - smooth(647, 677, x));
  // 1 at a brow's inner end and between the brows, 0 at its outer end.
  let inner = (x) => (x < MIDDLE ? smooth(BROWS.left[0], BROWS.left[1], x) : 1 - smooth(BROWS.right[1], BROWS.right[0], x));
  let browWeight = (x, y) => across(x) * smooth(...BROWS.forehead, y) * (1 - smooth(UPPER_LIDS(x) - 10, UPPER_LIDS(x) - 1, y));
  let smileWeight = (x, y) => Math.max(...LOWER_LIDS.map(({ cx, line }) => {
    let lid = line(x);
    let along = 1 - smooth(0.6, 1.25, Math.abs(x - cx) / SMILE.halfWidth);
    let height = y < lid ? smooth(EYES[0].iris[1], lid, y) : 1 - smooth(lid + 8, lid + SMILE.cheek, y);
    return along * height;
  }));
  return faceWarp('face.mood', {
    parent,
    rect,
    cols: 17,
    rows: 14,
    axes: ['brows.y', 'brows.angle', 'eyes.smile'],
    keysOf,
    offset: (x, y, v) => {
      let brow = browWeight(x, y);
      let angle = v['brows.angle'];
      let near = inner(x);
      let lift = -BROW_MOTION.lift * v['brows.y'] + angle * (BROW_MOTION.inner * near - BROW_MOTION.outer * (1 - near));
      let together = Math.sign(MIDDLE - x) * BROW_MOTION.together * near * (angle > 0 ? angle : -0.5 * angle);
      let w = inside(x, y);
      return [
        w * brow * together,
        w * (brow * lift - SMILE.lift * v['eyes.smile'] * smileWeight(x, y)),
      ];
    },
  });
}

/** The pull around each mouth corner inside `rect`, as weights [left, right]. */
const cornerWeights = (rect, [rx, ry]) => {
  let inside = insideWeight(rect, 14);
  return (x, y) => CORNERS.map(([cx, cy]) => inside(x, y) * Math.exp(-(((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2)));
};
/** Moves each corner by [out, down] (out: away from the middle), weighted. */
const moveCorners = (weights, moves) => weights.reduce(([dx, dy], w, side) => [
  dx + w * (side ? 1 : -1) * moves[side][0],
  dy + w * moves[side][1],
], [0, 0]);

/**
 * The mouth corners by the mood (eyes.smile, brows.angle), on every mouth frame. The warp lies below the nose base.
 * @param {string} parent
 * @param {(id: string) => number[]} keysOf
 * @param {number} noseBase
 */
export function mouthMoodWarp(parent, keysOf, noseBase) {
  let rect = [370, noseBase, 300, 150];
  let weights = cornerWeights(rect, MOOD_MOUTH.radius);
  return faceWarp('mouth.mood', {
    parent,
    rect,
    cols: 15,
    rows: 8,
    axes: ['eyes.smile', 'brows.angle'],
    keysOf,
    offset: (x, y, v) => {
      let smile = v['eyes.smile'];
      let worried = Math.max(0, -v['brows.angle']);
      let half = Math.max(0, v['brows.angle']);
      let side = (right) => [0, 1].map((k) => smile * MOOD_MOUTH.smile[k] + worried * MOOD_MOUTH.worried[k] + (right ? half * MOOD_MOUTH.half[k] : 0));
      return moveCorners(weights(x, y), [side(false), side(true)]);
    },
  });
}

/**
 * Both mouth corners by `mouth.form` (the rig's corner warp pulled one): wider and a little up, or narrower. The warp
 * lies below the nose base.
 * @param {string} parent
 * @param {(id: string) => number[]} keysOf
 * @param {number} noseBase
 */
export function cornerWarp(parent, keysOf, noseBase) {
  let rect = [380, noseBase, 280, 130];
  let weights = cornerWeights(rect, FORM_MOUTH.radius);
  return faceWarp('mouth.corner', {
    parent,
    rect,
    cols: 14,
    rows: 7,
    axes: ['mouth.form'],
    keysOf,
    offset: (x, y, v) => {
      let pull = v['mouth.form'] - FORM_REST;
      let move = (pull > 0 ? FORM_MOUTH.wide : FORM_MOUTH.narrow).map((value) => value * Math.abs(pull));
      return moveCorners(weights(x, y), [move, move]);
    },
  });
}
