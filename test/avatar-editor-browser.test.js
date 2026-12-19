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

test('the viewer loads a workspace, switches variants and modes, and draws the layer', { skip: !CHROME || typeof WebSocket === 'undefined' }, async (t) => {
  let folder = makeCharacter();
  let profile = mkdtempSync(join(tmpdir(), 'robla-chrome-'));
  let { server, url } = await startEditorServer(folder);
  t.after(() => server.close());
  let browser = await launchChrome(profile);
  try {
    let workspace = JSON.parse(readFileSync(join(folder, 'avatar.workspace.json'), 'utf8'));
    let [shown, other] = [workspace.slots.head.selected, Object.keys(workspace.slots.head.variants).find((id) => id !== workspace.slots.head.selected)];
    await browser.send('Page.navigate', { url });
    let text = (selector) => browser.evaluate(`document.querySelector('robla-avatar-editor ${selector}')?.textContent ?? ''`);
    await waitFor(async () => (await text('project-tabs')).includes('fixture'), 'the workspace tab');
    await waitFor(async () => (await text('robla-editor-passport h2')).includes(`head / ${shown}`), 'the head passport');
    assert.equal(await browser.evaluate(`document.querySelector('robla-editor-layers sn-empty-state').hidden`), false, 'the hint to pack a rig');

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
      let tree = document.querySelector('robla-editor-layers sn-tree-view');
      tree.expandAncestors('slot:head/${other}');
      document.querySelector('robla-editor-layers .sn-tree-row[data-tree-id="slot:head/${other}"] .sn-tree-label').click();
    })()`);
    await waitFor(async () => (await text('robla-editor-passport h2')).includes(`head / ${other}`), 'the switched variant');
    assert.equal(JSON.parse(readFileSync(join(folder, 'avatar.workspace.json'), 'utf8')).slots.head.selected, shown, 'choosing only previews');

    let mode = (value) => `document.querySelector('robla-editor-viewport sn-segmented-control [value="${value}"]')`;
    await browser.evaluate(`${mode('flip')}.click()`);
    assert.equal(await browser.evaluate(`document.querySelector('robla-layer-viewport').getAttribute('mode')`), 'flip');
    await browser.evaluate(`${mode('layer')}.click()`);
    await waitFor(painted, 'the layer alone');
    assert.equal(await browser.evaluate(`Boolean(${mode('live')} || ${mode('assembled')})`), false, 'no rig views without a packed rig');

    await browser.evaluate(`[...document.querySelectorAll('robla-editor-snapshots sn-list-item')].find((item) => item.textContent.includes('first')).querySelector('.sn-list-item').click()`);
    await waitFor(() => browser.evaluate(`document.querySelector('robla-editor-snapshots sn-list-item[selected]')?.textContent.includes('first')`), 'the previewed snapshot');
    assert.deepEqual(browser.errors, []);
  } finally {
    await browser.close();
    rmSync(folder, {
      recursive: true,
      force: true,
    });
    rmSync(profile, {
      recursive: true,
      force: true,
      // Chrome's helpers may still be writing after the browser has exited.
      maxRetries: 10,
      retryDelay: 100,
    });
  }
});

test('the inspector tunes the live avatar within bounds, checks the overrides and exports them', { skip: !CHROME || typeof WebSocket === 'undefined' }, async (t) => {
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
  t.after(() => server.close());
  let browser = await launchChrome(profile, { webgl: true });
  let inspector = (expression) => browser.evaluate(`(() => {
    let inspector = document.querySelector('robla-avatar-inspector');
    let live = document.querySelector('robla-editor-viewport robla-avatar');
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
    let mode = (value) => `document.querySelector('robla-editor-viewport sn-segmented-control [value="${value}"]')`;
    await waitFor(() => browser.evaluate(`Boolean(${mode('live')})`), 'the live mode');
    await browser.evaluate(`${mode('live')}.click()`);
    await waitFor(() => inspector('inspector.querySelectorAll("sn-slider").length > 0'), 'the inspector rows', 30000);
    // The placement editor edits a rig that stands on the stage's bottom edge: not this full-body one.
    assert.equal(await inspector('Boolean(live.stance)'), false);
    assert.equal(await inspector('document.querySelector("robla-placement-editor").$.noTarget'), true);
    // Given a stance, it stands on the element's bottom edge, again after the element is resized narrower.
    let { width, height } = avatar.canvas;
    let standGap = () => inspector(`(() => {
      let foot = live.adapter.toClient([${width / 2}, ${height}]);
      return Math.abs(live.getBoundingClientRect().bottom - foot.y);
    })()`);
    await inspector(`live.stance = ${JSON.stringify({
      view: {
        x: 0,
        y: 0,
        width,
        height,
      },
      eyes: [
        width / 2,
        height * 0.2,
      ],
      reach: {
        top: height * 0.05,
        left: width * 0.3,
        right: width * 0.7,
      },
    })}`);
    assert.ok(await standGap() < 1);
    await inspector(`(() => {
      let { width, height } = live.getBoundingClientRect();
      live.style.width = width * 0.6 + 'px';
      live.style.height = height + 'px';
    })()`);
    await waitFor(async () => await standGap() < 1, 'the stance after a resize', 3000);
    await inspector(`(() => {
      live.style.width = '';
      live.style.height = '';
      live.stance = null;
    })()`);
    // A framing given while the avatar loads (after its view is chosen, before its atlas is in) still frames it.
    await inspector(`(() => {
      let late = document.createElement('robla-avatar');
      late.id = 'late-framing';
      late.style.cssText = 'position: fixed; width: 200px; height: 300px';
      window.framings = [];
      let whole = (avatar) => ({
        x: 0,
        y: 0,
        width: avatar.canvas.width,
        height: avatar.canvas.height,
      });
      late.framing = (avatar) => {
        window.framings.push('first');
        queueMicrotask(() => {
          late.framing = (avatar) => {
            window.framings.push('second');
            return whole(avatar);
          };
        });
        return whole(avatar);
      };
      late.setAttribute('src', live.getAttribute('src'));
      document.body.append(late);
    })()`);
    await waitFor(() => inspector('document.getElementById("late-framing").hasAttribute("ready")'), 'the late-framed avatar', 15000);
    assert.equal(await inspector('window.framings.at(-1)'), 'second');
    await inspector('document.getElementById("late-framing").remove()');

    // Groups start collapsed, each with a thumbnail of the layer it tunes, cut from the atlas.
    assert.equal(await inspector('inspector.querySelectorAll("details[open]").length'), 0);
    await waitFor(() => inspector(`[...inspector.querySelectorAll('details canvas:not([hidden])')].some((canvas) => {
      let data = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data;
      return data.some((value, index) => index % 4 === 3 && value > 0);
    })`), 'a drawn layer thumbnail');

    // A hidden layer stays hidden in the live and in the assembled view.
    let row = (id) => `document.querySelector('robla-editor-layers .sn-tree-row[data-tree-id="layer:${id}"]')`;
    let hidden = avatar.layers.find((layer) => !layer.effect).id;
    await waitFor(() => browser.evaluate(`Boolean(${row(hidden)})`), 'the rig layers');
    await browser.evaluate(`${row(hidden)}.querySelector('.sn-tree-action').click()`);
    assert.deepEqual(await inspector('live.hiddenLayers'), [
      hidden,
    ]);
    assert.equal(await browser.evaluate(`${row(hidden)}.querySelector('.sn-tree-action').getAttribute('aria-pressed')`), 'false');
    await browser.evaluate(`${mode('assembled')}.click()`);
    await waitFor(() => inspector('live.hasAttribute("still")'), 'the assembled view');
    assert.deepEqual(await inspector('live.hiddenLayers'), [
      hidden,
    ]);
    await browser.evaluate(`${row(hidden)}.querySelector('.sn-tree-action').click()`);
    assert.deepEqual(await inspector('live.hiddenLayers'), []);
    await browser.evaluate(`${mode('live')}.click()`);
    await waitFor(() => inspector('!live.hasAttribute("still")'), 'the live view');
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
    // The server check runs checkAvatar on the tuned avatar, whose motion.order check simulates a turn frame by frame:
    // about 1.6 s here, several times that on a shared CI runner while Chrome draws the live avatar in software.
    await waitFor(() => inspector('inspector.textContent.includes("No new findings") || inspector.textContent.includes("Findings the overrides add")'), 'the server check', 45000);

    await inspector(`inspector.querySelector('[value="moods"]').click()`);
    await inspector(`inspector.ref.mood.querySelector('[value="wrong"]').click()`);
    assert.equal(await inspector('inspector.querySelectorAll("details[data-flat][open]").length'), 1, 'the chosen mood, open without a header');
    assert.equal(await inspector('live.getAttribute("mood")'), 'wrong');
    await slide('moods/wrong/brows.angle', 0.5);
    await waitFor(async () => Math.abs(await inspector('live.adapter.getRendererInfo().values["brows.angle"]') - 0.5) < 0.05, 'the tuned mood on the avatar');

    // The greeting wave on demand: the hand rises without speech, for the greeting's hold, then comes down.
    assert.equal(await inspector('live.adapter.canWave()'), true);
    assert.equal(await inspector('live.wave()'), 1800);
    await waitFor(async () => await inspector('live.adapter.getRendererInfo().values["arm.r"]') > 0.9, 'the raised hand');
    await waitFor(async () => await inspector('live.adapter.getRendererInfo().values["arm.r"]') < 0.05, 'the lowered hand', 6000);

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
    rmSync(folder, {
      recursive: true,
      force: true,
    });
    rmSync(profile, {
      recursive: true,
      force: true,
      // Chrome's helpers may still be writing after the browser has exited.
      maxRetries: 10,
      retryDelay: 100,
    });
  }
});

