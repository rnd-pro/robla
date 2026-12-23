// What the owner's review of the combined editor found, checked in a browser: a blank scene folder says what it is
// (not loading, saved and checked at once), a 24 s scene opens fitted on its timeline with keys wide enough to
// choose and a zoom that is kept, and a packed layer chosen in the Layer view is what the viewport and the Passport
// show. Skipped when no Chrome is found (set CHROME_PATH) or Node has no WebSocket.

import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

import { startEditorServer } from '../src/production/editor-server.js';
import { addLiveAvatar, makeCharacter } from './helpers/character.js';
import { CHROME, waitFor } from './helpers/chrome.js';
import { ACTIVE, openEditorBrowser, shownTexts } from './helpers/editor-browser.js';

const SKIP = !CHROME || typeof WebSocket === 'undefined';

/**
 * @param {string[]} folders
 */
function removeAll(folders) {
  for (let folder of folders) {
    rmSync(folder, {
      recursive: true,
      force: true,
    });
  }
}

test('a blank scene folder shows no scene, no save and no check; then saved, unsaved, checked and outdated', { skip: SKIP }, async (t) => {
  let scene = mkdtempSync(join(tmpdir(), 'robla-scene-'));
  let profile = mkdtempSync(join(tmpdir(), 'robla-chrome-'));
  let editor = await startEditorServer([], {
    scenes: [scene],
    person: 'owner',
    port: Number(process.env.ROBLA_TEST_PORT) || 0,
  });
  t.after(() => editor.server.close());
  let { browser, open } = await openEditorBrowser(profile);
  let shown = async () => browser.evaluate(`({
    status: ${shownTexts('robla-scene-stage .status')},
    empty: ${shownTexts('robla-scene-stage sn-empty-state, robla-scene-layers sn-empty-state, robla-scene-timeline sn-empty-state')},
    tree: ${shownTexts('robla-scene-layers sn-tree-panel')},
    save: ${shownTexts('robla-scene-stage sn-button')},
    check: ${shownTexts('robla-scene-inspector .actions ~ p')},
  })`);
  let context = (key) => browser.evaluate(`${ACTIVE.scene}.then((s) => s.state.${key})`);
  try {
    await open(editor.url);
    await waitFor(async () => (await context('phase')) === 'empty', 'the empty folder');
    let blank = await shown();
    assert.deepEqual(blank.status, [], 'no save state without a scene');
    assert.deepEqual([...new Set(blank.empty)], ['No scene in this folder yet']);
    assert.deepEqual(blank.tree, [], 'no tree (and no "Loading workspace") without a scene');
    assert.deepEqual(blank.save, ['New scene']);
    assert.equal(await context('checkText'), '');
    assert.deepEqual(blank.check, [], 'no check message without a scene');

    await browser.evaluate(`${ACTIVE.scene}.then((s) => s.create())`);
    await waitFor(() => existsSync(join(scene, 'scene.json')), 'scene.json');
    await waitFor(async () => (await shown()).status[0] === 'Saved', 'the saved state');
    assert.equal(await context('checkText'), 'Not checked yet');
    assert.deepEqual((await shown()).check, ['Not checked yet'], 'only "Not checked yet" before a check');
    await browser.evaluate(`${ACTIVE.scene}.then((s) => s.setField('scene', 'durationMs', 12000))`);
    await waitFor(async () => (await shown()).status[0] === 'Unsaved changes', 'the unsaved state');
    await browser.evaluate(`${ACTIVE.scene}.then((s) => s.check())`);
    await waitFor(async () => ['checked'].includes(await context('checkState')), 'the check');
    let findings = await context('findings.length');
    assert.equal(await context('checkText'), findings ? '' : 'No findings');
    assert.deepEqual((await shown()).check, findings ? [] : ['No findings'], 'one check message after the check');
    await browser.evaluate(`${ACTIVE.scene}.then((s) => s.save())`);
    await waitFor(async () => (await shown()).status[0] === 'Saved', 'saved again');
    assert.equal(await context('checkText'), 'Checked before the last save: check again');
    assert.deepEqual((await shown()).check, ['Checked before the last save: check again']);
    assert.deepEqual(browser.errors, []);
  } finally {
    await browser.close();
    removeAll([scene, profile]);
  }
});

