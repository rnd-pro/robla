import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import { avatarEyes, createRig, findBottomCuts, fitAvatarHead, placeAvatar, validateAvatar } from '../src/avatar/index.js';
import { CUT_BOTTOM, EYES, atlasReader, bottomCutAvatar } from './helpers/bottom-cut.js';

test('head framing contains and centers different head proportions at each screen size', () => {
  for (const head of [[150, 0, 220, 245], [350, 65, 530, 560], [0, 0, 600, 200]]) {
    for (const [width, height] of [[398, 717], [829, 717], [1440, 900]]) {
      const area = { x: width * .2, y: 60, width: width * .6, height: 180 };
      const view = fitAvatarHead({ head }, { width, height, area });
      const scale = width / view.width;
      assert.ok(Math.abs(scale - height / view.height) < 1e-8);
      const left = (head[0] - view.x) * scale;
      const top = (head[1] - view.y) * scale;
      assert.ok(left >= area.x - 1e-8 && left + head[2] * scale <= area.x + area.width + 1e-8);
      assert.ok(top >= area.y - 1e-8 && top + head[3] * scale <= area.y + area.height + 1e-8);
      assert.ok(Math.abs(left + head[2] * scale / 2 - area.x - area.width / 2) < 1e-8);
    }
  }
});

test('head framing preserves the legacy fallback and rejects invalid dimensions', () => {
  assert.equal(fitAvatarHead({}, {}), null);
  assert.throws(() => fitAvatarHead({ head: [0, 0, 1, 1] }, {
    width: 0, height: 100, area: { x: 0, y: 0, width: 100, height: 100 },
  }), RangeError);
});


test('head metadata is optional, validated and accepted without warnings', () => {
  const avatar = JSON.parse(readFileSync(new URL('../examples/avatar/avatar.json', import.meta.url)));
  avatar.head = [10, 20, 80, 90];
  assert.deepEqual(validateAvatar(avatar), { valid: true, errors: [], warnings: [] });
  avatar.head = [0, 0, -1, 20];
  assert.ok(validateAvatar(avatar).errors.some((error) => error.startsWith('head needs')));
});

test('eye line stays at the same safe screen height across proportions', () => {
  for (const head of [[0, 0, 300, 400], [350, 65, 530, 560]]) {
    const eyeLine = head[1] + head[3] * .6;
    for (const height of [60, 180, 300]) {
      const area = { x: 20, y: 70, width: 280, height };
      const view = fitAvatarHead({ head, eyeLine }, { width: 398, height: 717, area });
      const screenY = (eyeLine - view.y) * 398 / view.width;
      assert.ok(Math.abs(screenY - (area.y + area.height * .45)) < 1e-8);
    }
  }
});

test('one placement fits and centres the view in the buffer and lowers a partial-body figure onto its bottom edge', () => {
  let { avatar, atlas } = bottomCutAvatar('partial');
  let cuts = findBottomCuts(avatar, atlas, atlasReader(atlas));
  let view = {
    x: 10,
    y: 20,
    width: 180,
    height: CUT_BOTTOM + 6 - 20,
  };
  // Wider than the view: the height fills the buffer, the view is centred across.
  let place = placeAvatar(view, { width: 900, height: 566 }, cuts);
  let scale = 566 / view.height;
  assert.equal(place.scale, scale);
  assert.ok(Math.abs(place.x - ((900 - view.width * scale) / 2 - view.x * scale)) < 1e-9);
  assert.equal(place.drop, 6, 'the cut ends 6 units above the bottom edge');
  assert.ok(Math.abs(CUT_BOTTOM * scale + place.y - 566) < 1e-9, 'the cut is drawn on the bottom edge');
  // Taller than the view: centred up and down, so the bottom edge is lower; and without cuts nothing drops.
  let tall = placeAvatar(view, { width: 180, height: 400 }, cuts);
  assert.equal(tall.scale, 1);
  assert.equal(tall.edge, view.y + (view.height + 400) / 2);
  assert.equal(tall.drop, 0, 'the cut ends far above the bottom edge');
  let full = placeAvatar(view, { width: 900, height: 566 });
  assert.equal(full.drop, 0);
  assert.ok(Math.abs(full.y - (-view.y * scale)) < 1e-9);
});

