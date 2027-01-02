import { PubSub } from '@symbiotejs/symbiote';
import { createEditorClient } from './editor-client.js';
import { EDITOR_TEXT } from './editor-text.js';
import { inspectGraph } from '../production-graph.js';
import { PRODUCTION_TEXT } from './production-text.js';
import { decisionRows, passportRows, readOnlyNotice, rigTreeItems, slotTreeItems, snapshotSelection, TREE_IDS, variantView } from './editor-model.js';

const STAGE_DONE = 'PASSED';

/** Views that draw the packed rig rather than one source layer. */
export const RIG_MODES = [
  'assembled',
  'live',
];

/**
 * What the editor panels show for the workspace in front, published as the `EDITOR` named context: each panel binds
 * `EDITOR/<key>`, and a tab switch publishes the other workspace's state at once.
 */
export const EDITOR_STATE = {
  name: '',
  notice: '',
  statusText: EDITOR_TEXT.loading,
  writable: false,
  treeItems: [],
  branches: [],
  portrait: null,
  portraitRevision: '',
  selectedTreeId: '',
  focusLabel: '',
  passportRows: [],
  canUse: false,
  findings: [],
  decisions: [],
  stages: [],
  lensStage: '',
  lensTitle: '',
  catalogItems: [],
  suggestions: [],
  snapshots: [],
  mode: 'onion',
  background: 'checker',
  hasRig: false,
  hideRigNotice: false,
  view: null,
  compareOptions: [],
  compareValue: '',
  compare: null,
  liveAvatar: null,
  hiddenLayers: [],
  tours: [],
  tourReports: [],
};

/** The folder state of the tab in front, and the interface's own (the same for every tab). */
export const editorContext = PubSub.registerCtx({
  ...EDITOR_STATE,
  activeId: '',
  liveReady: 0,
  uiType: 100,
  uiDensity: 100,
  viewScale: 1,
  captureOn: false,
  performMood: 'idle',
  performSpeaking: '',
}, 'EDITOR');

/**
 * One character folder the server serves: its command client, workspace and what is in view. Its state is the
 * `EDITOR` context's while it is the active tab; the others keep theirs for when they come back.
 */
export class EditorSession {
  /** @type {typeof EDITOR_STATE} */
  state = structuredClone(EDITOR_STATE);
  active = false;
  workspace = null;
  /** @type {any} the packed avatar, when the folder has one */
  rig = null;
  liveOverrides = null;
  commands = [];
  /** @type {Record<string, string>} stage id -> title */
  stageTitles = {};
  #selection = {};
  /** The snapshot whose selection is in view; empty for the current selection. */
  #previewed = '';
  #focus = null;
  /** Loads started so far: only the latest one is shown, as an earlier one may answer later with an older workspace. */
  #loads = 0;

  /**
   * @param {{ id: string, name: string, folder: string, base: string }} entry a workspace the server lists
   */
  constructor({ id, name, folder, base }) {
    this.id = id;
    this.folder = folder;
    this.base = base;
    this.client = createEditorClient(base);
    this.state.name = name;
  }

  /**
   * @param {Partial<typeof EDITOR_STATE>} changes
   */
  set(changes) {
    Object.assign(this.state, changes);
    if ('hasRig' in changes || 'portrait' in changes) {
      this.state.hideRigNotice = Boolean(this.state.hasRig || this.state.portrait);
      changes = {
        ...changes,
        hideRigNotice: this.state.hideRigNotice,
      };
    }
    if (this.active) editorContext.multiPub(changes);
  }

  publish() {
    editorContext.multiPub(this.state);
  }

  async open() {
    let info = await fetch(`${this.base}editor.json`).then((response) => response.json());
    this.commands = info.commands;
    this.stageTitles = info.stages ?? {};
    this.liveOverrides = info.liveOverrides;
    this.rig = info.liveAvatar ? await fetch(info.liveAvatar).then((response) => response.json()) : null;
    this.set({
      writable: info.writable,
      notice: readOnlyNotice(info),
      liveAvatar: info.liveAvatar,
      hasRig: Boolean(this.rig),
    });
    await this.load();
  }

