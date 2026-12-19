// A person's Confirm in the Passport still writes at once with many editor tabs open in one browser. Each editor tab
// held a relay connection open, and a browser opens at most six to one server, so with six tabs or more every request
// of a tab waited for a free connection: the agent's proposed waiver never showed and Confirm did nothing. One tab
// holds the relay now and passes its news to the others. Skipped when no Chrome is found (set CHROME_PATH) or Node
// has no WebSocket.

import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

import { startEditorServer } from '../src/production/editor-server.js';
import { makeCharacter } from './helpers/character.js';
import { CHROME, launchChrome, waitFor } from './helpers/chrome.js';

/** More editor tabs than the six connections a browser opens to one server. */
const EXTRA_TABS = 6;

test('with seven editor tabs open, the first one shows an agent\'s waiver and a person\'s Confirm grants it at once', { skip: !CHROME || typeof WebSocket === 'undefined' }, async (t) => {
  let folder = makeCharacter();
  let file = join(folder, 'avatar.workspace.json');
  let profile = mkdtempSync(join(tmpdir(), 'robla-chrome-'));
  let { server, url } = await startEditorServer(folder, { person: 'owner' });
  t.after(() => server.close());
  let browser = await launchChrome(profile);
  let post = async (name, input, headers = {}) => (await fetch(`${url}api/${name}`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      ...headers,
    },
    body: JSON.stringify(input),
  })).json();
  try {
    await browser.send('Page.enable');
    await browser.send('Page.addScriptToEvaluateOnNewDocument', {
      source: 'window.confirm = () => true;',
    });
    await browser.send('Page.navigate', { url });
    await waitFor(() => browser.evaluate(`document.querySelector('robla-editor-passport h2')?.textContent.includes('head /')`), 'the head passport');
    let port = readFileSync(join(profile, 'DevToolsActivePort'), 'utf8').split('\n')[0];
    for (let index = 0; index < EXTRA_TABS; index += 1) {
      await fetch(`http://127.0.0.1:${port}/json/new?${encodeURIComponent(url)}`, { method: 'PUT' });
    }
    await waitFor(async () => {
      let pages = (await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()).filter((target) => target.type === 'page');
      return pages.length === EXTRA_TABS + 1;
    }, 'the other tabs');
    await new Promise((resolve) => setTimeout(resolve, 3000));
    await browser.send('Page.bringToFront');

    let { revision } = await post('workspace.get', {}, { 'x-robla-actor': 'agent' });
    let { result: waiver } = await post('decision.waive', { check: 'layer.alpha-noise', reason: 'invisible on the stage' }, {
      'x-robla-actor': 'agent',
      'if-match': revision,
    });
    let confirm = `[...document.querySelectorAll('robla-editor-passport sn-button')].find((el) => el.textContent.trim() === 'Confirm' && el.getBoundingClientRect().width)`;
    await waitFor(() => browser.evaluate(`Boolean(${confirm})`), 'the agent\'s waiver in the first tab', 5000);
    let at = await browser.evaluate(`(() => { let button = ${confirm}; button.scrollIntoView({ block: 'center' }); let rect = button.getBoundingClientRect(); return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 }; })()`);
    let clicked = Date.now();
    for (let type of ['mouseMoved', 'mousePressed', 'mouseReleased']) {
      await browser.send('Input.dispatchMouseEvent', { type, ...at, button: 'left', clickCount: 1 });
    }
    let state = () => JSON.parse(readFileSync(file, 'utf8')).decisions.find((entry) => entry.id === waiver).state;
    await waitFor(() => state() === 'granted', 'the grant', 3000);
    assert.ok(Date.now() - clicked < 3000);
  } finally {
    await browser.close();
    for (let path of [folder, profile]) {
      rmSync(path, {
        recursive: true,
        force: true,
      });
    }
  }
});
