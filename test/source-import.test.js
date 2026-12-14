// Source import while the editor runs: files are copied into the character folder, the source stays as it was, a
// folder brings only the files its role imports, and a different file of the same name is refused.

import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';

import { encodePng } from '../src/avatar/png.js';
import { sha256Hex } from '../src/hash.js';
import { startEditorServer } from '../src/production/editor-server.js';
import { makeCharacter } from './helpers/character.js';

let character;
let source;
let editor;

/**
 * @param {string} name
 * @param {unknown} input
 */
async function write(name, input) {
  let { revision } = await (await fetch(`${editor.url}api/workspace.get`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-robla-actor': 'person' }, body: '{}' })).json();
  let response = await fetch(`${editor.url}api/${name}`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-robla-actor': 'person',
      'if-match': revision,
    },
    body: JSON.stringify(input),
  });
  return {
    status: response.status,
    body: await response.json(),
  };
}

/** Every file of a folder with the hash of its bytes. */
const hashes = (folder) => readdirSync(folder, { recursive: true, withFileTypes: true })
  .filter((entry) => entry.isFile())
  .map((entry) => join(entry.parentPath ?? entry.path, entry.name))
  .map((file) => `${file} ${sha256Hex(readFileSync(file))}`)
  .sort();

before(async () => {
  character = makeCharacter();
  source = mkdtempSync(join(tmpdir(), 'robla-source-'));
  mkdirSync(join(source, 'voice', 'clips'), { recursive: true });
  writeFileSync(join(source, 'voice', 'index.json'), '{"phrases":[]}\n');
  writeFileSync(join(source, 'voice', 'clips', 'hello.ogg'), 'not really ogg');
  writeFileSync(join(source, 'voice', 'record.mjs'), 'console.log(1);\n');
  writeFileSync(join(source, 'brows.png'), encodePng({
    width: 40,
    height: 60,
    data: new Uint8Array(40 * 60 * 4).fill(90),
  }));
  editor = await startEditorServer(character, { person: 'owner' });
});

after(() => {
  editor.server.close();
  for (let folder of [character, source]) {
    rmSync(folder, {
      recursive: true,
      force: true,
    });
  }
});

test('a folder brings the files of its role and names the rest; the source stays as it was', async () => {
  let before = hashes(source);
  let imported = await write('source.import', { role: 'voice', path: join(source, 'voice') });
  assert.equal(imported.status, 200);
  assert.deepEqual(imported.body.result.files.map((file) => file.file).sort(), ['voice/clips/hello.ogg', 'voice/index.json']);
  assert.deepEqual(imported.body.result.skipped, ['record.mjs']);
  assert.ok(!existsSync(join(character, 'voice', 'record.mjs')));
  assert.deepEqual(hashes(source), before);
});

test('a layer comes in once: the same file again is kept, another one of that name is refused', async () => {
  let first = await write('source.import', { role: 'layer', path: join(source, 'brows.png') });
  assert.equal(first.status, 200);
  assert.equal(first.body.result.files[0].file, 'layers/brows.png');
  let again = await write('source.import', { role: 'layer', path: join(source, 'brows.png') });
  assert.equal(again.body.result.files[0].kept, true);
  let other = encodePng({
    width: 40,
    height: 60,
    data: new Uint8Array(40 * 60 * 4).fill(30),
  });
  let refused = await write('source.import', { role: 'layer', files: [{ name: 'brows.png', data: other.toString('base64') }] });
  assert.equal(refused.status, 400);
  assert.match(refused.body.error, /another variant/);
  let variant = await write('source.import', { role: 'layer', variant: 'v2', files: [{ name: 'brows.png', data: other.toString('base64') }] });
  assert.equal(variant.body.result.files[0].file, 'layers/brows/v2.png');
});
