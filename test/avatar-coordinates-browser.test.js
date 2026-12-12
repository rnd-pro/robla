// Browser checks of an avatar's coordinates: wherever an avatar is placed and however it is scaled (letterboxed,
// off-centre, close up, small and large, device pixel ratio 1 to 3, lowered onto the bottom edge by its cut) and
// whatever pose it is in, the eyes the coordinate API gives are where the renderer draws them, the gaze and a cue aim
// from there, a partial-body avatar has no gap under it and a full-body one draws as without cuts.
// Skipped when no Chrome is found (set CHROME_PATH) or Node has no WebSocket.

import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';

import { encodePng } from '../src/avatar/png.js';
import { CUT_BOTTOM, EYES, bottomCutAvatar } from './helpers/bottom-cut.js';
import { CHROME, launchChrome, waitFor } from './helpers/chrome.js';

const ROOT = fileURLToPath(new URL('..', import.meta.url));

/** A page that draws an avatar one frame at a time and reads back where its eyes are drawn. */
const PAGE = `<!doctype html><meta charset="utf-8"><link rel="icon" href="data:,"><style>body { margin: 0; } canvas { display: block; position: absolute; left: 17px; top: 9px; }</style>
<script type="module">
  let frames = [];
  window.requestAnimationFrame = (callback) => frames.push(callback);
  window.cancelAnimationFrame = () => {};
  let { createSkeletalAvatar } = await import('/src/avatar/avatar.js');
  let { createAvatarRenderer } = await import('/src/avatar/renderer.js');
  let { createRig } = await import('/src/avatar/rig.js');
  let sources = {};
  let load = async ({ json, atlas: file }) => {
    if (!sources[json]) {
      let atlas = new Image();
      atlas.src = file;
      await atlas.decode();
      sources[json] = {
        avatar: await (await fetch(json)).json(),
        atlas,
      };
    }
    return sources[json];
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
  // The middle of the drawn pixels' bounds, in the viewport.
  let drawnMiddle = (canvas, pixels) => {
    let { width, height } = canvas;
    let bounds = { left: width, right: -1, top: height, bottom: -1 };
    for (let y = 0; y < height; y += 1) {
      for (let x = 0; x < width; x += 1) {
        if (pixels[4 * (y * width + x) + 3] <= 128) continue;
        bounds.left = Math.min(bounds.left, x);
        bounds.right = Math.max(bounds.right, x);
        bounds.top = Math.min(bounds.top, height - 1 - y);
        bounds.bottom = Math.max(bounds.bottom, height - 1 - y);
      }
    }
    if (bounds.right < 0) return null;
    let box = canvas.getBoundingClientRect();
    return {
      x: box.left + ((bounds.left + bounds.right + 1) / 2) * box.width / width,
      y: box.top + ((bounds.top + bounds.bottom + 1) / 2) * box.height / height,
    };
  };
  // The bounds of some layers' positions, in canvas units.
  let meshBounds = (outputs, ids) => {
    let xs = [];
    let ys = [];
    for (let out of outputs) {
      if (!ids.includes(out.id)) continue;
      for (let i = 0; i < out.positions.length; i += 2) {
        xs.push(out.positions[i]);
        ys.push(out.positions[i + 1]);
      }
    }
    return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
  };
  let run = (from, to) => {
    for (let time = from; time <= to; time += 100) {
      for (let callback of frames.splice(0)) callback(time);
    }
  };
  window.draw = async ({ source, eyeLayers, css, view, values, cue, compare }) => {
    let { avatar, atlas } = await load(source);
    let canvas = canvasOf(css);
    frames = [];
    let adapter = createSkeletalAvatar({ canvas, avatar, atlas, view, reducedMotion: true });
    for (let [id, value] of Object.entries(values)) adapter.setParameter(id, value);
    run(1000, 1000);
    let all = read(canvas);
    let pose = adapter.getRendererInfo().values;
    adapter.setHiddenLayers(avatar.layers.map((layer) => layer.id).filter((id) => !eyeLayers.includes(id)));
    run(1000, 1000);
    let drawn = drawnMiddle(canvas, read(canvas));
    let [left, top, right, bottom] = meshBounds(createRig(avatar).evaluate(pose), eyeLayers);
    let posed = adapter.toClient([(left + right) / 2, (top + bottom) / 2]);
    let corners = [adapter.toClient([left, top]), adapter.toClient([right, bottom])];
    let eyes = adapter.eyes();
    let box = canvas.getBoundingClientRect();
    let result = {
      // Eyes partly outside the canvas are not drawn whole.
      clipped: corners[0].x < box.left || corners[0].y < box.top || corners[1].x > box.right || corners[1].y > box.bottom,
      devicePx: box.width / canvas.width,
      unitPx: adapter.toClient([1, 0]).x - adapter.toClient([0, 0]).x,
      drawn,
      posed,
      eyes,
      aimAtEyes: adapter.aimAt(eyes),
    };
    // A cue on a point at a known aim: the eyes turn to it.
    if (cue) {
      let aim = { x: 0.4, y: -0.3 };
      let reach = {
        x: adapter.toClient([avatar.canvas.width, 0]).x - adapter.toClient([0, 0]).x,
        y: adapter.toClient([0, avatar.canvas.height]).y - adapter.toClient([0, 0]).y,
      };
      let point = { x: eyes.x + aim.x * 0.8 * reach.x, y: eyes.y + aim.y * 0.6 * reach.y };
      adapter.onCue({ rect: { left: point.x - 2, top: point.y - 2, width: 4, height: 4 } });
      run(1100, 2500);
      let steered = adapter.getRendererInfo().values;
      result.cue = { aim, aimAt: adapter.aimAt(point), gaze: { x: steered['gaze.x'], y: steered['gaze.y'] } };
    }
    adapter.setHiddenLayers([]);
    adapter.dispose();
    let rows = Math.min(canvas.height, 4);
    result.bottomRows = Array.from({ length: canvas.width * rows }, (_, i) => all[4 * i + 3]);
    result.width = canvas.width;
    if (!compare) return result;
    // The same pose without bottom cuts, for a full-body avatar.
    let plainCanvas = canvasOf(css);
    let rig = createRig(avatar);
    let renderer = createAvatarRenderer({ canvas: plainCanvas, rig, size: avatar.canvas, atlas, view });
    renderer.resize(canvas.width, canvas.height);
    renderer.draw(rig.evaluate(pose));
    let plain = read(plainCanvas);
    renderer.dispose();
    result.same = all.length === plain.length && all.every((value, index) => value === plain[index]);
    return result;
  };
</script>`;

