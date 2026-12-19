// Browser checks of the avatar's frame loop: it runs while the canvas is on screen, also when the avatar was created in
// a hidden box that is shown right after. Skipped when no Chrome is found (set CHROME_PATH) or Node has no WebSocket.

import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';

import { encodePng } from '../src/avatar/png.js';
import { bottomCutAvatar } from './helpers/bottom-cut.js';
import { CHROME, launchChrome, waitFor } from './helpers/chrome.js';

const ROOT = fileURLToPath(new URL('..', import.meta.url));

/** A page that counts the frames each avatar asks for, with the browser's own or a scripted IntersectionObserver. */
const PAGE = `<!doctype html><meta charset="utf-8"><link rel="icon" href="data:,"><style>body { margin: 0; }</style>
<script type="module">
  let { createSkeletalAvatar } = await import('/src/avatar/avatar.js');
  let avatar = await (await fetch('/fixture/avatar.json')).json();
  let atlas = new Image();
  atlas.src = '/fixture/atlas.png';
  await atlas.decode();
  let nativeFrame = window.requestAnimationFrame.bind(window);
  let frames = 0;
  window.requestAnimationFrame = (callback) => nativeFrame((time) => {
    frames += 1;
    callback(time);
  });
  let create = () => {
    let box = document.createElement('div');
    box.style.display = 'none';
    let canvas = document.createElement('canvas');
    canvas.style.width = '200px';
    canvas.style.height = '300px';
    box.append(canvas);
    document.body.replaceChildren(box);
    return {
      box,
      adapter: createSkeletalAvatar({ canvas, avatar, atlas, reducedMotion: true }),
    };
  };
  let framesAfter = async (ms) => {
    let from = frames;
    await new Promise((resolve) => setTimeout(resolve, ms));
    return frames - from;
  };
  // Created hidden and shown at once, with the browser's IntersectionObserver.
  window.hiddenThenShown = async () => {
    let { box, adapter } = create();
    box.style.display = '';
    let drawn = await framesAfter(300);
    adapter.dispose();
    return drawn;
  };
  // One observer callback holding both changes, oldest first, as a browser may deliver them.
  window.batchedEntries = async () => {
    let NativeObserver = window.IntersectionObserver;
    let notify = null;
    window.IntersectionObserver = class {
      constructor(callback) {
        notify = callback;
      }
      observe() {}
      disconnect() {}
    };
    let { box, adapter } = create();
    window.IntersectionObserver = NativeObserver;
    box.style.display = '';
    notify([{ isIntersecting: false }, { isIntersecting: true }]);
    let drawn = await framesAfter(300);
    adapter.dispose();
    return drawn;
  };
  window.ready = true;
</script>`;

const TYPES = {
  '.js': 'text/javascript',
  '.json': 'application/json',
  '.png': 'image/png',
};

test('an avatar created in a hidden box draws once the box is shown', { skip: !CHROME || typeof WebSocket === 'undefined' }, async (t) => {
  let { avatar, atlas } = bottomCutAvatar('full');
  let fixture = {
    'avatar.json': JSON.stringify(avatar),
    'atlas.png': encodePng(atlas),
  };
  let server = createServer((request, response) => {
    let path = decodeURIComponent(new URL(request.url, 'http://localhost').pathname);
    let body = path === '/' ? PAGE : path.startsWith('/fixture/') ? fixture[path.slice('/fixture/'.length)] : null;
    if (body == null && path.startsWith('/src/')) body = readFileSync(join(ROOT, path));
    if (body == null) {
      response.writeHead(404).end();
      return;
    }
    response.writeHead(200, { 'content-type': path === '/' ? 'text/html' : TYPES[extname(path)] }).end(body);
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => server.close());
  let profile = mkdtempSync(join(tmpdir(), 'robla-chrome-'));
  let browser;
  t.after(async () => {
    await browser?.close();
    rmSync(profile, { recursive: true, force: true, maxRetries: 10 });
  });
  browser = await launchChrome(profile, { webgl: true });
  let { port } = /** @type {import('node:net').AddressInfo} */ (server.address());
  await browser.send('Page.navigate', { url: `http://127.0.0.1:${port}/` });
  await waitFor(() => browser.evaluate('window.ready === true'), 'the page');

  assert.ok(await browser.evaluate('window.batchedEntries()') > 0, 'a callback with hidden then shown restarts the loop');
  for (let round = 0; round < 20; round += 1) {
    assert.ok(await browser.evaluate('window.hiddenThenShown()') > 0, `round ${round}: the shown avatar draws`);
  }
  assert.deepEqual(browser.errors, []);
});
