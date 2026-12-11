import Symbiote, { html } from '@symbiotejs/symbiote';
import 'symbiote-ui/layout/panel-layout';
import 'symbiote-ui/layout/ProjectTabs/ProjectTabs.js';
import { createPanel, createSplit } from 'symbiote-ui/layout/LayoutTree.js';
import './panels/editor-layers.js';
import './panels/editor-viewport.js';
import './panels/editor-inspector.js';
import './panels/editor-passport.js';
import './panels/editor-stages.js';
import './panels/editor-catalog.js';
import './panels/editor-snapshots.js';
import styles from './avatar-editor.css.js';
import { editor, EditorSession } from './editor-session.js';
import { EDITOR_TEXT } from './editor-text.js';
import { registerEditorTools } from './editor-tools.js';

/** Each tool set of the editor is a panel of the layout: title, icon and the element it shows. */
const PANELS = {
  layers: {
    title: EDITOR_TEXT.layers,
    icon: 'account_tree',
    component: 'robla-editor-layers',
  },
  viewport: {
    title: EDITOR_TEXT.viewport,
    icon: 'wallpaper',
    component: 'robla-editor-viewport',
  },
  inspector: {
    title: EDITOR_TEXT.inspector,
    icon: 'tune',
    component: 'robla-editor-inspector',
  },
  passport: {
    title: EDITOR_TEXT.passportPanel,
    icon: 'fact_check',
    component: 'robla-editor-passport',
  },
  stages: {
    title: EDITOR_TEXT.stagesPanel,
    icon: 'route',
    component: 'robla-editor-stages',
  },
  catalog: {
    title: EDITOR_TEXT.catalogPanel,
    icon: 'menu_book',
    component: 'robla-editor-catalog',
  },
  snapshots: {
    title: EDITOR_TEXT.history,
    icon: 'history',
    component: 'robla-editor-snapshots',
  },
};

/**
 * The layout a first visit gets: the layer tree over the stages on the left, the viewport over the snapshots in the
 * middle, the inspector over the passport and the stage's catalog on the right. Every panel stays wider than the
 * width where panel-layout drops header titles, at 1440 px. A person may rearrange it; panel-layout keeps that in
 * local storage. Narrower than the layout's minimum, it keeps the arrangement and scrolls sideways (a panel's
 * full-screen button then shows one tool set with tabs for the others).
 */
const DEFAULT_LAYOUT = createSplit('horizontal',
  createSplit('vertical', createPanel('layers'), createPanel('stages'), 0.62),
  createSplit('horizontal',
    createSplit('vertical', createPanel('viewport'), createPanel('snapshots'), 0.74),
    createSplit('vertical', createPanel('inspector'), createSplit('vertical', createPanel('passport'), createPanel('catalog'), 0.6), 0.5),
    0.64),
  0.26);

/**
 * `<robla-avatar-editor>`: the production editor of the character folders the server serves, one tab each. Panels
 * (symbiote-ui panel-layout) hold the tool sets: the layer tree, the viewport, the inspector, the passport and
 * findings, the stages, the catalog and the snapshots. Choosing in the tree or a snapshot only previews; the buttons
 * write through the server. The same commands are WebMCP tools for an agent (see editor-tools.js), acting on the
 * tab in front; an agent's waiver stays proposed until a person confirms it here.
 */
export class RoblaAvatarEditor extends Symbiote {
  init$ = {
    'EDITOR/name': EDITOR_TEXT.title,
    'EDITOR/notice': '',
    'EDITOR/writable': false,
  };

  #tools = [];
  /** @type {string[]} */
  #ids = [];

  #showTabs() {
    let [home, ...rest] = this.#ids.map((id) => editor.sessions.get(id));
    if (!home) return;
    let tab = (session) => ({
      id: session.id,
      name: session.state.name,
      icon: 'face',
    });
    this.ref.tabs.setTabs(rest.map(tab), editor.active?.id, {
      homeId: home.id,
      homeLabel: home.state.name,
      homeIcon: 'face',
    });
  }

  async #init() {
    let { workspaces } = await fetch('/editor.json').then((response) => response.json());
    let sessions = workspaces.map((entry) => new EditorSession(entry));
    for (let session of sessions) editor.sessions.set(session.id, session);
    this.#ids = sessions.map((session) => session.id);
    editor.activate(sessions[0].id);
    this.#showTabs();
    await Promise.all(sessions.map((session) => session.open().catch((error) => session.set({
      statusText: error.message,
    }))));
    this.#showTabs();
    this.#tools = await registerEditorTools(this, sessions[0].commands, (name, input, write) => (write
      ? editor.active.write(name, input, 'agent')
      : editor.active.client.call(name, input, { actor: 'agent' })));
  }

  renderCallback() {
    for (let [name, config] of Object.entries(PANELS)) this.ref.layout.registerPanelType(name, config);
    this.ref.tabs.addEventListener('project-tabs-select', (event) => {
      editor.activate(/** @type {CustomEvent} */ (event).detail.id);
      this.#showTabs();
    });
    this.ref.tabs.addEventListener('project-tabs-home', () => {
      editor.activate(this.#ids[0]);
      this.#showTabs();
    });
    this.#init().catch((error) => {
      this.$['EDITOR/notice'] = error.message;
    });
  }

  destroyCallback() {
    for (let tool of this.#tools) tool.unregister();
  }
}

RoblaAvatarEditor.template = html`
  <header>
    <span class="material-symbols-outlined">face_retouching_natural</span>
    <strong>${EDITOR_TEXT.appName}</strong>
    <span>${EDITOR_TEXT.title}</span>
    <small ${{'@data-writable': 'EDITOR/writable', '@title': 'EDITOR/notice'}}>{{EDITOR/notice}}</small>
  </header>
  <project-tabs ref="tabs" hide-add></project-tabs>
  <panel-layout
    ref="layout"
    storage-key="robla-avatar-editor-layout-5"
    layout='${JSON.stringify(DEFAULT_LAYOUT)}'
    responsive-mode="scroll-inline"
    responsive-breakpoint="900"
  ></panel-layout>
`;

RoblaAvatarEditor.rootStyles = styles;

RoblaAvatarEditor.reg('robla-avatar-editor');
