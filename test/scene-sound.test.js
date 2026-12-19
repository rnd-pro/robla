import assert from 'node:assert/strict';
import { test } from 'node:test';

import { migrateScene, SCENE_SCHEMA, validateScene } from '../src/scene/format.js';
import { hearing, loopOffsetMs, loopsAt, playsOf, soundPlaysBetween, sourcePoint } from '../src/scene/sound-timeline.js';
import { sceneFixture, soundSceneFixture } from './helpers/scene.js';

const has = (errors, text) => assert.ok(errors.some((error) => error.includes(text)), `${text} in ${JSON.stringify(errors)}`);

/** Validates the sound fixture after `change` and returns its errors. */
function refused(change) {
  let doc = soundSceneFixture();
  change(doc);
  let result = validateScene(doc);
  assert.equal(result.valid, false, 'the change is refused');
  return result.errors;
}

const camera = {
  x: 0,
  y: 0,
  z: 0,
  focusDepth: 3,
};

test('a v0 scene migrates to v1 unchanged but for its version, and v1 with sound survives a JSON round trip', () => {
  let old = {
    ...sceneFixture(),
    schemaVersion: 'robla-scene-v0',
  };
  has(validateScene(old).errors, 'migrateScene reads this version');
  let migrated = migrateScene(old);
  assert.equal(migrated.schemaVersion, SCENE_SCHEMA);
  assert.deepEqual({
    ...migrated,
    schemaVersion: 'robla-scene-v0',
  }, old);
  assert.equal(validateScene(migrated).valid, true);
  assert.equal(migrateScene(migrated), migrated, 'a current document is returned as it is');
  let doc = soundSceneFixture();
  assert.deepEqual(validateScene(doc), {
    valid: true,
    errors: [],
  });
  assert.deepEqual(JSON.parse(JSON.stringify(doc)), doc);
});

test('sound rules: shapes, references, trigger fields, timing and places', () => {
  has(refused((doc) => {
    doc.sound.sources[0].volume = 1;
  }), 'sound.sources[0].volume: unknown key');
  has(refused((doc) => {
    doc.sound.sources[1].track = 'music';
  }), 'no track "music"');
  has(refused((doc) => {
    doc.sound.sources[1].clips = ['chirp-9'];
  }), 'no clip "chirp-9"');
  has(refused((doc) => {
    doc.sound.sources[2].bind = 'nobody';
  }), 'no actor or layer "nobody"');
  has(refused((doc) => {
    doc.sound.sources[3].bind = 'grass';
  }), 'a gesture source binds an actor');
  has(refused((doc) => {
    delete doc.sound.sources[1].every;
  }), 'a random source needs');
  has(refused((doc) => {
    doc.sound.sources[1].loop = true;
  }), 'only a start source loops');
  has(refused((doc) => {
    doc.sound.sources[2].times = [12000];
  }), 'times[0]: must be within 0..10000');
  has(refused((doc) => {
    doc.sound.sources[1].every = [3000, 1000];
  }), 'min first');
  has(refused((doc) => {
    doc.sound.sources[1].at.depth = 0.1;
  }), 'beyond the nearest camera z');
  has(refused((doc) => {
    doc.sound.sources[0].range = 3;
  }), 'needs at or bind');
  has(refused((doc) => {
    doc.sound.sources[0].fromMs = 5000;
    doc.sound.sources[0].toMs = 4000;
  }), 'must be after fromMs');
  has(refused((doc) => {
    doc.sound.sources[1].id = 'host';
  }), 'is already used by actors[0]');
  has(refused((doc) => {
    doc.compositions.portrait.place = {
      'bird-left': {
        width: 4,
      },
    };
  }), 'a sound source places x and y only');
  let placedSource = soundSceneFixture();
  placedSource.compositions.portrait.place = {
    'bird-left': {
      x: 100,
      y: 900,
    },
  };
  assert.equal(validateScene(placedSource).valid, true);
  assert.deepEqual(sourcePoint(placedSource, 'portrait', placedSource.sound.sources[1]), {
    x: 100,
    y: 900,
    depth: 12,
  });
});

