// Browser checks of the production viewer and its inspector in headless Chrome. Skipped when no Chrome is found (set CHROME_PATH) or
// Node has no WebSocket.

import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

import { createOverrides } from '../src/avatar/overrides.js';
import { CHAIN_TUNING } from '../src/avatar/physics.js';
import { sha256Hex } from '../src/hash.js';
import { startEditorServer } from '../src/production/editor-server.js';
import { addLiveAvatar, makeCharacter } from './helpers/character.js';
import { CHROME, launchChrome, waitFor } from './helpers/chrome.js';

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
    await waitFor(async () => (await heading('aside section:not([hidden]) h2')).includes(`head / ${shown}`), 'the head passport');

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
    await waitFor(async () => (await heading('aside section:not([hidden]) h2')).includes(`head / ${other}`), 'the switched variant');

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

test('the inspector tunes the live avatar within bounds, checks the overrides and exports them', { skip: !CHROME || typeof WebSocket === 'undefined' }, async () => {
  let folder = makeCharacter();
  let avatar = addLiveAvatar(folder);
  let sha256 = sha256Hex(readFileSync(join(folder, 'out', 'avatar.json')));
  let steam = avatar.layers.find((layer) => layer.effect).id;
  writeFileSync(join(folder, 'out', 'overrides.json'), JSON.stringify({
    ...createOverrides(avatar, sha256),
    effects: {
      [steam]: {
        speed: 0.6,
      },
    },
  }));
  let profile = mkdtempSync(join(tmpdir(), 'robla-chrome-'));
  let { server, url } = await startEditorServer(folder);
  let browser = await launchChrome(profile, { webgl: true });
  let inspector = (expression) => browser.evaluate(`(() => {
    let inspector = document.querySelector('robla-avatar-inspector');
    let live = document.querySelector('robla-avatar');
    return ${expression};
  })()`);
  let slide = (path, value) => inspector(`(() => {
    let input = inspector.querySelector('sn-slider[name="${path}"] input');
    input.value = '${value}';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    return input.value;
  })()`);
  try {
    await browser.send('Page.navigate', { url });
    await waitFor(() => browser.evaluate(`Boolean(document.querySelector('sn-segmented-control [value="live"]'))`), 'the live mode');
    await browser.evaluate(`document.querySelector('sn-segmented-control [value="live"]').click()`);
    await waitFor(() => inspector('inspector.querySelectorAll("sn-slider").length > 0 && !inspector.closest("section").hidden'), 'the inspector rows', 30000);
    assert.equal(await inspector('JSON.stringify(inspector.overrides.effects)'), JSON.stringify({
      [steam]: {
        speed: 0.6,
      },
    }));

    let chain = avatar.physics[0].id;
    let input = await inspector(`inspector.querySelector('sn-slider[name="physics/${chain}/stiffness"] input').value`);
    assert.equal(Number(input), avatar.physics[0].chain.stiffness);
    assert.equal(await slide(`physics/${chain}/stiffness`, 999), String(CHAIN_TUNING.stiffness.max));
    assert.equal(await inspector(`inspector.overrides.physics['${chain}'].stiffness`), CHAIN_TUNING.stiffness.max);
    await waitFor(() => inspector('inspector.textContent.includes("No new findings") || inspector.textContent.includes("Findings the overrides add")'), 'the server check');

    await inspector(`inspector.querySelector('[value="moods"]').click()`);
    await inspector(`inspector.ref.mood.querySelector('[value="wrong"]').click()`);
    assert.equal(await inspector('live.getAttribute("mood")'), 'wrong');
    await slide('moods/wrong/brows.angle', 0.5);
    await waitFor(async () => Math.abs(await inspector('live.adapter.getRendererInfo().values["brows.angle"]') - 0.5) < 0.05, 'the tuned mood on the avatar');

    let refused = await inspector(`live.applyOverrides({ ...inspector.overrides, avatarSha256: '${'0'.repeat(64)}' })`);
    assert.equal(refused.valid, false);
    assert.match(refused.errors[0], /^avatar hash mismatch/);
    assert.equal(await inspector(`live.applyOverrides({ ...inspector.overrides, moods: { wrong: { roll: 3 } } }).errors[0]`), 'moods "wrong": roll must be a number in -0.5..0.5');

    let exported = await inspector(`new Promise((resolve) => {
      let create = URL.createObjectURL;
      URL.createObjectURL = (blob) => {
        URL.createObjectURL = create;
        blob.text().then(resolve);
        return create(blob);
      };
      inspector.querySelector('sn-button').click();
    })`);
    let file = JSON.parse(exported);
    assert.equal(file.avatarSha256, sha256);
    assert.equal(file.physics[chain].stiffness, CHAIN_TUNING.stiffness.max);
    assert.equal(file.moods.wrong['brows.angle'], 0.5);
    assert.equal(file.effects[steam].speed, 0.6);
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

test('the editor writes through its buttons and its WebMCP tools; an agent\'s waiver waits for a person', { skip: !CHROME || typeof WebSocket === 'undefined' }, async () => {
  let folder = makeCharacter();
  let file = join(folder, 'avatar.workspace.json');
  let disk = () => JSON.parse(readFileSync(file, 'utf8'));
  let profile = mkdtempSync(join(tmpdir(), 'robla-chrome-'));
  let { server, url } = await startEditorServer(folder, { person: 'owner' });
  let browser = await launchChrome(profile);
  let tool = (name, input) => browser.evaluate(`navigator.modelContext.tools.get('${name}').execute(${JSON.stringify(input)})
    .then((result) => ({ result }), (error) => ({ error: error.message }))`);
  try {
    // A model context that records the tools the page registers, as a browser with WebMCP would hold them.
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
      window.confirm = () => true;`,
    });
    await browser.send('Page.navigate', { url });
    let names = await waitFor(async () => {
      let list = await browser.evaluate('[...navigator.modelContext.tools.keys()]');
      return list?.includes('robla_snapshot_take') && list;
    }, 'the registered tools');
    assert.ok(names.includes('robla_variant_select'));
    assert.ok(names.includes('robla_workspace_get'));
    assert.ok(!names.includes('robla_decision_grant'));
    assert.equal(await browser.evaluate(`typeof navigator.modelContext.tools.get('robla_variant_select').inputSchema.properties.slot`), 'object');

    let workspace = disk();
    let other = Object.keys(workspace.slots.head.variants).find((id) => id !== workspace.slots.head.selected);
    await waitFor(() => browser.evaluate(`document.querySelector('robla-avatar-editor aside section:not([hidden]) h2')?.textContent.includes('head /')`), 'the head passport');
    await browser.evaluate(`(() => {
      let tree = document.querySelector('sn-tree-view');
      tree.expandAncestors('head/${other}');
      [...tree.querySelectorAll('.sn-tree-row')].find((row) => row.textContent.includes('${other}')).click();
    })()`);
    await waitFor(() => browser.evaluate(`!document.querySelector('robla-avatar-editor aside section:not([hidden]) sn-button').hasAttribute('disabled')`), 'the use button');
    await browser.evaluate(`document.querySelector('robla-avatar-editor aside section:not([hidden]) sn-button').click()`);
    await waitFor(() => disk().slots.head.selected === other, 'the selection on disk');

    let snapshot = await tool('robla_snapshot_take', { label: 'from an agent' });
    assert.equal(snapshot.error, undefined);
    assert.equal(disk().snapshots.find((entry) => entry.id === snapshot.result).by, 'agent');
    await waitFor(() => browser.evaluate(`document.querySelector('robla-avatar-editor > footer').textContent.includes('from an agent')`), 'the snapshot in the page');
    let pin = `[...document.querySelectorAll('robla-avatar-editor > footer li')].find((row) => row.textContent.includes('from an agent')).querySelector('sn-button:not([hidden])')`;
    await browser.evaluate(`${pin}.click()`);
    await waitFor(() => disk().snapshots.find((entry) => entry.id === snapshot.result).pinned, 'the pinned snapshot');

    let waiver = await tool('robla_decision_waive', {
      check: 'layer.alpha-noise',
      reason: 'faint noise, invisible on the stage',
    });
    assert.equal(disk().decisions.find((entry) => entry.id === waiver.result).state, 'proposed');
    let confirm = `[...document.querySelectorAll('robla-avatar-editor aside sn-button')].find((button) => button.textContent.trim() === 'Confirm' && !button.hidden)`;
    await waitFor(() => browser.evaluate(`Boolean(${confirm})`), 'the confirm button');
    await browser.evaluate(`${confirm}.click()`);
    await waitFor(() => disk().decisions.find((entry) => entry.id === waiver.result).state === 'granted', 'the granted waiver');
    assert.equal(disk().decisions.find((entry) => entry.id === waiver.result).grantedBy, 'owner');

    let changed = disk();
    changed.name = 'changed by hand';
    writeFileSync(file, JSON.stringify(changed));
    let refused = await tool('robla_snapshot_take', {});
    assert.match(refused.error, /changed on disk/);
    assert.match(await browser.evaluate(`document.querySelector('robla-avatar-editor > header small').textContent`), /changed on disk/);
    assert.deepEqual(browser.errors.filter((error) => !error.includes('412 (Precondition Failed)')), []);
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
