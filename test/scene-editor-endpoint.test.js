// The editor's scene folders: their command endpoint (revisions, lock, create, save, assets, actors), their files
// route and their agent tools over MCP.

import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import { after, before, test } from 'node:test';

import { encodePng } from '../src/avatar/png.js';
import { sha256Hex } from '../src/hash.js';
import { startEditorServer } from '../src/production/editor-server.js';
import { toolName } from '../src/production/tool-names.js';
import { addLiveAvatar, makeCharacter } from './helpers/character.js';

let character;
let scene;
let editor;
let base;

/** Every file of a folder with the hash of its bytes, for a byte-identical comparison. */
function folderHashes(folder) {
  return readdirSync(folder, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => join(entry.parentPath ?? entry.path, entry.name))
    .map((file) => `${relative(folder, file)} ${sha256Hex(readFileSync(file))}`)
    .sort();
}

function png(width, height) {
  return encodePng({
    width,
    height,
    data: new Uint8Array(width * height * 4).fill(200),
  });
}

/** The header of a lossless WebP of this size: all the commands read of a poster. */
function webp(width, height) {
  let bytes = Buffer.alloc(30);
  bytes.write('RIFF', 0, 'latin1');
  bytes.writeUInt32LE(22, 4);
  bytes.write('WEBPVP8L', 8, 'latin1');
  bytes.writeUInt32LE(9, 16);
  bytes[20] = 0x2f;
  bytes.writeUInt32LE((width - 1) | ((height - 1) << 14), 21);
  return bytes;
}

/**
 * @param {string} name
 * @param {unknown} [input]
 * @param {Record<string, string>} [headers]
 * @param {string} [at]
 */
async function post(name, input = {}, headers = {}, at = base) {
  let response = await fetch(`${at}api/${name}`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-robla-actor': 'person',
      ...headers,
    },
    body: JSON.stringify(input),
  });
  return {
    status: response.status,
    body: await response.json(),
  };
}

/** A write based on a fresh read of the scene. */
async function write(name, input) {
  let { revision } = (await post('scene.get')).body;
  return post(name, input, { 'if-match': revision });
}

before(async () => {
  character = makeCharacter();
  addLiveAvatar(character);
  scene = mkdtempSync(join(tmpdir(), 'robla-scene-'));
  editor = await startEditorServer(character, {
    scenes: [scene],
    token: 'test-token',
  });
  let { workspaces } = await (await fetch(`${editor.url}editor.json`)).json();
  base = `${editor.url}${workspaces.find((entry) => entry.kind === 'scene').base.slice(1)}`;
});

after(() => {
  editor.server.close();
  for (let folder of [character, scene]) {
    rmSync(folder, {
      recursive: true,
      force: true,
    });
  }
});

test('a scene folder is a workspace of its own kind with its own writer lock', async () => {
  let info = await (await fetch(`${base}editor.json`)).json();
  assert.equal(info.kind, 'scene');
  assert.equal(info.writable, true);
  assert.deepEqual(info.workspaces.map((entry) => entry.kind), ['character', 'scene']);
  assert.ok(existsSync(join(scene, 'scene.lock')));
  assert.ok(info.commands.every((command) => /^(scene|history|handoff|quality)\./.test(command.name)));
  assert.equal((await post('workspace.get')).status, 403, 'a scene endpoint offers no character commands');
});

test('an editor of a scene folder alone, without a character folder, creates, saves and reopens the scene', async () => {
  let alone = mkdtempSync(join(tmpdir(), 'robla-scene-alone-'));
  let open = async () => {
    let started = await startEditorServer([], {
      scenes: [alone],
    });
    let { workspaces } = await (await fetch(`${started.url}editor.json`)).json();
    return {
      url: started.url,
      workspaces,
      at: `${started.url}${workspaces[0].base.slice(1)}`,
      // Closed, the server gives up the folder's writer lock for the next one.
      close: () => new Promise((done) => started.server.close(done)),
    };
  };
  let first = await open();
  try {
    assert.deepEqual(first.workspaces.map((entry) => entry.kind), ['scene']);
    assert.equal((await fetch(first.url)).status, 200, 'the page is served');
    assert.deepEqual((await post('scene.avatars', {}, {}, first.at)).body.result, [], 'no avatars on offer');
    let created = await post('scene.create', { title: 'Only plates' }, { 'if-match': 'none' }, first.at);
    assert.equal(created.status, 200);
    let doc = created.body.result.scene;
    doc.durationMs = 4000;
    let saved = await post('scene.save', { scene: doc }, { 'if-match': created.body.revision }, first.at);
    assert.equal(saved.status, 200);
  } finally {
    await first.close();
  }
  let second = await open();
  try {
    let reopened = (await post('scene.get', {}, {}, second.at)).body;
    assert.equal(reopened.result.scene.title, 'Only plates');
    assert.equal(reopened.result.scene.durationMs, 4000);
    assert.deepEqual(reopened.result.scene.actors, []);
    assert.deepEqual(reopened.result.errors, []);
    assert.equal(reopened.revision, sha256Hex(readFileSync(join(alone, 'scene.json'))));
  } finally {
    await second.close();
    rmSync(alone, {
      recursive: true,
      force: true,
    });
  }
});