  /**
   * Run a write command and show the workspace it leaves.
   *
   * @param {string} name
   * @param {Record<string, unknown>} input
   * @param {'person' | 'agent'} [actor]
   */
  async write(name, input, actor = editor.agentDriving ? 'agent' : 'person') {
    try {
      let result = await this.client.call(name, input, {
        actor,
        write: true,
      });
      this.set({
        notice: `${EDITOR_TEXT.done} ${name}`,
      });
      await this.load();
      return result;
    } catch (error) {
      this.set({
        notice: error.message,
      });
      throw error;
    }
  }

  async load() {
    let ticket = ++this.#loads;
    try {
      let [workspace, suggestions] = await Promise.all([
        this.client.call('workspace.get'),
        this.client.call('stage.suggest'),
      ]);
      if (ticket !== this.#loads) return;
      if (!workspace) {
        this.set({
          statusText: EDITOR_TEXT.noWorkspace,
        });
        return;
      }
      let portrait = workspace.portrait ? await this.client.call('portrait.status') : null;
      if (ticket !== this.#loads) return;
      let assembly = portrait?.steps.find(row => row.slot === 'assembly');
      let portraitRevision = assembly?.revision
        && assembly.record.files.some(file => file.path === 'portrait/portrait.json')
        ? assembly.revision : '';
      let mode = this.state.mode;
      if (!this.workspace && portraitRevision) mode = 'portrait';
      if (mode === 'portrait' && !portraitRevision) mode = 'onion';
      this.workspace = workspace;
      this.set({
        portrait,
        portraitRevision,
        mode,
        name: workspace.name ?? workspace.id,
        branches: inspectGraph(workspace),
        statusText: '',
        tours: workspace.tours ?? [],
        suggestions: suggestions.map(({ action, target, reason }) => ({
          action,
          target,
          reason,
        })),
      });
      this.#renderStages();
      this.#renderSnapshots();
      this.#renderDecisions();
      let slots = workspace.slots;
      let first = portrait && slots.master ? 'master'
        : Object.keys(slots).find(slot => slots[slot].parent) ?? Object.keys(slots)[0];
      if (this.#focus && slots[this.#focus.slot]) this.focusOn(this.#focus.slot, this.#focus.variant);
      else if (first) this.focusOn(first, null);
      else this.#renderTree();
    } catch (error) {
      this.set({
        statusText: error.message,
      });
    }
  }

  #renderTree() {
    let labels = {
      pick: this.state.writable ? EDITOR_TEXT.pickVariant : '',
      picked: EDITOR_TEXT.pickedVariant,
      findingCount: EDITOR_TEXT.findingCount,
      snapshotCount: EDITOR_TEXT.snapshotCount,
    };
    let hidden = this.state.hiddenLayers;
    let rig = this.rig ? [{
      id: TREE_IDS.rig,
      label: EDITOR_TEXT.rigLayers,
      icon: 'stacks',
      badges: [
        `${this.rig.layers.length}`,
      ],
      actions: [
        {
          id: 'visibility',
          icon: hidden.length ? 'visibility_off' : 'visibility',
          label: hidden.length ? EDITOR_TEXT.showAll : EDITOR_TEXT.hideAll,
          pressed: !hidden.length,
        },
      ],
      children: rigTreeItems(this.rig, hidden, {
        hide: EDITOR_TEXT.hideLayer,
        show: EDITOR_TEXT.showLayer,
      }),
    }] : [];
    this.set({
      treeItems: [
        ...rig,
        {
          id: TREE_IDS.slots,
          label: EDITOR_TEXT.sourceSlots,
          icon: 'photo_library',
          badges: [
            `${Object.keys(this.workspace?.slots ?? {}).length}`,
          ],
          children: slotTreeItems(this.workspace, this.#selection, labels),
        },
      ],
      selectedTreeId: this.#focus ? TREE_IDS.variant(this.#focus.slot, this.#focus.variant) : '',
    });
  }

  #renderStages() {
    let stages = Object.entries(this.workspace.stages);
    let lensStage = this.state.lensStage || ((stages.find(([, entry]) => entry.status !== STAGE_DONE) ?? stages[0])?.[0] ?? '');
    this.set({
      lensStage,
      lensTitle: this.stageTitles[lensStage] ?? lensStage,
      stages: stages.map(([stage, entry]) => ({
        stage,
        label: `${stage} ${this.stageTitles[stage] ?? ''}`.trim(),
        status: entry.status,
        statusText: EDITOR_TEXT.stageStatus[entry.status] ?? entry.status,
        note: entry.note || this.stageTitles[stage] || stage,
        lens: stage === lensStage,
      })),
    });
    this.client.call('catalog.search', { stage: lensStage }).then((items) => {
      this.set({
        catalogItems: items.map(({ id, itemVersion, title, summary }) => ({
          id: `${id}@${itemVersion}`,
          title,
          summary,
        })),
      });
    }).catch((error) => {
      this.set({
        statusText: error.message,
      });
    });
  }

  /**
   * Show a stage's catalog items (the stage lens).
   *
   * @param {string} stage
   */
  showStage(stage) {
    this.set({
      lensStage: stage,
    });
    this.#renderStages();
  }

  /**
   * Preview a snapshot's selection in the tree and the viewport; an empty id goes back to the current selection.
   *
   * @param {string} id
   */
  previewSnapshot(id) {
    this.#previewed = id;
    this.#selection = id ? snapshotSelection(this.workspace, id) : {};
    if (this.#focus) this.focusOn(this.#focus.slot, null);
    else this.#renderTree();
    this.#renderSnapshots();
  }

  #renderSnapshots() {
    this.set({
      snapshots: [
        {
          id: '',
          label: EDITOR_TEXT.current,
          meta: '',
          shown: !this.#previewed,
          hidePin: true,
          hideUnpin: true,
          writable: this.state.writable,
          onPin: () => {},
        },
        ...this.workspace.snapshots.map((snapshot) => ({
          id: snapshot.id,
          label: snapshot.label || snapshot.id,
          meta: [snapshot.pinned ? EDITOR_TEXT.pinned : '', snapshot.by, snapshot.at].filter(Boolean).join(' '),
          shown: this.#previewed === snapshot.id,
          hidePin: snapshot.pinned,
          hideUnpin: !snapshot.pinned,
          writable: this.state.writable,
          onPin: (/** @type {Event} */ event) => {
            // The button sits in the snapshot's row, which would preview it.
            event.stopPropagation();
            this.write('snapshot.pin', {
              id: snapshot.id,
              pinned: !snapshot.pinned,
            }).catch(() => {});
          },
        })),
      ],
    });
  }

  #renderDecisions() {
    this.set({
      decisions: decisionRows(this.workspace).map((row) => ({
        ...row,
        writable: this.state.writable,
        onConfirm: () => {
          // An agent driving the page gets no dialog: the server refuses it a grant.
          if (!editor.agentDriving && !globalThis.confirm(`${EDITOR_TEXT.confirmGrant} ${row.id}: ${row.summary}`)) return;
          this.write('decision.grant', {
            id: row.id,
          }).catch(() => {});
        },
        onDecline: () => {
          let note = editor.agentDriving ? '' : globalThis.prompt(`${PRODUCTION_TEXT.declineAsk} ${row.id}: ${row.summary}`, '');
          if (note === null) return;
          this.write('decision.decline', {
            id: row.id,
            ...(note ? { note } : {}),
          }).catch(() => {});
        },
      })),
    });
  }

  /**
   * A person waives a finding of the variant in view, for its subject.
   *
   * @param {{ check: string, subject?: string, message?: string }} finding
   * @param {string} reason
   */
  waive(finding, reason) {
    return this.write('decision.waive', {
      check: finding.check,
      scope: finding.subject ?? 'avatar',
      reason,
      ...(finding.message ? { message: finding.message } : {}),
    });
  }

  /**
   * @param {string} slotId
   * @param {string | null} variantId null shows the slot's shown variant
   */
  focusOn(slotId, variantId) {
    if (variantId) this.#selection = {
      ...this.#selection,
      [slotId]: variantId,
    };
    let view = variantView(this.workspace, slotId, variantId, this.#selection);
    if (!view) return;
    this.#focus = {
      slot: view.slot,
      variant: view.variant,
    };
    let compareOptions = [
      view.parent ? {
        value: '',
        label: `${EDITOR_TEXT.parent} (${view.parent.slot})`,
      } : null,
      ...view.siblings.map((sibling) => ({
        value: sibling,
        label: sibling,
      })),
      view.slot !== 'master' && this.workspace.slots.master ? {
        value: '@master',
        label: EDITOR_TEXT.master,
      } : null,
    ].filter(Boolean);
    this.set({
      focusLabel: `${view.slot} / ${view.variant}`,
      passportRows: passportRows(view.passport).map(({ key, value }) => ({
        label: EDITOR_TEXT.passportRows[key] ?? key,
        value,
      })),
      canUse: this.state.writable && this.workspace.slots[view.slot].selected !== view.variant,
      findings: (view.passport.findings ?? []).map((finding) => ({
        check: finding.check,
        message: finding.message,
        finding,
      })),
      view,
      compareOptions,
    });
    this.setCompare(compareOptions[0]?.value ?? '');
    this.#renderTree();
  }

