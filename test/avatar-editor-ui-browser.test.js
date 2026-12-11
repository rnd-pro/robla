// Browser checks of the editor's interface tools (WebMCP), driven as an agent drives them: through a model context
// that records the tools the page registers. Skipped when no Chrome is found (set CHROME_PATH) or Node has no
// WebSocket.

import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

import { startEditorServer } from '../src/production/editor-server.js';
import { makeCharacter } from './helpers/character.js';
import { CHROME, launchChrome, waitFor } from './helpers/chrome.js';

test('an agent arranges, scales, inspects, drives and captures the editor through its interface tools', { skip: !CHROME || typeof WebSocket === 'undefined' }, async () => {
  let folder = makeCharacter();
  let file = join(folder, 'avatar.workspace.json');
  let profile = mkdtempSync(join(tmpdir(), 'robla-chrome-'));
  let { server, url } = await startEditorServer(folder, { person: 'owner' });
  // Chrome accepts the capture of its own tab without the picker; a person's click still has to ask for it.
  let browser = await launchChrome(profile, { args: ['--auto-accept-this-tab-capture'] });
  let tool = async (name, input = {}) => {
    let reply = await browser.evaluate(`Promise.resolve()
      .then(() => navigator.modelContext.tools.get('${name}').execute(${JSON.stringify(input)}))
      .then((result) => ({ result }), (error) => ({ error: error.message }))`);
    return reply;
  };
  let state = async () => (await tool('robla_ui_state')).result;
  let panelOf = (ui, type) => ui.panels.find((panel) => panel.panelType === type);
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
      });
      window.confirm = () => {
        window.asked = true;
        return true;
      };`,
    });
    await browser.send('Page.navigate', { url });
    await waitFor(() => browser.evaluate(`navigator.modelContext.tools.has('robla_ui_capture')`), 'the interface tools');
    assert.equal(await browser.evaluate(`navigator.modelContext.tools.get('robla_ui_state').annotations.readOnlyHint`), true);
    assert.equal(await browser.evaluate(`navigator.modelContext.tools.get('robla_ui_layout_set').annotations.readOnlyHint`), false);
    await waitFor(() => browser.evaluate(`document.querySelector('robla-editor-passport h2')?.textContent.includes('head /')`), 'the head passport');

    let ui = await state();
    assert.equal(ui.workspace, 'overview', 'a first visit opens the first workspace');
    assert.ok(ui.workspaces.some((workspace) => workspace.id === 'settings'));
    let tab = ui.tabs.find((entry) => entry.active).id;

    // Workspaces change the panels and keep the folder in front.
    let rig = (await tool('robla_ui_workspace_select', { workspace: 'rig' })).result;
    assert.equal(rig.workspace, 'rig');
    assert.equal(rig.tabs.find((entry) => entry.active).id, tab);
    assert.ok(panelOf(rig, 'inspector') && !panelOf(rig, 'stages'));
    assert.equal(await browser.evaluate(`document.querySelector('layout-sidebar').$.activeSection`), 'rig');
    assert.match((await tool('robla_ui_workspace_select', { workspace: 'nope' })).error, /no workspace nope/);

    // An arrangement is kept per workspace until it is reset.
    let split = rig.splits[0];
    let resized = (await tool('robla_ui_layout_set', { action: 'resize', splitId: split.splitId, ratio: 0.4 })).result;
    assert.equal(resized.splits[0].ratio, 0.4);
    await tool('robla_ui_workspace_select', { workspace: 'overview' });
    assert.equal((await tool('robla_ui_workspace_select', { workspace: 'rig' })).result.splits[0].ratio, 0.4);
    let viewport = panelOf(rig, 'viewport').panelId;
    assert.equal(panelOf((await tool('robla_ui_layout_set', { action: 'fullscreen', panelId: viewport })).result, 'viewport').fullscreen, true);
    assert.equal(panelOf((await tool('robla_ui_layout_set', { action: 'fullscreen', panelType: 'viewport' })).result, 'viewport').fullscreen, false);
    let opened = (await tool('robla_ui_layout_set', { action: 'open', panelType: 'snapshots', direction: 'vertical' })).result;
    assert.ok(panelOf(opened, 'snapshots'));
    assert.ok(!panelOf((await tool('robla_ui_layout_set', { action: 'close', panelType: 'snapshots' })).result, 'snapshots'));
    assert.equal((await tool('robla_ui_layout_set', { action: 'reset' })).result.splits[0].ratio, split.ratio);

    // Scales: the theme's type and density, and the viewport zoom.
    let scaled = (await tool('robla_ui_scale_set', { type: 110, density: 90, viewport: 2 })).result;
    assert.deepEqual(scaled, {
      type: 110,
      density: 90,
      viewport: 2,
    });
    assert.equal(await browser.evaluate(`document.querySelector('cascade-theme-widget').state.type`), 110);
    assert.equal(await browser.evaluate(`document.querySelector('robla-editor-viewport .stage').style.getPropertyValue('--view-scale')`), '2');
    await tool('robla_ui_scale_set', { type: 100, density: 100, viewport: 1 });

    // Inspect and act: a view button of the viewport, found and clicked as an agent.
    let inspected = (await tool('robla_ui_inspect', { panelType: 'viewport' })).result;
    let flip = inspected.elements.find((element) => element.text === 'A/B flip');
    assert.equal(flip.state.checked, 'false');
    let flipped = (await tool('robla_ui_interact', { selector: flip.selector, action: 'click' })).result;
    assert.equal(flipped.state.checked, 'true');
    assert.equal(await browser.evaluate(`document.querySelector('robla-layer-viewport').getAttribute('mode')`), 'flip');

    // The viewport canvas at the source's resolution, without any permission.
    let shot = (await tool('robla_ui_capture', { target: 'viewport' })).result;
    assert.match(shot.dataUrl, /^data:image\/png;base64,/);
    assert.equal(shot.width, await browser.evaluate(`document.querySelector('robla-layer-viewport canvas').width`));
    assert.match((await tool('robla_ui_capture', { target: 'page' })).error, /tab capture is off/);

    // An agent clicking a person's button is still an agent: the waiver stays proposed, and no dialog asks.
    let waiver = (await tool('robla_decision_waive', { check: 'layer.alpha-noise', reason: 'invisible on the stage' })).result;
    await tool('robla_ui_workspace_select', { workspace: 'overview' });
    let confirm = await waitFor(async () => (await tool('robla_ui_inspect', { panelType: 'passport' })).result.elements
      .find((element) => element.text === 'Confirm'), 'the confirm button');
    await tool('robla_ui_interact', { selector: confirm.selector, action: 'click' });
    await waitFor(() => browser.evaluate(`document.querySelector('robla-avatar-editor > header small').textContent.includes('person')`), 'the refusal');
    let decision = JSON.parse(readFileSync(file, 'utf8')).decisions.find((entry) => entry.id === waiver);
    assert.equal(decision.state, 'proposed');
    assert.equal(await browser.evaluate('window.asked ?? false'), false);

    // Tab screenshots after a person allows them in Settings (here a trusted click over the DevTools protocol).
    await tool('robla_ui_workspace_select', { workspace: 'settings' });
    let allow = await browser.evaluate(`(() => {
      let rect = [...document.querySelectorAll('robla-editor-settings sn-button')].find((button) => !button.hidden).getBoundingClientRect();
      return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 };
    })()`);
    for (let type of ['mousePressed', 'mouseReleased']) {
      await browser.send('Input.dispatchMouseEvent', { type, ...allow, button: 'left', clickCount: 1 });
    }
    await waitFor(async () => (await state()).tabCapture, 'tab capture');
    let page = (await tool('robla_ui_capture', { target: 'page' })).result;
    assert.ok(page.width > 0 && page.height > 0);
    let sidebar = (await tool('robla_ui_capture', { target: 'element', selector: 'layout-sidebar' })).result;
    assert.ok(sidebar.width < page.width);
    assert.deepEqual(browser.errors.filter((error) => !error.includes('403 (Forbidden)')), []);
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