test('a still is placed from the cut heights alone, as the avatar is drawn with its cuts', async () => {
  let { placeAvatar: placeStill } = await import('robla/avatar/layout');
  let { avatar, atlas } = bottomCutAvatar('partial');
  let cuts = findBottomCuts(avatar, atlas, atlasReader(atlas));
  let heights = new Map([...cuts].map(([id, cut]) => [
    id,
    {
      bottom: cut.bottom,
    },
  ]));
  let view = {
    x: 0,
    y: 0,
    width: 200,
    height: CUT_BOTTOM + 6,
  };
  for (let buffer of [
    {
      width: 900,
      height: 566,
    },
    {
      width: 200,
      height: CUT_BOTTOM + 12,
    },
    {
      width: 180,
      height: 400,
    },
  ]) {
    assert.deepEqual(placeStill(view, buffer, heights), placeAvatar(view, buffer, cuts));
  }
});

test('the eyes are the middle of what the gaze moves, else the head middle on its eye line', () => {
  let { avatar } = bottomCutAvatar('full');
  assert.deepEqual(avatarEyes(avatar, createRig(avatar)), [...EYES]);
  // Without layers on a gaze node: the head and its eye line; without them, none.
  let blind = {
    ...avatar,
    nodes: avatar.nodes.map((node) => (node.id === 'gaze' ? { ...node, axes: ['gaze.x'], keyforms: node.keyforms.slice(0, 2) } : node)),
  };
  assert.equal(avatarEyes(blind, createRig(blind)), null);
  let headed = {
    ...blind,
    head: [50, 30, 100, 120],
    eyeLine: 92,
  };
  assert.deepEqual(avatarEyes(headed, createRig(headed)), [100, 92]);
});

/** A half figure on a 1024 x 1536 canvas: its cut at the canvas bottom, eyes at 600, head reaching 120..900 across. */
const STANCE = {
  view: {
    x: 0,
    y: 0,
    width: 1024,
    height: 1536,
  },
  eyes: [
    512,
    600,
  ],
  reach: {
    top: 100,
    left: 120,
    right: 900,
  },
};

/** Where a canvas point of a stance's region is drawn in the box, through placeAvatar as the renderer draws it. */
const drawnAt = (view, box, [x, y]) => {
  let place = placeAvatar(view, box);
  return [
    place.x + x * place.scale,
    place.y + y * place.scale,
  ];
};

test('a standing figure keeps its bottom on the box bottom and its head clear of the top at every proportion', async () => {
  let { STAND_CLEARANCE, standAvatar } = await import('robla/avatar/layout');
  for (let box of [
    {
      width: 756.8,
      height: 612,
    },
    {
      width: 326,
      height: 516.8,
    },
    {
      width: 326,
      height: 573.9,
    },
    {
      width: 311,
      height: 453.6,
    },
    {
      width: 200,
      height: 900,
    },
  ]) {
    let view = standAvatar(STANCE, box);
    assert.ok(Math.abs(view.width / view.height - box.width / box.height) < 1e-9, 'the box proportions');
    let [, bottom] = drawnAt(view, box, [0, 1536]);
    assert.ok(Math.abs(bottom - box.height) < 1e-9, 'the region bottom stands on the box bottom');
    let [left] = drawnAt(view, box, [0, 0]);
    let [right] = drawnAt(view, box, [1024, 0]);
    assert.ok(left >= -1e-9 && right <= box.width + 1e-9, 'contain keeps the whole width');
    let [, reachTop] = drawnAt(view, box, [0, STANCE.reach.top]);
    assert.ok(reachTop >= STAND_CLEARANCE * box.height - 1e-9, 'the head reach stays below the clearance');
    let tight = Math.abs(right - left - box.width) < 1e-6 || Math.abs(reachTop - STAND_CLEARANCE * box.height) < 1e-6;
    assert.ok(tight, 'as large as the width or the head allows');
  }
});

