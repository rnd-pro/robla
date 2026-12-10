import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

import { AVATAR_CHECKS, checkAvatar } from '../src/avatar/check.js';
import { AVATAR_EFFECTS, effectParams, runtimeEffectParams, validateEffect } from '../src/avatar/effects.js';
import { validateAvatar } from '../src/avatar/format.js';

const read = (path) => JSON.parse(readFileSync(new URL(path, import.meta.url), 'utf8'));
const rocker = () => read('../examples/dialog-tour/assets/rocker/avatar.json');
const steamLayer = (avatar) => avatar.layers.find((layer) => layer.effect);

test('the shipped rocker steam is a declared, valid effect', () => {
  let avatar = rocker();
  assert.equal(steamLayer(avatar).effect.kind, 'steam');
  let { valid, errors, warnings } = validateAvatar(avatar);
  assert.ok(valid, errors.join('\n'));
  assert.deepEqual(warnings.filter((warning) => warning.includes('effect')), []);
});

test('an unknown effect kind or a parameter out of bounds makes the avatar invalid', () => {
  let avatar = rocker();
  steamLayer(avatar).effect = { kind: 'smoke' };
  assert.match(validateAvatar(avatar).errors.join(), /unknown kind "smoke"/);
  steamLayer(avatar).effect = { kind: 'steam', speed: -99 };
  assert.match(validateAvatar(avatar).errors.join(), /speed must be a number in 0.05..2/);
  steamLayer(avatar).effect = { kind: 'steam', color: [1, 2, 0] };
  assert.match(validateAvatar(avatar).errors.join(), /color must be \[r, g, b\]/);
});

test('an unknown effect parameter is reported and ignored', () => {
  let { errors, warnings } = validateEffect({ kind: 'steam', width: 3 }, 'x');
  assert.deepEqual(errors, []);
  assert.deepEqual(warnings, ['x: unknown steam parameter "width" is ignored']);
});

test('effect parameters fall back to the registry defaults, and only runtime ones are tunable', () => {
  assert.deepEqual(effectParams({ kind: 'steam', speed: 0.6 }), {
    color: [0.68, 0.65, 0.63],
    speed: 0.6,
    curl: 1.35,
    density: 0.72,
    seed: 0,
  });
  assert.deepEqual(Object.keys(runtimeEffectParams('steam')), ['speed', 'curl', 'density']);
  for (let kind of Object.values(AVATAR_EFFECTS)) {
    for (let param of Object.values(kind.params)) assert.equal(validateEffect({ kind: kind.kind }, 'k').errors.length + (param.default === undefined), 0);
  }
});

test('avatar-check findings name a known check id for every problem', () => {
  for (let name of ['dino', 'rocker', 'host']) {
    let report = checkAvatar(read(`../examples/dialog-tour/assets/${name}/avatar.json`));
    assert.equal(report.findings.length, report.problems.length);
    assert.deepEqual(report.findings.map((finding) => finding.message), report.problems);
    for (let finding of report.findings) assert.ok(Object.hasOwn(AVATAR_CHECKS, finding.check), finding.check);
  }
});