const TYPES = {
  '.js': 'text/javascript',
  '.json': 'application/json',
  '.png': 'image/png',
  '.webp': 'image/webp',
};

/** The avatars: the packed fixtures and the shipped example avatars, partial and full body, at their smallest atlas. */
const SOURCES = {
  partial: {
    json: '/fixture/partial/avatar.json',
    atlas: '/fixture/partial/atlas.png',
    eyeLayers: ['eyes'],
    size: [200, 300],
    cut: true,
  },
  full: {
    json: '/fixture/full/avatar.json',
    atlas: '/fixture/full/atlas.png',
    eyeLayers: ['eyes'],
    size: [200, 300],
  },
  host: {
    json: '/examples/dialog-tour/assets/host/avatar.json',
    atlas: '/examples/dialog-tour/assets/host/atlas-640.webp',
    eyeLayers: ['eye.iris.r', 'eye.light.r', 'eye.iris.l', 'eye.light.l'],
    size: [512, 768],
    cut: true,
  },
  dino: {
    json: '/examples/dialog-tour/assets/dino/avatar.json',
    atlas: '/examples/dialog-tour/assets/dino/atlas-1024.webp',
    eyeLayers: ['art.eye.irises', 'art.eye.glints'],
    size: [1024, 1536],
  },
  rocker: {
    json: '/examples/dialog-tour/assets/rocker/avatar.json',
    atlas: '/examples/dialog-tour/assets/rocker/atlas-1024.webp',
    eyeLayers: ['art.eye.irises', 'art.eye.glints'],
    size: [1024, 1536],
  },
};

/**
 * Placements of an avatar of a size: the whole canvas, off-centre, a close-up of the head, and a region whose bottom
 * is a little under the fixture's cut, so the figure is lowered onto the edge.
 *
 * @param {number[]} size
 */