test('scene writes need the revision read, refuse a stale one, and start from none', async () => {
  let read = await post('scene.get');
  assert.equal(read.body.revision, 'none');
  assert.equal(read.body.result.scene, null);
  assert.equal((await post('scene.create', {})).status, 428);
  assert.equal((await post('scene.create', {}, { 'if-match': 'stale' })).status, 412);
  let created = await post('scene.create', { title: 'Blank' }, { 'if-match': 'none' });
  assert.equal(created.status, 200);
  assert.equal(created.body.result.scene.title, 'Blank');
  assert.notEqual(created.body.revision, 'none');
  assert.equal(created.body.revision, sha256Hex(readFileSync(join(scene, 'scene.json'))));
  assert.match((await write('scene.create', {})).body.error, /exists already/);
  assert.equal((await post('scene.save', { scene: created.body.result.scene }, { 'if-match': 'none' })).status, 412);
});

test('a second editor on the same scene folder is read-only (409)', async () => {
  let second = await startEditorServer(character, {
    scenes: [scene],
  });
  try {
    let { workspaces } = await (await fetch(`${second.url}editor.json`)).json();
    let other = `${second.url}${workspaces.find((entry) => entry.kind === 'scene').base.slice(1)}`;
    let info = await (await fetch(`${other}editor.json`)).json();
    assert.equal(info.writable, false);
    assert.equal(info.holder.pid, process.pid);
    let { revision } = (await post('scene.get', {}, {}, other)).body;
    assert.equal((await post('scene.save', { scene: {} }, { 'if-match': revision }, other)).status, 409);
  } finally {
    second.server.close();
  }
});

test('scene.save writes the whole document after validating it, and reopens equal', async () => {
  let { scene: doc } = (await post('scene.get')).body.result;
  doc.durationMs = 6000;
  doc.compositions.desktop.camera.keys.push({
    atMs: 3000,
    x: 40,
    y: 0,
    z: 0.5,
  });
  let refused = await write('scene.save', {
    scene: {
      ...doc,
      unknown: true,
    },
  });
  assert.equal(refused.status, 400);
  assert.match(refused.body.error, /unknown/);
  let saved = await write('scene.save', { scene: doc });
  assert.equal(saved.status, 200);
  let again = await post('scene.get');
  assert.deepEqual(again.body.result.scene, doc);
  assert.deepEqual(again.body.result.errors, []);
  assert.equal(again.body.revision, saved.body.revision);
  assert.deepEqual(JSON.parse(readFileSync(join(scene, 'scene.json'), 'utf8')), doc);
});

test('scene.asset.add registers an image of layers/ or an upload, and refuses paths outside and non-images', async () => {
  writeFileSync(join(scene, 'outside.png'), png(4, 2));
  assert.match((await write('scene.asset.add', { file: '../outside.png', origin: 'generated' })).body.error, /not inside layers/);
  assert.match((await write('scene.asset.add', { file: 'outside.png', origin: 'generated' })).body.error, /not inside layers/);
  assert.match((await write('scene.asset.add', { name: 'sub/a.png', data: 'AA==', origin: 'generated' })).body.error, /without folders/);
  assert.match((await write('scene.asset.add', { name: 'notes.txt', data: 'AA==', origin: 'generated' })).body.error, /\.png, \.webp or \.svg/);
  assert.match((await write('scene.asset.add', { name: 'fake.png', data: Buffer.from('not an image').toString('base64'), origin: 'generated' })).body.error, /not a PNG, WebP or SVG/);
  assert.equal(existsSync(join(scene, 'layers', 'fake.png')), false, 'a refused upload writes nothing');
  assert.equal((await write('scene.asset.add', { name: 'sky.png', data: png(8, 4).toString('base64') })).status, 400, 'origin is required');

  let uploaded = await write('scene.asset.add', {
    name: 'Far Sky.png',
    data: png(8, 4).toString('base64'),
    origin: 'generated',
    note: 'flat test plate',
  });
  assert.equal(uploaded.status, 200, uploaded.body.error);
  assert.deepEqual(uploaded.body.result.asset, {
    id: 'far-sky',
    src: 'layers/Far Sky.png',
    width: 8,
    height: 4,
    sha256: sha256Hex(png(8, 4)),
    origin: 'generated',
    note: 'flat test plate',
  });
  writeFileSync(join(scene, 'layers', 'grass.png'), png(6, 2));
  let listed = (await post('scene.assets')).body.result;
  assert.deepEqual(listed.map((entry) => [entry.file, entry.asset]), [
    ['layers/Far Sky.png', 'far-sky'],
    ['layers/grass.png', null],
  ]);
  let registered = await write('scene.asset.add', { file: 'layers/grass.png', origin: 'placeholder' });
  assert.equal(registered.body.result.asset.id, 'grass');
  assert.match((await write('scene.asset.add', { file: 'layers/grass.png', origin: 'generated' })).body.error, /registered already/);
  assert.deepEqual((await post('scene.get')).body.result.scene.assets.map((asset) => asset.id), ['far-sky', 'grass']);
  assert.equal((await fetch(`${base}scene/layers/grass.png`)).status, 200);
  assert.equal((await fetch(`${base}scene/..%2Foutside.png`)).status, 404);
});

