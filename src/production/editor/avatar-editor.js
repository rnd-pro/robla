import Symbiote, { html } from '@symbiotejs/symbiote';
import 'symbiote-ui/layout/panel-layout';
import 'symbiote-ui/layout/ProjectTabs/ProjectTabs.js';
import 'symbiote-ui/layout/LayoutSidebar/LayoutSidebar.js';
import 'symbiote-ui/themes/CascadeThemeWidget/CascadeThemeWidget.js';
import { getAllPanels } from 'symbiote-ui/layout/LayoutTree.js';
import '../../components/robla-logo.js';
import './panels/editor-layers.js';
import './panels/editor-viewport.js';
import './panels/editor-inspector.js';
import './panels/editor-passport.js';
import './panels/editor-stages.js';
import './panels/editor-catalog.js';
import './panels/editor-snapshots.js';
import './panels/editor-settings.js';
import styles from './avatar-editor.css.js';
import { tabCapture } from './editor-capture.js';
import { editor, editorContext, EditorSession, RIG_MODES } from './editor-session.js';
import { EDITOR_TEXT } from './editor-text.js';
import { registerEditorTools, registerUiTools } from './editor-tools.js';
import { findWorkspace, UI_WORKSPACES, WORKSPACE_STORAGE, workspaceLayout } from './editor-workspaces.js';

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
  settings: {
    title: EDITOR_TEXT.settingsPanel,
    icon: 'settings',
    component: 'robla-editor-settings',
  },
};

const VIEW_SCALE = {
  min: 0.25,
  max: 4,
};

/**
 * @param {Element} element
 */
function rectOf(element) {
  let { x, y, width, height } = element.getBoundingClientRect();
  return {
    x: Math.round(x),
    y: Math.round(y),
    width: Math.round(width),
    height: Math.round(height),
  };
}

/**
 * The splits of a layout tree, each with the panel types on either side, for an agent to choose one to resize.
 *
 * @param {any} node
 * @param {object[]} [splits]
 */
function splitsOf(node, splits = []) {
  if (node?.type !== 'split') return splits;
  splits.push({
    splitId: node.id,
    direction: node.direction,
    ratio: Math.round(node.ratio * 1000) / 1000,
    first: getAllPanels(node.first).map((panel) => panel.panelType),
    second: getAllPanels(node.second).map((panel) => panel.panelType),
  });
  splitsOf(node.first, splits);
  splitsOf(node.second, splits);
  return splits;
}

/**
 * `<robla-avatar-editor>`: the production editor of the character folders the server serves, one tab each. The
 * sidebar chooses a workspace: a layout preset of panels (symbiote-ui panel-layout) for a kind of work, kept per
 * workspace as a person arranges it. Choosing in the tree or a snapshot only previews; the buttons write through the
 * server. The same commands are WebMCP tools for an agent (editor-tools.js), acting on the tab in front, and so is
 * the interface itself (editor-ui-tools.js); an agent's waiver stays proposed until a person confirms it here.
 */
export class RoblaAvatarEditor extends Symbiote {
  init$ = {
    'EDITOR/name': EDITOR_TEXT.title,
    'EDITOR/notice': '',
    'EDITOR/writable': false,
    place: '',
    onLogo: () => this.ref.logo.next(),
  };

  #tools = [];
  /** @type {string[]} */
  #ids = [];
  #workspace = '';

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

  /**
   * Show a workspace's arrangement, keeping the character tab in front. Its stage lens and view apply to the folder in
   * front when that folder has them.
   *
   * @param {string} id
   */
  selectWorkspace(id) {
    let workspace = findWorkspace(id);
    if (!workspace) throw new Error(`no workspace ${id}`);
    let layout = this.ref.layout;
    this.#workspace = id;
    layout.$['@storage-key'] = WORKSPACE_STORAGE.layout(id);
    layout.setLayout(workspaceLayout(id));
    this.ref.sidebar.setActiveSection(id);
    globalThis.localStorage?.setItem(WORKSPACE_STORAGE.active, id);
    this.#applyLens(workspace);
  }

