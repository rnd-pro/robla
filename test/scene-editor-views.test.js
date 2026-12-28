// What the editor's panels show of a scene tab and of a packed layer, without a browser: the scene's status texts,
// the timeline's marks and ruler, and a packed layer drawn from its atlas frame.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

import { EDITOR_TEXT } from '../src/production/editor/editor-text.js';
import { packedLayerView } from '../src/production/editor/packed-layer.js';
import { cameraPresetFields } from '../src/production/editor/scene-camera-presets.js';
import { markFramesAt, rulerTicks, sceneStatus, TIMELINE_VIEW_FPS, timelineOf } from '../src/production/editor/scene-views.js';
import { keyAt, moveTimed, removeItem, setKeyAt } from '../src/production/editor/scene-edits.js';
import { validateScene } from '../src/scene/format.js';
import { stateAt } from '../src/scene/timeline.js';
import { sceneFixture } from './helpers/scene.js';

const TEXT = EDITOR_TEXT.scene;

test('a camera preset survives reopening and stamps an independent move or cut in its composition', () => {
  let doc = sceneFixture();
  let keys = doc.compositions.desktop.camera.keys;
  keys[0].shotDepth = 3;
  keys[1].shotDepth = 6;
  let state = stateOf({ doc, composition: 'desktop', playheadMs: 2500 });
  let session = {
    state,
    edit: (change) => change(state.doc),
    set: (values) => Object.assign(state, values),
  };
  let fields = () => cameraPresetFields(session);
  let action = (id) => fields().actions.find((item) => item.id === id).run();
  fields().rows.find((item) => item.field === 'presetName').set('Midway');
  action('save-preset');
  state.doc = JSON.parse(JSON.stringify(doc));
  let { desktop, portrait } = state.doc.compositions;
  assert.equal(validateScene(state.doc).valid, true);
  assert.equal(portrait.camera.presets, undefined);
  assert.deepEqual(desktop.camera.presets, [{ name: 'Midway', x: 0, y: -5, z: 0.4, shotDepth: 4 }]);
  state.playheadMs = 7500;
  action('apply-preset');
  assert.equal(stateAt(state.doc, 'desktop', 6250).camera.x, 50);
  action('cut-preset');
  action('remove-preset');
  assert.equal(validateScene(state.doc).valid, true);
  assert.equal(desktop.camera.keys.length, 4);
  assert.equal(stateAt(state.doc, 'desktop', 7499).camera.x, 100);
  assert.equal(stateAt(state.doc, 'desktop', 7500).shotDepth, 4);
});

/** A scene tab's state as SCENE_STATE starts it, with changes. */
function stateOf(changes = {}) {
  return {
    phase: 'loading',
    loadError: '',
    dirty: false,
    errors: [],
    saving: false,
    saveError: '',
    checkState: 'unchecked',
    checkError: '',
    findings: [],
    ...changes,
  };
}

test('a scene tab that is loading, empty or unreadable says so, and claims neither a save nor a check', () => {
  for (let [phase, statusText] of [
    ['loading', TEXT.loadingScene],
    ['empty', TEXT.noScene],
    ['failed', 'scene.json: Unexpected token'],
  ]) {
    assert.deepEqual(sceneStatus(stateOf({
      phase,
      loadError: phase === 'failed' ? statusText : '',
    }), TEXT), {
      statusText,
      saveState: '',
      saveText: '',
      checkText: '',
    }, phase);
  }
});

test('an open scene tells saved, unsaved, saving and not saved apart', () => {
  let status = (changes) => sceneStatus(stateOf({
    phase: 'ready',
    ...changes,
  }), TEXT);
  assert.equal(status({}).saveText, TEXT.saved);
  assert.equal(status({
    dirty: true,
  }).saveText, TEXT.unsaved);
  assert.equal(status({
    dirty: true,
    errors: ['layer sky: width must be a number'],
  }).saveText, TEXT.unsavedInvalid);
  assert.equal(status({
    dirty: true,
    saving: true,
  }).saveState, 'saving');
  assert.deepEqual(status({
    dirty: true,
    saveError: 'the folder is read-only',
  }), {
    statusText: '',
    saveState: 'failed',
    saveText: `${TEXT.saveFailed} the folder is read-only`,
    checkText: TEXT.notChecked,
  });
});

test('the folder checks read as not run, running, none found, outdated or failed', () => {
  let check = (changes) => sceneStatus(stateOf({
    phase: 'ready',
    ...changes,
  }), TEXT).checkText;
  assert.equal(check({}), TEXT.notChecked);
  assert.equal(check({
    checkState: 'checking',
  }), TEXT.checking);
  assert.equal(check({
    checkState: 'checked',
  }), TEXT.noFindings);
  assert.equal(check({
    checkState: 'checked',
    findings: [
      {
        id: 'scene.portrait',
        message: 'no portrait framing',
        severity: 'advisory',
      },
    ],
  }), '');
  assert.equal(check({
    checkState: 'stale',
  }), TEXT.checkStale);
  assert.equal(check({
    checkState: 'failed',
    checkError: 'timeout',
  }), `${TEXT.checkFailed} timeout`);
});

