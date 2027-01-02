import Symbiote, { html } from '@symbiotejs/symbiote';
import 'symbiote-ui/layout/panel-layout';
import 'symbiote-ui/layout/ProjectTabs/ProjectTabs.js';
import 'symbiote-ui/layout/LayoutSidebar/LayoutSidebar.js';
import 'symbiote-ui/themes/CascadeThemeWidget/CascadeThemeWidget.js';
import { getAllPanels } from 'symbiote-ui/layout/LayoutTree.js';
import '../../components/robla-logo.js';
import styles from './avatar-editor.css.js';
import { tabCapture } from './editor-capture.js';
import { PANELS } from './editor-panels.js';
import { editor, EDITOR_STATE, editorContext, EditorSession, RIG_MODES } from './editor-session.js';
import { EDITOR_TEXT } from './editor-text.js';
import { linkAgents } from './editor-agent-link.js';
import { overridesDraftOf, showHistoryOf } from './editor-history.js';
import { readHandoffs } from './editor-handoff.js';
import { findWorkspace, forgetWorkspace, keepWorkspaceView, UI_WORKSPACES, WORKSPACE_STORAGE, workspaceLayout, workspaceView } from './editor-workspaces.js';
import sceneStyles from './scene-editor.css.js';
import portraitStyles from './portrait-review.css.js';
import { sceneContext, sceneEditor, SceneSession } from './scene-session.js';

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
 * `<robla-avatar-editor>`: the production editor of the character and scene folders the server serves, one tab each.
 * The sidebar chooses a workspace: a layout preset of panels (symbiote-ui panel-layout) and a view for a kind of work;
 * what a person or an agent changes in them is kept per folder and workspace. The Scene workspace works on the scene
 * tabs, the others on the character tabs: choosing a tab of the other kind switches to the workspace last used for
 * it, and choosing a workspace of the other kind brings its last tab back. Choosing in the tree or a snapshot only previews; the buttons write through the
 * server. The same commands are WebMCP tools for an agent (editor-tools.js), acting on the tab in front, and so is
 * the interface itself (editor-ui-tools.js); an agent's waiver stays proposed until a person confirms it here.
 */
export class RoblaAvatarEditor extends Symbiote {
  init$ = {
    'EDITOR/name': EDITOR_TEXT.title,
    'EDITOR/notice': '',
    'EDITOR/writable': false,
    'SCENE/notice': '',
    'SCENE/writable': false,
    place: '',
    sceneFront: false,
    onLogo: () => this.ref.logo.next(),
  };

  /** @type {{ close: () => void } | null} the agent tools and the relay */
  #agents = null;
  /** @type {string[]} the character tabs */
  #ids = [];
  /** @type {string[]} the scene tabs */
  #sceneIds = [];
  #workspace = '';
  /** The workspace to come back to when a character tab is chosen from the Scene workspace. */
  #characterWorkspace = UI_WORKSPACES[0].id;
  /** Whether the folders are open: until then their views are not theirs to keep. */
  #opened = false;
  /** True while the shell puts a kept or default view in place, which is not a change to keep. */
  #restoring = false;
  /** The view last put in place or kept, so a republished but unchanged view is not kept again. */
  #lastView = '';

  #sceneFront() {
    return findWorkspace(this.#workspace)?.kind === 'scene';
  }

