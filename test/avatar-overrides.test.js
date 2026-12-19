import assert from 'node:assert/strict';
import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

import {
  applyOverrides,
  AVATAR_MOODS,
  avatarSha256,
  baseLevel,
  CHAIN_TUNING,
  checkAvatar,
  createOverrides,
  describeOverrides,
  gestureValues,
  MOOD_FIELDS,
  PARALLAX_TUNING,
  resolveGestures,
  resolveMoods,
  runtimeEffectParams,
  setOverride,
  validateAvatar,
  validateOverrides,
} from '../src/avatar/index.js';
import { createProductionCommands } from '../src/production/commands.js';
import { avatarFindings, checkOverrides } from '../src/production/overrides.js';
import { sha256Hex } from '../src/hash.js';
import { addLiveAvatar, ROCKER } from './helpers/character.js';

const ROOT = fileURLToPath(new URL('../', import.meta.url));
const VECTOR_AVATAR = join(ROOT, 'examples/avatar/avatar.json');

let rockerBytes = readFileSync(join(ROCKER, 'avatar.json'));
let rocker = JSON.parse(rockerBytes.toString('utf8'));
let rockerSha = sha256Hex(rockerBytes);
let steamLayer = rocker.layers.find((layer) => layer.effect).id;

/** Overrides of the rocker, valid as given. */
function rockerOverrides(sections = {}) {
  return {
    ...createOverrides(rocker, rockerSha),
    ...sections,
  };
}

/** Every shipped avatar.json in the repository's examples. */
function shippedAvatars(folder = join(ROOT, 'examples')) {
  return readdirSync(folder).flatMap((name) => {
    let path = join(folder, name);
    if (statSync(path).isDirectory()) return shippedAvatars(path);
    return name === 'avatar.json' ? [path] : [];
  });
}

test('the avatar hash is the SHA-256 of the avatar.json bytes, in Node and with WebCrypto alike', async () => {
  assert.equal(await avatarSha256(rockerBytes), rockerSha);
  assert.equal(await avatarSha256(rockerBytes.toString('utf8')), rockerSha);
});

test('overrides apply physics, parallax gain, runtime effect parameters and moods without touching the packed avatar', () => {
  let packed = structuredClone(rocker);
  let [chain] = rocker.physics;
  let [entry] = rocker.parallax;
  let overrides = rockerOverrides({
    physics: {
      [chain.id]: {
        stiffness: 60,
        wind: 12,
      },
    },
    parallax: {
      [entry.id]: {
        gain: 0.5,
      },
    },
    effects: {
      [steamLayer]: {
        speed: 0.9,
      },
    },
    moods: {
      happy: {
        'eyes.smile': 0.4,
      },
    },
  });
  let result = applyOverrides(rocker, overrides, { sha256: rockerSha });
  assert.deepEqual(result.errors, []);
  assert.equal(result.valid, true);
  let merged = result.avatar;
  assert.deepEqual(merged.physics[0].chain, {
    ...chain.chain,
    stiffness: 60,
    wind: 12,
  });
  assert.deepEqual(merged.physics.slice(1), rocker.physics.slice(1));
  assert.deepEqual(merged.parallax[0].keyforms, entry.keyforms.map((offset) => offset.map((value) => value * 0.5)));
  assert.equal(merged.layers.find((layer) => layer.id === steamLayer).effect.speed, 0.9);
  assert.equal(resolveMoods(merged).happy['eyes.smile'], 0.4);
  assert.equal(resolveMoods(merged).happy['brows.y'], AVATAR_MOODS.happy['brows.y']);
  assert.equal(validateAvatar(merged).valid, true);
  assert.deepEqual(rocker, packed);
  assert.equal(applyOverrides(rocker, null, { sha256: null }).avatar, rocker);
});

