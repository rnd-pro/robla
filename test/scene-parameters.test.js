// Run-time parameters of a scene: declaration and bind rules with their paths, the eased values, and the bound fields
// written into a copy of the document. Pure; the browser behaviour is checked live (see the card report).
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { validateScene } from '../src/scene/validate.js';
import { createParameters } from '../src/scene/parameters.js';
import { sceneFixture, soundSceneFixture } from './helpers/scene.js';

/** One fog sheet, with the bind given. */
function fogOf(bind) {
  return {
    id: 'mist',
    depth: 2,
    colour: [1, 1, 1],
    band: [0.5, 0.2, 0.5],
    ...(bind ? { bind } : {}),
  };
}

/** The fixture with one parameter `rain` (0..1, default 0) bound to the particles' intensity and the grade. */
function parameterScene(extra = {}) {
  let scene = sceneFixture();
  scene.atmosphere.particles = [{
    id: 'rain',
    kind: 'streaks',
    depth: 1,
    count: 40,
    length: [5, 10],
    thickness: [0.5, 1],
    speed: [0.4, 0.8],
    colour: [1, 1, 1],
    intensity: 0.2,
    bind: { intensity: 'rain' },
  }];
  scene.atmosphere.grade = {
    tint: [0.8, 0.9, 1],
    strength: 0.1,
    bind: { strength: 'rain' },
  };
  scene.parameters = [{
    id: 'rain',
    min: 0,
    max: 1,
    default: 0,
  }];
  return Object.assign(scene, extra);
}

test('a declared parameter and its binds validate; each bad declaration or bind is refused with its path', () => {
  assert.deepEqual(validateScene(parameterScene()), {
    valid: true,
    errors: [],
  });
  let cases = [
    [(s) => { s.parameters[0].min = 1; }, 'parameters[0]: min must be below max'],
    [(s) => { s.parameters[0].default = 2; }, 'parameters[0].default: must be in min..max'],
    [(s) => { s.parameters.push({ ...s.parameters[0] }); }, 'parameters[1].id: duplicate "rain"'],
    [(s) => { s.atmosphere.grade.bind = { strength: 'fog-level' }; }, 'atmosphere.grade.bind.strength: no parameter "fog-level"'],
    [(s) => { s.atmosphere.grade.bind = { tint: 'rain' }; }, 'atmosphere.grade.bind.tint: unknown key'],
    [(s) => { s.atmosphere.grade.bind = { intensity: 'rain' }; }, 'atmosphere.grade.bind.intensity: not a field of grade'],
    [(s) => { s.layers[1].bind = { opacity: 'rain' }; s.layers[1].opacity = 1; }, null],
    [(s) => { s.atmosphere.fog = [fogOf({ intensity: 'rain' })]; }, null],
    [(s) => { s.atmosphere.fog = [fogOf({ strength: 'rain' })]; }, 'atmosphere.fog[0].bind.strength: not a field of fog'],
    [(s) => { s.atmosphere.fog = [{ ...fogOf(), intensity: 0.5 }]; }, 'atmosphere.fog[0].intensity: unknown key'],
  ];
  for (let [mutate, message] of cases) {
    let scene = parameterScene();
    mutate(scene);
    let { valid, errors } = validateScene(scene);
    if (message === null) {
      assert.equal(valid, true);
      continue;
    }
    assert.equal(valid, false);
    assert.ok(errors.includes(message), `${message} in ${JSON.stringify(errors)}`);
  }
});

test('more than eight parameters are refused', () => {
  let scene = parameterScene();
  scene.parameters = Array.from({ length: 9 }, (_, index) => ({
    id: `p-${index}`,
    min: 0,
    max: 1,
    default: 0,
  }));
  assert.ok(validateScene(scene).errors.includes('parameters: at most 8'));
});

test('no page values play the defaults; set reports applied, clamped, unknown and rejected values', () => {
  let scene = parameterScene();
  scene.parameters[0].default = 0.5;
  let copy = structuredClone(scene);
  let state = createParameters(copy);
  state.write();
  assert.equal(copy.atmosphere.particles[0].intensity, 0.5);
  assert.equal(copy.atmosphere.grade.strength, 0.5);
  let result = state.set({
    rain: 3,
    fog: 1,
  }, true);
  assert.deepEqual(result, {
    applied: ['rain'],
    clamped: ['rain'],
    unknown: ['fog'],
    rejected: [],
  });
  assert.deepEqual(state.set({ rain: Number.NaN }), {
    applied: [],
    clamped: [],
    unknown: [],
    rejected: ['rain'],
  });
});

test('a change eases with a time constant: from 0 to 0.6 it reads about 0.38 after 800 ms, and steps add up to the same', () => {
  let scene = parameterScene();
  let state = createParameters(structuredClone(scene));
  state.set({ rain: 0.6 });
  state.step(400);
  state.step(400);
  let at800 = state.normalised('rain');
  assert.ok(Math.abs(at800 - 0.6 * (1 - Math.exp(-1))) < 1e-9, `got ${at800}`);
  let halves = createParameters(structuredClone(scene));
  halves.set({ rain: 0.6 });
  for (let index = 0; index < 80; index += 1) halves.step(10);
  assert.ok(Math.abs(halves.normalised('rain') - at800) < 1e-9);
});

test('reduced motion jumps to the goal and reports one change, so the document is written once', () => {
  let state = createParameters(structuredClone(parameterScene()));
  state.set({ rain: 0.6 }, true);
  assert.equal(state.normalised('rain'), 0.6);
  assert.equal(state.step(100), true);
  assert.equal(state.step(100), false);
});

test('a new version of the scene keeps the values of parameters with the same range, and gives new ones their default', () => {
  let first = parameterScene();
  let state = createParameters(structuredClone(first));
  state.set({ rain: 0.7 }, true);
  let next = parameterScene();
  next.parameters.push({
    id: 'wind-level',
    min: 0,
    max: 10,
    default: 4,
  });
  let kept = createParameters(structuredClone(next), state);
  assert.equal(kept.declaration('rain').goal, 0.7);
  assert.equal(kept.declaration('wind-level').goal, 4);
  let changed = parameterScene();
  changed.parameters[0].max = 2;
  assert.equal(createParameters(structuredClone(changed), state).declaration('rain').goal, 0);
});

test('write changes only the copy it was made for', () => {
  let scene = parameterScene();
  let copy = structuredClone(scene);
  let state = createParameters(copy);
  state.set({ rain: 1 }, true);
  state.write();
  assert.equal(copy.atmosphere.particles[0].intensity, 1);
  assert.equal(scene.atmosphere.particles[0].intensity, 0.2);
});

test('a sound source takes a gain parameter only when it loops and the parameter is declared', () => {
  let scene = soundSceneFixture();
  scene.parameters = [{ id: 'rain', min: 0, max: 1, default: 1 }];
  let source = scene.sound.sources[0];
  source.loop = true;
  source.gainParameter = 'rain';
  assert.deepEqual(validateScene(scene).errors, []);
  source.gainParameter = 'fog-level';
  assert.deepEqual(validateScene(scene).errors, ['sound.sources[0].gainParameter: no parameter "fog-level"']);
  source.gainParameter = 'rain';
  source.loop = false;
  assert.deepEqual(validateScene(scene).errors, ['sound.sources[0].gainParameter: only for a looping source']);
});
