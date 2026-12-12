import assert from 'node:assert/strict';
import { test } from 'node:test';
import { packAvatar } from '../src/avatar/pack.js';
import { decodePng, encodePng } from '../src/avatar/png.js';

/** An RGBA image of `size` with a filled disc of radius `r` at (cx, cy). */
function disc(size, cx, cy, r, colour) {
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      if ((x + 0.5 - cx) ** 2 + (y + 0.5 - cy) ** 2 <= r * r) data.set(colour, 4 * (y * size + x));
    }
  }
  return { width: size, height: size, data };
}

test('a PNG survives encoding and decoding byte for byte', () => {
  const image = disc(37, 18, 18, 12, [200, 40, 90, 128]);
  image.data[3] = 7;
  assert.deepEqual(decodePng(encodePng(image)), image);
});

test('a packed layer is cropped to its alpha, its mesh covers every visible pixel and skips empty corners', () => {
  const rig = {
    schemaVersion: 'robla-avatar-v2', id: 't', name: 't', canvas: { width: 100, height: 100 },
    atlas: { file: 'atlas.svg', width: 10, height: 10 },
    parameters: [{ id: 'eyes.open', min: 0, max: 1, default: 1 }],
    nodes: [{ id: 'root', type: 'bone', pivot: [0, 0], axes: [], keyforms: [[0, 0, 0, 1, 1]] }],
    layers: [{ id: 'eye', parent: 'root', order: 0, mesh: { grid: { cols: 1, rows: 1 } }, rect: [0, 0, 10, 10],
      frames: { default: [0, 0, 10, 10], closed: [0, 0, 10, 10] }, frameSwitch: { parameter: 'eyes.open', steps: [[0, 'closed'], [0.5, 'default']] } }],
  };
  const open = disc(200, 100, 90, 60, [20, 120, 200, 255]);
  const closed = disc(200, 100, 120, 20, [90, 50, 40, 255]);
  const { avatar, atlas } = packAvatar({ rig, skin: { eye: { default: open, closed } }, scale: 2, cellSize: 10 });
  const layer = avatar.layers[0];
  assert.equal(layer.rect, undefined);
  assert.deepEqual(layer.frames.default.slice(2), [120, 120], 'both frames share the union of their alpha');
  assert.deepEqual(layer.frames.closed.slice(2), [120, 120]);
  // Every visible pixel lies in a meshed cell: test each pixel centre against the cells' rectangles (canvas units).
  const { vertices, triangles } = layer.mesh;
  const cells = [];
  for (let i = 0; i < triangles.length; i += 2) {
    const xs = triangles[i].map((v) => vertices[v][0]);
    const ys = triangles[i].map((v) => vertices[v][1]);
    cells.push([Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)]);
  }
  for (const image of [open, closed]) {
    for (let p = 0; p < 200 * 200; p += 1) {
      if (!image.data[4 * p + 3]) continue;
      const x = ((p % 200) + 0.5) / 2;
      const y = (Math.floor(p / 200) + 0.5) / 2;
      assert.ok(cells.some(([x0, y0, x1, y1]) => x >= x0 && x <= x1 && y >= y0 && y <= y1), `pixel ${p} is outside the mesh`);
    }
  }
  assert.ok(triangles.length < 2 * 12 * 12, 'the corners of the bounds are not meshed');
  // The atlas holds the cropped pixels.
  const [fx, fy] = layer.frames.default;
  const centre = 4 * ((fy + 60) * atlas.width + fx + 60);
  assert.deepEqual([...atlas.data.subarray(centre, centre + 4)], [20, 120, 200, 255]);
});

test('an inner parallax layer gets vertex weights from its contrast: strands follow the offset, flat areas stay', () => {
  const rig = {
    schemaVersion: 'robla-avatar-v2', id: 't', name: 't', canvas: { width: 100, height: 100 },
    atlas: { file: 'atlas.svg', width: 10, height: 10 },
    parameters: [{ id: 'turn', min: 0, max: 1, default: 0 }],
    nodes: [{ id: 'root', type: 'bone', pivot: [0, 0], axes: [], keyforms: [[0, 0, 0, 1, 1]] }],
    parallax: [{ id: 'hair', axes: ['turn'], keyforms: [[0, 0], [3, 0]] }],
    layers: [{ id: 'hair', parent: 'root', order: 0, mesh: { grid: { cols: 1, rows: 1 } }, rect: [0, 0, 10, 10],
      frames: { default: [0, 0, 10, 10] }, parallax: { id: 'hair', root: [0, 1, 1] } }],
  };
  // vertical strands (4 px stripes) on the left half, one flat colour on the right
  const size = 200;
  const data = new Uint8Array(size * size * 4);
  for (let y = 10; y < 190; y += 1) {
    for (let x = 10; x < 190; x += 1) data.set(x < 100 && Math.floor(x / 4) % 2 ? [60, 30, 20, 255] : [180, 120, 90, 255], 4 * (y * size + x));
  }
  const { avatar } = packAvatar({ rig, skin: { hair: { default: { width: size, height: size, data } } }, scale: 2 });
  const { mesh, parallax } = avatar.layers[0];
  assert.equal(parallax.root, undefined);
  assert.equal(parallax.weights.length, mesh.vertices.length);
  const at = (x0, x1) => mesh.vertices.map(([x, y], i) => [x, y, parallax.weights[i]]).filter(([x, y]) => x >= x0 && x <= x1 && y >= 30 && y <= 70);
  assert.ok(at(15, 35).every(([, , w]) => w > 0.5), 'strands follow the offset');
  assert.ok(at(75, 90).every(([, , w]) => w < 0.2), 'a flat area barely moves');
});