  /**
   * @param {{ stage?: string, mode?: string }} workspace
   */
  #applyLens({ stage, mode }) {
    let session = editor.active;
    if (!session?.commands.length) return;
    if (stage && session.stageTitles[stage]) session.showStage(stage);
    if (mode && (session.state.hasRig || !RIG_MODES.includes(mode))) session.set({
      mode,
    });
  }

  /**
   * @param {string} id
   */
  selectTab(id) {
    if (!editor.sessions.has(id)) throw new Error(`no tab ${id}`);
    editor.activate(id);
    this.#showTabs();
  }

  resetLayout() {
    globalThis.localStorage?.removeItem(WORKSPACE_STORAGE.layout(this.#workspace));
    this.ref.layout.setLayout(workspaceLayout(this.#workspace));
  }

  resetAllLayouts() {
    for (let { id } of UI_WORKSPACES) globalThis.localStorage?.removeItem(WORKSPACE_STORAGE.layout(id));
    this.resetLayout();
  }

  get layout() {
    return this.ref.layout;
  }

  /**
   * @param {{ type?: number, density?: number, viewport?: number }} scale
   */
  setScale({ type, density, viewport }) {
    let theme = this.ref.theme;
    let themeScale = Object.fromEntries(Object.entries({
      type,
      density,
    }).filter(([, value]) => value !== undefined));
    if (Object.keys(themeScale).length) theme.setState({
      ...theme.state,
      ...themeScale,
    });
    if (viewport !== undefined) {
      editorContext.pub('viewScale', Math.min(VIEW_SCALE.max, Math.max(VIEW_SCALE.min, Number(viewport))));
    }
    return this.#scale();
  }

  #scale() {
    return {
      type: editorContext.read('uiType'),
      density: editorContext.read('uiDensity'),
      viewport: editorContext.read('viewScale'),
    };
  }

  /**
   * @param {{ panelId?: string, panelType?: string }} panel
   * @returns {any}
   */
  findPanel({ panelId, panelType }) {
    let nodes = [...this.ref.layout.querySelectorAll('layout-node[node-type="panel"]')];
    return nodes.find((node) => (panelId ? node.$.nodeId === panelId : node.$.panelType === panelType)) ?? null;
  }

  viewportCanvas() {
    let viewport = this.querySelector('robla-editor-viewport');
    if (!viewport) return null;
    let shown = [...viewport.querySelectorAll('.stage > :is(robla-layer-viewport, robla-avatar)')].find((element) => !element.hidden);
    return shown?.querySelector('canvas') ?? null;
  }

  /**
   * @param {() => void} run
   */
  actAsAgent(run) {
    editor.agentDriving = true;
    try {
      run();
    } finally {
      editor.agentDriving = false;
    }
  }

  describe() {
    let layout = this.ref.layout;
    let tree = layout.getLayout();
    return {
      workspace: this.#workspace,
      workspaces: UI_WORKSPACES.map(({ id, label, stage, mode }) => ({
        id,
        label,
        stage: stage ?? null,
        mode: mode ?? null,
        active: id === this.#workspace,
      })),
      tabs: this.#ids.map((id) => ({
        id,
        name: editor.sessions.get(id)?.state.name ?? id,
        active: id === editor.active?.id,
      })),
      panels: getAllPanels(tree).map((panel) => {
        let node = this.findPanel({
          panelId: panel.id,
        });
        return {
          panelId: panel.id,
          panelType: panel.panelType,
          title: PANELS[panel.panelType]?.title ?? panel.panelType,
          fullscreen: layout.$.fullscreenPanelId === panel.id,
          rect: node ? rectOf(node) : null,
        };
      }),
      splits: splitsOf(tree),
      scale: this.#scale(),
      window: {
        width: globalThis.innerWidth,
        height: globalThis.innerHeight,
        devicePixelRatio: globalThis.devicePixelRatio,
      },
      tabCapture: tabCapture.granted,
    };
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
    this.#applyLens(findWorkspace(this.#workspace) ?? {});
    this.#tools = [
      ...await registerEditorTools(this, sessions[0].commands, (name, input, write) => (write
        ? editor.active.write(name, input, 'agent')
        : editor.active.client.call(name, input, { actor: 'agent' }))),
      ...await registerUiTools(this, this),
    ];
  }

  #followTheme() {
    let { type, density } = this.ref.theme.state;
    editorContext.multiPub({
      uiType: type,
      uiDensity: density,
    });
  }

  renderCallback() {
    for (let [name, config] of Object.entries(PANELS)) this.ref.layout.registerPanelType(name, config);
    let sidebar = this.ref.sidebar;
    sidebar.routerSync = false;
    sidebar.setSections(UI_WORKSPACES.map(({ id, icon, label }) => ({
      id,
      icon,
      label,
    })));
    sidebar.addEventListener('sidebar-section-select', (event) => {
      event.preventDefault();
      this.selectWorkspace(/** @type {CustomEvent} */ (event).detail.sectionId);
    });
    sidebar.addEventListener('layout-sidebar-reset', () => this.resetAllLayouts());
    this.ref.theme.addEventListener('cascade-theme-change', () => this.#followTheme());
    this.#followTheme();
    tabCapture.onchange = () => editorContext.pub('captureOn', tabCapture.granted);
    this.ref.tabs.addEventListener('project-tabs-select', (event) => {
      this.selectTab(/** @type {CustomEvent} */ (event).detail.id);
    });
    this.ref.tabs.addEventListener('project-tabs-home', () => this.selectTab(this.#ids[0]));
    this.sub('EDITOR/activeId', (id) => {
      this.$.place = editor.sessions.get(id)?.folder ?? '';
    });
    let stored = globalThis.localStorage?.getItem(WORKSPACE_STORAGE.active);
    this.selectWorkspace(findWorkspace(stored ?? '') ? stored : UI_WORKSPACES[0].id);
    this.#init().catch((error) => {
      this.$['EDITOR/notice'] = error.message;
    });
  }

  destroyCallback() {
    for (let tool of this.#tools) tool.unregister();
    tabCapture.onchange = null;
  }
}

RoblaAvatarEditor.template = html`
  <header>
    <button type="button" class="brand" title="${EDITOR_TEXT.appName}" ${{onclick: 'onLogo'}}>
      <robla-logo ref="logo" no-intro label-logo="${EDITOR_TEXT.appName}"></robla-logo>
    </button>
    <span class="title">${EDITOR_TEXT.title}</span>
    <span class="place" title="${EDITOR_TEXT.writable}"><span class="material-symbols-outlined">folder_open</span><span>{{place}}</span></span>
    <small ${{'@data-writable': 'EDITOR/writable', '@title': 'EDITOR/notice'}}>{{EDITOR/notice}}</small>
    <cascade-theme-widget ref="theme" storage-key="robla-avatar-editor:theme"></cascade-theme-widget>
  </header>
  <project-tabs ref="tabs" hide-add></project-tabs>
  <div class="workspace">
    <layout-sidebar ref="sidebar" storage-key="robla-avatar-editor:sidebar"></layout-sidebar>
    <panel-layout
      ref="layout"
      layout='${JSON.stringify(UI_WORKSPACES[0].layout())}'
      responsive-mode="scroll-inline"
      responsive-breakpoint="900"
    ></panel-layout>
  </div>
`;

RoblaAvatarEditor.rootStyles = styles;

RoblaAvatarEditor.reg('robla-avatar-editor');
