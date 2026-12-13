import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

import { readShowCatalog } from '../src/catalog.js';
import { checkShowCatalog } from '../src/check.js';
import { compileShowCatalog } from '../src/compile.js';
import { sceneFixture } from './helpers/scene.js';

const EXAMPLE_AVATAR = new URL('../examples/avatar/avatar.json', import.meta.url);
const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');

/**
 * A tour of one line spoken by `host`, whose show.md names a stage scene beside the tour; `change` edits the scene
 * and `show` the show.md lines after its front matter.
 */
function tour(t, { change = () => {}, show = ['@cast host ../../stage/avatars/host/avatar.json lead', '@scene ../../stage/scene.json'] } = {}) {
  let root = mkdtempSync(join(tmpdir(), 'robla-scene-showmd-'));
  t.after(() => rmSync(root, {
    recursive: true,
    force: true,
  }));
  let tours = join(root, 'tour');
  mkdirSync(join(tours, 'en', '010-hello'), { recursive: true });
  writeFileSync(join(tours, 'en', 'show.md'), ['---', 'showmd: v1', 'title: A stage tour', '---', '', ...show, ''].join('\n'));
  writeFileSync(join(tours, 'en', '010-hello', 'main.show.md'), [
    '---',
    'id: hello',
    'lang: en-US',
    'showmd: v1',
    'narration: text',
    'persona: host',
    'chat: Hi.',
    '---',
    '',
    '## [hello | mode=read] Hello',
    '<!-- @show title -->Hello there, everyone.',
  ].join('\n'));
  let stage = join(root, 'stage');
  mkdirSync(join(stage, 'avatars', 'host'), { recursive: true });
  copyFileSync(EXAMPLE_AVATAR, join(stage, 'avatars', 'host', 'avatar.json'));
  let scene = sceneFixture();
  scene.actors[0].avatar = 'robla-example';
  scene.actors[0].src = 'avatars/host/avatar.json';
  scene.actors[0].sha256 = sha256(readFileSync(EXAMPLE_AVATAR));
  scene.actors[0].id = 'host';
  scene.layers[1].crossing = 'host';
  scene.cues.forEach((cue) => {
    cue.actor = 'host';
  });
  change(scene);
  let text = `${JSON.stringify(scene, null, 2)}\n`;
  writeFileSync(join(stage, 'scene.json'), text);
  return {
    root: tours,
    sceneSha256: sha256(text),
  };
}

test('@scene in show.md is read and compiled to the scene path and the hash of its bytes', (t) => {
  let { root, sceneSha256 } = tour(t);
  assert.equal(readShowCatalog(root).shows.en.scene, '../../stage/scene.json');
  let compiled = compileShowCatalog({
    root,
    locale: 'en',
  });
  assert.deepEqual(compiled.errors, []);
  assert.deepEqual(compiled.project.scene, {
    src: '../../stage/scene.json',
    sha256: sceneSha256,
  });
  assert.deepEqual(checkShowCatalog(root).errors, []);
});

test('a missing, misnamed or invalid scene file is refused by compile and by robla check', (t) => {
  for (let [show, message] of [
    [['@scene ../../stage/missing/scene.json'], 'no such file'],
    [['@scene ../../stage/other.json'], 'names the scene.json of a scene folder'],
    [['@scene https://example.com/scene.json'], 'takes a path relative to show.md'],
  ]) {
    let { root } = tour(t, { show });
    let { errors } = compileShowCatalog({
      root,
      locale: 'en',
    });
    assert.ok(errors.some((error) => error.file === 'en/show.md' && error.message.includes(message)), `${message}: ${JSON.stringify(errors)}`);
    assert.ok(checkShowCatalog(root).errors.some((error) => error.message.includes(message)), `robla check: ${message}`);
  }
  let { root } = tour(t, {
    change: (scene) => {
      scene.durationMs = -1;
    },
  });
  let { errors } = compileShowCatalog({
    root,
    locale: 'en',
  });
  assert.ok(errors[0].message.includes('durationMs: must be a number above 0'), JSON.stringify(errors));
});

test('a scene that disagrees with the tour cast or turns is refused', (t) => {
  let cases = [
    {
      change: (scene) => {
        scene.cues[1].turn = '020-bye';
      },
      message: 'the tour has no turn "020-bye"',
    },
    {
      change: (scene) => {
        scene.actors.push({
          ...scene.actors[0],
          id: 'extra',
        });
        scene.cues[1].actor = 'extra';
      },
      message: 'cues[1].actor: "extra" is not in the @cast of show.md',
    },
    {
      change: (scene) => {
        scene.actors[0].sha256 = '0'.repeat(64);
      },
      message: 'placed with another build of "robla-example"',
    },
    {
      change: (scene) => {
        scene.actors[0].avatar = 'someone-else';
      },
      message: 'places avatar "someone-else", the @cast has "robla-example"',
    },
  ];
  for (let { change, message } of cases) {
    let { root } = tour(t, { change });
    let { project, errors } = compileShowCatalog({
      root,
      locale: 'en',
    });
    assert.equal(project, null, message);
    assert.ok(errors.some((error) => error.message.includes(message)), `${message}: ${JSON.stringify(errors)}`);
  }
});