test('an inner parallax layer can sample an explicit depth map instead of contrast', () => {
  const size = 100;
  const data = new Uint8Array(size * size * 4);
  const mapData = new Uint8Array(size * size * 4);
  for (let y = 10; y < 90; y += 1) {
    for (let x = 10; x < 90; x += 1) {
      data.set([180, 120, 90, 255], 4 * (y * size + x));
      const d = x < 50 ? 255 : 0;
      mapData.set([d, d, d, 255], 4 * (y * size + x));
    }
  }
  const rig = {
    schemaVersion: 'robla-avatar-v2', id: 'depth-test', name: 'Depth Test', canvas: { width: size, height: size },
    parameters: [{ id: 'turn', min: -1, max: 1, default: 0, keys: [-1, 1] }],
    nodes: [{ id: 'root', type: 'bone', pivot: [50, 50], axes: [], keyforms: [[0, 0, 0, 1, 1]] }],
    parallax: [{ id: 'head', axes: ['turn'], keyforms: [[0, 0], [4, 0]] }],
    layers: [{
      id: 'head', parent: 'root', order: 0, frames: { default: [0, 0, 10, 10] },
      parallax: { id: 'head', source: 'depth', map: { width: size, height: size, data: mapData }, root: [0, 0, 1] },
    }],
  };
  const { avatar } = packAvatar({ rig, skin: { head: { default: { width: size, height: size, data } } }, scale: 1 });
  const { mesh, parallax } = avatar.layers[0];
  const at = (x0, x1) => mesh.vertices.map(([x, y], i) => [x, y, parallax.weights[i]]).filter(([x, y]) => x >= x0 && x <= x1 && y >= 15 && y <= 85);
  assert.ok(at(15, 45).every(([, , w]) => w === 1), 'bright depth region gets full weight');
  assert.ok(at(55, 85).every(([, , w]) => w === 0), 'dark depth region stays pinned');
});

test('aligned packing starts every frame at a multiple of the alignment', () => {
  const rig = {
    schemaVersion: 'robla-avatar-v2', id: 't', name: 't', canvas: { width: 100, height: 100 },
    atlas: { file: 'atlas.svg', width: 10, height: 10 },
    parameters: [{ id: 'mouth.open', min: 0, max: 1, default: 0 }],
    nodes: [{ id: 'root', type: 'bone', pivot: [0, 0], axes: [], keyforms: [[0, 0, 0, 1, 1]] }],
    layers: [
      {
        id: 'head', parent: 'root', order: 0, mesh: { grid: { cols: 1, rows: 1 } }, rect: [0, 0, 100, 100],
        frames: { default: [0, 0, 10, 10], a: [0, 0, 10, 10] }, frameSwitch: { parameter: 'mouth.open', steps: [[0, 'default'], [0.5, 'a']] },
      },
      { id: 'dot', parent: 'root', order: 1, mesh: { grid: { cols: 1, rows: 1 } }, rect: [0, 0, 100, 100], frames: { default: [0, 0, 10, 10] } },
    ],
  };
  const skin = {
    head: {
      default: disc(100, 50, 50, 37, [200, 150, 120, 255]),
      a: disc(100, 50, 50, 37, [190, 140, 110, 255]),
    },
    dot: {
      default: disc(100, 20, 20, 5, [10, 10, 10, 255]),
    },
  };
  const { avatar } = packAvatar({ rig, skin, padding: 3, align: 8, atlasWidth: 256, cellSize: 10 });
  for (const layer of avatar.layers) {
    for (const [x, y] of Object.values(layer.frames)) assert.deepEqual([x % 8, y % 8], [0, 0], `${layer.id} at ${x}, ${y}`);
  }
});
