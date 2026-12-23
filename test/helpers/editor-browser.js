// The production editor in a headless Chrome whose pages register their WebMCP tools where a test calls them, as an
// agent does, with the page's own modules at hand for reading what a panel shows.

import { launchChrome, waitFor } from './chrome.js';

/**
 * @param {string} profile a fresh Chrome profile folder
 */
export async function openEditorBrowser(profile) {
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
  let open = async (url) => {
    await browser.send('Page.navigate', {
      url,
    });
    await waitFor(() => browser.evaluate(`navigator.modelContext.tools.has('robla_ui_state')`), 'the editor tools');
  };
  /** The tab whose name or id matches, brought to the front. */
  let selectTab = async (pattern) => {
    let { tabs } = (await tool('robla_ui_state')).result;
    let tab = tabs.find((entry) => pattern.test(entry.name) || pattern.test(entry.id));
    return (await tool('robla_ui_tab_select', {
      tab: tab.id,
    })).result;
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
    open,
    selectTab,
  };
}

/** Page expressions for the session in front of each kind. */
export const ACTIVE = {
  scene: `import('/robla/src/production/editor/scene-session.js').then((m) => m.sceneEditor.active)`,
  character: `import('/robla/src/production/editor/editor-session.js').then((m) => m.editor.active)`,
};

/** A page expression: the trimmed texts of the shown elements a selector finds. */
export const shownTexts = (selector) => `[...document.querySelectorAll(${JSON.stringify(selector)})]
  .filter((element) => !element.closest('[hidden]') && element.getClientRects().length > 0)
  .map((element) => element.textContent.trim())
  .filter(Boolean)`;
