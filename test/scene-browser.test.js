// Browser checks of `<robla-scene>` on software WebGL: the poster shows first and the live stage replaces it, the
// poster stays without WebGL2, the composition follows the aspect ratio and reduced motion holds the rest frame.
// Skipped when no Chrome is found (set CHROME_PATH) or Node has no WebSocket. ROBLA_TEST_PORT and
// ROBLA_TEST_DEBUG_PORT pin the server and DevTools ports (default: any free one).

import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';

import { encodePng } from '../src/avatar/png.js';
import { CHROME, launchChrome, waitFor } from './helpers/chrome.js';
import { sceneFixture } from './helpers/scene.js';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
/** How long the server holds the avatar back, so the poster is seen before the stage goes live. */
const AVATAR_DELAY_MS = 800;

const PAGE = `<!doctype html><meta charset="utf-8"><link rel="icon" href="data:,">
<script type="importmap">{ "imports": { "@symbiotejs/symbiote": "/node_modules/@symbiotejs/symbiote/core/index.js" } }</script>
<style>body { margin: 0; } robla-scene { width: 100vw; height: 100vh; aspect-ratio: auto; }</style>
<robla-scene label-scene="A test scene"></robla-scene>
<script type="module">
  await import('/src/components/robla-scene.js');
  let element = document.querySelector('robla-scene');
  window.sceneEvents = [];
  element.addEventListener('robla-ready', (event) => window.sceneEvents.push(event.detail));
  element.setAttribute('src', '/fixture/scene.json');
</script>`;

const TYPES = {
  '.js': 'text/javascript',
  '.json': 'application/json',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
};

/** A plate of one colour. */
function plate(width, height, [r, g, b, a = 255]) {
  let data = new Uint8Array(width * height * 4);
  for (let i = 0; i < width * height; i += 1) data.set([r, g, b, a], i * 4);
  return encodePng({
    width,
    height,
    data,
  });
}

/** The fixture scene in memory: plates, posters and the example avatar; no cues, so a held frame stays the same. */
function fixtureFiles() {
  let scene = sceneFixture();
  scene.cues = [];
  scene.actors[0].avatar = 'robla-example';
  let files = new Map([
    ['scene.json', JSON.stringify(scene)],
    ['layers/sky.png', plate(64, 32, [120, 170, 220])],
    ['layers/grass.png', plate(64, 16, [60, 140, 60])],
    ['layers/grass-32.png', plate(32, 8, [60, 140, 60])],
    ['posters/desktop.png', plate(16, 9, [200, 40, 40])],
    ['posters/portrait.png', plate(9, 16, [40, 40, 200])],
    ['avatars/test-host/avatar.json', readFileSync(join(ROOT, 'examples/avatar/avatar.json'))],
    ['avatars/test-host/atlas.svg', readFileSync(join(ROOT, 'examples/avatar/atlas.svg'))],
  ]);
  return files;
}