test('a 24 s scene opens fitted on its timeline, its short keys can be chosen, and a chosen zoom is kept', { skip: SKIP }, async (t) => {
  let scenes = [
    mkdtempSync(join(tmpdir(), 'robla-scene-')),
    mkdtempSync(join(tmpdir(), 'robla-scene-')),
  ];
  let profile = mkdtempSync(join(tmpdir(), 'robla-chrome-'));
  let editor = await startEditorServer([], {
    scenes,
    person: 'owner',
    port: Number(process.env.ROBLA_TEST_PORT) || 0,
  });
  t.after(() => editor.server.close());
  let { browser, open, selectTab } = await openEditorBrowser(profile);
  let timeline = () => browser.evaluate(`(() => {
    let element = document.querySelector('sn-timeline-editor');
    let viewport = element.ref.timelineScroll;
    return {
      zoom: element.$.zoomLabel,
      whole: viewport.clientWidth > 0 && viewport.scrollWidth <= viewport.clientWidth + 1,
      keys: [...element.querySelectorAll('.te-clip-hit')].map((hit) => Math.round(hit.getBoundingClientRect().width)),
      ruler: document.querySelector('robla-scene-timeline canvas.ruler').hidden === false,
      rulerOnTop: Number(getComputedStyle(document.querySelector('robla-scene-timeline canvas.ruler')).zIndex) > Number(getComputedStyle(element.querySelector('.te-ruler-canvas')).zIndex),
    };
  })()`);
  try {
    await open(editor.url);
    await browser.send('Emulation.setDeviceMetricsOverride', {
      width: 1440,
      height: 900,
      deviceScaleFactor: 1,
      mobile: false,
    });
    for (let index of [0, 1]) {
      await selectTab(new RegExp(scenes[index].split('/').at(-1)));
      await waitFor(() => browser.evaluate(`${ACTIVE.scene}.then((s) => s.state.phase === 'empty')`), 'the empty folder');
      await browser.evaluate(`${ACTIVE.scene}.then(async (s) => {
        await s.create();
        s.setField('scene', 'durationMs', 24000);
        for (let atMs of [1200, 2000, 9900, 11000]) {
          s.seek(atMs);
          s.setKeyAt('camera');
        }
        await s.save();
      })`);
    }
    await open(editor.url);
    await selectTab(new RegExp(scenes[0].split('/').at(-1)));
    let fitted = await waitFor(async () => {
      let state = await timeline();
      return state.whole && state.keys.length === 5 ? state : null;
    }, 'the whole scene on the timeline');
    assert.ok(fitted.keys.every((width) => width >= 14), `keys ${fitted.keys} px wide`);
    assert.ok(fitted.ruler, 'the ruler is drawn');
    assert.ok(fitted.rulerOnTop, 'our ruler paints over the library ruler');

    // A short key is chosen by a click on it: the playhead goes to its time.
    await browser.evaluate(`document.querySelectorAll('.te-clip-hit')[2].click()`);
    await waitFor(() => browser.evaluate(`${ACTIVE.scene}.then((s) => s.state.playheadMs === 2000 && s.state.selected === 'camera')`), 'the key at 2000 ms');

    // Zoomed in twice: kept across a scene tab switch and a workspace made again.
    await browser.evaluate(`(() => {
      let element = document.querySelector('sn-timeline-editor');
      element.querySelector('[data-action="zoom-in"]').click();
      element.querySelector('[data-action="zoom-in"]').click();
    })()`);
    let zoomed = (await timeline()).zoom;
    assert.notEqual(zoomed, fitted.zoom);
    await selectTab(new RegExp(scenes[1].split('/').at(-1)));
    await waitFor(async () => (await timeline()).whole, 'the other scene fitted');
    await selectTab(new RegExp(scenes[0].split('/').at(-1)));
    await waitFor(async () => (await timeline()).zoom === zoomed, `the zoom ${zoomed} kept`);
    assert.deepEqual(browser.errors, []);
  } finally {
    await browser.close();
    removeAll([...scenes, profile]);
  }
});

