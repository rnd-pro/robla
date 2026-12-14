// Headless Chrome for browser checks, driven over the DevTools protocol with Node's own WebSocket. `CHROME` is null
// when no Chrome is found (set CHROME_PATH).

import { spawn } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const CHROME_CANDIDATES = [
  process.env.CHROME_PATH,
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
  '/usr/bin/chromium-browser',
].filter(Boolean);

export const CHROME = CHROME_CANDIDATES.find((path) => existsSync(path)) ?? null;

/** The longest a single DevTools command (an evaluated expression included) may take. */
const COMMAND_TIMEOUT_MS = 60000;
/** How long Chrome gets to end on SIGTERM before it is killed. */
const STOP_TIMEOUT_MS = 5000;

/**
 * @param {() => Promise<unknown> | unknown} probe
 * @param {string} what
 * @param {number} [timeoutMs]
 */
export async function waitFor(probe, what, timeoutMs = 15000) {
  let deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    let value = await probe();
    if (value) return value;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error(`timed out waiting for ${what}`);
}

/**
 * Rejects when `promise` has not settled in `timeoutMs`, so a browser that stops answering fails the check instead of
 * keeping it (and its test file) waiting forever.
 *
 * @template T
 * @param {Promise<T>} promise
 * @param {number} timeoutMs
 * @param {string} what
 * @returns {Promise<T>}
 */
function within(promise, timeoutMs, what) {
  let timer;
  let timeout = new Promise((resolve, reject) => {
    timer = setTimeout(() => reject(new Error(`no answer in ${timeoutMs / 1000} s: ${what}`)), timeoutMs);
  });
  return Promise.race([
    promise,
    timeout,
  ]).finally(() => clearTimeout(timer));
}

/**
 * Headless Chrome with one page, and a minimal DevTools protocol client for it. Chrome is ended again when it fails to
 * start, so a failed launch leaves no process that keeps the test file running.
 *
 * @param {string} profile
 * @param {{ webgl?: boolean | 'gpu', debugPort?: number, args?: string[] }} [options] `webgl` renders WebGL in
 *   software (SwiftShader), for the live avatar, or with `'gpu'` on the machine's GPU (ANGLE on Metal on macOS), for
 *   frame timing; `debugPort` is the DevTools port (default: any free one); `args` are more Chrome switches
 */
export async function launchChrome(profile, { webgl = false, debugPort = 0, args = [] } = {}) {
  let rendering = {
    gpu: [
      '--enable-gpu',
      '--ignore-gpu-blocklist',
      ...(process.platform === 'darwin' ? ['--use-angle=metal'] : []),
    ],
    software: [
      '--use-angle=swiftshader',
      '--enable-unsafe-swiftshader',
    ],
    none: ['--disable-gpu'],
  };
  let chrome = spawn(CHROME, [
    '--headless=new',
    ...rendering[webgl === 'gpu' ? 'gpu' : webgl ? 'software' : 'none'],
    '--no-first-run',
    '--no-default-browser-check',
    // Silent: a check reads sound by its events and data, never through the speakers.
    '--mute-audio',
    `--user-data-dir=${profile}`,
    `--remote-debugging-port=${debugPort}`,
    '--window-size=1400,900',
    ...args,
    'about:blank',
  ], {
    stdio: 'ignore',
    // Its own process group, with the helpers Chrome starts, so close() ends them all.
    detached: true,
  });
  // Listened for from the start: a Chrome that exits early has no exit event left for close() to wait on.
  let exited = new Promise((resolve) => chrome.once('exit', resolve));
  let signal = (name) => {
    try {
      process.kill(-chrome.pid, name);
    } catch {
      chrome.kill(name);
    }
  };
  let stop = async () => {
    // A helper that outlives the browser keeps writing to the profile, and removing the profile then fails.
    signal('SIGTERM');
    await within(exited, STOP_TIMEOUT_MS, 'Chrome ending on SIGTERM').catch(() => signal('SIGKILL'));
    await exited;
  };
  let socket;
  try {
    let port = debugPort;
    if (!port) {
      // Chrome names the free port it took in this file; a port given to it is known already.
      let portFile = join(profile, 'DevToolsActivePort');
      await waitFor(() => existsSync(portFile) && readFileSync(portFile, 'utf8').includes('\n'), 'DevToolsActivePort');
      port = readFileSync(portFile, 'utf8').split('\n')[0];
    }
    let page = await waitFor(async () => {
      // A given port may not listen yet.
      let targets = await fetch(`http://127.0.0.1:${port}/json/list`, { signal: AbortSignal.timeout(COMMAND_TIMEOUT_MS) })
        .then((response) => response.json(), () => []);
      return targets.find((target) => target.type === 'page');
    }, 'a page target');
    socket = new WebSocket(page.webSocketDebuggerUrl);
    await within(new Promise((resolve, reject) => {
      socket.onopen = resolve;
      socket.onerror = reject;
    }), COMMAND_TIMEOUT_MS, 'the DevTools connection');
  } catch (error) {
    socket?.close();
    await stop();
    throw error;
  }
  let nextId = 1;
  /** @type {Map<number, { resolve: (message: any) => void, reject: (error: Error) => void }>} */
  let pending = new Map();
  let errors = [];
  socket.onmessage = ({ data }) => {
    let message = JSON.parse(data);
    if (message.id) {
      pending.get(message.id)?.resolve(message);
      pending.delete(message.id);
    } else if (message.method === 'Runtime.exceptionThrown') {
      errors.push(message.params.exceptionDetails.exception?.description ?? message.params.exceptionDetails.text);
    } else if (message.method === 'Log.entryAdded' && message.params.entry.level === 'error') {
      errors.push(`${message.params.entry.text} ${message.params.entry.url ?? ''}`);
    }
  };
  socket.onclose = () => {
    for (let { reject } of pending.values()) reject(new Error('the DevTools connection closed'));
    pending.clear();
  };
  let send = (method, params = {}) => {
    let id = nextId++;
    let answer = new Promise((resolve, reject) => {
      pending.set(id, {
        resolve,
        reject,
      });
    });
    socket.send(JSON.stringify({
      id,
      method,
      params,
    }));
    let what = method === 'Runtime.evaluate' ? `${method} ${params.expression.slice(0, 160)}` : method;
    return within(answer, COMMAND_TIMEOUT_MS, what).finally(() => pending.delete(id));
  };
  let evaluate = async (expression) => {
    let { result } = await send('Runtime.evaluate', {
      expression,
      awaitPromise: true,
      returnByValue: true,
    });
    return result?.result?.value;
  };
  await send('Runtime.enable');
  await send('Log.enable');
  return {
    pid: chrome.pid,
    send,
    evaluate,
    errors,
    close: () => {
      socket.close();
      return stop();
    },
  };
}
