// Browser checks of the live avatar's performance and the base level in the editor: an agent and a person play
// emotions and phrases, read the base level and record and resolve issues. Skipped when no Chrome is found (set
// CHROME_PATH) or Node has no WebSocket.

import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

import { BASE_STANDARD } from '../src/avatar/base-level.js';
import { startEditorServer } from '../src/production/editor-server.js';
import { addLiveAvatar, makeCharacter } from './helpers/character.js';
import { CHROME, launchChrome, waitFor } from './helpers/chrome.js';

test('the live avatar plays emotions and speaks the base phrases, and the base level and issues show for a person and an agent', { skip: !CHROME || typeof WebSocket === 'undefined' }, async (t) => {
  let folder = makeCharacter();
  addLiveAvatar(folder);
  let profile = mkdtempSync(join(tmpdir(), 'robla-chrome-'));
  let { server, url } = await startEditorServer(folder, { person: 'owner' });
  t.after(() => server.close());
  // The live avatar draws with WebGL2: in software here.
  let browser = await launchChrome(profile, { webgl: true });
  let tool = (name, input = {}) => browser.evaluate(`Promise.resolve()
    .then(() => navigator.modelContext.tools.get('${name}').execute(${JSON.stringify(input)}))
    .then((result) => (result?.isError ? { error: result.content[0].text } : { result }), (error) => ({ error: error.message }))`);
  let panel = (tag, query) => browser.evaluate(`document.querySelector('${tag}')${query}`);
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
    await waitFor(() => browser.evaluate(`navigator.modelContext.tools.has('robla_ui_avatar_speak') && navigator.modelContext.tools.has('robla_base_report')`), 'the performance tools');
    assert.equal(await browser.evaluate(`navigator.modelContext.tools.get('robla_base_report').annotations.readOnlyHint`), true);
    assert.equal(await browser.evaluate(`navigator.modelContext.tools.get('robla_issue_add').annotations.readOnlyHint`), false);
    await tool('robla_ui_workspace_select', { workspace: 'perform' });
    // A capture right after the workspace opens waits for its avatar instead of reading the canvas still empty.
    let first = (await tool('robla_ui_capture', { target: 'viewport' })).result;
    assert.ok(await browser.evaluate(`document.querySelector('robla-editor-viewport robla-avatar').hasAttribute('ready')`), 'the capture waited for the avatar');
    assert.equal(first.width, await browser.evaluate(`document.querySelector('robla-editor-viewport robla-avatar canvas').width`));
    await waitFor(() => browser.evaluate(`document.querySelector('robla-editor-viewport robla-avatar')?.hasAttribute('ready')`), 'the live avatar', 30000);
    await waitFor(() => panel('robla-editor-perform', `?.querySelectorAll('sn-button').length > 6`), 'the emotions and phrases');

    // An agent shows an emotion; the live avatar takes it and the panel marks it.
    let mood = await tool('robla_ui_avatar_mood', { mood: 'happy' });
    assert.equal(mood.result.mood, 'happy');
    assert.ok(mood.result.moods.includes('wrong'));
    assert.equal(await browser.evaluate(`document.querySelector('robla-editor-viewport robla-avatar').getAttribute('mood')`), 'happy');
    assert.match((await tool('robla_ui_avatar_mood', { mood: 'nope' })).error, /no mood nope/);
    // A person's button does the same.
    await browser.evaluate(`[...document.querySelectorAll('robla-editor-perform .actions sn-button')].find((button) => button.textContent.trim() === 'wrong').click()`);
    await waitFor(() => browser.evaluate(`document.querySelector('robla-editor-viewport robla-avatar').getAttribute('mood') === 'wrong'`), 'the wrong face');

    // The base phrases are the robot's recorded and aligned tour lines, served by the editor.
    let { phrases, model } = (await tool('robla_phrases_list')).result;
    assert.equal(model, 'google/gemini-2.5-pro-tts');
    assert.ok(phrases.length > 0);
    assert.ok(phrases.every((phrase) => phrase.source === 'base' && phrase.words.length && !phrase.estimated));
    assert.equal(await browser.evaluate(`fetch('/robla/${phrases[0].audio.path}').then((response) => response.status)`), 200);

    let spoken = await tool('robla_ui_avatar_speak', { phrase: phrases[0].id, mood: 'happy' });
    assert.equal(spoken.result.id, phrases[0].id);
    assert.equal(spoken.result.mood, 'happy');
    assert.equal(typeof spoken.result.heard, 'boolean');
    await waitFor(() => panel('robla-editor-perform', `.querySelector('li sn-button[pressed]') !== null`), 'the phrase in progress');
    // The words move the mouth, heard or not (the browser may refuse sound to a page nobody clicked).
    await waitFor(() => browser.evaluate(`document.querySelector('robla-editor-viewport robla-avatar').adapter.getRendererInfo().values['mouth.open'] > 0.3`), 'an open mouth');
    assert.deepEqual(await tool('robla_ui_avatar_speak', { stop: true }), { result: { stopped: true } });
    await waitFor(() => panel('robla-editor-perform', `.querySelector('li sn-button[pressed]') === null`), 'the phrase stopped');
    assert.match((await tool('robla_ui_avatar_speak', { phrase: 'nope' })).error, /no phrase nope/);

    // The base level of the packed rig, and the issues: an agent records one and a person resolves it with a note.
    let base = (await tool('robla_base_report')).result;
    assert.deepEqual(base.visemes.map((viseme) => viseme.id), ['default', 'slight', 'a', 'ee', 'oh']);
    assert.deepEqual(base.emotions.map((emotion) => emotion.id), ['idle', 'listening', 'speaking', 'happy', 'hint', 'wrong']);
    assert.deepEqual(base.motion.map((motion) => motion.status), ['present', 'present']);
    assert.deepEqual(base.standard.criteria.map((criterion) => criterion.id), BASE_STANDARD.map((criterion) => criterion.id));
    await waitFor(() => panel('robla-editor-issues', `.querySelectorAll('ul')[0].children.length === ${BASE_STANDARD.length}`), 'the base standard in the panel');
    await waitFor(() => panel('robla-editor-issues', `.querySelectorAll('ul')[1].children.length === 5`), 'the mouths in the panel');
    let added = await tool('robla_issue_add', { text: 'the left hand flickers', subject: 'arm.l' });
    let { issues } = (await tool('robla_issues_list')).result;
    let recorded = issues.find((issue) => issue.kind === 'recorded');
    assert.equal(recorded.id, added.result);
    assert.equal(recorded.subject, 'arm.l');
    await waitFor(() => panel('robla-editor-issues', `.textContent.includes('the left hand flickers')`), 'the recorded issue');
    await browser.evaluate(`(() => {
      let note = document.querySelector('robla-editor-issues input[aria-label="What was done and how it was checked"]');
      note.value = 'redrawn and checked in live mode';
      [...document.querySelectorAll('robla-editor-issues li sn-button')].find((button) => !button.hidden).click();
    })()`);
    // The resolved issue leaves the open issues and stays listed with its resolution.
    await waitFor(() => panel('robla-editor-issues', `.querySelectorAll('ul')[3].textContent.includes('the left hand flickers') === false`), 'the resolved issue');
    await waitFor(() => panel('robla-editor-issues', `.querySelectorAll('ul')[4].textContent.includes('redrawn and checked in live mode')`), 'the resolved issue with its note');
    assert.ok(!(await tool('robla_issues_list')).result.issues.some((issue) => issue.kind === 'recorded'));
    assert.deepEqual(browser.errors, []);
  } finally {
    await browser.close();
    rmSync(profile, {
      recursive: true,
      force: true,
      // Chrome's helpers may still be writing after the browser has exited.
      maxRetries: 10,
      retryDelay: 100,
    });
    rmSync(folder, {
      recursive: true,
      force: true,
    });
  }
});
