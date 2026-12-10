// Checks that an engine change keeps published avatars as they are: two robla checkouts drive the same avatars
// through the same script (idle life, look-at, every mood, speech) with the same seeded random, frame by frame, and
// every frame must give the same parameter values and the same WebGL calls (a recording stub context, buffers
// compared by hash). An older checkout comes from `git worktree add --detach <dir> <commit>`.

import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const [oldDir, newDir, ...files] = process.argv.slice(2);
if (!oldDir || !newDir || !files.length) {
  throw new Error('Usage: node scripts/compare-avatar-engines.mjs <old robla dir> <new robla dir> <avatar.json>...');
}

function recordingGl(log) {
  let handles = 0;
  let serialize = (value) => {
    if (ArrayBuffer.isView(value)) return `#${createHash('sha1').update(Buffer.from(value.buffer, value.byteOffset, value.byteLength)).digest('hex').slice(0, 16)}`;
    if (value && typeof value === 'object') return value.__handle ?? 'obj';
    return String(value);
  };
  return new Proxy({}, {
    get(_, name) {
      if (typeof name !== 'string') return undefined;
      if (/^[A-Z0-9_]+$/.test(name)) return name;
      return (...args) => {
        log.push(`${name}(${args.map(serialize).join(',')})`);
        if (name === 'getShaderParameter' || name === 'getProgramParameter') return true;
        if (name === 'checkFramebufferStatus') return 'FRAMEBUFFER_COMPLETE';
        if (name === 'getExtension') return null;
        if (name.startsWith('get') && name.endsWith('InfoLog')) return '';
        handles += 1;
        return {
          __handle: `h${handles}`,
        };
      };
    },
  });
}

/** A seeded random, so the idle drift and blinks are the same in both runs. */
function seeded(seed) {
  let state = seed;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 2 ** 32;
  };
}

const WORDS = [
  {
    text: 'hello',
    startMs: 0,
    endMs: 400,
  },
  {
    text: 'robot',
    startMs: 450,
    endMs: 900,
  },
  {
    text: 'you',
    startMs: 1000,
    endMs: 1300,
  },
];

async function run(dir, file) {
  let { createSkeletalAvatar } = await import(pathToFileURL(resolve(dir, 'src/avatar/avatar.js')).href);
  let avatar = JSON.parse(readFileSync(file, 'utf8'));
  let queue = [];
  globalThis.requestAnimationFrame = (callback) => queue.push(callback);
  globalThis.cancelAnimationFrame = () => {};
  let log = [];
  let gl = recordingGl(log);
  let canvas = {
    clientWidth: 400,
    clientHeight: 600,
    getContext: () => gl,
    addEventListener: () => {},
    removeEventListener: () => {},
    width: 0,
    height: 0,
  };
  let adapter = createSkeletalAvatar({
    canvas,
    avatar,
    atlas: {
      width: avatar.atlas.width,
      height: avatar.atlas.height,
    },
    reducedMotion: false,
    random: seeded(7),
  });
  let frames = [];
  let speechAt = null;
  let script = {
    40: () => adapter.lookAt(0.5, -0.3),
    80: () => adapter.setState('happy'),
    110: () => adapter.setState('hint'),
    140: () => adapter.setState('wrong'),
    170: () => adapter.setState('listening'),
    200: () => {
      adapter.setState('speaking');
      speechAt = 200;
      adapter.setSpeechClock(() => ({
        playing: speechAt !== null,
        positionMs: (frameIndex - speechAt) * (1000 / 60),
        words: WORDS,
      }));
    },
    290: () => {
      speechAt = null;
      adapter.setState('idle');
      adapter.lookAt(-0.4, 0.2);
    },
  };
  let frameIndex = 0;
  for (; frameIndex < 340; frameIndex += 1) {
    script[frameIndex]?.();
    let callbacks = queue.splice(0);
    log.length = 0;
    for (let callback of callbacks) callback(1000 + frameIndex * (1000 / 60));
    frames.push({
      values: JSON.stringify(adapter.getRendererInfo().values),
      gl: createHash('sha1').update(log.join('\n')).digest('hex'),
      calls: log.length,
    });
  }
  adapter.dispose?.();
  return frames;
}

let failed = 0;
for (let file of files) {
  let before = await run(oldDir, file);
  let after = await run(newDir, file);
  let firstValues = before.findIndex((frame, i) => frame.values !== after[i].values);
  let firstGl = before.findIndex((frame, i) => frame.gl !== after[i].gl);
  let calls = before.reduce((sum, frame) => sum + frame.calls, 0);
  let same = firstValues < 0 && firstGl < 0;
  if (!same) failed += 1;
  console.log(`${same ? 'same' : 'DIFF'} ${file} frames ${before.length} gl calls ${calls}${firstValues >= 0 ? ` values differ from frame ${firstValues}` : ''}${firstGl >= 0 ? ` gl differs from frame ${firstGl}` : ''}`);
  if (firstValues >= 0) {
    let a = JSON.parse(before[firstValues].values);
    let b = JSON.parse(after[firstValues].values);
    console.log('  ', Object.keys({ ...a, ...b }).filter((k) => a[k] !== b[k]).map((k) => `${k}: ${a[k]} -> ${b[k]}`).slice(0, 6).join('; '));
  }
}
process.exitCode = failed ? 1 : 0;
