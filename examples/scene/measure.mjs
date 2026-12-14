// Measures a scene played by <robla-scene> (index.html) in headless Chrome on the machine's GPU. Steps (`--steps`,
// comma separated, default all but `loop`):
//   frames   frame intervals and CPU time per frame at 1440x900 (pixel ratio 2), 390x844 and 844x390 (pixel ratio 3)
//   gpu      the desktop run again, each frame waiting for the GPU
//   fast4g   poster, first live frame and transfer per viewport on an emulated Fast 4G link, cache disabled
//   fallback the poster without WebGL2, per composition
//   still    reduced motion: two frames a second apart, both after the scene's early cues
//   line     how far a line's audio runs behind its cue (needs --voice), over three page loads
//   loop     a long desktop run (--loop-seconds, default 300) in windows of 30 s
//   node examples/scene/measure.mjs --port <server> --debug-port <devtools> --profile <empty dir> --out <dir>
//     [--src <scene.json path>] [--voice <manifest path>] [--project <compiled tour path>] [--sound] [--steps ...]
// With --sound the scene's own sound plays in the frame runs (started as soon as the page is live; Chrome is muted).
// Paths are served from the repository root by avatars/tools/serve.mjs, which this script starts on --port.
import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

import { decodePng } from '../../src/avatar/png.js';
import { launchChrome, waitFor } from '../../test/helpers/chrome.js';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const { values: options } = parseArgs({
  options: {
    port: { type: 'string' },
    'debug-port': { type: 'string' },
    profile: { type: 'string' },
    out: { type: 'string' },
    src: { type: 'string' },
    voice: { type: 'string' },
    project: { type: 'string' },
    sound: {
      type: 'boolean',
      default: false,
    },
    seconds: {
      type: 'string',
      default: '22',
    },
    'loop-seconds': {
      type: 'string',
      default: '300',
    },
    steps: {
      type: 'string',
      default: 'frames,gpu,fast4g,fallback,still,line',
    },
  },
});
const SECONDS = Number(options.seconds);
const STEPS = new Set(options.steps.split(','));
const VIEWPORTS = [
  {
    name: 'desktop-1440x900',
    width: 1440,
    height: 900,
    deviceScaleFactor: 2,
    mobile: false,
  },
  {
    name: 'portrait-390x844',
    width: 390,
    height: 844,
    deviceScaleFactor: 3,
    mobile: true,
  },
  {
    name: 'landscape-844x390',
    width: 844,
    height: 390,
    deviceScaleFactor: 3,
    mobile: true,
  },
];
/** Chrome DevTools' Fast 4G preset: 9 Mbit/s down and 1.5 Mbit/s up at 90%, 60 ms latency times 2.75. */
const FAST_4G = {
  offline: false,
  latency: 165,
  downloadThroughput: (9e6 / 8) * 0.9,
  uploadThroughput: (1.5e6 / 8) * 0.9,
};
const NO_THROTTLING = {
  offline: false,
  latency: 0,
  downloadThroughput: -1,
  uploadThroughput: -1,
};

const percentile = (values, share) => {
  if (!values.length) return null;
  let sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.ceil(share * sorted.length) - 1)];
};
const round = (value) => (value === null ? null : Math.round(value * 100) / 100);
const summary = (values) => ({
  count: values.length,
  p50: round(percentile(values, 0.5)),
  p95: round(percentile(values, 0.95)),
  max: round(Math.max(...values)),
});
const fps = (intervals) => round(intervals.length / (intervals.reduce((sum, value) => sum + value, 0) / 1000));
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

mkdirSync(options.out, { recursive: true });
const server = spawn(process.execPath, [join(ROOT, 'avatars/tools/serve.mjs'), options.port], { stdio: 'ignore' });
const pids = [`server ${server.pid}`];
const origin = `http://127.0.0.1:${options.port}`;
const query = new URLSearchParams();
for (let name of ['src', 'voice', 'project']) if (options[name]) query.set(name, options[name]);
if (options.sound) query.set('sound', '');
const pageUrl = (extra = '') => `${origin}/examples/scene/index.html?${query}${extra}`;
let chrome = null;
const results = {
  measuredAt: new Date().toISOString(),
  scene: options.src ?? 'examples/scene/scene.json',
  steps: [...STEPS],
};