  /**
   * @param {string} value a sibling variant id, '@master' or '' for the parent
   */
  setCompare(value) {
    let other = null;
    if (value === '@master') other = variantView(this.workspace, 'master', null, this.#selection);
    else if (value && this.#focus) other = variantView(this.workspace, this.#focus.slot, value, this.#selection);
    this.set({
      compareValue: value,
      compare: other?.layer ?? null,
    });
  }

  useFocused() {
    return this.write('variant.select', {
      slot: this.#focus.slot,
      variant: this.#focus.variant,
    });
  }

  /**
   * @param {string} slotId
   * @param {string} variantId
   */
  pick(slotId, variantId) {
    return this.write('variant.select', {
      slot: slotId,
      variant: variantId,
    });
  }

  /**
   * Hide or show a packed layer, or all of them (`null`).
   *
   * @param {string | null} layerId
   */
  toggleLayer(layerId) {
    let hidden = new Set(this.state.hiddenLayers);
    if (layerId === null) hidden = new Set(hidden.size ? [] : this.rig.layers.map((layer) => layer.id));
    else if (hidden.has(layerId)) hidden.delete(layerId);
    else hidden.add(layerId);
    this.set({
      hiddenLayers: [...hidden],
    });
    this.#renderTree();
  }
}

/**
 * The sessions the server serves and the one in front; the panels act on `editor.active`. `liveElement` is the
 * viewport's `<robla-avatar>`, which the inspector tunes.
 */
export const editor = {
  /** @type {Map<string, EditorSession>} */
  sessions: new Map(),
  /** @type {EditorSession | null} */
  active: null,
  /** @type {any} */
  liveElement: null,
  /** True while an agent's interface action runs (editor-ui-tools.js): the writes it causes are the agent's. */
  agentDriving: false,

  /**
   * @param {string} id
   */
  activate(id) {
    let next = this.sessions.get(id);
    if (!next || next === this.active) return;
    if (this.active) this.active.active = false;
    next.active = true;
    this.active = next;
    next.publish();
    editorContext.pub('activeId', id);
  },
};
