// Small packed avatars for the bottom cut checks: a partial-body figure whose torso ends in a straight cut with a soft
// fade a little above the canvas bottom, and a full-body figure of the same rig whose body ends in a rounded bottom.
// Breathing lifts the body and turning tilts it, as the shipped avatars do; the eyes, two discs around `EYES`, move
// with the gaze.

import { packAvatar } from '../../src/avatar/pack.js';

export const WIDTH = 200;
export const HEIGHT = 300;
/** Where the partial-body torso's straight cut ends, above the canvas bottom, and its columns. */
export const CUT_BOTTOM = 297;
export const CUT_LEFT = 40;
export const CUT_RIGHT = 160;
/** The point between the eyes at rest. */
export const EYES = Object.freeze([
  100,
  88,
]);

/**
 * @param {(x: number, y: number) => number} alphaAt 0..255 at a pixel centre
 * @param {number[]} colour
 */
function image(alphaAt, colour) {
  let data = new Uint8Array(WIDTH * HEIGHT * 4);
  for (let y = 0; y < HEIGHT; y += 1) {
    for (let x = 0; x < WIDTH; x += 1) {
      let alpha = alphaAt(x + 0.5, y + 0.5);
      if (alpha > 0) data.set([
        ...colour,
        alpha,
      ], 4 * (y * WIDTH + x));
    }
  }
  return {
    width: WIDTH,
    height: HEIGHT,
    data,
  };
}

const eyes = image((x, y) => ([-18, 18].some((dx) => (x - EYES[0] - dx) ** 2 + (y - EYES[1]) ** 2 <= 7 ** 2) ? 255 : 0), [
  30,
  30,
  40,
]);

const head = image((x, y) => ((x - 100) ** 2 + (y - 90) ** 2 <= 50 ** 2 ? 255 : 0), [
  230,
  180,
  140,
]);

/** A straight cut whose last two rows fade out, as a cut drawn with anti-aliasing does. */
const cutTorso = image((x, y) => {
  if (x < CUT_LEFT || x > CUT_RIGHT || y < 140 || y > CUT_BOTTOM) return 0;
  if (y > CUT_BOTTOM - 1) return 60;
  if (y > CUT_BOTTOM - 2) return 160;
  return 255;
}, [
  20,
  120,
  110,
]);

const roundTorso = image((x, y) => (((x - 100) / 60) ** 2 + ((y - 218) / 79) ** 2 <= 1 ? 255 : 0), [
  20,
  120,
  110,
]);

function rig() {
  return {
    schemaVersion: 'robla-avatar-v2',
    id: 'bottom-cut',
    name: 'Bottom cut',
    canvas: {
      width: WIDTH,
      height: HEIGHT,
    },
    atlas: {
      file: 'atlas.png',
      width: 10,
      height: 10,
    },
    parameters: [
      {
        id: 'breath',
        min: 0,
        max: 1,
        default: 0,
      },
      {
        id: 'body.yaw',
        min: -1,
        max: 1,
        default: 0,
      },
      {
        id: 'gaze.x',
        min: -1,
        max: 1,
        default: 0,
      },
      {
        id: 'gaze.y',
        min: -1,
        max: 1,
        default: 0,
      },
    ],
    // Breath lifts the body by 8 units; a turn tilts it by 2 degrees around its bottom centre.
    nodes: [
      {
        id: 'body',
        type: 'bone',
        pivot: [
          100,
          300,
        ],
        axes: [
          'breath',
          'body.yaw',
        ],
        keyforms: [
          [-2, -6, 0, 1, 1],
          [2, 6, 0, 1, 1],
          [-2, -6, -8, 1, 1],
          [2, 6, -8, 1, 1],
        ],
      },
      {
        id: 'gaze',
        type: 'bone',
        parent: 'body',
        pivot: [
          ...EYES,
        ],
        axes: [
          'gaze.x',
          'gaze.y',
        ],
        keyforms: [
          [0, -6, -4, 1, 1],
          [0, -6, 4, 1, 1],
          [0, 6, -4, 1, 1],
          [0, 6, 4, 1, 1],
        ],
      },
    ],
    layers: [
      {
        id: 'torso',
        parent: 'body',
        order: 0,
        mesh: {
          grid: {
            cols: 1,
            rows: 1,
          },
        },
        rect: [0, 0, WIDTH, HEIGHT],
        frames: {
          default: [0, 0, 10, 10],
        },
      },
      {
        id: 'head',
        parent: 'body',
        order: 1,
        mesh: {
          grid: {
            cols: 1,
            rows: 1,
          },
        },
        rect: [0, 0, WIDTH, HEIGHT],
        frames: {
          default: [0, 0, 10, 10],
        },
      },
      {
        id: 'eyes',
        parent: 'gaze',
        order: 2,
        mesh: {
          grid: {
            cols: 1,
            rows: 1,
          },
        },
        rect: [0, 0, WIDTH, HEIGHT],
        frames: {
          default: [0, 0, 10, 10],
        },
      },
    ],
  };
}

/**
 * @param {'partial' | 'full'} body
 * @returns {{ avatar: any, atlas: { width: number, height: number, data: Uint8Array } }}
 */
export function bottomCutAvatar(body) {
  return packAvatar({
    rig: rig(),
    skin: {
      torso: {
        default: body === 'partial' ? cutTorso : roundTorso,
      },
      head: {
        default: head,
      },
      eyes: {
        default: eyes,
      },
    },
  });
}

/**
 * An alpha reader (see cut.js) over a packed atlas.
 *
 * @param {{ width: number, data: Uint8Array }} atlas
 */
export function atlasReader(atlas) {
  return (x, y, width, height) => {
    let data = new Uint8Array(width * height * 4);
    for (let row = 0; row < height; row += 1) {
      let from = 4 * ((y + row) * atlas.width + x);
      data.set(atlas.data.subarray(from, from + 4 * width), 4 * row * width);
    }
    return {
      data,
      stride: 4,
    };
  };
}
