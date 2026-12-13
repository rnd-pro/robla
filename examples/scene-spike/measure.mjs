// Measures the Clay Forest spike in headless Chrome on the machine's GPU: frame intervals and CPU time per frame over
// the camera dolly at three viewports, a run that waits for the GPU each frame, the start on an emulated Fast 4G link,
// the still without WebGL2, heap, textures and transfer. Prepare the assets first (prepare.mjs).
//   node examples/scene-spike/measure.mjs --port <server> --debug-port <devtools> --profile <empty dir> --out <dir>
// `--page runtime.html` measures the same scene played by robla/scene instead of the spike's compositor.
import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

import { launchChrome, waitFor } from '../../test/helpers/chrome.js';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const { values: options } = parseArgs({
  options: {
    port: { type: 'string' },
    'debug-port': { type: 'string' },
    profile: { type: 'string' },
    out: { type: 'string' },
    seconds: {
      type: 'string',
      default: '22',
    },
    page: {
      type: 'string',
      default: 'index.html',
    },
  },
});
const SECONDS = Number(options.seconds);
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

mkdirSync(options.out, { recursive: true });
const server = spawn(process.execPath, [join(ROOT, 'avatars/tools/serve.mjs'), options.port], { stdio: 'ignore' });
const pids = [`server ${server.pid}`];
const origin = `http://127.0.0.1:${options.port}`;
const page = `${origin}/examples/scene-spike/${options.page}`;
const shotName = options.page === 'index.html' ? 'spike' : options.page.replace(/\.html$/u, '');
let chrome = null;
const results = {
  measuredAt: new Date().toISOString(),
  page: options.page,
  seconds: SECONDS,
  viewports: [],
};

async function open(url) {
  // The page in front forgets its scene first, so nothing is read from it while the next one loads.
  await chrome.evaluate(`delete document.documentElement.dataset.ready; window.sceneSpike = null; location.href = ${JSON.stringify(url)}`);
  await waitFor(() => chrome.evaluate('document.documentElement.dataset.ready'), `the spike at ${url}`, 60000);
}

const pageFacts = `(() => {
  let gl = window.sceneSpike?.gl;
  let info = gl?.getExtension('WEBGL_debug_renderer_info');
  let resources = performance.getEntriesByType('resource').concat(performance.getEntriesByType('navigation'));
  return {
    ready: document.documentElement.dataset.ready,
    renderer: info ? gl.getParameter(info.UNMASKED_RENDERER_WEBGL) : null,
    vendor: info ? gl.getParameter(info.UNMASKED_VENDOR_WEBGL) : null,
    version: gl?.getParameter(gl.VERSION) ?? null,
    buffer: gl ? [gl.drawingBufferWidth, gl.drawingBufferHeight] : null,
    textures: window.sceneSpike?.textures ?? [],
    textureBytes: window.sceneSpike?.textureBytes() ?? 0,
    firstFrameAt: window.sceneSpike?.stats.firstFrameAt ?? null,
    transfer: resources.map((entry) => ({ name: entry.name.replace(location.origin, ''), transferSize: entry.transferSize, encodedBodySize: entry.encodedBodySize })),
  };
})()`;

async function measure(viewport, query = '') {
  await chrome.send('Emulation.setDeviceMetricsOverride', viewport);
  await open(`${page}${query}`);
  await new Promise((resolve) => setTimeout(resolve, 2000));
  await chrome.evaluate('window.sceneSpike.reset()');
  await new Promise((resolve) => setTimeout(resolve, SECONDS * 1000));
  let stats = await chrome.evaluate('({ intervals: window.sceneSpike.stats.intervals, cpu: window.sceneSpike.stats.cpu })');
  let facts = await chrome.evaluate(pageFacts);
  let heap = (await chrome.send('Runtime.getHeapUsage')).result;
  let [width, height] = facts.buffer;
  return {
    viewport,
    query,
    frames: stats.intervals.length,
    fps: round(stats.intervals.length / (stats.intervals.reduce((sum, value) => sum + value, 0) / 1000)),
    frameIntervalMs: summary(stats.intervals),
    cpuMsPerFrame: summary(stats.cpu),
    heap: {
      usedBytes: heap.usedSize,
      totalBytes: heap.totalSize,
    },
    gpuMemoryEstimateBytes: {
      textures: Math.round(facts.textureBytes),
      drawingBuffer: width * height * 4 * 2,
      avatarMaskBuffer: width * height * 4,
    },
    ...facts,
  };
}

