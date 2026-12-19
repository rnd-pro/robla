// Browser checks of the bottom cut: a partial-body avatar stands on the bottom edge of its region with no gap at any
// size, device pixel ratio or pose, and a full-body or otherwise framed avatar draws exactly as without the cut.
// Skipped when no Chrome is found (set CHROME_PATH) or Node has no WebSocket.

import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';

import { standAvatar } from '../src/avatar/layout.js';
import { encodePng } from '../src/avatar/png.js';
import { measureStance } from '../src/avatar/stance.js';
import { CUT_BOTTOM, CUT_LEFT, CUT_RIGHT, HEIGHT, WIDTH, bottomCutAvatar } from './helpers/bottom-cut.js';
import { CHROME, launchChrome, waitFor } from './helpers/chrome.js';

const ROOT = fileURLToPath(new URL('..', import.meta.url));

/** A page that draws a fixture one frame at a time and reads the bottom rows back. */
const PAGE = `<!doctype html><meta charset="utf-8"><link rel="icon" href="data:,"><style>body { margin: 0; } canvas { display: block; }</style>
<script type="module">
  let frames = [];
  window.requestAnimationFrame = (callback) => frames.push(callback);
  window.cancelAnimationFrame = () => {};
  let { createSkeletalAvatar } = await import('/src/avatar/avatar.js');
  let { createAvatarRenderer } = await import('/src/avatar/renderer.js');
  let { createRig } = await import('/src/avatar/rig.js');
  let images = {};
  let load = async (body) => {
    if (!images[body]) {
      let atlas = new Image();
      atlas.src = '/fixture/' + body + '/atlas.png';
      await atlas.decode();
      images[body] = {
        avatar: await (await fetch('/fixture/' + body + '/avatar.json')).json(),
        atlas,
      };
    }
    return images[body];
  };
  let canvasOf = (css) => {
    let canvas = document.createElement('canvas');
    canvas.style.width = css.width + 'px';
    canvas.style.height = css.height + 'px';
    document.body.replaceChildren(canvas);
    return canvas;
  };
  let read = (canvas) => {
    let gl = canvas.getContext('webgl2');
    let pixels = new Uint8Array(canvas.width * canvas.height * 4);
    gl.readPixels(0, 0, canvas.width, canvas.height, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
    return pixels;
  };
  // The alpha of the bottom rows, enough to hold the cut's gap.
  let bottom = (canvas, pixels) => {
    let rows = Math.min(canvas.height, 64);
    let alpha = Array.from({ length: canvas.width * rows }, (_, i) => pixels[4 * i + 3]);
    return { width: canvas.width, height: rows, canvasHeight: canvas.height, alpha };
  };
  // The avatar as a page gets it, and the same pose drawn without bottom cuts.
  window.draw = async ({ body, css, view, values }) => {
    let { avatar, atlas } = await load(body);
    let canvas = canvasOf(css);
    frames = [];
    let adapter = createSkeletalAvatar({ canvas, avatar, atlas, view, reducedMotion: true });
    for (let [id, value] of Object.entries(values)) adapter.setParameter(id, value);
    for (let callback of frames.splice(0)) callback(1000);
    let live = read(canvas);
    let pose = adapter.getRendererInfo().values;
    adapter.dispose();
    let plainCanvas = canvasOf(css);
    let rig = createRig(avatar);
    let renderer = createAvatarRenderer({ canvas: plainCanvas, rig, size: avatar.canvas, atlas, view });
    renderer.resize(canvas.width, canvas.height);
    renderer.draw(rig.evaluate(pose));
    let plain = read(plainCanvas);
    renderer.dispose();
    return {
      live: bottom(canvas, live),
      plain: bottom(plainCanvas, plain),
      same: live.length > 0 && live.every((value, index) => value === plain[index]),
    };
  };
</script>`;

const TYPES = {
  '.js': 'text/javascript',
  '.json': 'application/json',
  '.png': 'image/png',
};

/**
 * Rows at the bottom whose alpha is below solid, in the columns well inside the cut.
 *
 * @param {{ width: number, height: number, canvasHeight: number, alpha: number[] }} band the bottom rows of the
 *   canvas
 * @param {{ x: number, y: number, width: number, height: number }} view
 */
function bottomGap({ width, height, canvasHeight, alpha }, view) {
  let scale = Math.min(width / view.width, canvasHeight / view.height);
  let left = (width - view.width * scale) / 2 - view.x * scale;
  let inset = 0.08 * (CUT_RIGHT - CUT_LEFT);
  let from = Math.ceil(left + (CUT_LEFT + inset) * scale);
  let to = Math.floor(left + (CUT_RIGHT - inset) * scale);
  let gap = 0;
  // readPixels rows start at the bottom.
  for (let x = from; x < to; x += 1) {
    let rows = 0;
    while (rows < height && alpha[rows * width + x] < 250) rows += 1;
    gap = Math.max(gap, rows);
  }
  return gap;
}