async function open(viewport, url) {
  await chrome.send('Emulation.setDeviceMetricsOverride', viewport);
  // The page in front forgets its scene first, so nothing is read from it while the next one loads.
  await chrome.evaluate(`delete document.documentElement.dataset.ready; window.sceneMeasure = null; location.href = ${JSON.stringify(url)}`);
  await waitFor(() => chrome.evaluate('window.sceneMeasure && document.documentElement.dataset.ready'), `the scene at ${url}`, 120000);
}

const pageFacts = `(() => {
  let player = window.sceneMeasure.element.player;
  let gl = player?.gl;
  let info = gl?.getExtension('WEBGL_debug_renderer_info');
  let resources = performance.getEntriesByType('navigation').concat(performance.getEntriesByType('resource'));
  return {
    ready: document.documentElement.dataset.ready,
    composition: player?.composition() ?? null,
    renderer: info ? gl.getParameter(info.UNMASKED_RENDERER_WEBGL) : null,
    buffer: gl ? [gl.drawingBufferWidth, gl.drawingBufferHeight] : null,
    textures: player?.compositor.textures().list ?? [],
    textureBytes: player ? Math.round(player.compositor.textures().bytes) : 0,
    posterAt: window.sceneMeasure.stats.posterAt,
    liveAt: window.sceneMeasure.stats.liveAt,
    transfer: resources.map((entry) => ({
      name: entry.name.replace(location.origin, ''),
      transferSize: entry.transferSize,
      startTime: Math.round(entry.startTime),
      responseEnd: Math.round(entry.responseEnd),
    })),
  };
})()`;

async function run(viewport, seconds, extra = '') {
  await open(viewport, pageUrl(extra));
  if (options.sound) {
    await chrome.evaluate('window.sceneMeasure.element.unlockSound()');
    await waitFor(() => chrome.evaluate('window.sceneMeasure.element.player?.sound?.stats().loops.length > 0'), 'the scene sound', 30000);
  }
  await wait(2000);
  await chrome.evaluate('window.sceneMeasure.reset()');
  await wait(seconds * 1000);
  let stats = await chrome.evaluate('({ intervals: window.sceneMeasure.stats.intervals, cpu: window.sceneMeasure.stats.cpu })');
  let facts = await chrome.evaluate(pageFacts);
  let heap = (await chrome.send('Runtime.getHeapUsage')).result;
  let [width, height] = facts.buffer;
  return {
    viewport,
    frames: stats.intervals.length,
    fps: fps(stats.intervals),
    frameIntervalMs: summary(stats.intervals),
    cpuMsPerFrame: summary(stats.cpu),
    intervals: stats.intervals,
    heap: {
      usedBytes: heap.usedSize,
      totalBytes: heap.totalSize,
    },
    gpuMemoryEstimateBytes: {
      textures: facts.textureBytes,
      drawingBuffer: width * height * 4 * 2,
      avatarMaskBuffer: width * height * 4,
    },
    ...facts,
    sound: await chrome.evaluate('window.sceneMeasure.element.player?.sound?.stats() ?? null'),
    transfer: undefined,
  };
}

async function screenshot(name) {
  let shot = Buffer.from((await chrome.send('Page.captureScreenshot', { format: 'png' })).result.data, 'base64');
  writeFileSync(join(options.out, `${name}.png`), shot);
  return shot;
}