function regions([width, height]) {
  return {
    whole: {
      x: 0,
      y: 0,
      width,
      height,
    },
    offCentre: {
      x: -0.3 * width,
      y: 0.05 * height,
      width,
      height,
    },
    closeUp: {
      x: 0.2 * width,
      y: 0.05 * height,
      width: 0.6 * width,
      height: 0.45 * height,
    },
    lowered: {
      x: 0.05 * width,
      y: 0.1 * height,
      width: 0.9 * width,
      height: (CUT_BOTTOM + 9) / 300 * height - 0.1 * height,
    },
  };
}

/** CSS boxes: the size the page gives, letterboxed wide and tall, small and large with fractions (the large one at
 * device pixel ratio 1 only, to keep the software-rendered check short). */
const BOXES = [
  [240, 360],
  [600, 200.5],
  [150, 450],
  [700.5, 466.25],
];

const POSES = [
  {},
  { breath: 1, 'body.yaw': 1, 'head.yaw': 1 },
];

test('an avatar placed and scaled anywhere: its eyes, gaze and cues agree with its drawing; no bottom gap; full bodies unchanged', { skip: !CHROME || typeof WebSocket === 'undefined' }, async (t) => {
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
    if (body == null && /^\/(src|examples)\//u.test(path)) body = readFileSync(join(ROOT, path));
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

  let near = (a, b, tolerance, label) => {
    assert.ok(a && b, `${label}: ${JSON.stringify({ a, b })}`);
    assert.ok(Math.abs(a.x - b.x) <= tolerance && Math.abs(a.y - b.y) <= tolerance, `${label}: ${JSON.stringify({ a, b, tolerance })}`);
  };
  let lowered = 0;
  let seen = 0;
  let draws = 0;
  for (let dpr of [1, 2, 3]) {
    await browser.send('Emulation.setDeviceMetricsOverride', {
      width: 1000,
      height: 700,
      deviceScaleFactor: dpr,
      mobile: false,
    });
    await browser.send('Page.navigate', { url: `http://127.0.0.1:${server.address().port}/` });
    await waitFor(() => browser.evaluate('typeof window.draw === "function"'), 'the page');
    for (let [name, source] of Object.entries(SOURCES)) {
      for (let [kind, view] of Object.entries(regions(source.size))) {
        for (let box of BOXES.filter((_, index) => dpr === 1 || index < BOXES.length - 1)) {
          for (let values of POSES) {
            draws += 1;
            let label = `${name} ${kind}, dpr ${dpr}, box ${box}, pose ${JSON.stringify(values)}`;
            let css = {
              width: box[0],
              height: box[1],
            };
            let rest = !Object.keys(values).length;
            let cue = rest && box === BOXES[0];
            let compare = !source.cut;
            let result = await browser.evaluate(`window.draw(${JSON.stringify({ source, eyeLayers: source.eyeLayers, css, view, values, cue, compare })})`);
            // A pixel of filtering, or a canvas unit of the art's soft edge, at the edge of the drawn eyes.
            let tolerance = Math.max(1, 1.5 * result.devicePx, 1.5 * result.unitPx);
            if (!result.clipped) seen += 1;
            // One transform: the eyes of the pose, mapped by the API, are where the renderer draws them.
            if (!result.clipped) near(result.posed, result.drawn, tolerance, `posed eyes, ${label}`);
            if (rest && !result.clipped) near(result.eyes, result.drawn, tolerance, `eyes at rest, ${label}`);
            near(result.aimAtEyes, { x: 0, y: 0 }, 1e-9, `aim at the eyes, ${label}`);
            if (cue) {
              near(result.cue.aimAt, result.cue.aim, 1e-6, `aim at a cue, ${label}`);
              near(result.cue.gaze, result.cue.aim, 0.01, `gaze on a cue, ${label}`);
            }
            if (!source.cut) assert.ok(result.same, `full body drawn as without cuts, ${label}`);
            // The lowered region ends under the cut and fills the box's height: the cut stands on the
            // bottom edge, its bottom row solid across the middle of the canvas.
            if (source.cut && kind === 'lowered' && box[0] / box[1] >= view.width / view.height) {
              lowered += 1;
              let middle = Math.round(result.width / 2);
              assert.ok(result.bottomRows[middle] >= 250, `no gap under the cut, ${label}`);
            }
          }
        }
      }
    }
  }
  assert.ok(lowered > 0);
  assert.ok(seen > 0.6 * draws, `eyes drawn whole in ${seen} of ${draws} draws`);
  assert.deepEqual(browser.errors, []);
});
