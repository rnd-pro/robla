// The editor's Scene workspace in a browser, driven as an agent drives it: through the interface and command tools
// the page registers (WebMCP). Skipped when no Chrome is found (set CHROME_PATH) or Node has no WebSocket.
// ROBLA_TEST_PORT and ROBLA_TEST_DEBUG_PORT pin the server and DevTools ports (default: any free one).

import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

import { encodePng } from '../src/avatar/png.js';
import { startEditorServer } from '../src/production/editor-server.js';
import { addLiveAvatar, makeCharacter } from './helpers/character.js';
import { CHROME, launchChrome, waitFor } from './helpers/chrome.js';

const SCENE_PANELS = [
  'scene-stage',
  'scene-layers',
  'scene-inspector',
  'scene-assets',
  'scene-timeline',
];

/** A plate to upload: an opaque card of the stage's proportions. */
function plate() {
  let width = 160;
  let height = 90;
  return Buffer.from(encodePng({
    width,
    height,
    data: new Uint8Array(width * height * 4).fill(180),
  })).toString('base64');
}

/** A Chrome whose pages register their WebMCP tools where the test calls them, as an agent does. */
async function openBrowser(profile) {
  let browser = await launchChrome(profile, {
    webgl: true,
    debugPort: Number(process.env.ROBLA_TEST_DEBUG_PORT) || 0,
    args: [
      '--use-mock-keychain',
      '--password-store=basic',
    ],
  });
  let tool = async (name, input = {}) => browser.evaluate(`Promise.resolve()
    .then(() => navigator.modelContext.tools.get('${name}').execute(${JSON.stringify(input)}))
    .then((result) => (result?.isError ? { error: result.content[0].text } : { result }), (error) => ({ error: error.message }))`);
  /** Clicks the shown element with this text in a panel, as an agent through the interface. */
  let click = async (panelType, text) => {
    let element = await waitFor(async () => (await tool('robla_ui_inspect', { panelType })).result?.elements
      .find((entry) => entry.text === text && !entry.state.disabled), `${text} in ${panelType}`);
    return tool('robla_ui_interact', { selector: element.selector, action: 'click' });
  };
  let open = async (url) => {
    await browser.send('Page.navigate', { url });
    await waitFor(() => browser.evaluate(`navigator.modelContext.tools.has('robla_scene_get')`), 'the scene tools');
  };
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
  return {
    browser,
    tool,
    state: async () => (await tool('robla_ui_state')).result,
    click,
    open,
  };
}

