import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import { fitAvatarHead, validateAvatar } from '../src/avatar/index.js';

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