const STEP_RUNS = {
  async frames() {
    results.frames = [];
    for (let viewport of VIEWPORTS) {
      let measured = await run(viewport, SECONDS);
      results.frames.push({
        ...measured,
        intervals: undefined,
      });
      await screenshot(`frames-${viewport.name}`);
      console.log(`${viewport.name}: ${measured.fps} fps, interval p95 ${measured.frameIntervalMs.p95} ms, cpu p95 ${measured.cpuMsPerFrame.p95} ms, ${measured.composition}, ${measured.renderer}`);
    }
  },
  async gpu() {
    let measured = await run(VIEWPORTS[0], SECONDS, '&sync');
    results.gpuWaitDesktop = {
      note: 'each frame ends with a 1-pixel read, so its CPU time includes waiting for the GPU to finish the frame',
      fps: measured.fps,
      frameIntervalMs: measured.frameIntervalMs,
      cpuMsPerFrame: measured.cpuMsPerFrame,
    };
    console.log(`desktop, waiting for the GPU: cpu p95 ${measured.cpuMsPerFrame.p95} ms`);
  },
  async fast4g() {
    await chrome.send('Network.enable');
    await chrome.send('Network.setCacheDisabled', { cacheDisabled: true });
    results.fast4g = {
      conditions: FAST_4G,
      runs: [],
    };
    for (let viewport of VIEWPORTS) {
      await chrome.send('Network.emulateNetworkConditions', FAST_4G);
      await open(viewport, pageUrl(`&fast4g=${viewport.name}`));
      // The voice preload starts after the first frame; its bytes count once it has arrived.
      await wait(3000);
      let facts = await chrome.evaluate(pageFacts);
      let live = facts.transfer.filter((entry) => entry.startTime <= facts.liveAt);
      results.fast4g.runs.push({
        viewport: viewport.name,
        composition: facts.composition,
        posterMs: round(facts.posterAt),
        firstLiveFrameMs: round(facts.liveAt),
        requestsBeforeLive: live.length,
        transferBeforeLiveBytes: live.reduce((sum, entry) => sum + entry.transferSize, 0),
        transferBytes: facts.transfer.reduce((sum, entry) => sum + entry.transferSize, 0),
        transfer: facts.transfer,
      });
      console.log(`fast 4G ${viewport.name}: poster ${round(facts.posterAt)} ms, live ${round(facts.liveAt)} ms`);
      await chrome.send('Network.emulateNetworkConditions', NO_THROTTLING);
    }
    await chrome.send('Network.setCacheDisabled', { cacheDisabled: false });
  },
  async fallback() {
    let { result: script } = await chrome.send('Page.addScriptToEvaluateOnNewDocument', {
      source: `{ let get = HTMLCanvasElement.prototype.getContext; HTMLCanvasElement.prototype.getContext = function (kind, ...rest) { return kind === 'webgl2' ? null : get.call(this, kind, ...rest); }; }`,
    });
    results.withoutWebgl2 = [];
    for (let viewport of VIEWPORTS.slice(0, 2)) {
      await open(viewport, pageUrl('&nowebgl2'));
      await wait(500);
      let state = await chrome.evaluate(`(() => { let element = window.sceneMeasure.element; let img = element.querySelector('img'); return { ready: document.documentElement.dataset.ready, fallback: element.hasAttribute('fallback'), poster: img.currentSrc.split('/').slice(-2).join('/'), shown: img.complete && img.naturalWidth > 0 && !img.hidden }; })()`);
      await screenshot(`fallback-${viewport.name}`);
      results.withoutWebgl2.push({
        viewport: viewport.name,
        ...state,
      });
      console.log(`without WebGL2 ${viewport.name}: ${JSON.stringify(state)}`);
    }
    await chrome.send('Page.removeScriptToEvaluateOnNewDocument', { identifier: script.identifier });
  },
  async still() {
    results.reducedMotion = [];
    for (let viewport of VIEWPORTS.slice(0, 2)) {
      await open(viewport, pageUrl('&still'));
      let cues = await chrome.evaluate(`window.sceneMeasure.element.scene.cues.map((cue) => cue.atMs)`);
      // Both frames come after the cues that change the actors early in the scene, and before the next one.
      let after = Math.max(0, ...cues.filter((atMs) => atMs < 5000)) + 500;
      await waitFor(() => chrome.evaluate(`window.sceneMeasure.element.player.position() >= ${after}`), 'the early cues', 30000);
      let first = await chrome.evaluate('window.sceneMeasure.element.player.position()');
      let a = decodePng(await screenshot(`still-${viewport.name}-a`));
      await wait(1000);
      let second = await chrome.evaluate('window.sceneMeasure.element.player.position()');
      let b = decodePng(await screenshot(`still-${viewport.name}-b`));
      let differing = 0;
      for (let i = 0; i < a.data.length; i += 4) {
        if (a.data[i] !== b.data[i] || a.data[i + 1] !== b.data[i + 1] || a.data[i + 2] !== b.data[i + 2]) differing += 1;
      }
      results.reducedMotion.push({
        viewport: viewport.name,
        framesAtMs: [
          Math.round(first),
          Math.round(second),
        ],
        pixels: a.data.length / 4,
        differingPixels: differing,
      });
      console.log(`reduced motion ${viewport.name}: frames at ${Math.round(first)} and ${Math.round(second)} ms differ in ${differing} pixels`);
    }
  },
  async line() {
    if (!options.voice) throw new Error('the line step needs --voice');
    results.lines = [];
    for (let attempt = 0; attempt < 3; attempt += 1) {
      await open(VIEWPORTS[0], pageUrl(`&line=${attempt}`));
      let line = await waitFor(async () => {
        let entry = (await chrome.evaluate('window.sceneMeasure.lines'))[0];
        return entry?.behindMs.length > 30 ? entry : null;
      }, 'a line playing', 30000);
      await wait(2000);
      line = (await chrome.evaluate('window.sceneMeasure.lines'))[0];
      // The first samples of a clip can lag its output; the median of the rest is the steady offset.
      let steady = line.behindMs.slice(10);
      let local = line.src.startsWith('blob:');
      results.lines.push({
        cue: line.id,
        audioBehindCueMs: {
          p50: round(percentile(steady, 0.5)),
          min: round(Math.min(...steady)),
          max: round(Math.max(...steady)),
          samples: steady.length,
        },
        source: local ? 'preloaded (blob)' : 'network',
      });
      console.log(`line ${line.id}: audio ${round(percentile(steady, 0.5))} ms behind its cue (${local ? 'preloaded' : 'network'})`);
    }
  },
  async loop() {
    let seconds = Number(options['loop-seconds']);
    let measured = await run(VIEWPORTS[0], seconds);
    let windows = [];
    let elapsed = 0;
    let current = [];
    for (let interval of measured.intervals) {
      current.push(interval);
      elapsed += interval;
      if (elapsed >= 30000) {
        windows.push({
          fps: fps(current),
          p95: round(percentile(current, 0.95)),
          max: round(Math.max(...current)),
        });
        current = [];
        elapsed = 0;
      }
    }
    results.loop = {
      viewport: VIEWPORTS[0].name,
      seconds,
      fps: measured.fps,
      frameIntervalMs: measured.frameIntervalMs,
      cpuMsPerFrame: measured.cpuMsPerFrame,
      windows,
      heap: measured.heap,
    };
    await screenshot('loop-end-desktop-1440x900');
    console.log(`loop ${seconds} s: ${measured.fps} fps, interval p95 ${measured.frameIntervalMs.p95} ms, windows p95 ${windows.map((entry) => entry.p95).join(' ')}`);
  },
};

try {
  await waitFor(() => fetch(pageUrl()).then((response) => response.ok, () => false), 'the static server');
  chrome = await launchChrome(options.profile, {
    webgl: 'gpu',
    debugPort: Number(options['debug-port']),
    args: [
      '--use-mock-keychain',
      '--password-store=basic',
      '--autoplay-policy=no-user-gesture-required',
    ],
  });
  pids.push(`chrome ${chrome.pid}`);
  await chrome.send('Page.enable');
  for (let step of Object.keys(STEP_RUNS)) if (STEPS.has(step)) await STEP_RUNS[step]();
} catch (error) {
  results.failure = String(error);
  throw error;
} finally {
  results.pageErrors = chrome?.errors ?? [];
  await chrome?.close();
  server.kill();
  writeFileSync(join(options.out, 'pids.txt'), `${pids.join('\n')}\n`);
  writeFileSync(join(options.out, 'measurements.json'), `${JSON.stringify(results, null, 2)}\n`);
}
