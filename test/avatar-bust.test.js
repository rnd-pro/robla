// A single-master bust (avatars/tools/bust.mjs, bust-rig.mjs): enclosed studio white is cleared, the torso runs up
// under the head beside the neck, an edit's layer keeps out of the brows, and the rig blinks the lids only, switches
// mood faces and closes a mood's own eyes while it shows.

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { browMask, editMask, removeWhiteBackground, torsoBelowJaw } from '../avatars/tools/bust.mjs';
import { bustRig } from '../avatars/tools/bust-rig.mjs';
import { baseLevel, createRig, validateAvatar } from '../src/avatar/index.js';
import { packAvatar } from '../src/avatar/pack.js';

const CANVAS = {
  width: 256,
  height: 384,
};

/**
 * Rectangles [x0, y0, x1, y1, colour] drawn in order, over a background colour (alpha 0 when it is null).
 *
 * @param {number[] | null} background
 * @param {...Array<number | number[]>} rects
 */
function draw(background, ...rects) {
  let data = new Uint8Array(CANVAS.width * CANVAS.height * 4);
  if (background) for (let i = 0; i < data.length; i += 4) data.set([...background, 255], i);
  for (let [x0, y0, x1, y1, colour] of rects) {
    for (let y = y0; y < y1; y += 1) {
      for (let x = x0; x < x1; x += 1) data.set([...colour, 255], 4 * (y * CANVAS.width + x));
    }
  }
  return {
    ...CANVAS,
    data,
  };
}

const alphaAt = (image, x, y) => image.data[4 * (y * image.width + x) + 3];
const WHITE = [255, 255, 255];
const DARK = [30, 25, 20];
const SKIN = [225, 180, 150];
const LIP = [150, 60, 70];
const BROW = [50, 40, 30];

test('studio white enclosed by the figure is cleared, except where the face is protected', () => {
  // A dark ring around a white pocket, on a white background.
  let ring = draw(WHITE, [60, 60, 200, 200, DARK], [80, 80, 180, 180, WHITE]);
  let open = removeWhiteBackground(ring);
  assert.equal(alphaAt(open, 10, 10), 0);
  assert.equal(alphaAt(open, 130, 130), 255, 'without pockets the enclosed white stays');
  assert.equal(alphaAt(removeWhiteBackground(ring, { pockets: { minArea: 24 } }), 130, 130), 0);
  let protectedFace = removeWhiteBackground(ring, {
    pockets: {
      minArea: 24,
      protect: [[130, 130, 60, 60]],
    },
  });
  assert.equal(alphaAt(protectedFace, 130, 130), 255);
});

test('beside the neck the torso runs up under the head by its own pixels, fading in from the top', () => {
  let bust = draw(null, [0, 0, CANVAS.width, CANVAS.height, SKIN]);
  let jaw = new Array(CANVAS.width).fill(200);
  let options = {
    under: bust,
    neckColumns: [100, 150],
    neckTop: 0,
    collarTop: 0,
    fringe: 0,
    sliver: 0,
  };
  let plain = torsoBelowJaw(bust, jaw, options);
  let runOn = torsoBelowJaw(bust, jaw, {
    ...options,
    sideRunOn: [[0, 60, 30]],
  });
  assert.equal(alphaAt(plain, 30, 190), 0, 'without run-on the torso starts at the jaw');
  assert.equal(alphaAt(runOn, 30, 165), 0, 'above the run-on');
  assert.ok(alphaAt(runOn, 30, 175) > 0 && alphaAt(runOn, 30, 175) < 255, 'the run-on fades in');
  assert.equal(alphaAt(runOn, 30, 199), 255);
  assert.equal(alphaAt(runOn, 80, 190), 0, 'only the listed columns run on');
});

test('a closed-eye layer covers every edit that changes the eyes and keeps out of the brows', () => {
  let open = draw(SKIN, [90, 100, 170, 108, BROW], [90, 120, 170, 130, WHITE]);
  // The closed edit closes the eyes and lowers the brows a little; a mood opens the eyes wider.
  let closed = draw(SKIN, [90, 103, 170, 111, BROW], [90, 124, 170, 126, BROW]);
  let wide = draw(SKIN, [90, 100, 170, 108, BROW], [90, 116, 170, 132, WHITE]);
  let near = [130, 120, 60, 30];
  let plain = editMask(open, closed, {
    near,
    grow: 0,
    feather: 2,
  });
  assert.ok(plain.data[4 * (101 * CANVAS.width + 130)] > 200 && plain.data[4 * (109 * CANVAS.width + 130)] > 200, 'the moved brow differs');
  assert.equal(plain.data[4 * (117 * CANVAS.width + 130)], 0, 'the wider eye is not covered');
  let brows = browMask([
    open,
    closed,
  ], {
    near,
    seedRows: [100, 104],
    below: 114,
    grow: 1,
    feather: 2,
  });
  let lids = editMask(open, closed, {
    near,
    grow: 0,
    feather: 2,
    also: [wide],
    keepOut: brows,
  });
  assert.deepEqual([lids.data[4 * (101 * CANVAS.width + 130)], lids.data[4 * (109 * CANVAS.width + 130)]], [0, 0], 'no brow in the lids');
  assert.ok(lids.data[4 * (117 * CANVAS.width + 130)] > 200, 'the wider eye is covered');
  assert.ok(lids.data[4 * (125 * CANVAS.width + 130)] > 200, 'the closed lid line');
});