  /** The session of the tab in front: the scene tab in the Scene workspace, else the character tab. */
  #front() {
    return this.#sceneFront() ? sceneEditor.active : editor.active;
  }

  /** Without a character folder the editor is a scene editor alone: only the scene workspaces apply. */
  #sceneOnly() {
    return !this.#ids.length && this.#sceneIds.length > 0;
  }

  /** The first character tab is the home tab, or the first scene tab when there is no character folder. */
  #showTabs() {
    let [home, ...rest] = [
      ...this.#ids.map((id) => editor.sessions.get(id)),
      ...this.#sceneIds.map((id) => sceneEditor.sessions.get(id)),
    ];
    if (!home) return;
    let iconOf = (session) => (session.kind === 'scene' ? 'landscape' : 'face');
    this.ref.tabs.setTabs(rest.map((session) => ({
      id: session.id,
      name: session.state.name,
      icon: iconOf(session),
    })), this.#front()?.id, {
      homeId: home.id,
      homeLabel: home.state.name,
      homeIcon: iconOf(home),
    });
    this.$.sceneFront = this.#sceneFront();
    showHistoryOf(this.#front());
    readHandoffs();
    this.$.place = this.#front()?.folder ?? '';
  }

  /**
   * Show a workspace, keeping the character tab in front: its layout and view as last left for that folder, or its
   * defaults.
   *
   * @param {string} id
   */
  selectWorkspace(id) {
    let workspace = findWorkspace(id);
    if (!workspace) throw new Error(`no workspace ${id}`);
    if (workspace.kind === 'character' && this.#sceneOnly()) throw new Error(`no character folder for the ${id} workspace`);
    this.#workspace = id;
    if (workspace.kind === 'character') this.#characterWorkspace = id;
    else if (!sceneEditor.active && this.#sceneIds.length) sceneEditor.activate(this.#sceneIds[0]);
    this.ref.sidebar.setActiveSection(id);
    globalThis.localStorage?.setItem(WORKSPACE_STORAGE.active, id);
    this.#showTabs();
    this.#restore();
  }

  /**
   * @param {string} id
   */
  selectTab(id) {
    let scene = sceneEditor.sessions.has(id);
    if (!scene && !editor.sessions.has(id)) throw new Error(`no tab ${id}`);
    this.#restoring = true;
    if (scene) sceneEditor.activate(id);
    else editor.activate(id);
    if (scene !== this.#sceneFront()) {
      this.selectWorkspace(scene ? UI_WORKSPACES.find((workspace) => workspace.kind === 'scene').id : this.#characterWorkspace);
      return;
    }
    this.#showTabs();
    this.#restore();
  }

  /** The workspace's kept or default layout and view for the folder in front. */
  #restore() {
    let folder = this.#front()?.folder ?? '';
    let layout = this.ref.layout;
    this.#restoring = true;
    // The key is set after the layout, so a workspace left as it opened keeps nothing.
    layout.$['@storage-key'] = '';
    let portrait = !this.#sceneFront() && editor.active?.state.portraitRevision;
    if (portrait && this.#workspace === 'overview') layout.setAttribute('min-panel-inline-size', '176');
    else layout.removeAttribute('min-panel-inline-size');
    layout.setLayout(workspaceLayout(folder, this.#workspace));
    if (folder) layout.$['@storage-key'] = WORKSPACE_STORAGE.layout(folder, this.#workspace);
    this.#showView(workspaceView(folder, this.#workspace, Boolean(editor.active?.state.portraitRevision)));
    this.#restoring = false;
  }

  /**
   * @param {{ stage: string, mode: string, background: string }} view
   */
  #showView({ stage, mode, background }) {
    let session = editor.active;
    if (!this.#opened || !session?.workspace || this.#sceneFront()) return;
    if (!stage || session.stageTitles[stage]) session.showStage(stage);
    if (mode === 'portrait' && !session.state.portraitRevision) mode = EDITOR_STATE.mode;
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
    if (this.#restoring || !this.#opened || !session || this.#sceneFront()) return;
    let view = this.#currentView();
    let text = JSON.stringify(view);
    if (text === this.#lastView) return;
    this.#lastView = text;
    keepWorkspaceView(session.folder, this.#workspace, view);
  }

  /** The defaults of the active workspace for the folder in front. */
  resetLayout() {
    let front = this.#front();
    if (front) forgetWorkspace(front.folder, this.#workspace);
    this.#restore();
  }

  /** The defaults of every workspace for every folder. */
  resetAllLayouts() {
    for (let session of [...editor.sessions.values(), ...sceneEditor.sessions.values()]) {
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
    if (this.#sceneFront()) return this.querySelector('robla-scene-stage canvas');
    let viewport = this.querySelector('robla-editor-viewport');
    if (!viewport) return null;
    let shown = [
      ...viewport.querySelectorAll('.stage > :is(robla-layer-viewport, robla-avatar, robla-portrait-preview)'),
    ].find((element) => !element.hidden);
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
    if (shown?.localName === 'robla-portrait-preview') {
      let preview = /** @type {import('./portrait-preview.js').RoblaPortraitPreview} */ (shown);
      return preview.readyCanvas();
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
      workspaces: UI_WORKSPACES.map(({ id, label, kind, view }) => ({
        id,
        label,
        kind,
        defaultView: view,
        active: id === this.#workspace,
      })),
      view: this.#currentView(),
      tabs: [
        ...this.#ids.map((id) => editor.sessions.get(id)),
        ...this.#sceneIds.map((id) => sceneEditor.sessions.get(id)),
      ].map((session) => ({
        id: session.id,
        kind: session.kind ?? 'character',
        name: session.state.name,
        active: session === this.#front(),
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
    let sessions = workspaces.filter((entry) => entry.kind !== 'scene').map((entry) => new EditorSession(entry));
    let scenes = workspaces.filter((entry) => entry.kind === 'scene').map((entry) => new SceneSession(entry));
    for (let session of sessions) editor.sessions.set(session.id, session);
    for (let scene of scenes) sceneEditor.sessions.set(scene.id, scene);
    this.#ids = sessions.map((session) => session.id);
    this.#sceneIds = scenes.map((scene) => scene.id);
    if (sessions.length) editor.activate(sessions[0].id);
    if (scenes.length) sceneEditor.activate(scenes[0].id);
    else sceneContext.multiPub({ phase: 'empty', statusText: EDITOR_TEXT.scene.noSceneTab });
    if (this.#sceneOnly()) {
      let sceneWorkspaces = UI_WORKSPACES.filter((workspace) => workspace.kind === 'scene');
      this.#showSections(sceneWorkspaces);
      if (!this.#sceneFront()) this.selectWorkspace(sceneWorkspaces[0].id);
    }
    // Agents reach the page before its panels ask the server for their state and while its folders open, so a reload
    // keeps an agent waiting no longer than the page load.
    let commandsOf = (session) => (session ? fetch(`${session.base}editor.json`).then((response) => response.json()).then((info) => info.commands) : []);
    let [characterCommands, sceneCommands] = await Promise.all([
      commandsOf(sessions[0]),
      commandsOf(scenes[0]),
    ]);
    let opened = Promise.withResolvers();
    this.#agents = linkAgents({
      ready: opened.promise,
      characterCommands,
      sceneCommands,
      front: () => this.#front(),
      shell: this,
      hasDraft: (session) => (session.kind === 'scene' ? session.state.dirty : Boolean(overridesDraftOf(session).overrides)),
    });
    this.#showTabs();
    this.#restore();
    await Promise.all([...sessions, ...scenes].map((session) => session.open().catch((error) => session.set({
      statusText: error.message,
    }))));
    this.#showTabs();
    this.#opened = true;
    this.#restore();
    opened.resolve();
  }

  /**
   * @param {typeof UI_WORKSPACES} workspaces
   */
  #showSections(workspaces) {
    this.ref.sidebar.setSections(workspaces.map(({ id, icon, label }) => ({
      id,
      icon,
      label,
    })));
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
    this.#showSections(UI_WORKSPACES);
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
    this.ref.tabs.addEventListener('project-tabs-home', () => this.selectTab(this.#ids[0] ?? this.#sceneIds[0]));
    for (let key of ['lensStage', 'mode', 'background']) this.sub(`EDITOR/${key}`, () => this.#keepView(), false);
    this.sub('EDITOR/activeId', () => {
      this.$.place = this.#front()?.folder ?? '';
    });
    let stored = globalThis.localStorage?.getItem(WORKSPACE_STORAGE.active);
    this.selectWorkspace(findWorkspace(stored ?? '') ? stored : UI_WORKSPACES[0].id);
    this.#init().catch((error) => {
      this.$['EDITOR/notice'] = error.message;
    });
  }

  destroyCallback() {
    this.#agents?.close();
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
    <small ${{'@hidden': 'sceneFront', '@data-writable': 'EDITOR/writable', '@title': 'EDITOR/notice'}}>{{EDITOR/notice}}</small>
    <small ${{'@hidden': '!sceneFront', '@data-writable': 'SCENE/writable', '@title': 'SCENE/notice'}}>{{SCENE/notice}}</small>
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
RoblaAvatarEditor.addRootStyles(sceneStyles);
RoblaAvatarEditor.addRootStyles(portraitStyles);

RoblaAvatarEditor.reg('robla-avatar-editor');