test('values outside the declared bounds, untunable keys and unknown entries refuse the whole file with reasons', () => {
  let overrides = rockerOverrides({
    physics: {
      [rocker.physics[0].id]: {
        stiffness: CHAIN_TUNING.stiffness.max + 1,
        length: 10,
      },
      nothing: {
        damping: 0.1,
      },
    },
    parallax: {
      [rocker.parallax[0].id]: {
        gain: PARALLAX_TUNING.gain.min - 0.1,
      },
    },
    effects: {
      [steamLayer]: {
        density: runtimeEffectParams('steam').density.max * 2,
        color: [1, 0, 0],
      },
    },
    moods: {
      happy: {
        arms: [2, 0],
      },
      sulking: {
        roll: 0,
      },
    },
  });
  let result = applyOverrides(rocker, overrides, { sha256: rockerSha });
  assert.equal(result.valid, false);
  assert.equal(result.avatar, null);
  let expected = [
    `physics "${rocker.physics[0].id}": stiffness must be a number in 0..${CHAIN_TUNING.stiffness.max}`,
    `physics "${rocker.physics[0].id}": length is not tunable here`,
    'physics "nothing": the avatar has no such entry',
    `parallax "${rocker.parallax[0].id}": gain must be a number in 0..2`,
    `effects "${steamLayer}": density must be a number in 0..1.5`,
    `effects "${steamLayer}": color is not tunable here`,
    'moods "happy": arms must be [left, right] in -1..1',
    'moods "sulking": the avatar has no such state',
  ];
  for (let reason of expected) assert.ok(result.errors.some((error) => error.startsWith(reason)), `${reason} in ${result.errors.join('\n')}`);
  assert.equal(result.errors.length, expected.length);
});

test('overrides tuned on another avatar.json are refused, and so is an avatar whose hash is unknown', () => {
  let overrides = rockerOverrides({
    physics: {
      [rocker.physics[0].id]: {
        stiffness: 30,
      },
    },
  });
  let changed = applyOverrides(rocker, overrides, { sha256: sha256Hex(`${rockerBytes} `) });
  assert.equal(changed.valid, false);
  assert.match(changed.errors[0], /^avatar hash mismatch/);
  assert.match(applyOverrides(rocker, overrides, { sha256: null }).errors[0], /hash is unknown/);
  let other = validateOverrides({
    ...rocker,
    id: 'someone-else',
  }, overrides, { sha256: rockerSha });
  assert.match(other.errors[0], /are for avatar "coffee-rocker"/);
  assert.match(validateOverrides(rocker, {
    ...overrides,
    version: 2,
  }, { sha256: rockerSha }).errors[0], /schema "robla-avatar-overrides" and version 1/);
});

test('the inspector model keeps only the values a person changed', () => {
  let chain = rocker.physics[0];
  let overrides = setOverride(rocker, createOverrides(rocker, rockerSha), `physics/${chain.id}/stiffness`, 70);
  overrides = setOverride(rocker, overrides, 'moods/hint/arms/1', 0.5);
  assert.deepEqual(overrides.physics, {
    [chain.id]: {
      stiffness: 70,
    },
  });
  assert.deepEqual(overrides.moods.hint.arms, [AVATAR_MOODS.hint.arms[0], 0.5]);
  overrides = setOverride(rocker, overrides, `physics/${chain.id}/stiffness`, chain.chain.stiffness);
  overrides = setOverride(rocker, overrides, 'moods/hint/arms/1', AVATAR_MOODS.hint.arms[1]);
  assert.equal(overrides.physics, undefined);
  assert.equal(overrides.moods, undefined);
  let described = describeOverrides(rocker, rockerOverrides({
    effects: {
      [steamLayer]: {
        curl: 2,
      },
    },
  }));
  let curl = described.effects[0].fields.find((field) => field.key === 'curl');
  assert.equal(curl.base, rocker.layers.find((layer) => layer.id === steamLayer).effect.curl);
  assert.equal(curl.value, 2);
  assert.deepEqual(described.moods.map(({ group }) => group), Object.keys(AVATAR_MOODS));
});

test('overrides that change nothing give every shipped avatar back as published, and its values lie within the bounds', async () => {
  for (let file of shippedAvatars()) {
    let bytes = readFileSync(file);
    let avatar = JSON.parse(bytes.toString('utf8'));
    let sha256 = await avatarSha256(bytes);
    assert.deepEqual(applyOverrides(avatar, createOverrides(avatar, sha256), { sha256 }).avatar, avatar, file);
    for (let field of Object.values(describeOverrides(avatar)).flat().flatMap((group) => group.fields)) {
      assert.ok(field.min <= field.base && field.base <= field.max, `${file} ${field.path} ${field.base} in ${field.min}..${field.max}`);
    }
  }
});

