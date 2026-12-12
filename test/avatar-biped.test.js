// The standard rig follows its master: arm stacking measured on the master, parts the master does not show left out
// and listed as absent, and closed mood mouths that keep a brow-less character's moods; and the base level it reaches.

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { bipedRig, frontOnMaster } from '../avatars/tools/biped.mjs';
import { baseLevel, checkAvatar, validateAvatar } from '../src/avatar/index.js';
import { packAvatar } from '../src/avatar/pack.js';

const CANVAS = {
  width: 512,
  height: 768,
};

const blank = () => ({
  width: CANVAS.width,
  height: CANVAS.height,
  data: new Uint8Array(CANVAS.width * CANVAS.height * 4),
});

/**
 * Rectangles [x0, y0, x1, y1, colour] drawn in order on a blank canvas.
 *
 * @param {...Array<number | number[]>} rects
 */
function draw(...rects) {
  let image = blank();
  for (let [x0, y0, x1, y1, colour] of rects) {
    for (let y = y0; y < y1; y += 1) {
      for (let x = x0; x < x1; x += 1) image.data.set([...colour, 255], 4 * (y * CANVAS.width + x));
    }
  }
  return image;
}

const SKIN = [230, 190, 150];
const LIP = [120, 30, 40];
const TORSO = [40, 60, 160];
const ARM_R = [180, 40, 40];
const ARM_L = [40, 160, 60];
const FACE = [156, 150, 356, 420, SKIN];
const TORSO_RECT = [176, 400, 336, 768, TORSO];
const ARM_R_RECT = [120, 420, 200, 700, ARM_R];
const ARM_L_RECT = [312, 420, 392, 700, ARM_L];
/** Each mouth: a lip shape on the face. */
const MOUTHS = {
  default: [226, 340, 286, 343, LIP],
  slight: [226, 336, 286, 346, LIP],
  a: [231, 326, 281, 366, LIP],
  ee: [216, 334, 296, 350, LIP],
  oh: [241, 330, 271, 358, LIP],
  flat: [236, 341, 276, 343, LIP],
  frown: [226, 344, 286, 347, LIP],
};

const ANCHORS = {
  head: {
    center: [256, 285],
    half: 100,
    muzzle: [256, 330, 40],
    pivot: [256, 420],
  },
  mouthCorner: null,
  eyes: {
    top: 240,
    shut: 270,
  },
  torso: {
    center: 256,
    half: 80,
    chest: 500,
    waist: 650,
    feet: 767,
  },
  'arm.r': {
    shoulder: [190, 430],
    elbow: [170, 560],
    wrist: [165, 640],
    hand: [165, 690],
  },
  'arm.l': {
    shoulder: [322, 430],
    elbow: [342, 560],
    wrist: [347, 640],
    hand: [347, 690],
  },
};

/**
 * @param {{ brows?: boolean, moodMouths?: boolean }} options
 */
function partsOf({ brows = false, moodMouths = false } = {}) {
  let head = (mouth) => draw(FACE, MOUTHS[mouth]);
  return {
    torso: draw(TORSO_RECT),
    'arm.r': draw(ARM_R_RECT),
    'arm.l': draw(ARM_L_RECT),
    head: {
      default: head('default'),
      slight: head('slight'),
      a: head('a'),
    },
    'head.ee': head('ee'),
    'head.oh': head('oh'),
    ...(moodMouths && {
      'head.flat': head('flat'),
      'head.frown': head('frown'),
    }),
    'eye.whites': draw([206, 250, 236, 270, [250, 250, 250]], [276, 250, 306, 270, [250, 250, 250]]),
    'eye.irises': draw([215, 253, 227, 267, [30, 30, 30]], [285, 253, 297, 267, [30, 30, 30]]),
    'eye.lids': draw([204, 258, 238, 264, SKIN], [274, 258, 308, 264, SKIN]),
    ...(brows && {
      'brow.r': draw([204, 230, 238, 236, [60, 40, 30]]),
      'brow.l': draw([274, 230, 308, 236, [60, 40, 30]]),
    }),
  };
}

