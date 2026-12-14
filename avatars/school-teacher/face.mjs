// The School Teacher's moving face (avatars/tools/bust-face.mjs): his irises apart from the eye whites, the gaze that
// moves them under the lids, and the mood warps on the engine's mood inputs, measured on his master (canvas units).
// The moods move what the muscles move: the brows and the forehead above them (brows.y lifts both, brows.angle lifts
// the inner ends for a worried face or lowers and draws them together for a doubtful one), the lower lids and cheeks
// (eyes.smile narrows the eyes from below) and the mouth corners: a smile (eyes.smile) lifts both, a worried face
// (brows.angle below 0) pulls them down, a doubtful one (above 0) lifts one into a half smile, on every mouth frame;
// mouth.form widens or narrows the open mouth. Each warp moves landmarks measured on the master (points on the brows,
// the lower lids, the mouth corners) and pins others (the upper lid lines, the eyeballs, the hairline, the nose base,
// the chin and jaw); the skin between them follows by a rigid moving-least-squares map (avatars/tools/mls.mjs). The
// upper lids stay while the brows move, and nothing above the nose base moves with the mouth (his mouth is anatomical).

import { faceWarp, insideWeight } from '../tools/bust-face.mjs';
import { landmarkOffset } from '../tools/mls.mjs';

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
/** The brows' centre lines from the outer to the inner end, and how far above them their upper edge lies. */
const BROWS = {
  left: [[384, 572], [400, 568], [416, 566], [440, 562], [464, 563], [488, 568]],
  right: [[656, 571], [640, 569], [624, 562], [600, 564], [576, 565], [550, 566]],
  height: 12,
};
/** Brow motion at a full input: lift (brows.y), inner end down and outer end up (brows.angle), inner ends together. */
const BROW_MOTION = {
  lift: 9,
  inner: 7,
  outer: 3,
  together: 2.5,
};
/** The upper lid lines, which stay whatever the brows do (their corners, shared with the lower lids, move with them). */
const UPPER_LIDS = EYES.flatMap(({ opening }) => opening.slice(0, 9));
/** How far the lashes reach above the upper lid lines: the brows' warp ends above them. */
const LASHES = 7;
/** The eyeballs' middle rows (from the irises' centres across each opening): they stay while the lower lids rise. */
const EYEBALLS = EYES.flatMap(({ iris: [, cy], opening: [outer, , , , , , , , inner] }) => [0.25, 0.5, 0.75].map((t) => [
  outer[0] + t * (inner[0] - outer[0]),
  cy,
]));
/** The lower lid lines from corner to corner: eyes.smile lifts them and the cheeks under them. */
const LOWER_LIDS = EYES.map(({ opening }) => ({
  points: [opening[0], ...opening.slice(9), opening[8]],
}));
/** The lower lids' lift at a full eyes.smile (their corners lift `corner` of it), and how far below them the cheeks
 * follow the whole lift (`skin`) and none of it (`cheek`). */
const SMILE = {
  lift: 6,
  corner: 0.6,
  skin: 8,
  cheek: 80,
};
/** Mouth corners, viewer's left first. */
const CORNERS = [
  [464, 747],
  [576, 747],
];
/** The corners' motion at a full mood input [out, down]: a smile (up and out), a worried mouth (down and in), a half
 * smile (the viewer's right corner up). */
const MOOD_MOUTH = {
  smile: [6, -15],
  worried: [-2, 9],
  half: [4, -11],
};
/** mouth.form per unit from its rest (0.2): wider and a little up, or narrower and a little down. */
const FORM_MOUTH = {
  wide: [6, -7],
  narrow: [-8, 3],
};
/** Landmarks that stay while the moods move the face: the hairline over the forehead and the temples beside the
 * brows, the nose's bridge and the cheeks' outer edge beside the eyes, and around the mouth the nose base, the chin,
 * the jaw under the corners and the beard's sides. */
