// A layered human (avatars/tools/human-cut.mjs, human-rig.mjs): an edit made on a crop lands on whole canvas pixels,
// an edit's tone follows the master, and the rig keeps every part on its own turn, swings hair and pendants on their
// own chains and switches gesture poses in on the arm inputs.

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { matchTone, placeEdit, regionMask } from '../avatars/tools/human-cut.mjs';
import { humanRig } from '../avatars/tools/human-rig.mjs';
import { baseLevel, createPhysics, createRig, validateAvatar } from '../src/avatar/index.js';
import { packAvatar } from '../src/avatar/pack.js';

const CANVAS = {
  width: 256,
  height: 384,
};
const SKIN = [225, 180, 150];
const DARK = [30, 25, 20];
const LIP = [170, 80, 80];
const HAIR = [60, 20, 40];

/**
 * Rectangles [x0, y0, x1, y1, colour] drawn on a transparent canvas.
 *
 * @param {...Array<number | number[]>} rects
 */
function draw(...rects) {
  let data = new Uint8Array(CANVAS.width * CANVAS.height * 4);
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

const pixel = (image, x, y) => Array.from(image.data.subarray(4 * (y * image.width + x), 4 * (y * image.width + x) + 4));

test('an edit placed at a fractional offset fills whole canvas pixels', () => {
  let edit = {
    width: 4,
    height: 4,
    data: new Uint8Array(4 * 4 * 4).fill(200),
  };
  let placed = placeEdit(CANVAS, edit, [10.4, 20.6, 4, 4]);
  assert.equal(placed.data.length, CANVAS.width * CANVAS.height * 4);
  assert.deepEqual(pixel(placed, 12, 22), [200, 200, 200, 200]);
  assert.equal(pixel(placed, 5, 22)[3], 0, 'left of the crop stays transparent');
  assert.equal(pixel(placed, 12, 30)[3], 0, 'below the crop stays transparent');
});

test('an edit takes the master\'s tone from the pixels both show', () => {
  let master = draw([0, 0, 256, 384, [200, 150, 120]]);
  let edit = draw([0, 0, 256, 384, [180, 140, 120]]);
  let valid = regionMask(CANVAS, (x) => x < 100);
  let toned = matchTone(edit, master, valid, 16);
  assert.deepEqual(pixel(toned, 50, 100).slice(0, 3), [200, 150, 120], 'inside the shared region');
  assert.deepEqual(pixel(toned, 104, 100).slice(0, 3), [200, 150, 120], 'carried just past it');
  assert.deepEqual(pixel(toned, 250, 100).slice(0, 3), [180, 140, 120], 'far from it the edit stays');
});

/** The fixture: a small layered human with every part, a hoop on its ear and gesture poses. */
/** `head` and `neck` add anchors: a rotating head (bipedRig `head.rotation`) and its neck's bend. */
function fixture({ head = {}, neck = null } = {}) {
  let arm = (x0, x1) => ({
    shoulder: [x0, 250],
    elbow: [x0, 300],
    wrist: [x1, 340],
    hand: [x1, 360],
    behind: false,
  });
  return humanRig({
    id: 'fixture',
    name: 'Fixture',
    canvas: CANVAS,
    anchors: {
      head: {
        center: [128, 150],
        half: 60,
        muzzle: [128, 200, 30],
        pivot: [128, 250],
        ...head,
      },
      ...(neck && { neck }),
      mouthCorner: [108, 201],
      eyes: {
        top: 120,
        shut: 126,
      },
      'brow.r': {
        rect: [90, 100, 36, 12],
        inner: 'right',
      },
      'brow.l': {
        rect: [130, 100, 36, 12],
        inner: 'left',
      },
      torso: {
        center: 128,
        half: 60,
        chest: 300,
        waist: 360,
        feet: 383,
      },
      'arm.r': arm(70, 100),
      'arm.l': arm(186, 156),
    },
    parts: {
      torso: draw([90, 250, 166, 384, DARK]),
      'arm.r': draw([60, 250, 90, 370, DARK]),
      'arm.l': draw([166, 250, 196, 370, DARK]),
      face: draw([70, 60, 186, 250, SKIN]),
      mouth: {
        default: draw([108, 200, 148, 203, LIP]),
        slight: draw([108, 198, 148, 206, LIP]),
        a: draw([112, 194, 144, 220, LIP]),
      },
      'mouth.ee': draw([100, 198, 156, 208, LIP]),
      'mouth.oh': draw([118, 196, 138, 214, LIP]),
      'mouth.smile': draw([104, 198, 152, 204, LIP]),
      'eye.whites': draw([96, 118, 120, 126, [240, 240, 240]], [136, 118, 160, 126, [240, 240, 240]]),
      'eye.irises': draw([104, 118, 112, 126, DARK], [144, 118, 152, 126, DARK]),
      'eye.lids': draw([94, 116, 122, 128, SKIN], [134, 116, 162, 128, SKIN]),
      'brow.r': draw([90, 102, 126, 108, DARK]),
      'brow.l': draw([130, 102, 166, 108, DARK]),
      nose: draw([122, 140, 134, 180, SKIN]),
    },
    ears: [
      {
        id: 'ear.r',
        image: draw([62, 130, 72, 160, SKIN]),
      },
    ],
    pendants: [
      {
        id: 'hoop',
        image: draw([64, 160, 70, 170, [200, 200, 200]]),
        pivot: [67, 158],
        on: 'ear.r',
      },
    ],
    hair: {
      back: {
        image: draw([60, 40, 196, 260, HAIR]),
        root: [128, 40],
        tip: [128, 260],
      },
      parts: [
        {
          id: 'side',
          image: draw([150, 50, 190, 240, HAIR]),
          root: [160, 50],
          tip: [185, 240],
          hangs: [40, 120],
        },
        {
          id: 'strand',
          image: draw([170, 60, 176, 230, [230, 40, 140]]),
          root: [172, 60],
          tip: [174, 230],
          strand: true,
        },
      ],
    },
    poses: {
      'arm.r': [
        {
          id: 'arm.r.chest',
          image: draw([80, 250, 130, 330, DARK]),
          from: 0.3,
          pivot: [70, 250],
          wrist: [110, 320],
          toward: [1, 0],
          hold: [
            [100, 262, 0, -1],
          ],
        },
      ],
      'arm.l': [
        {
          id: 'arm.l.offer',
          image: draw([150, 250, 220, 340, DARK]),
          from: 0.5,
          pivot: [186, 250],
          wrist: [200, 330],
          toward: [1, 0],
        },
      ],
    },
  });
}

test('a layered human turns its parts apart, swings its hair and switches gesture poses in', () => {
  let { rig, skin } = fixture();
  let ids = rig.layers.map((entry) => entry.id);
  let at = (id) => ids.indexOf(`art.${id}`);
  assert.ok(at('hair.back') < at('torso') && at('torso') < at('face'), 'the back hair lies behind the body');
  assert.ok(at('face') < at('nose') && at('nose') < at('hair.side') && at('hair.side') < at('hair.strand'));
  assert.ok(at('hair.strand') < at('hoop'), 'the earring hangs in front of the hair');
  let turns = new Set(rig.layers.map((entry) => entry.parent));
  assert.ok(turns.size >= 8, `every part on its own node (${turns.size})`);
  assert.ok(rig.physics.some((chain) => chain.id === 'hair.side.sway'));
  assert.ok(rig.physics.some((chain) => chain.id === 'hoop.swing'));
  let [held, waved] = rig.layers.find((entry) => entry.id === 'art.arm.r.chest').bind;
  assert.ok(held[1].past && !waved[1].past, 'a hold plane keeps the pose arm still before its hand turns');

  let avatar = packAvatar({
    rig,
    skin,
  }).avatar;
  assert.deepEqual(validateAvatar(avatar).errors, []);
  assert.equal(baseLevel(avatar).met, true);
  let live = createRig(avatar);
  let shown = (values) => Object.fromEntries(live.evaluate(values).map((entry) => [entry.id.replace(/^art\./, ''), entry.opacity]));
  let rest = shown({});
  assert.deepEqual([rest['arm.r'], rest['arm.r.chest'], rest['arm.l'], rest['arm.l.offer']], [1, 0, 1, 0]);
  let chest = shown({ 'arm.r': 0.6 });
  assert.deepEqual([chest['arm.r'], chest['arm.r.chest']], [0, 1], 'the pose replaces the arm at rest');
  let offer = shown({ 'arm.l.raise': 1 });
  assert.deepEqual([offer['arm.l'], offer['arm.l.offer']], [0, 1]);
});

test('an arm and an earring on physics chains trail a turn instead of leading it', () => {
  let avatar = packAvatar(fixture()).avatar;
  let rig = createRig(avatar);
  let physics = createPhysics(avatar);
  let turned = {
    'head.yaw': 1,
    'body.yaw': 1,
  };
  physics.step({}, 0);
  let values = physics.step({ ...turned }, 100);
  // The swing's own share of each part's motion: the pose with the chains' outputs against the same pose without them.
  let still = { ...turned };
  for (let chain of avatar.physics) for (let output of chain.outputs) still[output.parameter] = 0;
  let farthest = (id) => {
    // evaluate() reuses its output buffers: copy one pose before evaluating the other.
    let swung = Float32Array.from(rig.evaluate(values).find((entry) => entry.id === id).positions);
    let held = rig.evaluate(still).find((entry) => entry.id === id).positions;
    let dx = 0;
    for (let i = 0; i < swung.length; i += 2) if (Math.abs(swung[i] - held[i]) > Math.abs(dx)) dx = swung[i] - held[i];
    return dx;
  };
  // Both chains' anchors move to +x with the turn, so the parts they swing lag toward -x.
  assert.ok(values['arm.r.swing'] < 0 && values['hoop.swing'] < 0, 'the chains lag behind the turn');
  for (let id of ['art.arm.r', 'art.arm.l', 'art.hoop']) assert.ok(farthest(id) < -0.1, `${id} trails (${farthest(id).toFixed(2)})`);
});

test('a rotating head turns the face on its neck: the ears and back hair stay, the nose leads, the neck bends evenly', () => {
  let { rig, skin } = fixture({
    head: {
      // The head's warps reach down to its chin.
      rect: [40, 20, 176, 250],
      rotation: {
        yaw: 8,
        pitch: 4,
        brow: 110,
        top: 70,
        chin: 240,
        bodyFollow: 0,
      },
    },
    neck: {
      x: 128,
      half: 25,
      top: 250,
      base: 310,
    },
  });
  let avatar = packAvatar({
    rig,
    skin,
    cellSize: 5,
  }).avatar;
  assert.deepEqual(validateAvatar(avatar).errors, []);
  let live = createRig(avatar);
  let snap = (values) => new Map(live.evaluate(values).map((entry) => [entry.id, Float32Array.from(entry.positions)]));
  let rest = snap({});
  let turned = snap({ 'head.yaw': 1 });
  let nodded = snap({ 'head.pitch': 1 });
  let shift = (pose, id, [x, y], axis = 0) => {
    let points = rest.get(id);
    let best = 0;
    for (let i = 0; i < points.length; i += 2) {
      if (Math.hypot(points[i] - x, points[i + 1] - y) < Math.hypot(points[best] - x, points[best + 1] - y)) best = i;
    }
    return pose.get(id)[best + axis] - points[best + axis];
  };
  let eye = shift(turned, 'art.eye.irises', [108, 122]);
  assert.ok(eye > 5, `the eyes turn (${eye.toFixed(2)})`);
  assert.ok(shift(turned, 'art.nose', [128, 178]) > 1.2 * eye, 'the nose stands out in front of the eyes');
  assert.ok(Math.abs(shift(turned, 'art.ear.r', [66, 145])) <= 0.15 * eye, 'the ear stays on the turn\'s axis');
  assert.ok(shift(turned, 'art.hair.back', [128, 60]) < 0, 'the back hair turns the other way');
  let chin = shift(turned, 'art.face', [128, 245]);
  let neck = [250, 260, 270, 280, 290, 300, 310].map((y) => shift(turned, 'art.torso', [128, y]));
  assert.ok(neck[0] > 0.2 * eye && neck.at(-1) < 0.05 * eye, `the neck turns at the jaw and the collar holds it (${neck.map((d) => d.toFixed(2))})`);
  for (let n = 1; n < neck.length; n += 1) {
    assert.ok(neck[n] <= neck[n - 1] + 0.01 && neck[n - 1] - neck[n] <= 0.25 * chin * (10 / 40), `no step along the neck at ${250 + 10 * n} (${neck.map((d) => d.toFixed(2))}, chin ${chin.toFixed(2)})`);
  }
  assert.ok(shift(nodded, 'art.torso', [128, 255], 1) < -0.5, 'the neck under the chin follows a nod');
});

test('the closed smile shows only while the mood smiles, not when a spoken vowel passes a wide form', () => {
  let rig = createRig(packAvatar(fixture()).avatar);
  let shown = (values) => Object.fromEntries(rig.evaluate(values).filter((entry) => /^art\.mouth(\.smile)?$/.test(entry.id))
    .map((entry) => [entry.id.replace(/^art\./, ''), entry.opacity]));
  assert.deepEqual(shown({
    'mouth.open': 0,
    'mouth.form': 0.9,
    'eyes.smile': 1,
  }), {
    mouth: 0,
    'mouth.smile': 1,
  }, 'a silent smiling mood');
  for (let smile of [0.1, 0.3]) {
    assert.deepEqual(shown({
      'mouth.open': 0.05,
      'mouth.form': 0.9,
      'eyes.smile': smile,
    }), {
      mouth: 1,
      'mouth.smile': 0,
    }, `between syllables, eyes.smile ${smile}`);
  }
});