test('every shipped avatar takes overrides at the middle of every bound and stays valid', async () => {
  let avatars = shippedAvatars();
  assert.ok(avatars.length >= 5);
  for (let file of avatars) {
    let bytes = readFileSync(file);
    let avatar = JSON.parse(bytes.toString('utf8'));
    let sha256 = await avatarSha256(bytes);
    let overrides = createOverrides(avatar, sha256);
    for (let groups of Object.values(describeOverrides(avatar))) {
      for (let field of groups.flatMap((group) => group.fields)) overrides = setOverride(avatar, overrides, field.path, (field.min + field.max) / 2);
    }
    let result = applyOverrides(avatar, overrides, { sha256 });
    assert.deepEqual(result.errors, [], file);
    assert.equal(validateAvatar(result.avatar).valid, true, file);
  }
});

test('moods and gestures are avatar data over the engine defaults', () => {
  let avatar = JSON.parse(readFileSync(VECTOR_AVATAR, 'utf8'));
  assert.deepEqual(resolveMoods(avatar), AVATAR_MOODS);
  assert.equal(resolveGestures(avatar).greeting.holdMs, 1800);
  let own = {
    ...avatar,
    moods: {
      happy: AVATAR_MOODS.idle,
      proud: {
        'brows.y': 0.8,
        roll: 0.2,
      },
    },
    gestures: {
      greeting: {
        words: ['ahoy'],
      },
      speechBeat: 0,
    },
  };
  assert.equal(validateAvatar(own).valid, true);
  assert.deepEqual(resolveMoods(own).proud, {
    ...AVATAR_MOODS.idle,
    'brows.y': 0.8,
    roll: 0.2,
  });
  assert.deepEqual(resolveGestures(own).greeting, {
    ...resolveGestures(avatar).greeting,
    words: ['ahoy'],
  });
  let report = checkAvatar(own);
  assert.ok(report.findings.some((finding) => finding.check === 'mood.flat' && finding.subject === 'happy'));
  assert.ok(report.moods.some((mood) => mood.state === 'proud' && mood.motion > 0));
  let invalid = validateAvatar({
    ...avatar,
    moods: {
      Happy: {
        'eyes.smile': 2,
        blush: 1,
      },
    },
    gestures: {
      speechBeat: 3,
    },
  });
  assert.equal(invalid.valid, false);
  assert.deepEqual(invalid.errors, [
    'mood "Happy": a state name is lower case letters, digits and dashes',
    'mood "Happy": eyes.smile must be a number in 0..1',
    `mood "Happy": blush unknown mood value "blush", known: ${Object.keys(MOOD_FIELDS).join(', ')}`,
    'gestures: speechBeat must be a number in 0..0.5',
  ]);
});

test('an avatar\'s own gestures are timed motions of its inputs: checked against them, eased between keys, listed as extensions', () => {
  let avatar = JSON.parse(readFileSync(VECTOR_AVATAR, 'utf8'));
  let input = avatar.parameters.find((parameter) => parameter.id === 'head.yaw');
  let nod = {
    durationMs: 1000,
    tracks: {
      'head.yaw': [
        [0, 0],
        [0.5, input.max],
        [1, 0],
      ],
    },
  };
  let own = {
    ...avatar,
    gestures: {
      custom: {
        nod,
      },
    },
  };
  assert.deepEqual(validateAvatar(own).errors, []);
  assert.deepEqual(resolveGestures(own).custom, { nod });
  assert.deepEqual(resolveGestures(avatar).custom, {});
  assert.equal(gestureValues(nod, 0)['head.yaw'], 0);
  assert.equal(gestureValues(nod, 250)['head.yaw'], input.max / 2, 'half way between keys, eased');
  assert.equal(gestureValues(nod, 500)['head.yaw'], input.max);
  assert.ok(gestureValues(nod, 100)['head.yaw'] < input.max / 5, 'it eases out of a key');
  assert.equal(gestureValues(nod, 5000)['head.yaw'], 0, 'it ends where it started');
  assert.deepEqual(baseLevel(own).extensions.gestures, ['nod']);
  let report = checkAvatar(own);
  assert.ok(report.gestures.some((gesture) => gesture.name === 'nod' && gesture.motion > 0));
  assert.ok(!report.findings.some((finding) => finding.check === 'gesture.flat'));
  let still = checkAvatar({
    ...avatar,
    gestures: {
      custom: {
        still: {
          durationMs: 500,
          tracks: {
            'head.yaw': [
              [0, 0],
              [1, 0],
            ],
          },
        },
      },
    },
  });
  assert.ok(still.findings.some((finding) => finding.check === 'gesture.flat' && finding.subject === 'still'));
  let invalid = validateAvatar({
    ...avatar,
    gestures: {
      custom: {
        Wave: {
          durationMs: 50,
          tracks: {
            tail: [
              [0, 0],
              [1, 1],
            ],
            'head.yaw': [
              [0.2, 0],
              [1, 9],
            ],
          },
        },
      },
    },
  });
  assert.deepEqual(invalid.errors, [
    'gesture "Wave": a gesture name is lower case letters, digits and dashes',
    'gesture "Wave": durationMs must be a number in 100..20000',
    'gesture "Wave": tail is not an input of the avatar',
    `gesture "Wave": head.yaw needs [time, value] keys from time 0 to 1 in order, values in ${input.min}..${input.max}`,
  ]);
});

