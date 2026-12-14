import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

import { encodePng } from '../src/avatar/png.js';
import { checkSceneFolder, imageSize } from '../src/production/scene-check.js';
import { sceneFixture } from './helpers/scene.js';

const EXAMPLE_AVATAR = new URL('../examples/avatar/avatar.json', import.meta.url);
const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');
const png = (width, height) => encodePng({
  width,
  height,
  data: new Uint8Array(width * height * 4).fill(200),
});

/** A complete scene folder of the fixture; `change` edits the document before it is written. */
function sceneFolder(t, change = () => {}) {
  let folder = mkdtempSync(join(tmpdir(), 'robla-scene-check-'));
  t.after(() => rmSync(folder, {
    recursive: true,
    force: true,
  }));
  mkdirSync(join(folder, 'layers'));
  mkdirSync(join(folder, 'posters'));
  mkdirSync(join(folder, 'avatars', 'test-host'), { recursive: true });
  let scene = sceneFixture();
  for (let asset of scene.assets) {
    for (let image of [asset, ...(asset.variants ?? [])]) writeFileSync(join(folder, image.src), png(image.width, image.height));
    asset.sha256 = sha256(readFileSync(join(folder, asset.src)));
  }
  writeFileSync(join(folder, 'posters', 'desktop.png'), png(16, 9));
  writeFileSync(join(folder, 'posters', 'portrait.png'), png(9, 16));
  copyFileSync(EXAMPLE_AVATAR, join(folder, 'avatars', 'test-host', 'avatar.json'));
  scene.actors[0].avatar = 'robla-example';
  scene.actors[0].sha256 = sha256(readFileSync(EXAMPLE_AVATAR));
  // The grass covers the actor's bottom line at rest in both compositions.
  scene.layers[1].x = 0;
  scene.layers[1].width = 1600;
  scene.compositions.portrait.place.grass = {
    x: 0,
    y: 1300,
    width: 900,
  };
  scene.cues[1] = {
    id: 'hello',
    atMs: 2000,
    kind: 'mood',
    actor: 'host',
    value: 'speaking',
  };
  change(scene, folder);
  writeFileSync(join(folder, 'scene.json'), `${JSON.stringify(scene, null, 2)}\n`);
  return folder;
}

const ids = (result) => result.findings.map((finding) => `${finding.severity} ${finding.id}`);

test('image sizes come from PNG and WebP headers', () => {
  assert.deepEqual(imageSize(png(7, 5)), {
    width: 7,
    height: 5,
  });
  let lossless = new Uint8Array(30);
  lossless.set([...'RIFF'].map((c) => c.charCodeAt(0)), 0);
  lossless.set([...'WEBPVP8L'].map((c) => c.charCodeAt(0)), 8);
  lossless[20] = 0x2f;
  new DataView(lossless.buffer).setUint32(21, (1199) | (599 << 14), true);
  assert.deepEqual(imageSize(lossless), {
    width: 1200,
    height: 600,
  });
  let extended = new Uint8Array(30);
  extended.set([...'RIFF'].map((c) => c.charCodeAt(0)), 0);
  extended.set([...'WEBPVP8X'].map((c) => c.charCodeAt(0)), 8);
  extended.set([0xff, 0x0f, 0x00], 24);
  extended.set([0x7f, 0x05, 0x00], 27);
  assert.deepEqual(imageSize(extended), {
    width: 4096,
    height: 1408,
  });
  assert.equal(imageSize(new Uint8Array(40)), null);
});

test('a complete scene folder has no findings, and its transfer is counted per composition', (t) => {
  let result = checkSceneFolder(sceneFolder(t));
  assert.deepEqual(ids(result), []);
  assert.ok(result.transferBytes.desktop > 0 && result.transferBytes.portrait > 0);
  assert.match(result.sha256, /^[0-9a-f]{64}$/u);
});