test('scene.asset.add takes smaller copies in layers/ as variants, and scene.poster.save names a WebP poster', async () => {
  writeFileSync(join(scene, 'layers', 'hills.png'), png(8, 4));
  writeFileSync(join(scene, 'layers', 'hills-half.png'), png(4, 2));
  assert.match((await write('scene.asset.add', { file: 'layers/hills.png', origin: 'generated', variants: ['../outside.png'] })).body.error, /not inside layers/);
  assert.match((await write('scene.asset.add', { file: 'layers/hills.png', origin: 'generated', variants: ['layers/none.png'] })).body.error, /not a PNG, WebP or SVG/);
  let added = await write('scene.asset.add', { file: 'layers/hills.png', origin: 'generated', variants: ['layers/hills-half.png'] });
  assert.equal(added.status, 200, added.body.error);
  assert.deepEqual(added.body.result.asset.variants, [{
    src: 'layers/hills-half.png',
    width: 4,
    height: 2,
  }]);

  assert.match((await write('scene.poster.save', { composition: 'desktop', data: png(16, 9).toString('base64') })).body.error, /WebP/);
  assert.equal((await write('scene.poster.save', { composition: 'square', data: webp(16, 9).toString('base64') })).status, 400);
  let saved = await write('scene.poster.save', { composition: 'portrait', data: webp(9, 16).toString('base64') });
  assert.equal(saved.status, 200, saved.body.error);
  assert.deepEqual(readFileSync(join(scene, 'posters', 'portrait.webp')), webp(9, 16));
  let doc = (await post('scene.get')).body.result.scene;
  assert.deepEqual(doc.fallback.posters, { portrait: 'posters/portrait.webp' });
  assert.equal((await fetch(`${base}scene/posters/portrait.webp`)).status, 200);
});

test('scene.actor.add copies the packed avatar only and leaves the character folder byte-identical', async () => {
  let before = folderHashes(character);
  let offered = (await post('scene.avatars')).body.result;
  let packed = offered.find((entry) => entry.source === 'character');
  assert.equal(packed.avatar, 'coffee-rocker');
  assert.ok(packed.states.includes('idle'));
  let added = await write('scene.actor.add', { character: packed.character, id: 'rocker' });
  assert.equal(added.status, 200, added.body.error);
  let { actor } = added.body.result;
  assert.equal(actor.src, 'avatars/coffee-rocker/avatar.json');
  assert.equal(actor.sha256, packed.sha256);
  let avatar = JSON.parse(readFileSync(join(character, 'out', 'avatar.json'), 'utf8'));
  assert.deepEqual(readdirSync(join(scene, 'avatars', 'coffee-rocker')).sort(), [
    'avatar.json',
    avatar.atlas.file,
    ...avatar.atlas.variants.map((variant) => variant.file),
  ].sort());
  assert.deepEqual(folderHashes(character), before);
  assert.match((await write('scene.actor.add', { character: packed.character, id: 'rocker' })).body.error, /taken/);
  let again = await write('scene.actor.add', { avatar: 'coffee-rocker', id: 'second' });
  assert.equal(again.status, 200, again.body.error);
  assert.deepEqual((await post('scene.avatars')).body.result.map((entry) => entry.source), ['character', 'scene']);
  let check = (await post('scene.check', { uncut: ['rocker', 'second'] })).body.result;
  assert.ok(check.findings.some((finding) => finding.id === 'asset.placeholder'));
  assert.ok(!check.findings.some((finding) => finding.id === 'actor.bottom-cut'));
  assert.equal((await post('scene.check', { uncut: 'rocker' })).status, 400);
});