test('crop enlarges a standing figure around its eyes while its head reach stays inside', async () => {
  let { STAND_CLEARANCE, STAND_MARGIN, STAND_MAX_ZOOM, standAvatar } = await import('robla/avatar/layout');
  let tall = {
    width: 326,
    height: 573.9,
  };
  let contain = standAvatar(STANCE, tall);
  let crop = standAvatar(STANCE, tall, {
    fit: 'crop',
  });
  assert.ok(crop.width < contain.width, 'larger than contain on a tall box');
  let eyes = drawnAt(contain, tall, STANCE.eyes);
  let cropped = drawnAt(crop, tall, STANCE.eyes);
  assert.ok(Math.abs(eyes[0] - cropped[0]) < 1e-9, 'the eyes stay across');
  assert.ok(cropped[1] <= eyes[1] + 1e-9, 'and rise into the room above the head');
  let [left, top] = drawnAt(crop, tall, [STANCE.reach.left, STANCE.reach.top]);
  let [right] = drawnAt(crop, tall, [STANCE.reach.right, 0]);
  let side = STAND_MARGIN * tall.width;
  assert.ok(left >= side - 1e-9 && right <= tall.width - side + 1e-9 && top >= STAND_CLEARANCE * tall.height - 1e-9);
  assert.ok(Math.min(left - side, tall.width - side - right) < 1e-6, 'as large as the head reach allows across');
  let [, cropBottom] = drawnAt(crop, tall, [0, 1536]);
  assert.ok(Math.min(top - STAND_CLEARANCE * tall.height, cropBottom - tall.height) < 1e-6, 'raised to a limit');
  let [, bottom] = drawnAt(crop, tall, [0, 1536]);
  assert.ok(bottom >= tall.height, 'the body passes the bottom: no gap under it');
  // A wide box: the head already meets the top, so crop shows what contain shows.
  let wide = {
    width: 756.8,
    height: 612,
  };
  assert.deepEqual(standAvatar(STANCE, wide, {
    fit: 'crop',
  }), standAvatar(STANCE, wide));
  // A narrow head on a very tall box: no more than the zoom limit.
  let narrow = {
    ...STANCE,
    reach: {
      top: 500,
      left: 480,
      right: 540,
    },
  };
  let box = {
    width: 100,
    height: 1000,
  };
  assert.ok(Math.abs(standAvatar(narrow, box).width / standAvatar(narrow, box, {
    fit: 'crop',
  }).width - STAND_MAX_ZOOM) < 1e-9);
});

test('a standing figure follows a free region, a size cap and its eyes', async () => {
  let { STAND_CLEARANCE, standAvatar } = await import('robla/avatar/layout');
  let box = {
    width: 1200,
    height: 800,
  };
  let options = {
    bottom: 700,
    top: 100,
    centre: 300,
    align: 'eyes',
    maxScale: 0.3,
  };
  let view = standAvatar(STANCE, box, options);
  let [eyeX] = drawnAt(view, box, STANCE.eyes);
  let [, bottom] = drawnAt(view, box, [0, 1536]);
  assert.ok(Math.abs(eyeX - 300) < 1e-9 && Math.abs(bottom - 700) < 1e-9);
  assert.ok(Math.abs(box.width / view.width - 0.3) < 1e-9, 'the cap');
  assert.deepEqual(standAvatar(STANCE, box, {
    ...options,
    fit: 'crop',
  }), view, 'the cap holds when cropping');
  // Eyes that would fall below the floor lift the figure off its line, onto the floor.
  let lifted = standAvatar(STANCE, box, {
    ...options,
    anchor: 'stand',
    floor: 400,
  });
  let [, liftedEyes] = drawnAt(lifted, box, STANCE.eyes);
  let [, liftedBottom] = drawnAt(lifted, box, [0, 1536]);
  assert.ok(Math.abs(liftedEyes - 400) < 1e-9 && liftedBottom < 700);
  assert.deepEqual(standAvatar(STANCE, box, {
    ...options,
    anchor: 'stand',
    floor: 1000,
  }), view, 'a floor below the eyes changes nothing');
  assert.deepEqual(standAvatar(STANCE, box, {
    ...options,
    floor: 400,
    rise: 500,
  }), view, 'the bottom anchor keeps its line');
  // A line allowed to rise lets the figure up into the room above its head, at its size.
  let risen = standAvatar(STANCE, box, {
    ...options,
    anchor: 'stand',
    rise: 500,
  });
  let [, risenTop] = drawnAt(risen, box, [0, STANCE.reach.top]);
  let [, risenBottom] = drawnAt(risen, box, [0, 1536]);
  assert.ok(Math.abs(risenTop - (100 + 600 * STAND_CLEARANCE)) < 1e-9 && risenBottom > 500, 'up to the clearance');
  assert.ok(Math.abs(box.width / risen.width - 0.3) < 1e-9, 'at its size');
  assert.deepEqual(standAvatar(STANCE, {
    width: 0,
    height: 0,
  }), STANCE.view);
});

test('the stance is measured from the rig: eyes at rest, the head reach over its motion', async () => {
  let { measureStance } = await import('../src/avatar/stance.js');
  let { avatar } = bottomCutAvatar('full');
  let stance = measureStance(avatar);
  assert.deepEqual(stance.eyes, EYES.map(Math.round));
  assert.equal(stance.reach, null, 'no layer moves with head.pitch: the reach is unknown');
  let host = JSON.parse(readFileSync(new URL('../examples/dialog-tour/assets/host/avatar.json', import.meta.url), 'utf8'));
  let measured = measureStance(host);
  let rest = createRig(host).evaluate({});
  let restTop = Math.min(...rest.flatMap((out) => Array.from(out.positions).filter((_, i) => i % 2)));
  assert.ok(measured.reach.top <= restTop, 'the head reaches at least as high as at rest');
});