try {
  await waitFor(() => fetch(page).then((response) => response.ok, () => false), 'the static server');
  chrome = await launchChrome(options.profile, {
    webgl: 'gpu',
    debugPort: Number(options['debug-port']),
    args: [
      '--use-mock-keychain',
      '--password-store=basic',
    ],
  });
  pids.push(`chrome ${chrome.pid}`);
  for (let viewport of VIEWPORTS) {
    let run = await measure(viewport);
    results.viewports.push(run);
    let shot = await chrome.send('Page.captureScreenshot', { format: 'png' });
    writeFileSync(join(options.out, `${shotName}-${viewport.name}.png`), Buffer.from(shot.result.data, 'base64'));
    console.log(`${viewport.name}: ${run.fps} fps, interval p95 ${run.frameIntervalMs.p95} ms, cpu p95 ${run.cpuMsPerFrame.p95} ms, ${run.renderer}`);
  }
  let synced = await measure(VIEWPORTS[0], '?sync');
  results.gpuWaitDesktop = {
    note: 'each frame ends with a 1-pixel read, so its CPU time includes waiting for the GPU to finish the frame',
    frameIntervalMs: synced.frameIntervalMs,
    cpuMsPerFrame: synced.cpuMsPerFrame,
    fps: synced.fps,
  };
  console.log(`desktop, waiting for the GPU: cpu p95 ${synced.cpuMsPerFrame.p95} ms`);

  await chrome.send('Network.enable');
  await chrome.send('Network.setCacheDisabled', { cacheDisabled: true });
  await chrome.send('Network.emulateNetworkConditions', FAST_4G);
  results.fast4g = {
    conditions: FAST_4G,
    runs: [],
  };
  for (let viewport of [VIEWPORTS[1], VIEWPORTS[0]]) {
    await chrome.send('Emulation.setDeviceMetricsOverride', viewport);
    await open(`${page}?fast4g=${viewport.name}`);
    await waitFor(() => chrome.evaluate('window.sceneSpike?.stats.firstFrameAt'), 'the first frame', 60000);
    let facts = await chrome.evaluate(pageFacts);
    results.fast4g.runs.push({
      viewport: viewport.name,
      firstFrameMs: round(facts.firstFrameAt),
      transferBytes: facts.transfer.reduce((sum, entry) => sum + entry.transferSize, 0),
      transfer: facts.transfer,
    });
    console.log(`fast 4G ${viewport.name}: first frame at ${round(facts.firstFrameAt)} ms`);
  }
  await chrome.send('Network.emulateNetworkConditions', {
    offline: false,
    latency: 0,
    downloadThroughput: -1,
    uploadThroughput: -1,
  });

  await chrome.send('Page.enable');
  let { result: script } = await chrome.send('Page.addScriptToEvaluateOnNewDocument', {
    source: `{ let get = HTMLCanvasElement.prototype.getContext; HTMLCanvasElement.prototype.getContext = function (kind, ...rest) { return kind === 'webgl2' ? null : get.call(this, kind, ...rest); }; }`,
  });
  await open(`${page}?nowebgl2`);
  results.withoutWebgl2 = await chrome.evaluate(`({ ready: document.documentElement.dataset.ready, still: document.querySelector('img')?.complete ?? false })`);
  await chrome.send('Page.removeScriptToEvaluateOnNewDocument', { identifier: script.identifier });
  console.log(`without WebGL2: ${results.withoutWebgl2.ready}`);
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