const anchorsWith = (brows) => ({
  ...ANCHORS,
  ...(brows && {
    'brow.r': {
      rect: [204, 230, 34, 6],
      inner: 'right',
    },
    'brow.l': {
      rect: [274, 230, 34, 6],
      inner: 'left',
    },
  }),
});

const order = (rig) => rig.layers.map((layer) => layer.id.replace(/^art\./, ''));

test('the master decides whether an arm is behind the torso, and a behind it contradicts is refused', () => {
  let parts = partsOf();
  let armsBehind = draw(ARM_R_RECT, ARM_L_RECT, TORSO_RECT, FACE);
  let armsInFront = draw(TORSO_RECT, ARM_R_RECT, ARM_L_RECT, FACE);
  assert.equal(frontOnMaster(armsBehind, parts.torso, parts['arm.r']), 'a');
  assert.equal(frontOnMaster(armsInFront, parts.torso, parts['arm.r']), 'b');
  assert.equal(frontOnMaster(armsBehind, parts['arm.r'], parts['arm.l']), null, 'layers that do not overlap say nothing');

  let rig = (master, anchors = ANCHORS) => bipedRig({
    id: 'fixture',
    name: 'Fixture',
    canvas: CANVAS,
    anchors,
    parts,
    master,
  }).rig;
  let behind = order(rig(armsBehind));
  assert.ok(behind.indexOf('arm.r') < behind.indexOf('torso') && behind.indexOf('arm.l') < behind.indexOf('torso'), 'arms drawn before the torso');
  let front = order(rig(armsInFront));
  assert.ok(front.indexOf('arm.r') > front.indexOf('torso'), 'arms drawn after the torso');
  assert.throws(() => rig(armsInFront, {
    ...ANCHORS,
    'arm.r': {
      ...ANCHORS['arm.r'],
      behind: true,
    },
  }), /arm\.r is drawn behind the torso, the master shows it in front/);
});

test('a character without brows lists them as absent, and its closed mood mouths keep hint and wrong in the base level', () => {
  let master = draw(ARM_R_RECT, ARM_L_RECT, TORSO_RECT, FACE, MOUTHS.default);
  let packed = (options) => {
    let { rig, skin } = bipedRig({
      id: 'fixture',
      name: 'Fixture',
      canvas: CANVAS,
      anchors: anchorsWith(options.brows),
      parts: partsOf(options),
      master,
    });
    return packAvatar({
      rig,
      skin,
    }).avatar;
  };

  let plain = packed({});
  assert.deepEqual(plain.absent, ['brows']);
  assert.deepEqual(validateAvatar(plain).errors, []);
  let missing = checkAvatar(plain).findings.filter((finding) => finding.check === 'input.missing');
  assert.ok(!missing.some((finding) => /brows/.test(finding.message)), 'absent brows are not asked for');
  let plainLevel = baseLevel(plain);
  assert.deepEqual(plainLevel.visemes.map((viseme) => viseme.status), ['present', 'present', 'present', 'present', 'present']);
  assert.deepEqual(plainLevel.emotions.filter((emotion) => emotion.status === 'missing').map((emotion) => emotion.id).sort(), ['hint', 'wrong']);
  assert.equal(plainLevel.met, false);

  let moody = packed({
    moodMouths: true,
  });
  assert.ok(order(moody).includes('head.flat') && order(moody).includes('head.frown'));
  assert.ok(moody.parameters.some((parameter) => parameter.id === 'brows.angle'));
  assert.ok(!moody.parameters.some((parameter) => parameter.id === 'brows.y'));
  let moodyLevel = baseLevel(moody);
  assert.ok(['hint', 'wrong'].every((id) => moodyLevel.emotions.find((emotion) => emotion.id === id).status === 'present'));

  let browed = packed({
    brows: true,
  });
  assert.equal(browed.absent, undefined);
  assert.ok(order(browed).includes('brow.r'));
  assert.throws(() => bipedRig({
    id: 'fixture',
    name: 'Fixture',
    canvas: CANVAS,
    anchors: anchorsWith(true),
    parts: partsOf({
      brows: true,
      moodMouths: true,
    }),
  }), /head\.flat and head\.frown stand in for brows/);
});
