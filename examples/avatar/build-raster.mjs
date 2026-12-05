#!/usr/bin/env node
// Builds the raster version of the example avatar (examples/avatar/raster/): every layer frame of the example is
// rendered to its own full-canvas PNG, as an image generator would deliver a layered skin, and packed onto the
// example's rig with silhouette meshes. Needs python3 and Google Chrome (set CHROME to another Chromium binary).
//
//   node examples/avatar/build-raster.mjs
import { execFileSync, spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { packAvatar, readSkin } from '../../src/avatar/pack.js';
import { encodePng } from '../../src/avatar/png.js';

const HERE = dirname(fileURLToPath(import.meta.url));
const SCALE = 2;
const CHROME = process.env.CHROME ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';

const render = (svg, png, width, height) => new Promise((done, fail) => {
  const chrome = spawn(CHROME, ['--headless=new', '--disable-gpu', '--hide-scrollbars', '--default-background-color=00000000',
    `--window-size=${width},${height}`, `--screenshot=${png}`, `file://${svg}`], { stdio: 'ignore' });
  chrome.on('exit', (code) => (code === 0 ? done() : fail(new Error(`chrome exited with ${code} on ${svg}`))));
});

const work = mkdtempSync(join(tmpdir(), 'robla-skin-'));
try {
  execFileSync('python3', [join(HERE, 'build-example.py'), '--skin', work], { stdio: 'inherit' });
  const rig = JSON.parse(readFileSync(join(HERE, 'avatar.json'), 'utf8'));
  const width = rig.canvas.width * SCALE;
  const height = rig.canvas.height * SCALE;
  const queue = readdirSync(work).filter((file) => file.endsWith('.svg'));
  const worker = async () => {
    for (let file = queue.shift(); file; file = queue.shift()) {
      await render(join(work, file), join(work, file.replace(/\.svg$/, '.png')), width, height);
    }
  };
  await Promise.all(Array.from({ length: 4 }, worker));
  const { avatar, atlas } = packAvatar({ rig, skin: readSkin(rig, work), scale: SCALE });
  const out = join(HERE, 'raster');
  mkdirSync(out, { recursive: true });
  writeFileSync(join(out, 'avatar.json'), `${JSON.stringify({ ...avatar, id: 'robla-example-raster', name: 'Example avatar (raster skin)' })}\n`);
  writeFileSync(join(out, avatar.atlas.file), encodePng(atlas));
  const vertices = avatar.layers.reduce((sum, layer) => sum + layer.mesh.vertices.length, 0);
  console.log(`raster/avatar.json and raster/${avatar.atlas.file} written; atlas ${atlas.width} x ${atlas.height} px, ${vertices} vertices`);
} finally {
  rmSync(work, { recursive: true, force: true });
}
