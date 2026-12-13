import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { afterEach, test } from 'node:test';
import { createAvatarRenderer, createRig, createSkeletalAvatar } from '../src/avatar/index.js';

const example = JSON.parse(readFileSync(new URL('../examples/avatar/avatar.json', import.meta.url), 'utf8'));
const atlas = {
  width: example.atlas.width,
  height: example.atlas.height,
};

/** A canvas that records its listeners and refuses a second context. */
function fakeCanvas(width, height) {
  let listeners = new Map();
  return {
    width,
    height,
    clientWidth: width,
    clientHeight: height,
    contexts: 0,
    listeners,
    getContext() {
      this.contexts += 1;
      return null;
    },
    addEventListener: (type, listener) => listeners.set(type, listener),
    removeEventListener: (type) => listeners.delete(type),
  };
}

/** A WebGL2 stand-in that logs every call by name, for the context a scene host made on `canvas`. */
function recordingGl(canvas) {
  let log = [];
  let gl = new Proxy({}, {
    get(_, name) {
      if (name === 'canvas') return canvas;
      if (typeof name !== 'string') return undefined;
      if (/^[A-Z0-9_]+$/.test(name)) return name;
      return (...args) => {
        log.push(name === 'bindFramebuffer' ? `bindFramebuffer(${args[1] === null ? 'default' : 'offscreen'})` : name);
        if (name === 'getShaderParameter' || name === 'getProgramParameter') return true;
        if (name === 'checkFramebufferStatus') return 'FRAMEBUFFER_COMPLETE';
        if (name === 'getExtension') return null;
        if (name.startsWith('get') && name.endsWith('InfoLog')) return '';
        return {};
      };
    },
  });
  return {
    gl,
    log,
  };
}

/** Whether a logged frame clears the host's drawing buffer, rather than an offscreen mask buffer of its own. */
function clearsDefault(log) {
  let bound = 'default';
  return log.some((call) => {
    if (call.startsWith('bindFramebuffer(')) bound = call.slice('bindFramebuffer('.length, -1);
    return call === 'clear' && bound === 'default';
  });
}

let frames = [];

afterEach(() => {
  frames = [];
  delete globalThis.requestAnimationFrame;
  delete globalThis.cancelAnimationFrame;
});

function countFrames() {
  globalThis.requestAnimationFrame = (callback) => frames.push(callback);
  globalThis.cancelAnimationFrame = () => {};
}

test('a renderer on a shared context draws over the host without clearing and leaves the canvas size to it', () => {
  let canvas = fakeCanvas(1280, 720);
  let { gl, log } = recordingGl(canvas);
  let rig = createRig(example);
  let renderer = createAvatarRenderer({
    gl,
    rig,
    size: example.canvas,
    atlas,
  });
  log.length = 0;
  renderer.draw(rig.evaluate({}));
  assert.ok(log.includes('drawElements'), 'it draws its layers');
  assert.ok(!clearsDefault(log), 'it keeps what the host drew before it');
  renderer.resize(640, 360);
  assert.deepEqual([canvas.width, canvas.height], [1280, 720], 'the host sizes its own canvas');
  assert.equal(canvas.contexts, 0, 'it makes no context of its own');
  assert.ok(canvas.listeners.has('webglcontextrestored'), 'it rebuilds itself when the host canvas restores the context');
  renderer.dispose();
  assert.equal(canvas.listeners.size, 0, 'disposed, it stops listening to the host canvas');
});

test('a renderer with its own context still clears it and sizes its canvas', () => {
  let canvas = fakeCanvas(300, 300);
  let { gl, log } = recordingGl(canvas);
  canvas.getContext = () => gl;
  let rig = createRig(example);
  let renderer = createAvatarRenderer({
    canvas,
    rig,
    size: example.canvas,
    atlas,
  });
  renderer.draw(rig.evaluate({}));
  assert.ok(clearsDefault(log));
  renderer.resize(200, 100);
  assert.deepEqual([canvas.width, canvas.height], [200, 100]);
});

test('a hosted avatar runs no frame loop of its own and draws only when its host asks', () => {
  countFrames();
  let canvas = fakeCanvas(1280, 720);
  let { gl, log } = recordingGl(canvas);
  let avatar = createSkeletalAvatar({
    gl,
    avatar: example,
    atlas,
    reducedMotion: true,
  });
  assert.equal(frames.length, 0, 'no requestAnimationFrame');
  log.length = 0;
  avatar.setParameter('head.yaw', 0.5);
  avatar.setView({
    x: 0,
    y: 0,
    width: example.canvas.width,
    height: example.canvas.height,
  });
  assert.ok(!log.includes('drawElements'), 'a change waits for the host frame');
  avatar.drawFrame(16);
  assert.ok(log.includes('drawElements'));
  assert.ok(!clearsDefault(log));
  avatar.setBufferSize(640, 360);
  assert.deepEqual([canvas.width, canvas.height], [1280, 720]);
  assert.equal(avatar.getRendererInfo().values['head.yaw'], 0.5);
  avatar.dispose();
});

test('an avatar on its own canvas still runs its own frame loop and ignores the host calls', () => {
  countFrames();
  let canvas = fakeCanvas(300, 300);
  let { gl, log } = recordingGl(canvas);
  canvas.getContext = () => gl;
  let avatar = createSkeletalAvatar({
    canvas,
    avatar: example,
    atlas,
    reducedMotion: true,
  });
  assert.equal(frames.length, 1);
  log.length = 0;
  avatar.drawFrame(16);
  avatar.setBufferSize(10, 10);
  assert.deepEqual(log, []);
  avatar.dispose();
});