test('a scene is built in the Scene workspace, saved, and reopens as saved after a restart', { skip: !CHROME || typeof WebSocket === 'undefined' }, async (t) => {
  let character = makeCharacter();
  addLiveAvatar(character);
  let scene = mkdtempSync(join(tmpdir(), 'robla-scene-'));
  let profile = mkdtempSync(join(tmpdir(), 'robla-chrome-'));
  let port = Number(process.env.ROBLA_TEST_PORT) || 0;
  let start = () => startEditorServer(character, {
    scenes: [scene],
    person: 'owner',
    port,
  });
  let editor = await start();
  t.after(() => editor.server.close());
  let { browser, tool, state, click, open } = await openBrowser(profile);
  try {
    await open(editor.url);

    // The scene tab brings the Scene workspace with its five panels.
    let ui = await state();
    let sceneTab = ui.tabs.find((entry) => entry.kind === 'scene');
    let characterTab = ui.tabs.find((entry) => entry.kind === 'character');
    let shown = (await tool('robla_ui_tab_select', { tab: sceneTab.id })).result;
    assert.equal(shown.workspace, 'scene');
    assert.equal(shown.tabs.find((entry) => entry.active).id, sceneTab.id);
    assert.deepEqual(SCENE_PANELS.filter((type) => shown.panels.some((panel) => panel.panelType === type)), SCENE_PANELS);

    // A blank scene, a plate placed as a layer, the character's avatar as an actor with a cue, saved.
    await click('scene-stage', 'New scene');
    await waitFor(() => existsSync(join(scene, 'scene.json')), 'scene.json');
    let added = await tool('robla_scene_asset_add', {
      name: 'sky.png',
      data: plate(),
      origin: 'placeholder',
    });
    assert.equal(added.error, undefined);
    await click('scene-assets', 'Place as a layer');
    await waitFor(() => browser.evaluate(`document.querySelector('robla-scene-stage .status').textContent === 'Unsaved changes'`), 'the unsaved layer');
    // An agent's write saves the person's unsaved edit first, so the folder keeps the layer.
    let second = await tool('robla_scene_asset_add', {
      name: 'mist.png',
      data: plate(),
      origin: 'placeholder',
    });
    assert.equal(second.error, undefined);
    assert.equal(JSON.parse(readFileSync(join(scene, 'scene.json'), 'utf8')).layers.length, 1);
    await click('scene-assets', 'Add to the scene');
    let actorId = await waitFor(() => JSON.parse(readFileSync(join(scene, 'scene.json'), 'utf8')).actors[0]?.id, 'the actor');
    await click('scene-inspector', 'Add cue at the playhead');
    await click('scene-stage', 'Save');
    let saved = await waitFor(() => {
      let doc = JSON.parse(readFileSync(join(scene, 'scene.json'), 'utf8'));
      return doc.cues.length ? doc : null;
    }, 'the saved cue');
    assert.equal(saved.layers.length, 1);
    assert.equal(saved.layers[0].asset, saved.assets[0].id);
    assert.equal(saved.cues[0].actor, actorId);
    assert.ok(existsSync(join(scene, saved.actors[0].src)), 'the avatar is copied into the scene folder');
    let timeline = await browser.evaluate(`document.querySelector('sn-timeline-editor').timelineData.tracks.map((track) => track.clips.length)`);
    assert.ok(timeline.some((count) => count > 0));
    await waitFor(() => browser.evaluate(`document.querySelector('robla-scene-stage .status').textContent === 'Saved'`), 'the saved state');

    // The server restarted on the same folders: the scene opens as saved.
    await browser.send('Page.navigate', { url: 'about:blank' });
    await waitFor(() => browser.evaluate("location.href === 'about:blank'"), 'the old editor to unload');
    await new Promise((resolve) => editor.server.close(resolve));
    editor = await start();
    await open(editor.url);
    await tool('robla_ui_tab_select', { tab: sceneTab.id });
    let reopened = (await tool('robla_scene_get')).result;
    assert.deepEqual(reopened.scene, saved);
    assert.deepEqual(reopened.errors, []);
    await waitFor(() => browser.evaluate(`document.querySelectorAll('robla-scene-layers [role="treeitem"]').length > 0`), 'the scene tree');

    // An edit made while a save is on its way stays in the page's copy, also once the news of that save arrives.
    let session = `import('/robla/src/production/editor/scene-session.js').then((m) => m.sceneEditor.active)`;
    await browser.evaluate(`${session}.then(async (s) => {
      let key = 'layer:' + s.state.doc.layers[0].id;
      s.setField(key, 'depth', 20);
      let saving = s.save();
      s.setField(key, 'depth', 21);
      await saving;
    })`);
    await new Promise((resolve) => setTimeout(resolve, 1000));
    assert.equal(await browser.evaluate(`${session}.then((s) => s.state.doc.layers[0].depth)`), 21);
    assert.equal(JSON.parse(readFileSync(join(scene, 'scene.json'), 'utf8')).layers[0].depth, 20);

    // An avatar workspace brings the character tab back.
    let back = (await tool('robla_ui_workspace_select', { workspace: 'overview' })).result;
    assert.equal(back.tabs.find((entry) => entry.active).id, characterTab.id);
    assert.ok(back.panels.every((panel) => !panel.panelType.startsWith('scene-')));
    assert.deepEqual(browser.errors, []);
  } finally {
    await browser.close();
    for (let folder of [character, scene, profile]) {
      rmSync(folder, {
        recursive: true,
        force: true,
      });
    }
  }
});