test('production checks overrides next to the avatar, and the command checks a character folder without writing', () => {
  let folder = mkdtempSync(join(tmpdir(), 'robla-overrides-'));
  try {
    let avatar = addLiveAvatar(folder);
    let avatarFile = join(folder, 'out', 'avatar.json');
    assert.equal(checkOverrides({ avatarFile }).overrides, null);
    let overrides = rockerOverrides({
      moods: {
        wrong: {
          ...AVATAR_MOODS.idle,
          arms: [...AVATAR_MOODS.idle.arms],
        },
      },
    });
    writeFileSync(join(dirname(avatarFile), 'overrides.json'), JSON.stringify(overrides));
    let checked = checkOverrides({ avatarFile });
    assert.equal(checked.valid, true);
    assert.equal(checked.sha256, rockerSha);
    assert.deepEqual(checked.added.map(({ check, subject }) => `${check}:${subject}`), ['mood.flat:wrong']);
    assert.equal(checked.avatar.id, avatar.id);

    let production = createProductionCommands();
    let before = readFileSync(avatarFile);
    let result = production.run('overrides.check', {
      folder,
      overrides: {
        ...overrides,
        avatarSha256: 'f'.repeat(64),
      },
    });
    assert.equal(result.valid, false);
    assert.match(result.errors[0], /^avatar hash mismatch/);
    assert.deepEqual(result.results, []);
    let judged = production.run('overrides.check', { folder });
    assert.equal(judged.valid, true);
    assert.ok(judged.results.some((entry) => entry.check === 'check/mood.flat'));
    assert.deepEqual(readFileSync(avatarFile), before);
  } finally {
    rmSync(folder, {
      recursive: true,
      force: true,
    });
  }
});

test('the production findings of an unchanged avatar are kept, and a changed one is checked again', () => {
  let expected = checkAvatar(rocker).findings;
  let first = avatarFindings(structuredClone(rocker));
  assert.deepEqual(first, expected);
  first.length = 0;
  assert.deepEqual(avatarFindings(structuredClone(rocker)), expected, 'a caller changing its findings leaves the kept ones');
  let flat = applyOverrides(rocker, rockerOverrides({
    moods: {
      wrong: {
        ...AVATAR_MOODS.idle,
        arms: [...AVATAR_MOODS.idle.arms],
      },
    },
  }), { sha256: rockerSha }).avatar;
  assert.deepEqual(avatarFindings(flat), checkAvatar(flat).findings);
  assert.ok(avatarFindings(flat).some((finding) => finding.check === 'mood.flat' && finding.subject === 'wrong'));
});

/**
 * The relative and package imports of a module, followed through the files they name.
 *
 * @param {string} entry
 * @param {Set<string>} [seen]
 */
function importGraph(entry, seen = new Set()) {
  if (seen.has(entry)) return seen;
  seen.add(entry);
  let source = readFileSync(entry, 'utf8');
  let imports = /^\s*import\s*'([^']+)'|^\s*(?:import|export)\b[^'"`;]*?\bfrom\s*'([^']+)'|import\(\s*'([^']+)'\s*\)/gm;
  for (let [, bare, from, dynamic] of source.matchAll(imports)) {
    let specifier = bare ?? from ?? dynamic;
    if (specifier?.startsWith('.')) importGraph(join(dirname(entry), specifier), seen);
    else if (specifier) seen.add(specifier);
  }
  return seen;
}

test('the public avatar, scene and component entries import nothing from production or Node', () => {
  for (let entry of ['src/avatar/index.js', 'src/scene/index.js', 'src/components/index.js', 'src/components/robla-avatar-inspector.js']) {
    let graph = [...importGraph(join(ROOT, entry))];
    assert.deepEqual(graph.filter((path) => path.includes('/production/') || path.startsWith('node:')), [], entry);
    assert.ok(graph.some((path) => path.endsWith('src/avatar/overrides.js')), entry);
  }
});