test('rules 9 and 10: sizes, hashes and variants against the files, avatars as placed, cue values they know', (t) => {
  let folder = sceneFolder(t, (scene, dir) => {
    scene.assets[0].width = 65;
    scene.assets[1].sha256 = '0'.repeat(64);
    scene.assets[1].variants[0].height = 10;
    writeFileSync(join(dir, 'layers', 'grass-32.png'), png(32, 10));
    scene.actors[0].sha256 = '1'.repeat(64);
    scene.cues[0].value = 'ecstatic';
    scene.cues[3].value = 'cartwheel';
  });
  assert.deepEqual(ids(checkSceneFolder(folder)), [
    'hard asset.size',
    'gate asset.changed',
    'hard asset.variant',
    'gate actor.changed',
    'hard cue.mood',
    'hard cue.gesture',
  ]);
  let missing = sceneFolder(t, (scene) => {
    scene.assets[0].src = 'layers/none.png';
    delete scene.assets[1].sha256;
    delete scene.actors[0].sha256;
    scene.actors[0].src = 'avatars/none/avatar.json';
  });
  assert.deepEqual(ids(checkSceneFolder(missing)), [
    'hard asset.missing',
    'gate asset.unpinned',
    'hard actor.missing',
  ]);
});

test('sound clips: each file in the folder and as registered', (t) => {
  let folder = sceneFolder(t, (scene, dir) => {
    mkdirSync(join(dir, 'sounds'));
    writeFileSync(join(dir, 'sounds', 'a.m4a'), 'a');
    writeFileSync(join(dir, 'sounds', 'b.m4a'), 'b');
    let clip = (id, extra) => ({
      id,
      src: `sounds/${id}.m4a`,
      durationMs: 1000,
      origin: 'synthesized',
      ...extra,
    });
    scene.sound = {
      clips: [
        clip('a', { sha256: sha256(Buffer.from('a')) }),
        clip('b', { sha256: '0'.repeat(64) }),
        clip('c', { origin: 'placeholder' }),
        clip('d'),
      ],
      tracks: [],
      sources: [],
    };
    writeFileSync(join(dir, 'sounds', 'd.m4a'), 'd');
  });
  assert.deepEqual(ids(checkSceneFolder(folder)), [
    'gate sound.changed',
    'gate sound.placeholder',
    'hard sound.missing',
    'gate sound.unpinned',
  ]);
});

test('rules 11 to 15: line cues against a tour, placeholders, the bottom cut, the crossing and the posters', (t) => {
  let line = sceneFolder(t, (scene) => {
    scene.cues[1] = {
      id: 'hello',
      atMs: 2000,
      kind: 'line',
      actor: 'host',
      turn: '010-hello',
    };
  });
  assert.deepEqual(ids(checkSceneFolder(line, {
    show: {
      cast: [{ id: 'host' }],
      turns: new Map([['hello', { persona: 'robot' }]]),
    },
  })), ['hard cue.line']);
  let folder = sceneFolder(t, (scene) => {
    scene.assets[0].origin = 'placeholder';
    scene.actors[0].bottom = 600;
    scene.layers[1].keys = [{
      atMs: 0,
      dx: 2000,
    }];
    delete scene.fallback;
  });
  assert.deepEqual(ids(checkSceneFolder(folder)), [
    'gate asset.placeholder',
    'gate actor.bottom-cut',
    'gate actor.bottom-cut',
    'gate layer.crossing',
    'gate layer.crossing',
    'advisory poster.missing',
    'advisory poster.missing',
  ]);
  assert.deepEqual(ids(checkSceneFolder(folder, { uncut: ['host'] })).filter((id) => id.includes('bottom-cut')), [], 'an actor known to have no cut');
});

test('an invalid or missing scene.json is a hard finding and nothing else is checked', (t) => {
  let folder = sceneFolder(t, (scene) => {
    scene.layers[0].asset = 'nothing';
  });
  assert.deepEqual(ids(checkSceneFolder(folder)), ['hard scene.invalid']);
  assert.deepEqual(ids(checkSceneFolder(join(folder, 'layers'))), ['hard scene.missing']);
});
