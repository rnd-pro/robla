// The Studio shell's pure models: tab names and the + menu, undo and redo over the production history, saved
// layouts and the New scene request.

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { describeEntry, historyTargets } from '../src/production/editor/studio/studio-history.js';
import { createLayoutStore, savedLayoutKey, startingLayout } from '../src/production/editor/studio/studio-layouts.js';
import { createBlankScene, newSceneRequest, sceneIdFrom } from '../src/production/editor/studio/studio-new-scene-model.js';
import { addMenuOf, friendlyName, readableName, studioTabs } from '../src/production/editor/studio/studio-tabs-model.js';

test('tabs carry a friendly name, type icon, folder and unsaved state', () => {
  assert.equal(readableName('avatar-clay-crow'), 'Clay crow');
  assert.equal(readableName('walk_clay-forest'), 'Walk clay forest');
  assert.equal(readableName('rocker'), 'Rocker');
  assert.equal(readableName(''), '');
  let sessions = [
    {
      id: 'rocker',
      kind: /** @type {const} */ ('character'),
      folder: '/x/rocker',
      state: {
        name: 'rocker',
      },
    },
    {
      id: 'clay-forest',
      kind: /** @type {const} */ ('scene'),
      folder: '/x/clay-forest',
      state: {
        name: 'clay-forest',
        dirty: true,
        doc: {
          title: 'Clay Forest',
        },
      },
    },
  ];
  assert.equal(friendlyName(sessions[1]), 'Clay Forest');
  assert.deepEqual(studioTabs(sessions, 'clay-forest').map(({ name, icon, dirty, active, technical }) => [name, icon, dirty, active, technical]), [
    ['Rocker', 'face', false, false, 'rocker'],
    ['Clay Forest', 'landscape', true, true, 'clay-forest'],
  ]);
});

test('the + menu creates only in writable scene folders without a scene, and opens every tab', () => {
  let menu = addMenuOf([
    {
      id: 'a',
      kind: 'scene',
      folder: '/a',
      hasScene: false,
      writable: true,
      state: {
        name: 'blank-scene',
      },
    },
    {
      id: 'b',
      kind: 'scene',
      folder: '/b',
      hasScene: false,
      writable: false,
      state: {
        name: 'held',
      },
    },
    {
      id: 'c',
      kind: 'scene',
      folder: '/c',
      hasScene: true,
      writable: true,
      state: {
        name: 'clay-forest',
      },
    },
  ]);
  assert.deepEqual(menu.create, [
    {
      id: 'a',
      name: 'Blank scene',
    },
  ]);
  assert.equal(menu.open.length, 3);
});

/**
 * @param {number} seq
 * @param {string} type
 * @param {Record<string, unknown>} [more]
 */
function entry(seq, type, more = {}) {
  return {
    seq,
    type,
    actor: {
      kind: /** @type {'person' | 'agent'} */ ('person'),
    },
    command: 'scene.save',
    undoable: type !== 'checkpoint',
    undone: false,
    ...more,
  };
}

/**
 * The history.list flags after these entries, newest first as the list returns them.
 *
 * @param {ReturnType<typeof entry>[]} entries
 */
function listed(entries) {
  let undone = new Set(entries.map((item) => item.undoes).filter(Boolean));
  return entries.map((item) => ({
    ...item,
    undone: undone.has(item.seq),
  })).reverse();
}

test('undo takes the newest change, redo the newest undo until a new change', () => {
  let changes = [
    entry(1, 'change'),
    entry(2, 'checkpoint'),
    entry(3, 'change'),
  ];
  assert.deepEqual(Object.values(historyTargets(listed(changes))).map((item) => item?.seq ?? null), [3, null]);
  // Undo 3, then 1: both can be redone, newest undo first.
  let undone = [
    ...changes,
    entry(4, 'undo', { undoes: 3 }),
    entry(5, 'undo', { undoes: 1 }),
  ];
  assert.deepEqual(Object.values(historyTargets(listed(undone))).map((item) => item?.seq ?? null), [null, 5]);
  // Redo the undo of 1: undo now takes that redo back, redo moves on to the undo of 3.
  let redone = [
    ...undone,
    entry(6, 'undo', { undoes: 5 }),
  ];
  assert.deepEqual(Object.values(historyTargets(listed(redone))).map((item) => item?.seq ?? null), [6, 4]);
  // A new change ends the redo chain.
  let changed = [
    ...redone,
    entry(7, 'change'),
  ];
  assert.deepEqual(Object.values(historyTargets(listed(changed))).map((item) => item?.seq ?? null), [7, null]);
  assert.equal(describeEntry(historyTargets(listed(redone)).redo, redone), 'scene.save (person)');
});