test('the editor writes through its buttons and its WebMCP tools; an agent\'s waiver waits for a person', { skip: !CHROME || typeof WebSocket === 'undefined' }, async (t) => {
  let folder = makeCharacter();
  let file = join(folder, 'avatar.workspace.json');
  let disk = () => JSON.parse(readFileSync(file, 'utf8'));
  let profile = mkdtempSync(join(tmpdir(), 'robla-chrome-'));
  let { server, url } = await startEditorServer(folder, { person: 'owner' });
  t.after(() => server.close());
  let browser = await launchChrome(profile);
  let tool = (name, input) => browser.evaluate(`navigator.modelContext.tools.get('${name}').execute(${JSON.stringify(input)})
    .then((result) => (result?.isError ? { error: result.content[0].text } : { result }), (error) => ({ error: error.message }))`);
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
    await waitFor(() => browser.evaluate(`document.querySelector('robla-editor-passport h2')?.textContent.includes('head /')`), 'the head passport');
    // The waiver reason sits inside sn-field, which owns its children's bindings unless told otherwise (Symbiote 3.9+).
    assert.equal(await browser.evaluate(`document.querySelector('robla-editor-passport').ref.reason?.localName`), 'input');
    let pick = `document.querySelector('robla-editor-layers .sn-tree-row[data-tree-id="slot:head/${other}"] .sn-tree-action')`;
    await browser.evaluate(`document.querySelector('robla-editor-layers sn-tree-view').expandAncestors('slot:head/${other}')`);
    await waitFor(() => browser.evaluate(`Boolean(${pick})`), 'the pick action');
    await browser.evaluate(`${pick}.click()`);
    await waitFor(() => disk().slots.head.selected === other, 'the selection on disk');
    await waitFor(() => browser.evaluate(`${pick}?.getAttribute('aria-pressed') === 'true'`), 'the picked variant in the tree');

    let snapshot = await tool('robla_snapshot_take', { label: 'from an agent' });
    assert.equal(snapshot.error, undefined);
    assert.equal(disk().snapshots.find((entry) => entry.id === snapshot.result).by, 'agent');
    await waitFor(() => browser.evaluate(`document.querySelector('robla-editor-snapshots').textContent.includes('from an agent')`), 'the snapshot in the page');
    let pin = `[...document.querySelectorAll('robla-editor-snapshots sn-list-item')].find((row) => row.textContent.includes('from an agent')).querySelector('sn-button:not([hidden])')`;
    await browser.evaluate(`${pin}.click()`);
    await waitFor(() => disk().snapshots.find((entry) => entry.id === snapshot.result).pinned, 'the pinned snapshot');
    assert.equal(await browser.evaluate(`document.querySelector('robla-editor-snapshots sn-list-item[selected]').textContent.includes('from an agent')`), false, 'pinning does not preview');

    let waiver = await tool('robla_decision_waive', {
      check: 'layer.alpha-noise',
      reason: 'faint noise, invisible on the stage',
    });
    assert.equal(disk().decisions.find((entry) => entry.id === waiver.result).state, 'proposed');
    let confirm = `[...document.querySelectorAll('robla-editor-passport sn-button')].find((button) => button.textContent.trim() === 'Confirm' && !button.closest('[hidden]'))`;
    await waitFor(() => browser.evaluate(`Boolean(${confirm})`), 'the confirm button');
    await browser.evaluate(`${confirm}.click()`);
    await waitFor(() => disk().decisions.find((entry) => entry.id === waiver.result).state === 'granted', 'the granted waiver');
    assert.equal(disk().decisions.find((entry) => entry.id === waiver.result).grantedBy, 'owner');
    // The page reads the workspace again after its write. A change by hand before that read becomes the page's
    // revision: the snapshot is then not refused, or the page opens the workspace again and clears the refusal.
    await waitFor(() => browser.evaluate(`!${confirm}`), 'the granted waiver in the page');

    let changed = disk();
    changed.name = 'changed by hand';
    writeFileSync(file, JSON.stringify(changed));
    let refused = await tool('robla_snapshot_take', {});
    assert.match(refused.error, /changed on disk/);
    assert.match(await browser.evaluate(`document.querySelector('robla-avatar-editor > header small').textContent`), /changed on disk/);
    assert.deepEqual(browser.errors.filter((error) => !error.includes('412 (Precondition Failed)')), []);
  } finally {
    await browser.close();
    rmSync(folder, {
      recursive: true,
      force: true,
    });
    rmSync(profile, {
      recursive: true,
      force: true,
      // Chrome's helpers may still be writing after the browser has exited.
      maxRetries: 10,
      retryDelay: 100,
    });
  }
});