test('a bust blinks its lids only, switches its mood faces and closes a mood\'s own eyes while it shows', () => {
  let face = [70, 60, 186, 250, SKIN];
  let head = (mouth) => draw(null, face, mouth);
  let layer = (...rects) => draw(null, ...rects);
  let { rig, skin } = bustRig({
    id: 'fixture',
    name: 'Fixture',
    canvas: CANVAS,
    anchors: {
      head: {
        center: [128, 150],
        half: 60,
        muzzle: [128, 200, 30],
        pivot: [128, 250],
      },
      eyes: {
        top: 120,
        shut: 126,
      },
      torso: {
        center: 128,
        half: 60,
        chest: 300,
        waist: 360,
        feet: 383,
      },
    },
    torso: layer([90, 250, 166, 384, DARK]),
    head: {
      default: head([108, 200, 148, 203, LIP]),
      slight: head([108, 198, 148, 206, LIP]),
      a: head([112, 194, 144, 220, LIP]),
      ee: head([100, 198, 156, 208, LIP]),
      oh: head([118, 196, 138, 214, LIP]),
    },
    lids: layer([90, 120, 170, 130, SKIN]),
    moods: {
      happy: {
        face: layer([90, 100, 170, 140, [235, 185, 150]]),
        mouth: head([104, 199, 152, 203, LIP]),
        lids: layer([90, 118, 170, 132, [236, 186, 151]]),
      },
      hint: {
        face: layer([90, 96, 170, 136, [226, 181, 151]]),
        mouth: head([112, 200, 144, 203, LIP]),
      },
      wrong: {
        face: layer([90, 104, 170, 136, [224, 179, 149]]),
        mouth: head([108, 202, 148, 205, LIP]),
      },
    },
    hair: {
      near: [128, 150, 80, 140],
    },
  });
  let ids = rig.layers.map((entry) => entry.id);
  assert.ok(!ids.some((id) => /eye\.(whites|irises|opening)|arm\./.test(id)), 'the roles the bust keeps in its images draw nothing');
  assert.ok(ids.indexOf('art.face.wrong') < ids.indexOf('art.eye.lids') && ids.indexOf('art.eye.lids') < ids.indexOf('art.eye.lids.happy'));
  assert.ok(!ids.includes('art.eye.lids.hint'), 'a mood without its own lids blinks with the neutral ones');
  assert.deepEqual(rig.moods, { hint: { 'brows.angle': 1 } });

  let avatar = packAvatar({
    rig,
    skin,
  }).avatar;
  assert.deepEqual(validateAvatar(avatar).errors, []);
  assert.equal(baseLevel(avatar).met, true);
  let live = createRig(avatar);
  let shown = (values) => Object.fromEntries(live.evaluate(values).map((entry) => [entry.id.replace(/^art\./, ''), entry.opacity]));
  let blink = shown({ 'eyes.open': 0, 'mouth.open': 1 });
  assert.deepEqual([blink['eye.lids'], blink['eye.lids.happy'], blink.head], [1, 0, 1], 'a blink keeps the speaking mouth');
  let happyBlink = shown({ 'eyes.open': 0, 'eyes.smile': 1 });
  assert.deepEqual([happyBlink['eye.lids'], happyBlink['eye.lids.happy'], happyBlink['face.happy']], [0, 1, 1]);
  assert.equal(shown({ 'eyes.smile': 0.45 })['face.happy'], 0, 'a mood face switches, it never shows half');
  assert.equal(shown({ 'eyes.smile': 0.55 })['face.happy'], 1);
  let hintBlink = shown({ 'eyes.open': 0, 'brows.angle': 1 });
  assert.deepEqual([hintBlink['face.hint'], hintBlink['eye.lids']], [1, 1]);
  let wrongSpeaking = shown({ 'brows.angle': -1, 'mouth.open': 1 });
  assert.deepEqual([wrongSpeaking['face.wrong'], wrongSpeaking['head.frown'], wrongSpeaking.head], [1, 0, 1], 'a mood face stays while the mouth speaks');
});
