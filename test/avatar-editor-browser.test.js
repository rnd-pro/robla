// Browser check of the production viewer in headless Chrome, driven over the DevTools protocol with Node's own
// WebSocket. Skipped when no Chrome is found (set CHROME_PATH) or Node has no WebSocket.

import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

import { startEditorServer } from '../src/production/editor-server.js';
import { makeCharacter } from './helpers/character.js';

const CHROME_CANDIDATES = [
  process.env.CHROME_PATH,
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
  '/usr/bin/chromium-browser',
].filter(Boolean);

const CHROME = CHROME_CANDIDATES.find((path) => existsSync(path));

/**
 * @param {() => Promise<unknown> | unknown} probe
 * @param {string} what
 * @param {number} [timeoutMs]
 */
async function waitFor(probe, what, timeoutMs = 15000) {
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
 */
async function launchChrome(profile) {
  let chrome = spawn(CHROME, [
    '--headless=new',
    '--disable-gpu',
    '--no-first-run',
    '--no-default-browser-check',
    `--user-data-dir=${profile}`,
    '--remote-debugging-port=0',
    '--window-size=1400,900',
    'about:blank',
  ], { stdio: 'ignore' });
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
      chrome.kill();
      return exited;
    },
  };
}

test('the viewer loads a workspace, switches variants and modes, and draws the layer', { skip: !CHROME || typeof WebSocket === 'undefined' }, async () => {
  let folder = makeCharacter();
  let profile = mkdtempSync(join(tmpdir(), 'robla-chrome-'));
  let { server, url } = await startEditorServer(folder);
  let browser = await launchChrome(profile);
  try {
    let workspace = JSON.parse(readFileSync(join(folder, 'avatar.workspace.json'), 'utf8'));
    let [shown, other] = [workspace.slots.head.selected, Object.keys(workspace.slots.head.variants).find((id) => id !== workspace.slots.head.selected)];
    await browser.send('Page.navigate', { url });
    let heading = (selector) => browser.evaluate(`document.querySelector('robla-avatar-editor ${selector}')?.textContent ?? ''`);
    await waitFor(async () => (await heading('h1')) === 'fixture', 'the workspace name');
    await waitFor(async () => (await heading('aside h2')).includes(`head / ${shown}`), 'the head passport');

    let painted = () => browser.evaluate(`(() => {
      let canvas = document.querySelector('robla-layer-viewport canvas');
      if (!canvas.width) return 0;
      let data = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data;
      let opaque = 0;
      for (let i = 3; i < data.length; i += 4) if (data[i]) opaque += 1;
      return opaque;
    })()`);
    await waitFor(painted, 'a drawn layer');

    await browser.evaluate(`(() => {
      let tree = document.querySelector('sn-tree-view');
      tree.expandAncestors('head/${other}');
      [...tree.querySelectorAll('.sn-tree-row')].find((row) => row.textContent.includes('${other}')).click();
    })()`);
    await waitFor(async () => (await heading('aside h2')).includes(`head / ${other}`), 'the switched variant');

    await browser.evaluate(`document.querySelector('sn-segmented-control [value="flip"]').click()`);
    assert.equal(await browser.evaluate(`document.querySelector('robla-layer-viewport').getAttribute('mode')`), 'flip');
    await browser.evaluate(`document.querySelector('sn-segmented-control [value="layer"]').click()`);
    await waitFor(painted, 'the layer alone');
    assert.equal(await browser.evaluate(`Boolean(document.querySelector('sn-segmented-control [value="live"]'))`), false);
    assert.deepEqual(browser.errors, []);
  } finally {
    await browser.close();
    server.close();
    rmSync(folder, {
      recursive: true,
      force: true,
    });
    rmSync(profile, {
      recursive: true,
      force: true,
    });
  }
});
