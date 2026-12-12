// Browser check of the editor's tour checks (stage S8): an agent links a tour with its WebMCP tool, the person runs
// the checks in the Tours panel and waives a finding there. Skipped when no Chrome is found (set CHROME_PATH) or Node
// has no WebSocket.

import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

import { startEditorServer } from '../src/production/editor-server.js';
import { makeCharacter } from './helpers/character.js';
import { CHROME, launchChrome, waitFor } from './helpers/chrome.js';
import { makeTour } from './helpers/tour.js';

test('the Tours panel runs the tour checks of a tour an agent linked, and a person waives a finding there', { skip: !CHROME || typeof WebSocket === 'undefined' }, async (t) => {
  let folder = makeCharacter();
  let tour = makeTour();
  let profile = mkdtempSync(join(tmpdir(), 'robla-chrome-'));
  let { server, url } = await startEditorServer(folder, { person: 'owner' });
  t.after(() => server.close());
  let browser = await launchChrome(profile);
  let tool = (name, input = {}) => browser.evaluate(`Promise.resolve()
    .then(() => navigator.modelContext.tools.get('${name}').execute(${JSON.stringify(input)}))
    .then((result) => (result?.isError ? { error: result.content[0].text } : { result }), (error) => ({ error: error.message }))`);
  let rows = () => browser.evaluate(`[...document.querySelectorAll('robla-editor-tours li')].map((row) => row.textContent.replace(/\\s+/g, ' ').trim())`);
  let press = (text, row = '') => browser.evaluate(`(() => {
    let panel = document.querySelector('robla-editor-tours');
    let scope = ${JSON.stringify(row)} ? [...panel.querySelectorAll('li')].find((item) => item.textContent.includes(${JSON.stringify(row)})) : panel;
    [...scope.querySelectorAll('sn-button')].find((button) => button.textContent.trim() === ${JSON.stringify(text)}).click();
  })()`);
  try {
    await browser.send('Page.enable');
    await browser.send('Page.addScriptToEvaluateOnNewDocument', {
      source: `Object.defineProperty(navigator, 'modelContext', {
        configurable: true,
        value: {
          tools: new Map(),
          registerTool(descriptor) {
            this.tools.set(descriptor.name, descriptor);
          },
        },
      });`,
    });
    await browser.send('Page.navigate', { url });
    await waitFor(() => browser.evaluate(`navigator.modelContext.tools.has('robla_tour_link') && navigator.modelContext.tools.has('robla_ui_state')`), 'the tour tools');
    assert.equal(await browser.evaluate(`navigator.modelContext.tools.get('robla_tour_check').annotations.readOnlyHint`), true);

    let linked = await tool('robla_tour_link', { scenes: tour });
    assert.equal(linked.error, undefined, linked.error);
    let ui = (await tool('robla_ui_workspace_select', { workspace: 'tour' })).result;
    assert.ok(ui.panels.some((panel) => panel.panelType === 'tours'));
    await waitFor(async () => (await rows()).some((row) => row.includes(tour)), 'the linked tour');

    await press('Run tour checks');
    let short = 'tour.rhythm.short';
    await waitFor(async () => (await rows()).some((row) => row.includes(short) && row.startsWith('blocking')), 'a blocking finding');
    assert.ok((await rows()).some((row) => row.includes(tour) && row.includes('3 scenes')), 'the tour summary');

    await browser.evaluate(`(() => {
      let input = document.querySelector('robla-editor-tours h3 + sn-field input');
      input.value = 'the tour ends on it';
    })()`);
    await press('Waive', short);
    await waitFor(async () => (await rows()).some((row) => row.includes(short) && row.startsWith('waived')), 'the waived finding');

    let checked = (await tool('robla_tour_check')).result;
    assert.equal(checked.tours[0].results.find((result) => result.check === `check/${short}`).waivedBy, 'dec-001');
    assert.equal(checked.blocking, 0);
    assert.deepEqual(browser.errors, []);
  } finally {
    await browser.close();
    for (let path of [folder, tour, profile]) {
      rmSync(path, {
        recursive: true,
        force: true,
        maxRetries: 10,
        retryDelay: 100,
      });
    }
  }
});