test('MCP offers the scene commands as robla_scene_ tools for the scene folders, and an agent saves after a read', async () => {
  let rpcId = 1;
  let session = '';
  let rpc = async (method, params = {}) => {
    let response = await fetch(editor.mcpUrl, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        accept: 'application/json, text/event-stream',
        authorization: 'Bearer test-token',
        ...(session ? { 'mcp-session-id': session } : {}),
      },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: rpcId++,
        method,
        params,
      }),
    });
    session ||= response.headers.get('mcp-session-id') ?? '';
    return (await response.json()).result;
  };
  await rpc('initialize', {
    protocolVersion: '2025-06-18',
    capabilities: {},
    clientInfo: {
      name: 'test',
      version: '0',
    },
  });
  let { commands, id } = await (await fetch(`${base}editor.json`)).json();
  let { tools } = await rpc('tools/list');
  let sceneTools = tools.filter((tool) => tool.name.startsWith('robla_scene_'));
  assert.deepEqual(sceneTools.map((tool) => tool.name).sort(), commands.filter((command) => command.name.startsWith('scene.')).map((command) => toolName(command.name)).sort());
  for (let tool of sceneTools) assert.deepEqual(tool.inputSchema.properties.workspace.enum, [id]);
  // The history is one tool over every workspace, of both kinds.
  assert.ok(tools.find((tool) => tool.name === 'robla_history_list').inputSchema.properties.workspace.enum.includes(id));
  assert.ok(tools.some((tool) => tool.name === 'robla_workspace_get'), 'the character tools stay');
  assert.ok(tools.find((tool) => tool.name === 'robla_workspace_get').inputSchema.properties.workspace.enum.every((entry) => entry !== id));

  let call = async (name, input = {}) => {
    let result = await rpc('tools/call', {
      name,
      arguments: input,
    });
    return result.isError ? { error: result.content[0].text } : { value: JSON.parse(result.content[0].text) };
  };
  let blind = await call('robla_scene_save', { scene: {} });
  assert.match(blind.error, /revision/);
  let { value } = await call('robla_scene_get');
  value.scene.title = 'Saved by an agent';
  let saved = await call('robla_scene_save', { scene: value.scene });
  assert.equal(saved.error, undefined, saved.error);
  assert.equal(JSON.parse(readFileSync(join(scene, 'scene.json'), 'utf8')).title, 'Saved by an agent');
});

test('scene.sound.add copies a library sound with its provenance, binds a gesture sound to an actor, and keeps other files', async () => {
  let { result: library } = (await post('scene.sounds')).body;
  let wing = library.sounds.find((entry) => entry.id === 'wing');
  assert.ok(wing.files.every((file) => file.origin === 'synthesized' && file.license && file.credit));
  let added = await write('scene.sound.add', { sound: 'wing' });
  assert.equal(added.status, 200, added.body.error);
  assert.equal(added.body.result.source.bind, JSON.parse(readFileSync(join(scene, 'scene.json'), 'utf8')).actors[0].id);
  let saved = JSON.parse(readFileSync(join(scene, 'scene.json'), 'utf8'));
  assert.equal(saved.schemaVersion, 'robla-scene-v1');
  for (let clip of saved.sound.clips) assert.equal(sha256Hex(readFileSync(join(scene, clip.src))), clip.sha256);
  assert.deepEqual((await post('scene.sounds')).body.result.files.map((file) => file.clip).sort(), [...wing.clips].sort());
  assert.match((await write('scene.sound.add', { sound: 'thunder' })).body.error, /no library sound thunder/);
  // A file of the folder under a library file's name is never overwritten.
  writeFileSync(join(scene, 'sounds', 'warbler-1.m4a'), 'my own recording');
  assert.match((await write('scene.sound.add', { sound: 'warbler' })).body.error, /another file already/);
  assert.equal(readFileSync(join(scene, 'sounds', 'warbler-1.m4a'), 'utf8'), 'my own recording');
  assert.equal(JSON.parse(readFileSync(join(scene, 'scene.json'), 'utf8')).sound.sources.length, 1);
  let check = (await post('scene.check', { uncut: ['rocker', 'second'] })).body.result;
  assert.deepEqual(check.findings.filter((finding) => finding.id.startsWith('sound.')), []);
});