/** The region shown in a box: the whole canvas, or `region` as large as the box allows on its bottom edge. */
function standing(region, [width, height]) {
  let scale = Math.min(width / region.width, height / region.height);
  let shownWidth = width / scale;
  let shownHeight = height / scale;
  return {
    x: region.x - (shownWidth - region.width) / 2,
    y: region.y + region.height - shownHeight,
    width: shownWidth,
    height: shownHeight,
  };
}

const POSES = [
  {},
  { breath: 1 },
  { breath: 1, 'body.yaw': -1 },
  { breath: 1, 'body.yaw': 1 },
];
const BOXES = [
  [120, 180],
  [333.5, 241.25],
  [180, 300],
  [640, 380.5],
];

test('a partial-body avatar meets the bottom edge at every size, pixel ratio and pose; others draw unchanged', { skip: !CHROME || typeof WebSocket === 'undefined' }, async (t) => {
  let fixtures = Object.fromEntries(['partial', 'full'].map((body) => {
    let { avatar, atlas } = bottomCutAvatar(body);
    return [body, {
      'avatar.json': JSON.stringify(avatar),
      'atlas.png': encodePng(atlas),
    }];
  }));
  let server = createServer((request, response) => {
    let path = decodeURIComponent(new URL(request.url, 'http://localhost').pathname);
    let fixture = path.match(/^\/fixture\/(\w+)\/(.+)$/u);
    let body = path === '/' ? PAGE : fixture ? fixtures[fixture[1]]?.[fixture[2]] : null;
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
  t.after(() => rmSync(profile, { recursive: true, force: true }));
  let browser = await launchChrome(profile, { webgl: true });
  t.after(() => browser.close());
  await browser.send('Page.enable');

  let whole = {
    x: 0,
    y: 0,
    width: WIDTH,
    height: HEIGHT,
  };
  // The cut ends above the canvas bottom (whole canvas), on the bottom (a region ending at it), and a tour-like
  // region; the body breathes up and turns.
  let anchored = [
    whole,
    {
      x: 10,
      y: 20,
      width: 180,
      height: CUT_BOTTOM - 20,
    },
  ];
  // Framings the cut must not change: a head portrait (the cut is far below), and a region with room under the cut.
  let framed = [
    {
      x: 40,
      y: 30,
      width: 120,
      height: 120,
    },
    {
      x: -100,
      y: -50,
      width: 400,
      height: 450,
    },
  ];
  for (let dpr of [1, 2, 3]) {
    await browser.send('Emulation.setDeviceMetricsOverride', {
      width: 800,
      height: 600,
      deviceScaleFactor: dpr,
      mobile: false,
    });
    await browser.send('Page.navigate', { url: `http://127.0.0.1:${server.address().port}/` });
    await waitFor(() => browser.evaluate('typeof window.draw === "function"'), 'the page');
    // The whole canvas centred in an element a little taller than it: the figure stands on the element's edge.
    for (let box of [[120, 182.5], [256, 386.25]]) {
      for (let values of POSES) {
        let css = {
          width: box[0],
          height: box[1],
        };
        let { live } = await browser.evaluate(`window.draw(${JSON.stringify({ body: 'partial', css, view: whole, values })})`);
        assert.equal(bottomGap(live, whole), 0, `letterboxed, dpr ${dpr}, box ${box}, pose ${JSON.stringify(values)}`);
      }
    }
    // Far taller than the canvas, past the drop's reach: a stance stands it on the edge in either fit.
    let stance = {
      view: {
        ...whole,
        height: CUT_BOTTOM,
      },
      ...measureStance(bottomCutAvatar('partial').avatar),
    };
    for (let box of [[120, 300], [100, 330]]) {
      for (let fit of ['contain', 'crop']) {
        let css = {
          width: box[0],
          height: box[1],
        };
        let view = standAvatar(stance, css, {
          fit,
        });
        let { live } = await browser.evaluate(`window.draw(${JSON.stringify({ body: 'partial', css, view, values: { breath: 1 } })})`);
        assert.equal(bottomGap(live, view), 0, `standing, ${fit}, dpr ${dpr}, box ${box}`);
      }
    }
    for (let box of BOXES) {
      let css = {
        width: box[0],
        height: box[1],
      };
      for (let values of POSES) {
        let label = `dpr ${dpr}, box ${box}, pose ${JSON.stringify(values)}`;
        for (let region of anchored) {
          let view = standing(region, box);
          let { live, plain } = await browser.evaluate(`window.draw(${JSON.stringify({ body: 'partial', css, view, values })})`);
          assert.equal(bottomGap(live, view), 0, `partial body, ${label}`);
          if (values.breath) assert.ok(bottomGap(plain, view) > 0, `without the cut a gap opens: ${label}`);
        }
        for (let [body, regions] of [['full', [whole, ...framed]], ['partial', framed]]) {
          for (let region of regions) {
            let view = standing(region, box);
            let { same } = await browser.evaluate(`window.draw(${JSON.stringify({ body, css, view, values })})`);
            assert.ok(same, `${body} body unchanged in ${JSON.stringify(region)}, ${label}`);
          }
        }
      }
    }
  }
  assert.deepEqual(browser.errors, []);
});