test('one-shots are seeded per scene, source and pass: the same plays on every call, varied within their ranges', () => {
  let doc = soundSceneFixture();
  let birds = doc.sound.sources[1];
  let first = playsOf(doc, birds, 0);
  assert.deepEqual(playsOf(structuredClone(doc), birds, 0), first, 'the same pass plays the same');
  assert.notDeepEqual(playsOf(doc, birds, 1).map((play) => play.atMs), first.map((play) => play.atMs), 'the next pass differs');
  assert.ok(first.length >= 3, `${first.length} birds in 10 s at 1.5-3 s`);
  for (let [index, play] of first.entries()) {
    assert.ok(play.atMs < 10000);
    if (index) {
      let gap = play.atMs - first[index - 1].atMs;
      assert.ok(gap >= 1499 && gap <= 3001, `gap ${gap}`);
      assert.notEqual(play.clip, first[index - 1].clip, 'no clip twice in a row');
    }
    assert.ok(play.gain >= 0.5 && play.gain <= 1);
    assert.ok(play.rate >= 0.95 && play.rate <= 1.05);
  }
  assert.deepEqual(soundPlaysBetween(doc, 2500, 7500, 0).filter((play) => play.source === 'rustle').map((play) => play.atMs), [3000, 7000]);
  assert.deepEqual(soundPlaysBetween(doc, 3000, 3001, 0).filter((play) => play.source === 'rustle').length, 1, 'from is included');
  assert.deepEqual(soundPlaysBetween(doc, 2000, 3000, 0).filter((play) => play.source === 'rustle').length, 0, 'to is excluded');
});

test('loops: a whole-scene bed has no fades and runs on across passes; a windowed loop fades at its edges', () => {
  let doc = soundSceneFixture();
  let [bed] = doc.sound.sources;
  assert.deepEqual(loopsAt(doc, 9999).map(({ source, level }) => [source.id, level]), [['bed', 1]]);
  assert.equal(loopOffsetMs(doc, bed, 10500, 4000), 2500, 'elapsed time, not the wrapped scene time');
  bed.fromMs = 2000;
  bed.toMs = 8000;
  bed.fadeInMs = 1000;
  bed.fadeOutMs = 500;
  assert.deepEqual(loopsAt(doc, 1999), []);
  assert.equal(loopsAt(doc, 2500)[0].level, 0.5);
  assert.equal(loopsAt(doc, 5000)[0].level, 1);
  assert.equal(loopsAt(doc, 7750)[0].level, 0.5);
  assert.deepEqual(loopsAt(doc, 8000), []);
  assert.equal(loopOffsetMs(doc, bed, 13000, 4000), 1000, 'a windowed loop starts its clip at the window');
});

test('hearing: pan follows the camera, gain and air fall with distance beyond the range, off stage fades', () => {
  let stage = {
    width: 1600,
    height: 900,
  };
  let centre = hearing({
    x: 800,
    y: 450,
    depth: 3,
  }, camera, stage, 3);
  assert.deepEqual(centre, {
    pan: 0,
    gain: 1,
    airHz: 18000,
  });
  let left = hearing({
    x: 400,
    y: 450,
    depth: 3,
  }, camera, stage, 3);
  assert.ok(left.pan < -0.4 && left.pan > -0.43, `left ${left.pan}`);
  let panned = hearing({
    x: 400,
    y: 450,
    depth: 3,
  }, {
    ...camera,
    x: 200,
  }, stage, 3);
  assert.ok(panned.pan < left.pan, 'a camera that pans right moves the source left');
  let far = hearing({
    x: 800,
    y: 450,
    depth: 12,
  }, camera, stage, 3);
  assert.equal(far.gain, 0.25);
  assert.ok(far.airHz < 4000, `far air ${far.airHz}`);
  let dolly = hearing({
    x: 800,
    y: 450,
    depth: 12,
  }, {
    ...camera,
    z: 6,
  }, stage, 3);
  assert.equal(dolly.gain, 0.5, 'nearer as the camera dollies in');
  let off = hearing({
    x: 2400,
    y: 450,
    depth: 3,
  }, camera, stage, 3);
  assert.equal(off.pan, 0.85);
  assert.ok(off.gain < 0.5, `off stage ${off.gain}`);
  assert.deepEqual(hearing(null, camera, stage), {
    pan: 0,
    gain: 1,
    airHz: 18000,
  });
});

test('source points: an actor is heard at its upper body, a layer at its middle', () => {
  let doc = soundSceneFixture();
  assert.deepEqual(sourcePoint(doc, 'desktop', doc.sound.sources[3]), {
    x: 800,
    y: 880 - 600 * 0.55,
    depth: 3,
  });
  assert.deepEqual(sourcePoint(doc, 'desktop', doc.sound.sources[2]), {
    x: 1200,
    y: 700 + 150,
    depth: 1.5,
  });
  assert.equal(sourcePoint(doc, 'desktop', doc.sound.sources[0]), null);
});
