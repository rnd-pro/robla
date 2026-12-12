// The standard rig follows its master: arm stacking measured on the master, parts the master does not show left out
// and listed as absent, and closed mood mouths that keep a brow-less character's moods; and the base level it reaches.
// A blink masks the eye as lids do, the pupils keeping their size; a part standing on the head turns with the head; a
// gauge's needle turns about its hub for a custom gesture.

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { bipedRig, frontOnMaster } from '../avatars/tools/biped.mjs';
import { baseLevel, checkAvatar, createRig, validateAvatar } from '../src/avatar/index.js';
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
  }), /head\.flat, head\.frown and head\.smile stand in for brows/);
});

test('a blink closes the lids\' opening over the eye, the pupils keeping their size, and a part standing on the head turns with the head', () => {
  let antenna = [250, 40, 262, 150, [240, 120, 30]];
  let parts = partsOf();
  for (let frame of Object.keys(parts.head)) parts.head[frame] = draw(FACE, MOUTHS[frame], antenna);
  parts['head.ee'] = draw(FACE, MOUTHS.ee, antenna);
  parts['head.oh'] = draw(FACE, MOUTHS.oh, antenna);
  let rigWith = (crown) => {
    let { rig, skin } = bipedRig({
      id: 'fixture',
      name: 'Fixture',
      canvas: CANVAS,
      anchors: {
        ...ANCHORS,
        head: {
          ...ANCHORS.head,
          ...(crown && { crown: [256, 150] }),
        },
      },
      parts,
    });
    let { avatar } = packAvatar({
      rig,
      skin,
    });
    assert.deepEqual(validateAvatar(avatar).errors, []);
    return createRig(avatar);
  };
  let positions = (rig, id, values) => Array.from(rig.evaluate(values).find((out) => out.id === id).positions);
  let ys = (points) => points.filter((_, i) => i % 2 === 1);
  let span = (points) => Math.max(...ys(points)) - Math.min(...ys(points));

  let rig = rigWith(true);
  let layers = Object.fromEntries(rig.evaluate({}).map((out) => [out.id, out]));
  assert.equal(layers['art.eye.opening'].opacity, 0, 'the opening is a mask, never drawn');
  for (let id of ['art.eye.whites', 'art.eye.irises']) assert.equal(layers[id].clip, 'art.eye.opening', `${id} shows through the opening`);
  for (let open of [0.5, 0.3, 0.21]) {
    let squash = (id) => span(positions(rig, id, { 'eyes.open': open })) / span(positions(rig, id, {}));
    assert.equal(squash('art.eye.irises'), 1, `the pupils keep their size at eyes.open ${open}`);
    assert.equal(squash('art.eye.whites'), 1, `the whites keep their size at eyes.open ${open}`);
    assert.ok(squash('art.eye.opening') < (open === 0.21 ? 0.1 : open + 0.1), `the opening closes at eyes.open ${open}`);
  }
  // It closes to the shut line: the line stays where it is.
  let shutRow = (values) => {
    let ysOpening = ys(positions(rig, 'art.eye.opening', values));
    let [top, bottom] = [Math.min(...ysOpening), Math.max(...ysOpening)];
    let [restTop, restBottom] = [250, 270];
    return top + ((ANCHORS.eyes.shut - restTop) / (restBottom - restTop)) * (bottom - top);
  };
  assert.ok(Math.abs(shutRow({ 'eyes.open': 0.3 }) - ANCHORS.eyes.shut) < 1);

  // Mean shift of the head layer's vertices whose rest point passes `pick`.
  let shift = (target, values, pick) => {
    let rest = positions(target, 'art.head', {});
    let moved = positions(target, 'art.head', values);
    let sum = [0, 0];
    let count = 0;
    for (let i = 0; i < rest.length; i += 2) {
      if (!pick(rest[i], rest[i + 1])) continue;
      sum[0] += moved[i] - rest[i];
      sum[1] += moved[i + 1] - rest[i + 1];
      count += 1;
    }
    assert.ok(count > 0);
    return sum.map((value) => value / count);
  };
  let tip = (x, y) => y < 100;
  let crownRow = (x, y) => y >= 150 && y <= 175 && Math.abs(x - 256) <= 20;
  for (let values of [{ 'head.yaw': 1 }, { 'head.pitch': 1 }, { 'head.yaw': -1, 'head.pitch': -1 }]) {
    let [tipX, tipY] = shift(rig, values, tip);
    let [rowX, rowY] = shift(rig, values, crownRow);
    assert.ok(Math.abs(tipX - rowX) < 1 && Math.abs(tipY - rowY) < 1, `the antenna moves with the head's top at ${JSON.stringify(values)}`);
  }
  let loose = rigWith(false);
  assert.ok(Math.abs(shift(loose, { 'head.pitch': 1 }, tip)[1]) < 0.5 * Math.abs(shift(loose, { 'head.pitch': 1 }, crownRow)[1]), 'without a crown the antenna lags the head');
});

test('a gauge\'s needle turns about its hub by its sweep, for the avatar\'s own gesture', () => {
  let parts = {
    ...partsOf({ moodMouths: true }),
    'dial.needle': draw([256, 470, 300, 476, [20, 20, 20]]),
  };
  let { rig, skin } = bipedRig({
    id: 'fixture',
    name: 'Fixture',
    canvas: CANVAS,
    anchors: {
      ...ANCHORS,
      dial: {
        pivot: [256, 473],
        sweep: -90,
      },
    },
    parts,
  });
  rig.gestures = {
    custom: {
      'needle-swing': {
        durationMs: 1000,
        tracks: {
          'dial.needle': [
            [0, 0],
            [0.5, 1],
            [1, 0],
          ],
        },
      },
    },
  };
  assert.ok(order(rig).indexOf('dial.needle') === order(rig).indexOf('torso') + 1, 'the needle lies on the torso');
  let { avatar } = packAvatar({
    rig,
    skin,
  });
  assert.deepEqual(validateAvatar(avatar).errors, []);
  let evaluated = createRig(avatar);
  let tip = (values) => {
    let points = Array.from(evaluated.evaluate(values).find((out) => out.id === 'art.dial.needle').positions);
    let far = 0;
    for (let i = 0; i < points.length; i += 2) if (Math.hypot(points[i] - 256, points[i + 1] - 473) > Math.hypot(points[far] - 256, points[far + 1] - 473)) far = i;
    return [points[far] - 256, points[far + 1] - 473];
  };
  let [restX, restY] = tip({});
  assert.ok(restX > 40 && Math.abs(restY) < 4, 'at rest the needle points as drawn');
  let [upX, upY] = tip({ 'dial.needle': 1 });
  assert.ok(Math.abs(upX) < 4 && upY < -40, 'a sweep of -90 turns it a quarter turn anticlockwise on screen');

  let report = baseLevel(avatar);
  assert.deepEqual(report.extensions.gestures, ['needle-swing']);
  assert.equal(report.met, true, 'a gesture of its own does not change the base level');
  assert.deepEqual(checkAvatar(avatar).gestures.map(({ name }) => name), ['needle-swing']);
  assert.ok(!checkAvatar(avatar).findings.some((finding) => finding.check === 'gesture.flat'));
});
