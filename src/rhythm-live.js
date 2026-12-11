/**
 * The rhythm of a tour as the page really plays it: its scroll boxes are watched frame by frame in headless Chrome, so
 * a page that jumps, or scrolls against the presenter, is reported. The static analysis (`rhythm.js`) cannot see this:
 * it reads only the scenes.
 *
 * The page keeps the narrated tour it created in `window.tour` (`createNarratedTour`).
 */
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import process from 'node:process';
import { setTimeout as wait } from 'node:timers/promises';

export const SCROLL_RULES = Object.freeze({
  /** A frame that moves a box further than this share of its height, and `minPx`, is a jump if the motion stops there. */
  jumpShare: 0.25,
  minPx: 64,
  /** A flicked page slows down gradually: its next frame keeps at least this share of the speed. */
  glideShare: 0.5,
  /** A longer frame is a stalled page, which says nothing about how the page moves. */
  frameMs: 100,
  /** Frames closer than this belong to one movement. */
  gapMs: 120,
  /** A movement back this soon after one the other way is a bounce. */
  bounceMs: 1500,
});

/**
 * @param {Array<{ t: number, dt: number, d: number, view: number, box: string, turn: string | null }>} frames every
 *   frame in which a scroll box moved: its time, the length of the frame, the distance, the box's height and name,
 *   and the tour's turn
 * @returns {{ movements: number, faults: Array<{ kind: 'jump' | 'bounce', box: string, turn: string | null, px: number }> }}
 */
export function findScrollFaults(frames, rules = SCROLL_RULES) {
  let faults = [];
  let movements = [];
  let open = new Map();
  let carriesOn = (frame, index) => {
    let next = frames.slice(index + 1).find(({ box }) => box === frame.box);
    return next && next.t - frame.t <= rules.gapMs && next.d / next.dt / (frame.d / frame.dt) >= rules.glideShare;
  };
  for (let [index, frame] of frames.entries()) {
    let fast = frame.dt <= rules.frameMs && Math.abs(frame.d) > Math.max(rules.minPx, frame.view * rules.jumpShare);
    if (fast && !carriesOn(frame, index)) {
      faults.push({ kind: 'jump', box: frame.box, turn: frame.turn, px: Math.round(frame.d) });
    }
    let movement = open.get(frame.box);
    if (movement && frame.t - movement.end <= rules.gapMs && Math.sign(frame.d) === Math.sign(movement.px)) {
      movement.end = frame.t;
      movement.px += frame.d;
      continue;
    }
    movement = { box: frame.box, turn: frame.turn, start: frame.t, end: frame.t, px: frame.d, before: movement };
    open.set(frame.box, movement);
    movements.push(movement);
  }
  for (let { before, box, turn, start, px } of movements) {
    if (!before || Math.sign(before.px) === Math.sign(px) || start - before.end > rules.bounceMs) continue;
    if (Math.min(Math.abs(px), Math.abs(before.px)) <= rules.minPx) continue;
    faults.push({ kind: 'bounce', box, turn, px: Math.round(px) });
  }
  return { movements: movements.length, faults };
}

export function formatScrollReport({ movements, faults }) {
  let lines = faults.map(({ kind, box, turn, px }) => (kind === 'jump'
    ? `  [important] jump at turn ${turn}: ${box} moved ${px}px in one frame`
    : `  [important] bounce at turn ${turn}: ${box} moved ${px}px back right after moving the other way`));
  let head = faults.length ? `Scroll motion: ${faults.length} fault(s)` : 'Scroll motion: OK';
  return `${[`${head} (${movements} movements)`, ...lines].join('\n')}\n`;
}