const STILL = {
  forehead: [[380, 455], [440, 455], [500, 455], [560, 455], [620, 455], [680, 455], [355, 560], [685, 560]],
  eyes: [[MIDDLE, 600], [MIDDLE, 650], [375, 620], [665, 620]],
  mouth: [[490, 712], [520, 712], [550, 712], [520, 830], [450, 820], [590, 820], [385, 760], [655, 760]],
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
 * The brows' motion at a full input of `values` for a point at `x` on them: brows.y lifts both, brows.angle lifts the
 * inner ends and lowers the outer ones (worried, below 0) or the other way round and draws the inner ends together
 * (doubtful, above 0).
 */
const browMove = (x, values) => {
  let [left, right] = [BROWS.left, BROWS.right].map((line) => [line[0][0], line.at(-1)[0]]);
  // 1 at a brow's inner end and between the brows, 0 at its outer end.
  let near = x < MIDDLE ? Math.min(1, Math.max(0, (x - left[0]) / (left[1] - left[0])))
    : Math.min(1, Math.max(0, (right[0] - x) / (right[0] - right[1])));
  let angle = values['brows.angle'];
  let lift = -BROW_MOTION.lift * values['brows.y'] + angle * (BROW_MOTION.inner * near - BROW_MOTION.outer * (1 - near));
  let together = Math.sign(MIDDLE - x) * BROW_MOTION.together * near * (angle > 0 ? angle : -0.5 * angle);
  return [together, lift];
};

/**
 * The upper face's moods: the brows and the forehead over them on brows.y and brows.angle (`face.brows`), and the
 * lower lids and the cheeks under them on eyes.smile (`face.mood`, its child). The brows' warp ends above the lashes
 * and pins the upper lid lines, so the lids stay while the skin between them and the brows stretches.
 * @param {string} parent
 * @param {(id: string) => number[]} keysOf
 */
export function moodWarps(parent, keysOf) {
  let lidTop = Math.min(...UPPER_LIDS.map(([, y]) => y));
  let browRect = [350, 450, 340, Math.floor(lidTop) - LASHES - 450];
  let browLandmarks = [...BROWS.left, ...BROWS.right, [MIDDLE, (BROWS.left.at(-1)[1] + BROWS.right.at(-1)[1]) / 2]]
    .flatMap(([x, y]) => [[x, y], [x, y - BROWS.height]]);
  let brows = faceWarp('face.brows', {
    parent,
    rect: browRect,
    cols: 34,
    rows: 22,
    axes: ['brows.y', 'brows.angle'],
    keysOf,
    offset: landmarkOffset({
      pins: [...STILL.forehead, ...UPPER_LIDS],
      handles: (values) => browLandmarks.map((at) => ({ at, move: browMove(at[0], values) })),
      weight: insideWeight(browRect, 12),
    }),
  });
  let smileRect = [370, Math.floor(lidTop), 300, 110];
  let lifted = LOWER_LIDS.flatMap(({ points }) => points.map((at, n) => ({
    at,
    share: n === 0 || n === points.length - 1 ? SMILE.corner : 1,
  })));
  let skin = lifted.filter(({ share }) => share === 1).map(({ at: [x, y] }) => ({ at: [x, y + SMILE.skin], share: 1 }));
  let cheekPins = LOWER_LIDS.flatMap(({ points }) => points.map(([x, y]) => [x, y + SMILE.cheek]));
  let smile = faceWarp('face.mood', {
    parent: 'face.brows',
    rect: smileRect,
    cols: 30,
    rows: 11,
    axes: ['eyes.smile'],
    keysOf,
    offset: landmarkOffset({
      pins: [
        ...STILL.eyes,
        ...UPPER_LIDS.filter((point) => !lifted.some(({ at }) => at === point)),
        ...EYEBALLS,
        ...cheekPins,
      ],
      handles: (values) => [...lifted, ...skin].map(({ at, share }) => ({
        at,
        move: [0, -SMILE.lift * share * values['eyes.smile']],
      })),
      weight: insideWeight(smileRect, 8),
    }),
  });
  return [brows, smile];
}

/** Landmark offset for warps of the mouth: its corners move by `moves(values)` ([out, down] each, viewer's left
 * first), the landmarks around the mouth stay. */
const cornerOffset = (rect, moves) => landmarkOffset({
  pins: STILL.mouth,
  handles: (values) => moves(values).map(([out, down], side) => ({
    at: CORNERS[side],
    move: [(side ? 1 : -1) * out, down],
  })),
  weight: insideWeight(rect, 14),
});

/**
 * The mouth corners by the mood (eyes.smile, brows.angle), on every mouth frame. The warp lies below the nose base.
 * @param {string} parent
 * @param {(id: string) => number[]} keysOf
 * @param {number} noseBase
 */
export function mouthMoodWarp(parent, keysOf, noseBase) {
  let rect = [370, noseBase, 300, 150];
  return faceWarp('mouth.mood', {
    parent,
    rect,
    cols: 30,
    rows: 15,
    axes: ['eyes.smile', 'brows.angle'],
    keysOf,
    offset: cornerOffset(rect, (v) => {
      let smile = v['eyes.smile'];
      let worried = Math.max(0, -v['brows.angle']);
      let half = Math.max(0, v['brows.angle']);
      let side = (right) => [0, 1].map((k) => smile * MOOD_MOUTH.smile[k] + worried * MOOD_MOUTH.worried[k] + (right ? half * MOOD_MOUTH.half[k] : 0));
      return [side(false), side(true)];
    }),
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
  return faceWarp('mouth.corner', {
    parent,
    rect,
    cols: 28,
    rows: 13,
    axes: ['mouth.form'],
    keysOf,
    offset: cornerOffset(rect, (v) => {
      let pull = v['mouth.form'] - FORM_REST;
      let move = (pull > 0 ? FORM_MOUTH.wide : FORM_MOUTH.narrow).map((value) => value * Math.abs(pull));
      return [move, move];
    }),
  });
}