test('an editor of a scene folder alone opens on the Scene workspace and builds and saves a scene', { skip: !CHROME || typeof WebSocket === 'undefined' }, async (t) => {
  let scene = mkdtempSync(join(tmpdir(), 'robla-scene-'));
  let profile = mkdtempSync(join(tmpdir(), 'robla-chrome-'));
  let editor = await startEditorServer([], {
    scenes: [scene],
    person: 'owner',
    port: Number(process.env.ROBLA_TEST_PORT) || 0,
  });
  t.after(() => editor.server.close());
  let { browser, tool, state, click, open } = await openBrowser(profile);
  try {
    await open(editor.url);
    let ui = await state();
    assert.equal(ui.workspace, 'scene');
    assert.deepEqual(ui.tabs.map((entry) => [entry.kind, entry.active]), [['scene', true]]);
    assert.deepEqual(await browser.evaluate(`document.querySelector('layout-sidebar').$.sections.map((section) => section.sectionId)`), ['scene', 'scene-review']);
    assert.match((await tool('robla_ui_workspace_select', { workspace: 'rig' })).error, /no character folder/);

    await click('scene-stage', 'New scene');
    await waitFor(() => existsSync(join(scene, 'scene.json')), 'scene.json');
    assert.equal((await tool('robla_scene_asset_add', {
      name: 'sky.png',
      data: plate(),
      origin: 'placeholder',
    })).error, undefined);
    await click('scene-assets', 'Place as a layer');
    await click('scene-stage', 'Save');
    let saved = await waitFor(() => JSON.parse(readFileSync(join(scene, 'scene.json'), 'utf8')).layers[0], 'the saved layer');
    assert.equal(saved.asset, JSON.parse(readFileSync(join(scene, 'scene.json'), 'utf8')).assets[0].id);
    assert.deepEqual(browser.errors, []);
  } finally {
    await browser.close();
    for (let folder of [scene, profile]) {
      rmSync(folder, {
        recursive: true,
        force: true,
      });
    }
  }
});

test('library sounds are added in the Scene workspace, shown on the timeline and the stage, and reopen as saved', { skip: !CHROME || typeof WebSocket === 'undefined' }, async (t) => {
  let scene = mkdtempSync(join(tmpdir(), 'robla-scene-'));
  let profile = mkdtempSync(join(tmpdir(), 'robla-chrome-'));
  let port = Number(process.env.ROBLA_TEST_PORT) || 0;
  let start = () => startEditorServer([], {
    scenes: [scene],
    person: 'owner',
    port,
  });
  let editor = await start();
  t.after(() => editor.server.close());
  let { browser, tool, click, open } = await openBrowser(profile);
  let read = () => JSON.parse(readFileSync(join(scene, 'scene.json'), 'utf8'));
  try {
    await open(editor.url);
    await click('scene-stage', 'New scene');
    await waitFor(() => existsSync(join(scene, 'scene.json')), 'scene.json');
    let library = (await tool('robla_scene_sounds')).result;
    assert.ok(library.sounds.some((entry) => entry.id === 'warbler'));

    // The person adds the first library sound through the panel; an agent adds a placed one through its tool.
    await click('scene-assets', 'Add sound');
    let first = await waitFor(() => read().sound?.sources[0], 'the first sound');
    let added = await tool('robla_scene_sound_add', { sound: 'warbler' });
    assert.equal(added.error, undefined);
    let saved = read();
    let warbler = saved.sound.sources.find((source) => source.id === 'warbler');
    assert.ok(warbler.at, 'a library bird is placed on the stage');
    for (let clip of saved.sound.clips) assert.ok(existsSync(join(scene, clip.src)), `${clip.src} is copied into the folder`);
    assert.equal(saved.schemaVersion, 'robla-scene-v1');

    let audioTracks = await waitFor(() => browser.evaluate(`document.querySelector('sn-timeline-editor').timelineData.tracks
      .filter((track) => track.type === 'audio').map((track) => track.clips.map((clip) => clip.id))`)
      .then((tracks) => (tracks.flat().length >= 2 ? tracks : null)), 'the sound tracks');
    assert.ok(audioTracks.flat().includes(`sound:${first.id}`));
    await waitFor(() => browser.evaluate(`Boolean(document.querySelector('robla-scene-stage .sounds [data-sound="sound:warbler"]'))`), 'the warbler marker');

    // The Sound button keeps the visitor's choice where the site keeps it.
    await click('scene-stage', 'Sound');
    assert.equal(await browser.evaluate(`localStorage.getItem('robla.scene-sound.v1')`), 'off');

    // The server restarted on the same folder: the sounds open as saved, with no finding about their files.
    await new Promise((resolve) => editor.server.close(resolve));
    editor = await start();
    await open(editor.url);
    let reopened = (await tool('robla_scene_get')).result;
    assert.deepEqual(reopened.scene.sound, saved.sound);
    assert.deepEqual(reopened.errors, []);
    let checked = (await tool('robla_scene_check', { uncut: [] })).result;
    assert.deepEqual(checked.findings.filter((finding) => finding.id.startsWith('sound.')), []);
    assert.deepEqual(browser.errors, []);
  } finally {
    await browser.close();
    for (let folder of [scene, profile]) {
      rmSync(folder, {
        recursive: true,
        force: true,
      });
    }
  }
});