test('keys and cues stay wide enough to choose at any zoom, and the ruler labels stay apart', () => {
  let doc = sceneFixture();
  let at = (pixelsPerFrame) => timelineOf(doc, 'desktop', {
    camera: 'Camera',
    rest: 'Rest',
    cueKinds: TEXT.cueKinds,
  }, markFramesAt(pixelsPerFrame));
  assert.equal(at(4).fps, TIMELINE_VIEW_FPS);
  assert.equal(at(4).duration, doc.durationMs * TIMELINE_VIEW_FPS / 1000);
  for (let pixelsPerFrame of [0.5, 1.3, 4, 20]) {
    let widths = at(pixelsPerFrame).tracks.flatMap((track) => track.clips).map((clip) => (clip.end - clip.start) * pixelsPerFrame);
    assert.ok(widths.length && widths.every((width) => width >= 14), `${pixelsPerFrame} px a frame: ${widths}`);
  }
  // A 24 s scene fitted to a 600 px timeline: about 25 px a second.
  let ticks = rulerTicks(25, 0, 600, 24000);
  let labels = ticks.filter((tick) => tick.label);
  assert.deepEqual(labels.map((tick) => tick.label), ['0 s', '5 s', '10 s', '15 s', '20 s']);
  assert.ok(ticks.length > labels.length * 4, 'ticks between the labels');
  assert.ok(ticks.every((tick, index) => !index || tick.x - ticks[index - 1].x >= 8));
  // Scrolled: only the window's ticks, from its left edge.
  let scrolled = rulerTicks(240, 2400, 300, 24000);
  assert.ok(scrolled[0].seconds >= 10 && scrolled.at(-1).seconds <= 11.3);
  assert.equal(scrolled.find((tick) => tick.label === '10 s').x, 0);
});

test('a packed layer with no source slot is drawn from its atlas frame at its rest place', () => {
  let rig = JSON.parse(readFileSync(new URL('../examples/dialog-tour/assets/rocker/avatar.json', import.meta.url), 'utf8'));
  let shown = packedLayerView(rig, 'art.arm.l.front', 'http://127.0.0.1/w/character/out/avatar.json', EDITOR_TEXT.packedLayer);
  assert.equal(shown.view.packed, 'art.arm.l.front');
  assert.deepEqual(shown.view.canvas, rig.canvas);
  assert.equal(shown.view.layer.url, 'http://127.0.0.1/w/character/out/atlas.webp');
  assert.deepEqual(shown.view.layer.crop, [8, 3108, 198, 164]);
  assert.deepEqual([shown.view.layer.x, shown.view.layer.y, shown.view.layer.width, shown.view.layer.height], [756, 669, 198, 164]);
  assert.equal(shown.view.parent, null);
  assert.deepEqual(shown.rows[0], {
    label: EDITOR_TEXT.packedLayer.source,
    value: EDITOR_TEXT.packedLayer.packedOnly,
  });
  assert.equal(packedLayerView(rig, 'no.such.layer', 'http://127.0.0.1/', EDITOR_TEXT.packedLayer), null);
});

test('actor and plate keys survive editing and playback in the selected composition', () => {
  let doc = sceneFixture();
  let place = doc.compositions.portrait.place;
  place.grass = { ...place.grass, keys: [{ atMs: 0, rotation: 0.2, scaleY: 1.1 }] };
  setKeyAt(doc, 'grass', 'portrait', 0, 'rotation', 0.35);
  setKeyAt(doc, 'host', 'portrait', 500, 'dy', -12);
  let tracks = timelineOf(doc, 'portrait', TEXT, 1).tracks;
  let clip = tracks.flatMap((track) => track.clips).find((item) => item.id === 'key:actor:host:0');
  assert.ok(clip);
  moveTimed(doc, clip.id, 100, 'portrait');
  assert.equal(keyAt(doc, 'host', 'portrait', 600).index, 0);
  assert.deepEqual(validateScene(doc).errors, []);
  let state = stateAt(doc, 'portrait', 600);
  assert.equal(state.actorOffsets.host.dy, -12);
  assert.equal(state.layers.grass.rotation, 0.35);
  assert.equal(state.layers.grass.scaleY, 1.1);
  assert.equal(stateAt(doc, 'desktop', 600).layers.grass.rotation, undefined);
  removeItem(doc, clip.id, 'portrait');
  assert.deepEqual(doc.actors[0].keys, []);
  place.host = { keys: [{ atMs: 0, rotation: 0.2 }] };
  assert.equal(validateScene(doc).valid, false);
});
