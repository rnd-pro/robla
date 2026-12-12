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
 * Headless Chrome with one page, and a minimal DevTools protocol client for it.
 *
 * @param {string} profile
 * @param {{ webgl?: boolean, args?: string[] }} [options] `webgl` renders WebGL in software (SwiftShader), for the live
 *   avatar; `args` are more Chrome switches
 */
export async function launchChrome(profile, { webgl = false, args = [] } = {}) {
  let chrome = spawn(CHROME, [
    '--headless=new',
    ...(webgl ? ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] : ['--disable-gpu']),
    '--no-first-run',
    '--no-default-browser-check',
    `--user-data-dir=${profile}`,
    '--remote-debugging-port=0',
    '--window-size=1400,900',
    ...args,
    'about:blank',
  ], {
    stdio: 'ignore',
    // Its own process group, with the helpers Chrome starts, so close() ends them all.
    detached: true,
  });
  let portFile = join(profile, 'DevToolsActivePort');
  await waitFor(() => existsSync(portFile) && readFileSync(portFile, 'utf8').includes('\n'), 'DevToolsActivePort');
  let port = readFileSync(portFile, 'utf8').split('\n')[0];
  let page = await waitFor(async () => {
    let targets = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
    return targets.find((target) => target.type === 'page');
  }, 'a page target');
  let socket = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    socket.onopen = resolve;
    socket.onerror = reject;
  });
  let nextId = 1;
  let pending = new Map();
  let errors = [];
  socket.onmessage = ({ data }) => {
    let message = JSON.parse(data);
    if (message.id) {
      pending.get(message.id)?.(message);
      pending.delete(message.id);
    } else if (message.method === 'Runtime.exceptionThrown') {
      errors.push(message.params.exceptionDetails.exception?.description ?? message.params.exceptionDetails.text);
    } else if (message.method === 'Log.entryAdded' && message.params.entry.level === 'error') {
      errors.push(`${message.params.entry.text} ${message.params.entry.url ?? ''}`);
    }
  };
  let send = (method, params = {}) => new Promise((resolve) => {
    let id = nextId++;
    pending.set(id, resolve);
    socket.send(JSON.stringify({
      id,
      method,
      params,
    }));
  });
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
    send,
    evaluate,
    errors,
    close: () => {
      socket.close();
      let exited = new Promise((resolve) => chrome.once('exit', resolve));
      // A helper that outlives the browser keeps writing to the profile, and removing the profile then fails.
      try {
        process.kill(-chrome.pid, 'SIGTERM');
      } catch {
        chrome.kill();
      }
      return exited;
    },
  };
}