/** Records, in the page, every frame in which a scroll box moves. */
function watchPage() {
  window.roblaScroll = [];
  let known = new Map();
  let boxes = [];
  let listed = -Infinity;
  let last = performance.now();
  let scrolls = (element) => element.scrollHeight > element.clientHeight + 1
    && (element === document.scrollingElement || /auto|scroll/.test(getComputedStyle(element).overflowY));
  // Sampled once every animation callback of the frame has run: a way read in the middle of the callbacks is the way
  // of the frame before, set against the length of this one.
  let sample = (now) => {
    if (now - listed > 500) {
      boxes = [document.scrollingElement, ...document.querySelectorAll('body *')].filter(scrolls);
      listed = now;
    }
    for (let element of boxes) {
      let top = element.scrollTop;
      let before = known.get(element);
      if (before !== undefined && Math.abs(top - before) > 0.5) {
        window.roblaScroll.push({
          t: now, dt: now - last, d: top - before, view: element.clientHeight,
          box: element.id ? `#${element.id}` : element.tagName.toLowerCase(),
          turn: window.tour.getSpeechClock()?.turnId ?? null,
        });
      }
      known.set(element, top);
    }
    last = now;
  };
  let tick = (now) => {
    setTimeout(sample, 0, now);
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}

const CHROME_PATHS = [
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
  '/usr/bin/chromium-browser',
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
];

export async function openChrome({ chrome, width, height }) {
  let binary = chrome || process.env.CHROME || CHROME_PATHS.find((path) => existsSync(path));
  if (!binary) throw new Error('Chrome not found: pass --chrome <path> or set CHROME');
  if (!globalThis.WebSocket) throw new Error('Watching a page needs Node.js with a global WebSocket (22 or newer)');
  let profile = await mkdtemp(join(tmpdir(), 'robla-rhythm-'));
  let child = spawn(binary, [
    '--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profile}`, `--window-size=${width},${height}`, '--mute-audio', '--autoplay-policy=no-user-gesture-required', '--no-first-run', '--enable-unsafe-swiftshader',
    'about:blank',
  ], { stdio: ['ignore', 'ignore', 'pipe'] });
  let close = async () => {
    if (child.exitCode === null) {
      let gone = new Promise((resolve) => child.once('exit', resolve));
      child.kill();
      await gone;
    }
    await rm(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  };
  try {
    let endpoint = await new Promise((resolve, reject) => {
      let text = '';
      child.stderr.on('data', (data) => {
        text += data;
        let found = /DevTools listening on (ws:\/\/\S+)/.exec(text);
        if (found) resolve(found[1]);
      });
      child.once('error', reject);
      child.once('exit', () => reject(new Error('Chrome closed before it could be watched')));
    });
    let socket = new WebSocket(endpoint);
    await new Promise((resolve, reject) => {
      socket.addEventListener('open', resolve, { once: true });
      socket.addEventListener('error', () => reject(new Error('Chrome refused the connection')), { once: true });
    });
    let pending = new Map();
    let count = 0;
    socket.addEventListener('message', ({ data }) => {
      let message = JSON.parse(data);
      let call = pending.get(message.id);
      if (!call) return;
      pending.delete(message.id);
      if (message.error) call.reject(new Error(message.error.message));
      else call.resolve(message.result);
    });
    let send = (method, params = {}, sessionId) => new Promise((resolve, reject) => {
      count += 1;
      pending.set(count, { resolve, reject });
      socket.send(JSON.stringify({ id: count, method, params, sessionId }));
    });
    return { send, close };
  } catch (error) {
    await close();
    throw error;
  }
}

/**
 * Plays the tour of a page from its start to its end and reports how the page scrolled, in a viewport of the size given.
 *
 * @param {{ page: string, width?: number, height?: number, rate?: number, chrome?: string, timeoutMs?: number }} options
 */
export async function watchTourScroll({ page, width = 1280, height = 720, rate = 2, chrome, timeoutMs = 600_000 }) {
  let browser = await openChrome({ chrome, width, height });
  try {
    let { targetId } = await browser.send('Target.createTarget', { url: 'about:blank' });
    let { sessionId } = await browser.send('Target.attachToTarget', { targetId, flatten: true });
    await browser.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false }, sessionId);
    await browser.send('Page.navigate', { url: page }, sessionId);
    let evaluate = async (expression) => {
      let { result, exceptionDetails } = await browser.send('Runtime.evaluate', { expression, returnByValue: true }, sessionId);
      if (exceptionDetails) throw new Error(exceptionDetails.exception?.description ?? exceptionDetails.text);
      return result.value;
    };
    let deadline = Date.now() + timeoutMs;
    let until = async (expression, what) => {
      while (!(await evaluate(expression))) {
        if (Date.now() > deadline) throw new Error(`Timed out waiting for ${what}`);
        await wait(500);
      }
    };
    await until('Boolean(window.tour?.player)', 'window.tour on the page');
    // A loading screen may still cover the page for a moment after the tour exists.
    await wait(1000);
    await evaluate(`(${watchPage})(); window.tour.player.setRate(${Number(rate)}); window.tour.player.play(); true`);
    await until('(({ playing, position, duration }) => !playing && position >= duration - 250)(window.tour.player.state())', 'the end of the tour');
    return findScrollFaults(await evaluate('window.roblaScroll'));
  } finally {
    await browser.close();
  }
}
