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
