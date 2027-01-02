import assert from 'node:assert/strict';
import { test } from 'node:test';

import { fitNeck } from '../src/avatar/portrait/joint.js';

test('the neck reaches a recessed jaw corner without lifting the opposite side or shoulder', () => {
  // Both sides share the central registration. Only the left edge continues
  // under the wider jaw before the silhouette drops to the shoulder.
  let neck = Array(81).fill(350);
  let jaw = Array(81).fill(340);
  neck.fill(380, 0, 2);
  neck.fill(380, 74);
  jaw[73] = 350;
  let fit = fitNeck(neck, jaw);
  assert.equal(fit.lift, 18);
  assert.equal(fit.left, 350);
  assert.equal(fit.right, 0);
  let mirror = fitNeck(neck.reverse(), jaw.reverse());
  assert.equal(mirror.left, 0);
  assert.equal(mirror.right, fit.left);
  assert.equal(mirror.lift, fit.lift);
});

test('natural overlap needs no lift and excessive central gaps still require regeneration', () => {
  let neck = Array(81).fill(330);
  let fit = fitNeck(neck, Array(81).fill(350));
  assert.equal(fit.lift, 0);
  assert.equal(fit.left, 0);
  assert.equal(fit.right, 0);
  assert.throws(() => fitNeck(neck, Array(81).fill(310)), /Regenerate the neck/);
});