test('<robla-scene>: poster first, then live; poster without WebGL2; reduced motion holds the rest frame', { skip: !CHROME || !globalThis.WebSocket }, async (t) => {
  let files = fixtureFiles();
  let server = createServer(async (request, response) => {
    let path = decodeURIComponent(new URL(request.url, 'http://localhost').pathname);
    let fixture = path.startsWith('/fixture/') ? files.get(path.slice('/fixture/'.length)) : null;
    let body = path === '/' ? PAGE : fixture;
    if (body == null && /^\/(src|node_modules\/@symbiotejs)\//u.test(path)) body = readFileSync(join(ROOT, path));
    if (body == null) {
      response.writeHead(404).end();
      return;
    }
    if (path.endsWith('/avatar.json')) await new Promise((resolve) => setTimeout(resolve, AVATAR_DELAY_MS));
    response.writeHead(200, {
      'content-type': path === '/' ? 'text/html' : TYPES[extname(path)],
      'cache-control': 'no-store',
    }).end(body);
  });
  await new Promise((resolve) => server.listen(Number(process.env.ROBLA_TEST_PORT) || 0, '127.0.0.1', resolve));
  t.after(() => server.close());
  let origin = `http://127.0.0.1:${server.address().port}/`;
  let profile = mkdtempSync(join(tmpdir(), 'robla-chrome-'));
  t.after(() => rmSync(profile, {
    recursive: true,
    force: true,
  }));
  let browser = await launchChrome(profile, {
    webgl: true,
    debugPort: Number(process.env.ROBLA_TEST_DEBUG_PORT) || 0,
    args: [
      '--use-mock-keychain',
      '--password-store=basic',
    ],
  });
  t.after(() => browser.close());
  await browser.send('Page.enable');
  let viewport = (width, height) => browser.send('Emulation.setDeviceMetricsOverride', {
    width,
    height,
    deviceScaleFactor: 1,
    mobile: false,
  });
  let visit = 0;
  let open = async () => {
    // A previous document can still answer while Chrome is navigating to the next test case.
    let url = `${origin}?visit=${++visit}`;
    await browser.send('Page.navigate', { url });
    await waitFor(() => browser.evaluate(
      `location.href === ${JSON.stringify(url)} && Boolean(window.sceneEvents)`,
    ), 'the current scene page', 30000);
  };
  let facts = () => browser.evaluate(`(() => {
    let element = document.querySelector('robla-scene');
    let poster = element.querySelector('img');
    return {
      live: element.hasAttribute('live'),
      fallback: element.hasAttribute('fallback'),
      poster: poster.hidden ? null : poster.getAttribute('src'),
      posterShown: getComputedStyle(poster).visibility === 'visible' && !poster.hidden && poster.complete && poster.naturalWidth > 0,
      canvasOpacity: getComputedStyle(element.querySelector('canvas')).opacity,
      label: element.querySelector('canvas').getAttribute('aria-label'),
      composition: element.player?.composition() ?? null,
      events: window.sceneEvents,
    };
  })()`);
  let shot = async () => (await browser.send('Page.captureScreenshot', { format: 'png' })).result.data;

  await viewport(800, 450);
  await open();
  let early = await waitFor(async () => {
    let seen = await facts();
    return seen.posterShown ? seen : null;
  }, 'the poster', 30000);
  assert.equal(early.live, false, 'the poster shows while the stage loads');
  assert.match(early.poster, /posters\/desktop\.png$/u);
  let live = await waitFor(async () => {
    let seen = await facts();
    return seen.live ? seen : null;
  }, 'the live stage', 30000);
  assert.equal(live.canvasOpacity, '1');
  assert.equal(live.posterShown, false, 'the live stage replaces the poster');
  assert.equal(live.label, 'A test scene');
  assert.equal(live.composition, 'desktop');
  assert.deepEqual(live.events, [{ live: true }]);
  let moving = await shot();
  await new Promise((resolve) => setTimeout(resolve, 1000));
  assert.notEqual(await shot(), moving, 'the camera moves a second later');

  await viewport(390, 844);
  let portrait = await waitFor(async () => {
    let seen = await facts();
    return seen.composition === 'portrait' ? seen : null;
  }, 'the portrait composition', 10000);
  assert.match(portrait.poster, /posters\/portrait\.png$/u, 'the poster follows the composition');

  await viewport(800, 450);
  await browser.send('Emulation.setEmulatedMedia', {
    features: [{
      name: 'prefers-reduced-motion',
      value: 'reduce',
    }],
  });
  await open();
  await waitFor(() => facts().then((seen) => seen.live), 'the live stage with reduced motion', 30000);
  // The avatar's face settles into its state first; then nothing moves.
  await new Promise((resolve) => setTimeout(resolve, 1500));
  let held = await shot();
  await new Promise((resolve) => setTimeout(resolve, 1000));
  assert.equal(await shot(), held, 'two frames a second apart are the same');
  await browser.send('Emulation.setEmulatedMedia', { features: [] });

  let { result: script } = await browser.send('Page.addScriptToEvaluateOnNewDocument', {
    source: `{ let get = HTMLCanvasElement.prototype.getContext; HTMLCanvasElement.prototype.getContext = function (kind, ...rest) { return kind === 'webgl2' ? null : get.call(this, kind, ...rest); }; }`,
  });
  await open();
  let still = await waitFor(async () => {
    let seen = await facts();
    return seen.events.length ? seen : null;
  }, 'the scene without WebGL2', 30000);
  await browser.send('Page.removeScriptToEvaluateOnNewDocument', { identifier: script.identifier });
  assert.deepEqual(still.events, [{ live: false }]);
  assert.equal(still.fallback, true);
  assert.equal(still.live, false);
  await waitFor(() => facts().then((seen) => seen.posterShown), 'the poster without WebGL2');
  assert.deepEqual(browser.errors, []);
});
