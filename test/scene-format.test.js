import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  compositionFor,
  pickPlate,
  sceneShowErrors,
  turnIdOf,
  validateScene,
} from '../src/scene/format.js';
import { sceneFixture } from './helpers/scene.js';

/** Validates the fixture after `change` and returns its errors. */
function refused(change) {
  let doc = sceneFixture();
  change(doc);
  let result = validateScene(doc);
  assert.equal(result.valid, false, 'the change is refused');
  return result.errors;
}

const has = (errors, text) => assert.ok(errors.some((error) => error.includes(text)), `${text} in ${JSON.stringify(errors)}`);

test('the fixture is a valid scene and survives a JSON round trip unchanged', () => {
  let doc = sceneFixture();
  assert.deepEqual(validateScene(doc), {
    valid: true,
    errors: [],
  });
  let again = JSON.parse(JSON.stringify(doc));
  assert.equal(validateScene(again).valid, true);
  assert.deepEqual(again, doc);
});

test('rule 1: the schema version, unknown keys with their path, id form and unique ids', () => {
  has(refused((doc) => {
    doc.schemaVersion = 'robla-scene-v2';
  }), 'schemaVersion');
  let unknown = refused((doc) => {
    doc.layers[1].keys[0].blur = 2;
    doc.compositions.portrait.place.host.colour = 'red';
    doc.extra = true;
  });
  has(unknown, 'layers[1].keys[0].blur: unknown key');
  has(unknown, 'compositions.portrait.place.host.colour: unknown key');
  has(unknown, 'extra: unknown key');
  has(refused((doc) => {
    doc.actors[0].id = 'Host';
  }), 'actors[0].id: must match');
  has(refused((doc) => {
    doc.cues[0].id = 'fog';
  }), 'cues[0].id: "fog" is already used by atmosphere.fog[0]');
  // A layer may share its asset's id: assets have their own ids.
  assert.equal(validateScene(sceneFixture()).valid, true);
});

test('rule 2: every path is relative and stays inside the scene folder', () => {
  has(refused((doc) => {
    doc.assets[0].src = '../other/sky.png';
  }), 'assets[0].src: must stay inside the scene folder');
  has(refused((doc) => {
    doc.actors[0].src = 'https://example.com/avatar.json';
  }), 'actors[0].src: must be relative');
  has(refused((doc) => {
    doc.fallback.posters.desktop = '/posters/desktop.png';
  }), 'fallback.posters.desktop: must be relative');
});

test('rule 3: references name an existing asset, actor or layer', () => {
  has(refused((doc) => {
    doc.layers[0].asset = 'clouds';
  }), 'layers[0].asset: no asset "clouds"');
  has(refused((doc) => {
    doc.layers[1].crossing = 'sky';
  }), 'layers[1].crossing: no actor "sky"');
  has(refused((doc) => {
    doc.cues[0].actor = 'crow';
  }), 'cues[0].actor: no actor "crow"');
  has(refused((doc) => {
    doc.compositions.portrait.place.tree = { x: 1 };
  }), 'compositions.portrait.place.tree: no layer, actor or sound source');
});

test('rule 4: a positive duration, finite numbers, times within the timeline, keys in order', () => {
  has(refused((doc) => {
    doc.durationMs = 0;
  }), 'durationMs: must be a number above 0');
  has(refused((doc) => {
    doc.cues[1].atMs = 12000;
  }), 'cues[1].atMs: must be within 0..10000');
  has(refused((doc) => {
    doc.layers[1].keys[1].atMs = 0;
  }), 'layers[1].keys[1].atMs: keys must be in ascending atMs');
  has(refused((doc) => {
    doc.compositions.desktop.camera.keys[1].x = Number.NaN;
  }), 'compositions.desktop.camera.keys[1].x: must be a finite number');
});

test('rule 5: every depth stays beyond the nearest the camera comes', () => {
  has(refused((doc) => {
    doc.layers[1].depth = 0.85;
  }), 'layers[1].depth: must be at least 0.1 beyond the nearest camera z (0.8)');
  has(refused((doc) => {
    doc.atmosphere.dust[0].depth = 0.8;
  }), 'atmosphere.dust[0].depth');
});

test('rule 6: both compositions, a rest time in the timeline and a safe area inside the stage', () => {
  has(refused((doc) => {
    delete doc.compositions.portrait;
  }), 'compositions.portrait: is required');
  has(refused((doc) => {
    doc.compositions.desktop.restAtMs = 20000;
  }), 'compositions.desktop.restAtMs');
  has(refused((doc) => {
    doc.compositions.desktop.safe.width = 1500;
  }), 'compositions.desktop.safe: must lie inside the stage');
  has(refused((doc) => {
    doc.compositions.desktop.maxAspect = 0.5;
  }), 'only the portrait composition has one');
});

test('rule 7: known cue kinds and values of the right form', () => {
  has(refused((doc) => {
    doc.cues[0].kind = 'shot';
  }), 'cues[0].kind: must be one of mood, gesture, look, line');
  has(refused((doc) => {
    doc.cues[0].value = 3;
  }), 'cues[0].value: a mood cue names a state');
  has(refused((doc) => {
    doc.cues[2].value = [0.3, 2];
  }), 'cues[2].value: a look cue is [x, y] in -1..1, or null');
  has(refused((doc) => {
    delete doc.cues[1].turn;
  }), 'cues[1].turn: a line cue names a ShowMD turn');
  has(refused((doc) => {
    doc.cues[0].turn = '010-hello';
  }), 'cues[0].turn: only a line cue names a turn');
});

test('the composition follows the aspect ratio, and a plate loads the smallest image wide enough', () => {
  let doc = sceneFixture();
  assert.equal(compositionFor(doc, 1440, 900), 'desktop');
  assert.equal(compositionFor(doc, 390, 844), 'portrait');
  assert.equal(compositionFor(doc, 800, 1000), 'portrait');
  assert.equal(compositionFor(doc, 900, 1000), 'desktop');
  let grass = doc.assets[1];
  assert.equal(pickPlate(grass, { widthPx: 20 }).src, 'layers/grass-32.png');
  assert.equal(pickPlate(grass, { widthPx: 40 }).src, 'layers/grass.png');
  assert.equal(pickPlate(grass, { widthPx: 400 }).src, 'layers/grass.png');
  assert.equal(pickPlate(grass, {
    widthPx: 400,
    maxTextureSize: 48,
  }).src, 'layers/grass-32.png');
});

test('line cues agree with the tour: cast member, existing turn, spoken by the cue actor', () => {
  let doc = sceneFixture();
  assert.equal(turnIdOf('010-hello'), 'hello');
  assert.equal(turnIdOf('hello'), 'hello');
  let turns = new Map([['hello', { persona: 'host' }]]);
  assert.deepEqual(sceneShowErrors(doc, {
    cast: [{ id: 'host' }],
    turns,
  }), []);
  let errors = sceneShowErrors(doc, {
    cast: [{ id: 'guest' }],
    turns: new Map([['hello', { persona: 'guest' }]]),
  });
  has(errors, '"host" is not in the @cast');
  has(errors, 'is spoken by "guest"');
  has(sceneShowErrors(doc, {
    cast: [{ id: 'host' }],
    turns: new Map(),
  }), 'the tour has no turn "010-hello"');
});