test('a packed layer chosen in the Layer view is what the viewport and the Passport show', { skip: SKIP }, async (t) => {
  let character = makeCharacter();
  addLiveAvatar(character);
  let profile = mkdtempSync(join(tmpdir(), 'robla-chrome-'));
  let editor = await startEditorServer(character, {
    person: 'owner',
    port: Number(process.env.ROBLA_TEST_PORT) || 0,
  });
  t.after(() => editor.server.close());
  let { browser, tool, open } = await openEditorBrowser(profile);
  let shown = () => browser.evaluate(`(() => {
    let viewport = document.querySelector('robla-layer-viewport');
    return {
      selected: document.querySelector('robla-editor-layers .sn-tree-row[aria-selected="true"]')?.getAttribute('aria-label') ?? '',
      selectedId: document.querySelector('robla-editor-layers [role="treeitem"][aria-selected="true"]')?.getAttribute('data-tree-id') ?? '',
      passport: document.querySelector('robla-editor-passport h2')?.textContent.trim(),
      packed: viewport.view?.packed ?? null,
      file: viewport.view?.layer.file ?? null,
      loading: viewport.hasAttribute('loading'),
      canvas: [viewport.ref.canvas.width, viewport.ref.canvas.height],
    };
  })()`);
  let click = (label) => browser.evaluate(`[...document.querySelectorAll('robla-editor-layers .sn-tree-row')]
    .find((row) => (row.getAttribute('aria-label') ?? '').startsWith(${JSON.stringify(label)}))?.click()`);
  try {
    await open(editor.url);
    await tool('robla_ui_workspace_select', {
      workspace: 'sources',
    });
    await waitFor(() => browser.evaluate(`document.querySelectorAll('robla-editor-layers .sn-tree-row').length > 2`), 'the layer tree');
    await browser.evaluate(`${ACTIVE.character}.then((s) => s.set({ mode: 'layer' }))`);
    await click('art.arm.l.front');
    let packed = await waitFor(async () => {
      let state = await shown();
      return state.packed && !state.loading ? state : null;
    }, 'the packed layer in view');
    assert.match(packed.selected, /^art\.arm\.l\.front/);
    assert.equal(packed.passport, 'art.arm.l.front (packed)');
    assert.equal(packed.packed, 'art.arm.l.front');
    assert.equal(packed.file, 'atlas.webp');
    assert.deepEqual(packed.canvas, [1024, 1536]);
    let drawn = await browser.evaluate(`(() => {
      let canvas = document.querySelector('robla-layer-viewport').ref.canvas;
      let pixel = canvas.getContext('2d').getImageData(756 + 99, 669 + 82, 1, 1).data;
      let corner = canvas.getContext('2d').getImageData(10, 10, 1, 1).data;
      return { inside: pixel[3], corner: corner[3] };
    })()`);
    assert.ok(drawn.inside > 0, 'the arm is drawn at its rest place');
    assert.equal(drawn.corner, 0, 'nothing else is drawn');

    // A source variant chosen next is in view again, with its Passport.
    await click('head');
    let source = await waitFor(async () => {
      let state = await shown();
      return !state.packed && state.passport?.startsWith('head') ? state : null;
    }, 'the head slot in view');
    assert.match(source.selectedId, /^slot:head\//, 'the selected row is a variant of the head slot');
    assert.deepEqual(browser.errors, []);
  } finally {
    await browser.close();
    removeAll([character, profile]);
  }
});