test('an agent undoes only an agent\'s change', () => {
  let entries = listed([
    entry(1, 'change', { actor: { kind: 'agent', name: 'helper' } }),
    entry(2, 'change'),
  ]);
  assert.equal(historyTargets(entries, 'agent').undo?.seq, 1);
  assert.equal(historyTargets(entries).undo?.seq, 2);
  assert.equal(describeEntry(entries[1], entries), 'scene.save (helper)');
});

test('a saved layout is kept per workspace and comes before the preset', () => {
  let items = new Map();
  let storage = {
    getItem: (key) => items.get(key) ?? null,
    setItem: (key, value) => items.set(key, value),
    removeItem: (key) => items.delete(key),
  };
  let store = createLayoutStore(storage);
  assert.equal(store.has('scene'), false);
  store.save('scene', {
    type: 'panel',
    panelType: 'scene-stage',
  });
  assert.equal(items.has(savedLayoutKey('scene')), true);
  assert.deepEqual(store.read('scene'), {
    type: 'panel',
    panelType: 'scene-stage',
  });
  items.set(savedLayoutKey('rig'), '{broken');
  assert.equal(store.read('rig'), null);
  let preset = () => 'preset';
  assert.equal(startingLayout('kept', 'saved', preset), 'kept');
  assert.equal(startingLayout(null, 'saved', preset), 'saved');
  assert.equal(startingLayout(null, store.read('rig'), preset), 'preset');
  store.forget('scene');
  assert.equal(store.has('scene'), false);
});

test('the New scene form makes a scene.create request and a length', () => {
  assert.equal(sceneIdFrom('Walk in the Clay Forest!'), 'walk-in-the-clay-forest');
  assert.deepEqual(newSceneRequest({
    name: ' Night walk ',
    composition: 'portrait',
    seconds: '24',
  }), {
    request: {
      id: 'night-walk',
      title: 'Night walk',
      composition: 'portrait',
      durationMs: 24000,
    },
    errors: {},
  });
  assert.deepEqual(newSceneRequest({}).request, {
    composition: 'desktop',
    durationMs: null,
  });
  assert.deepEqual(newSceneRequest({
    id: 'Bad Id',
    seconds: '0',
  }), {
    request: null,
    errors: {
      id: true,
      seconds: true,
    },
  });
  assert.equal(newSceneRequest({ composition: 'square' }).request?.composition, 'desktop');
});

test('a blank scene is made by scene.create, then the length saved only when it differs', async () => {
  let calls = [];
  let session = {
    state: {
      doc: null,
    },
    async write(name, input) {
      calls.push([name, input]);
      this.state.doc = {
        durationMs: 10000,
      };
    },
    setField(key, field, value) {
      calls.push(['setField', key, field, value]);
    },
    async save() {
      calls.push(['save']);
    },
    showComposition(composition) {
      calls.push(['show', composition]);
    },
  };
  await createBlankScene(session, {
    id: 'night-walk',
    title: 'Night walk',
    composition: 'portrait',
    durationMs: 24000,
  });
  assert.deepEqual(calls, [
    ['scene.create', { id: 'night-walk', title: 'Night walk' }],
    ['setField', 'scene', 'durationMs', 24000],
    ['save'],
    ['show', 'portrait'],
  ]);
  calls.length = 0;
  await createBlankScene(session, {
    composition: 'desktop',
    durationMs: 10000,
  });
  assert.deepEqual(calls, [
    ['scene.create', {}],
    ['show', 'desktop'],
  ]);
});
