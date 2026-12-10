import assert from 'node:assert/strict';
import { rmSync } from 'node:fs';
import { after, before, test } from 'node:test';

import { startEditorServer } from '../src/production/editor-server.js';
import { parseTreeId, passportRows, slotTreeItems, snapshotSelection, variantView } from '../src/production/editor/editor-model.js';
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
 */
async function post(name, args = {}) {
  let response = await fetch(`${url}api/${name}`, {
    method: 'POST',
    body: JSON.stringify(args),
  });
  return {
    status: response.status,
    body: await response.json(),
  };
}

test('the view model lists slots and variants, and places a layer on the parent it was registered on', async () => {
  let workspace = (await post('workspace.get')).body.result;
  let items = slotTreeItems(workspace);
  let head = items.find((item) => item.id === 'head');
  assert.ok(head, 'head slot');
  assert.deepEqual(head.children.map((child) => parseTreeId(child.id).slot), head.children.map(() => 'head'));
  assert.equal(head.children.length, 2);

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
  assert.ok(tree.find((item) => item.id === 'head').children.some((child) => child.label === `${other} *`));
  assert.deepEqual(snapshotSelection(workspace, workspace.snapshots[0].id), workspace.snapshots[0].selection);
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
  assert.deepEqual(await (await fetch(`${url}editor.json`)).json(), {
    liveAvatar: null,
    liveOverrides: null,
  });
});

test('the viewer runs read commands only, always on its own character folder', async () => {
  let workspace = await post('workspace.get', { folder: '/elsewhere' });
  assert.equal(workspace.status, 200);
  assert.equal(workspace.body.result.id, 'fixture');
  assert.equal((await post('variant.select', {
    slot: 'head',
    variant: 'v1',
  })).status, 403);
  assert.equal((await post('decision.grant', { id: 'x' })).status, 403);
  let check = await post('overrides.check', {
    folder: '/elsewhere',
    avatarFile: '/etc/hosts',
  });
  assert.equal(check.status, 400);
  assert.match(check.body.error, /out\/avatar\.json/);
  assert.equal((await fetch(`${url}api/workspace.get`)).status, 405);
});
