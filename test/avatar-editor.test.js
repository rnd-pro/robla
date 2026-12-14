import assert from 'node:assert/strict';
import { rmSync } from 'node:fs';
import { after, before, test } from 'node:test';

import { startEditorServer } from '../src/production/editor-server.js';
import { captureCanvas, DRAW_WAIT_MS } from '../src/production/editor/editor-capture.js';
import { parseTreeId, passportRows, rigTreeItems, slotTreeItems, snapshotSelection, TREE_IDS, variantView } from '../src/production/editor/editor-model.js';
import { makeCharacter } from './helpers/character.js';

let folder;
let server;
let url;

before(async () => {
  folder = makeCharacter();
  ({ server, url } = await startEditorServer(folder));
});

after(() => {
  server.close();
  rmSync(folder, {
    recursive: true,
    force: true,
  });
});

/**
 * @param {string} name
 * @param {unknown} [args]
 * @param {Record<string, string>} [headers]
 * @param {string} [base]
 */
async function post(name, args = {}, headers = {}, base = url) {
  let response = await fetch(`${base}api/${name}`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      ...headers,
    },
    body: JSON.stringify(args),
  });
  return {
    status: response.status,
    body: await response.json(),
  };
}

test('the view model lists slots and variants, and places a layer on the parent it was registered on', async () => {
  let workspace = (await post('workspace.get')).body.result;
  let labels = {
    pick: 'use',
    picked: 'in use',
    findingCount: (count) => `${count} findings`,
    snapshotCount: (count) => `${count} kept`,
  };
  let items = slotTreeItems(workspace, {}, labels);
  let head = items.find((item) => item.id === TREE_IDS.slot('head'));
  assert.ok(head, 'head slot');
  assert.deepEqual(head.children.map((child) => parseTreeId(child.id)), head.children.map((child) => ({
    kind: 'slot',
    slot: 'head',
    variant: child.id.split('/')[1],
  })));
  assert.equal(head.children.length, 2);
  let picked = head.children.filter((child) => child.actions[0].pressed);
  assert.deepEqual(picked.map((child) => parseTreeId(child.id).variant), [
    workspace.slots.head.selected,
  ]);
  assert.equal(picked[0].actions[0].label, 'in use');
  assert.ok(picked[0].badges.includes('1 kept'), 'the snapshot that keeps the variant');
  let readOnly = slotTreeItems(workspace).find((item) => item.id === TREE_IDS.slot('head'));
  assert.deepEqual(readOnly.children.map((child) => child.actions.length).sort(), [
    0,
    1,
  ]);

  let view = variantView(workspace, 'head');
  assert.equal(view.parent.slot, 'master');
  assert.equal(view.parent.file, 'master.png');
  assert.equal(view.layer.file, workspace.slots.head.variants[view.variant].file);
  assert.equal(view.siblings.length, 1);
  let rows = passportRows(view.passport);
  assert.ok(rows.some((row) => row.key === 'colourMatch'), 'colour match row');
  assert.ok(rows.every((row) => row.value !== ''), 'no empty rows');

  let other = view.siblings[0];
  let switched = variantView(workspace, 'head', other);
  assert.equal(switched.variant, other);
  let tree = slotTreeItems(workspace, { head: other });
  assert.ok(tree.find((item) => item.id === TREE_IDS.slot('head')).children.some((child) => child.label === `${other} *`));
  assert.deepEqual(snapshotSelection(workspace, workspace.snapshots[0].id), workspace.snapshots[0].selection);
});

test('the rig tree lists packed layers front first, each with its visibility', () => {
  let avatar = {
    layers: [
      {
        id: 'torso',
        order: 0,
      },
      {
        id: 'head',
        order: 2,
      },
      {
        id: 'steam',
        order: 1,
        effect: {},
      },
    ],
  };
  let items = rigTreeItems(avatar, ['head'], {
    hide: 'hide',
    show: 'show',
  });
  assert.deepEqual(items.map((item) => parseTreeId(item.id).layer), [
    'head',
    'steam',
    'torso',
  ]);
  assert.deepEqual(items.map((item) => [item.muted, item.actions[0].pressed, item.actions[0].label]), [
    [
      true,
      false,
      'show',
    ],
    [
      false,
      true,
      'hide',
    ],
    [
      false,
      true,
      'hide',
    ],
  ]);
  assert.deepEqual(rigTreeItems(null), []);
});

