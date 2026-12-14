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
import './panels/editor-tours.js';
import './panels/editor-perform.js';
import './panels/editor-issues.js';
import styles from './avatar-editor.css.js';
import { tabCapture } from './editor-capture.js';
import { editor, EDITOR_STATE, editorContext, EditorSession, RIG_MODES } from './editor-session.js';
import { EDITOR_TEXT } from './editor-text.js';
import { connectRelay } from 'symbiote-ui/webmcp/relay-client';
import { registerEditorTools, runEditorTool } from './editor-tools.js';
import { findWorkspace, forgetWorkspace, keepWorkspaceView, UI_WORKSPACES, WORKSPACE_STORAGE, workspaceLayout, workspaceView } from './editor-workspaces.js';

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
  tours: {
    title: EDITOR_TEXT.toursPanel,
    icon: 'movie',
    component: 'robla-editor-tours',
  },
  perform: {
    title: EDITOR_TEXT.performPanel,
    icon: 'record_voice_over',
    component: 'robla-editor-perform',
  },
  issues: {
    title: EDITOR_TEXT.issuesPanel,
    icon: 'checklist',
    component: 'robla-editor-issues',
  },
  settings: {
    title: EDITOR_TEXT.settingsPanel,
    icon: 'settings',
    component: 'robla-editor-settings',
  },
};

/** The longest a viewport capture waits for the avatar to load before it reads the canvas as it is. */
const AVATAR_READY_MS = 10000;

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
 * sidebar chooses a workspace: a layout preset of panels (symbiote-ui panel-layout) and a view for a kind of work;
 * what a person or an agent changes in them is kept per character folder and workspace. Choosing in the tree or a snapshot only previews; the buttons write through the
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

  /** @type {{ unregister: () => void } | null} */
  #tools = null;
  /** @type {{ close: () => void } | null} */
  #relay = null;
  /** @type {string[]} */
  #ids = [];
  #workspace = '';
  /** Whether the folders are open: until then their views are not theirs to keep. */
  #opened = false;
  /** True while the shell puts a kept or default view in place, which is not a change to keep. */
  #restoring = false;
  /** The view last put in place or kept, so a republished but unchanged view is not kept again. */
  #lastView = '';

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
   * Show a workspace, keeping the character tab in front: its layout and view as last left for that folder, or its
   * defaults.
   *
   * @param {string} id
   */
  selectWorkspace(id) {
    if (!findWorkspace(id)) throw new Error(`no workspace ${id}`);
    this.#workspace = id;
    this.ref.sidebar.setActiveSection(id);
    globalThis.localStorage?.setItem(WORKSPACE_STORAGE.active, id);
    this.#restore();
  }

  /**
   * @param {string} id
   */
  selectTab(id) {
    if (!editor.sessions.has(id)) throw new Error(`no tab ${id}`);
    this.#restoring = true;
    editor.activate(id);
    this.#showTabs();
    this.#restore();
  }

  /** The workspace's kept or default layout and view for the folder in front. */
  #restore() {
    let folder = editor.active?.folder ?? '';
    let layout = this.ref.layout;
    this.#restoring = true;
    // The key is set after the layout, so a workspace left as it opened keeps nothing.
    layout.$['@storage-key'] = '';
    layout.setLayout(workspaceLayout(folder, this.#workspace));
    if (folder) layout.$['@storage-key'] = WORKSPACE_STORAGE.layout(folder, this.#workspace);
    this.#showView(workspaceView(folder, this.#workspace));
    this.#restoring = false;
  }

  /**
   * @param {{ stage: string, mode: string, background: string }} view
   */
  #showView({ stage, mode, background }) {
    let session = editor.active;
    if (!this.#opened || !session?.workspace) return;
    if (!stage || session.stageTitles[stage]) session.showStage(stage);
    session.set({
      mode: session.state.hasRig || !RIG_MODES.includes(mode) ? mode : EDITOR_STATE.mode,
      background,
    });
    this.#lastView = JSON.stringify(this.#currentView());
  }

  #currentView() {
    let { lensStage, mode, background } = editor.active?.state ?? EDITOR_STATE;
    return {
      stage: lensStage,
      mode,
      background,
    };
  }

  #keepView() {
    let session = editor.active;
    if (this.#restoring || !this.#opened || !session) return;
    let view = this.#currentView();
    let text = JSON.stringify(view);
    if (text === this.#lastView) return;
    this.#lastView = text;
    keepWorkspaceView(session.folder, this.#workspace, view);
  }

  /** The defaults of the active workspace for the folder in front. */
  resetLayout() {
    if (editor.active) forgetWorkspace(editor.active.folder, this.#workspace);
    this.#restore();
  }

  /** The defaults of every workspace for every folder. */
  resetAllLayouts() {
    for (let session of editor.sessions.values()) {
      for (let { id } of UI_WORKSPACES) forgetWorkspace(session.folder, id);
    }
    this.#restore();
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

  /** The canvas the viewport shows, once its avatar is drawn: a viewport a workspace has just opened loads it first. */
  async viewportCanvas() {
    let viewport = this.querySelector('robla-editor-viewport');
    if (!viewport) return null;
    let shown = [...viewport.querySelectorAll('.stage > :is(robla-layer-viewport, robla-avatar)')].find((element) => !element.hidden);
    if (shown?.localName === 'robla-avatar' && shown.hasAttribute('src') && !shown.hasAttribute('ready')) {
      await new Promise((resolve) => {
        let timer = setTimeout(resolve, AVATAR_READY_MS);
        shown.addEventListener('robla-ready', () => {
          clearTimeout(timer);
          resolve();
        }, {
          once: true,
        });
      });
    }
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
      workspaces: UI_WORKSPACES.map(({ id, label, view }) => ({
        id,
        label,
        defaultView: view,
        active: id === this.#workspace,
      })),
      view: this.#currentView(),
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
    this.#restore();
    await Promise.all(sessions.map((session) => session.open().catch((error) => session.set({
      statusText: error.message,
    }))));
    this.#showTabs();
    this.#opened = true;
    this.#restore();
    this.#tools = registerEditorTools(sessions[0].commands, (name, input, write) => (write
      ? editor.active.write(name, input, 'agent')
      : editor.active.client.call(name, input, { actor: 'agent' })), this);
    this.#relay = connectRelay({
      run: runEditorTool,
      on: {
        revision: ({ workspace, revision }) => {
          let session = editor.sessions.get(workspace);
          // Opened again, not only reloaded: a write outside the page may come with a newly packed avatar.
          if (session && session.client.revision !== revision) session.open();
        },
      },
    });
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
    for (let key of ['lensStage', 'mode', 'background']) this.sub(`EDITOR/${key}`, () => this.#keepView(), false);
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
    this.#tools?.unregister();
    this.#relay?.close();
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
