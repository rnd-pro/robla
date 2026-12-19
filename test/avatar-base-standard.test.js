import assert from 'node:assert/strict';
import { readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

import { BASE_STANDARD, baseLevel, checkAvatar, validateAvatar } from '../src/avatar/index.js';
import { createProductionCommands } from '../src/production/commands.js';
import { addLiveAvatar, makeCharacter } from './helpers/character.js';

const example = (path) => JSON.parse(readFileSync(new URL(`../examples/${path}/avatar.json`, import.meta.url), 'utf8'));
const mouthOf = (avatar) => Object.fromEntries(baseLevel(avatar).mouth.criteria.map((criterion) => [criterion.id, criterion.status]));

test('a mouth shaped by warps counts its drawn positions, as one drawn in frames does', () => {
  let robot = example('avatar');
  let report = checkAvatar(robot);
  assert.ok(report.features.mouthShapes >= 5, `${report.features.mouthShapes} positions`);
  assert.ok(!report.findings.some((finding) => finding.check === 'mouth.shapes'));
});

test('mouth mechanics: stylized by default, a jaw moves a part, a realistic face drops its jaw within its range', () => {
  let robot = example('avatar');
  let level = baseLevel(robot);
  assert.deepEqual([level.mouth.mechanics, level.mouth.declared, level.mouth.criteria], ['independent', false, []]);
  assert.deepEqual(level.motion.map(({ id, status }) => [id, status]), [['blink', 'present'], ['breath', 'present']]);
  assert.equal(level.met, true);
  assert.match(validateAvatar({ ...robot, mouthMechanics: 'hinged' }).errors.join(), /mouthMechanics/);

  // The robot's mouth is a warp stretching the face: no jaw part, and without head or eyeLine the rest is for review.
  let jawRobot = { ...robot, mouthMechanics: 'jaw' };
  assert.deepEqual(mouthOf(jawRobot), {
    'jaw.part': 'missing',
    'upper-face.still': 'review',
    'mouth.inside-head': 'review',
  });
  assert.equal(baseLevel(jawRobot).met, false);
  assert.deepEqual(checkAvatar(jawRobot).findings.filter((finding) => finding.check === 'mouth.mechanics').map((finding) => finding.subject), ['jaw.part']);

  // The host's jaw is a bone keyed on mouth.open under its eye line and inside its head.
  let host = example('dialog-tour/assets/host');
  assert.deepEqual(mouthOf({ ...host, mouthMechanics: 'jaw' }), {
    'jaw.part': 'met',
    'upper-face.still': 'met',
    'mouth.inside-head': 'met',
  });
  assert.deepEqual(mouthOf({ ...host, mouthMechanics: 'anatomical' }), {
    'jaw.drop': 'met',
    'jaw.range': 'met',
    'upper-face.still': 'met',
    'mouth.inside-head': 'met',
  });
  assert.equal(mouthOf({ ...host, mouthMechanics: 'anatomical', eyeLine: 225 })['upper-face.still'], 'missing');
  let small = mouthOf({ ...host, mouthMechanics: 'anatomical', head: [150, 215, 220, 20], eyeLine: 220 });
  assert.equal(small['jaw.range'], 'missing', 'a drop over 15% of the head height');

  // A mouth drawn by frame swaps is left to a person; it does not fail the base level.
  let dino = { ...example('dialog-tour/assets/dino'), mouthMechanics: 'anatomical' };
  let swapped = mouthOf(dino);
  assert.equal(swapped['jaw.drop'], 'review');
  assert.equal(swapped['jaw.range'], undefined);
  assert.equal(baseLevel(dino).met, true);
});

test('the base report lists every criterion of the standard, and the issues name a mouth gap once and leave review to a person', () => {
  let folder = makeCharacter();
  let production = createProductionCommands();
  try {
    let avatar = addLiveAvatar(folder);
    let report = production.run('base.report', { folder });
    assert.deepEqual(report.standard.criteria.map(({ id, checked }) => [id, checked]), BASE_STANDARD.map(({ id, checked }) => [id, checked]));
    let status = Object.fromEntries(report.standard.criteria.map((criterion) => [criterion.id, criterion.status]));
    assert.deepEqual(status, {
      speech: 'met',
      emotions: 'met',
      blink: 'met',
      breath: 'met',
      'mouth.mechanics': 'met',
      'layer.alpha-noise': 'met',
      'registration.not-on-master': 'met',
      'rig.look': 'review',
    });
    assert.equal(report.standard.met, true);

    // Without a head rectangle, where the mouth stays is left to a person.
    writeFileSync(join(folder, 'out', 'avatar.json'), JSON.stringify({ ...avatar, mouthMechanics: 'jaw', head: undefined, eyeLine: undefined }));
    let jaw = production.run('base.report', { folder });
    assert.equal(jaw.standard.criteria.find((criterion) => criterion.id === 'mouth.mechanics').status, 'missing');
    assert.equal(jaw.standard.met, false);
    let { issues, baseLevelMet } = production.run('issues.list', { folder });
    assert.equal(baseLevelMet, false);
    let mouth = issues.filter((issue) => issue.subject.startsWith('mouth '));
    assert.deepEqual(mouth.map(({ kind, subject, who }) => [kind, subject, who]), [
      ['base', 'mouth jaw.part', 'agent'],
      ['review', 'mouth upper-face.still', 'person'],
      ['review', 'mouth mouth.inside-head', 'person'],
    ]);
    assert.ok(!issues.some((issue) => issue.kind === 'avatar' && /\(jaw\)/.test(issue.message)), 'the avatar finding is not listed again');
  } finally {
    rmSync(folder, {
      recursive: true,
      force: true,
    });
  }
});