test('one server serves several character folders, one workspace each, behind its own base', async () => {
  let second = makeCharacter();
  let both = await startEditorServer([
    folder,
    second,
  ]);
  try {
    let info = await (await fetch(`${both.url}editor.json`)).json();
    assert.equal(info.workspaces.length, 2);
    let [first, other] = info.workspaces;
    assert.notEqual(first.id, other.id);
    assert.equal(info.id, first.id);
    let otherInfo = await (await fetch(`${both.url}${other.base.slice(1)}editor.json`)).json();
    assert.equal(otherInfo.id, other.id);
    assert.equal((await fetch(`${both.url}${other.base.slice(1)}character/master.png`)).status, 200);
    let otherBase = `${both.url}${other.base.slice(1)}`;
    let read = await post('workspace.get', {}, {}, otherBase);
    let selected = await post('variant.select', {
      slot: 'head',
      variant: 'wide',
    }, {
      'x-robla-actor': 'person',
      'if-match': read.body.revision,
    }, otherBase);
    assert.equal(selected.status, 200);
    assert.equal((await post('workspace.get', {}, {}, otherBase)).body.result.slots.head.selected, 'wide');
    assert.notEqual((await post('workspace.get', {}, {}, both.url)).body.result.slots.head.selected, 'wide');
    assert.equal((await fetch(`${both.url}w/nobody/editor.json`)).status, 404);
  } finally {
    both.server.close();
    rmSync(second, {
      recursive: true,
      force: true,
    });
  }
});

test('the editor server serves the page, modules and character files, and nothing outside them', async () => {
  let status = async (path) => (await fetch(`${url}${path}`)).status;
  assert.equal(await status(''), 200);
  assert.equal(await status('robla/src/production/editor/avatar-editor.js'), 200);
  assert.equal(await status('modules/@symbiotejs/symbiote/core/index.js'), 200);
  assert.equal(await status('modules/symbiote-ui/tree/TreeView/TreeView.js'), 200);
  assert.equal(await status('character/master.png'), 200);
  assert.equal(await status('robla/package.json'), 404);
  assert.equal(await status('modules/linkedom/package.json'), 404);
  assert.equal(await status('character/%2e%2e/%2e%2e/etc/hosts'), 404);
  let info = await (await fetch(`${url}editor.json`)).json();
  assert.equal(info.liveAvatar, null);
  assert.equal(info.liveOverrides, null);
  assert.equal(info.writable, true);
  let select = info.commands.find((command) => command.name === 'variant.select');
  assert.equal(select.write, true);
  assert.deepEqual(select.input.required, ['slot', 'variant']);
  assert.equal(info.commands.find((command) => command.name === 'decision.grant').person, true);
});

test('the endpoint runs allowlisted commands on its own folder, from its own page, with checked input', async () => {
  let workspace = await post('workspace.get');
  assert.equal(workspace.status, 200);
  assert.equal(workspace.body.result.id, 'fixture');
  assert.match(workspace.body.revision, /^[0-9a-f]{64}$/);
  let elsewhere = await post('workspace.get', { folder: '/elsewhere' });
  assert.equal(elsewhere.status, 400);
  assert.match(elsewhere.body.error, /unknown input "folder"/);
  assert.equal((await post('overrides.check', { avatarFile: '/etc/hosts' })).status, 400);
  assert.equal((await post('stage.set', {
    stage: 'S1',
    status: 'PASSED',
  })).status, 428, 'a stage is set like any write: on the revision it was based on');
  assert.equal((await post('lesson.propose', { observation: 'x' })).status, 403);
  assert.equal((await post('decision.grant', { id: 'x' })).status, 403);
  assert.equal((await post('workspace.get', {}, { origin: 'https://example.com' })).status, 403);
  let plain = await fetch(`${url}api/workspace.get`, {
    method: 'POST',
    body: '{}',
  });
  assert.equal(plain.status, 403);
  assert.equal((await fetch(`${url}api/workspace.get`)).status, 405);
});

test('a viewport capture reports a page that draws no frames instead of waiting for one', async (t) => {
  t.mock.timers.enable({
    apis: [
      'setTimeout',
    ],
  });
  let frames = [];
  globalThis.requestAnimationFrame = (callback) => frames.push(callback);
  globalThis.cancelAnimationFrame = () => {};
  t.after(() => {
    delete globalThis.requestAnimationFrame;
    delete globalThis.cancelAnimationFrame;
  });
  let canvas = {
    width: 2,
    height: 1,
    getContext: () => null,
    toDataURL: () => 'data:image/png;base64,',
  };
  let waiting = captureCanvas(/** @type {any} */ (canvas));
  t.mock.timers.tick(DRAW_WAIT_MS);
  await assert.rejects(waiting, /drew no frame/);
  let drawn = captureCanvas(/** @type {any} */ (canvas));
  frames.at(-1)();
  assert.equal((await drawn).width, 2);
});
