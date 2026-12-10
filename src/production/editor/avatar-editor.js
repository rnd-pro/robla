import Symbiote from '@symbiotejs/symbiote';
import 'symbiote-ui/tree/TreeView';
import 'symbiote-ui/control/segmented-control';
import 'symbiote-ui/control/Button/Button.js';
import 'symbiote-ui/control/Field/Field.js';
import '../../components/robla-avatar.js';
import './layer-viewport.js';
import '../../components/robla-avatar-inspector.js';
import styles from './avatar-editor.css.js';
import template from './avatar-editor.tpl.js';
import { createEditorClient } from './editor-client.js';
import { EDITOR_TEXT } from './editor-text.js';
import { registerEditorTools } from './editor-tools.js';
import { decisionRows, parseTreeId, passportRows, slotTreeItems, snapshotSelection, variantView } from './editor-model.js';

const STAGE_DONE = 'DONE';
/** The inspector's changes are checked on the server once the sliders rest this long. */
const CHECK_DELAY_MS = 300;

/**
 * `<robla-avatar-editor>`: the production editor of one character workspace. Slot tree with passports, the layer on
 * its parent (layer, onion, A/B flip) or the packed avatar live, the stage lens with suggested actions and catalog
 * items, and snapshots. Choosing in the tree or a snapshot only previews; the buttons write through the server: use
 * a variant, take or pin a snapshot, waive a finding, confirm an agent's waiver, save overrides. In the live mode the
 * inspector tunes the packed avatar. The same commands are WebMCP tools for an agent (see editor-tools.js); an
 * agent's waiver stays proposed until a person confirms it here.
 */
export class RoblaAvatarEditor extends Symbiote {
  init$ = {
    name: EDITOR_TEXT.title,
    statusText: EDITOR_TEXT.loading,
    focusLabel: '',
    passportRows: [],
    findings: [],
    stages: [],
    suggestions: [],
    catalogItems: [],
    snapshots: [],
    lensStage: '',
    liveMode: false,
    notice: '',
    writable: false,
    canUse: false,
    decisions: [],
    onCompare: () => this.#updateCompare(),
    onUse: () => this.#write('variant.select', {
      slot: this.#focus.slot,
      variant: this.#focus.variant,
    }).catch(() => {}),
    onSnapshot: () => this.#write('snapshot.take', {}).catch(() => {}),
  };

  #workspace = null;
  #selection = {};
  #focus = null;
  #liveAvatar = null;
  #liveOverrides = null;
  #checkTimer = null;
  #client = createEditorClient();
  #tools = [];

  /**
   * Run a write command and show the workspace it leaves. An agent's call goes through here too, so the page never
   * shows a stale workspace after a write.
   *
   * @param {string} name
   * @param {Record<string, unknown>} input
   * @param {'person' | 'agent'} [actor]
   */
  async #write(name, input, actor = 'person') {
    try {
      let result = await this.#client.call(name, input, {
        actor,
        write: true,
      });
      this.$.notice = `${EDITOR_TEXT.done} ${name}`;
      await this.#loadWorkspace();
      return result;
    } catch (error) {
      this.$.notice = error.message;
      throw error;
    }
  }

  async #init() {
    let info = await fetch('/editor.json').then((response) => response.json());
    this.#liveAvatar = info.liveAvatar;
    this.#liveOverrides = info.liveOverrides;
    this.$.writable = info.writable;
    this.$.notice = info.writable ? EDITOR_TEXT.writable : `${EDITOR_TEXT.readOnly} ${info.holder?.owner} (pid ${info.holder?.pid})`;
    this.ref.inspector.savable = info.writable;
    if (!this.#liveAvatar) this.ref.mode.querySelector('[value="live"]').remove();
    this.#tools = await registerEditorTools(this, info.commands, (name, input, write) => (write
      ? this.#write(name, input, 'agent')
      : this.#client.call(name, input, { actor: 'agent' })));
    await this.#loadWorkspace();
  }

  async #loadWorkspace() {
    try {
      let [workspace, suggestions] = await Promise.all([
        this.#client.call('workspace.get'),
        this.#client.call('stage.suggest'),
      ]);
      if (!workspace) {
        this.$.statusText = EDITOR_TEXT.noWorkspace;
        return;
      }
      this.#workspace = workspace;
      this.$.name = workspace.name ?? workspace.id;
      this.$.statusText = '';
      this.$.suggestions = suggestions.map(({ action, target, reason }) => ({
        action,
        target,
        reason,
      }));
      this.#renderStages();
      this.#renderSnapshots();
      this.#renderDecisions();
      this.#renderTree();
      let firstLayer = Object.keys(workspace.slots).find((slotId) => workspace.slots[slotId].parent) ?? Object.keys(workspace.slots)[0];
      if (this.#focus && workspace.slots[this.#focus.slot]) this.#focusOn(this.#focus.slot, this.#focus.variant);
      else if (firstLayer) this.#focusOn(firstLayer, null);
    } catch (error) {
      this.$.statusText = error.message;
    }
  }

  #renderTree() {
    let tree = this.ref.tree;
    tree.items = slotTreeItems(this.#workspace, this.#selection);
    if (this.#focus) tree.selectedId = `${this.#focus.slot}/${this.#focus.variant}`;
  }

  #renderStages() {
    let stages = Object.entries(this.#workspace.stages);
    if (!this.$.lensStage) this.$.lensStage = (stages.find(([, entry]) => entry.status !== STAGE_DONE) ?? stages[0])?.[0] ?? '';
    this.$.stages = stages.map(([stage, entry]) => ({
      stage,
      status: entry.status,
      note: entry.note,
      lens: stage === this.$.lensStage ? 'true' : 'false',
      onSelect: () => {
        this.$.lensStage = stage;
        this.#renderStages();
      },
    }));
    this.#client.call('catalog.search', { stage: this.$.lensStage }).then((items) => {
      this.$.catalogItems = items.map(({ id, itemVersion, title, summary }) => ({
        id: `${id}@${itemVersion}`,
        title,
        summary,
      }));
    }).catch((error) => {
      this.$.statusText = error.message;
    });
  }

  #renderSnapshots() {
    let preview = (selection) => () => {
      this.#selection = selection;
      this.#renderTree();
      if (this.#focus) this.#focusOn(this.#focus.slot, null);
    };
    this.$.snapshots = [
      {
        label: EDITOR_TEXT.current,
        meta: '',
        hidePin: true,
        hideUnpin: true,
        writable: this.$.writable,
        onSelect: preview({}),
        onPin: () => {},
      },
      ...this.#workspace.snapshots.map((snapshot) => ({
        label: snapshot.label || snapshot.id,
        meta: [snapshot.pinned ? 'pinned' : '', snapshot.by, snapshot.at].filter(Boolean).join(' '),
        hidePin: snapshot.pinned,
        hideUnpin: !snapshot.pinned,
        writable: this.$.writable,
        onSelect: preview(snapshotSelection(this.#workspace, snapshot.id)),
        onPin: () => this.#write('snapshot.pin', {
          id: snapshot.id,
          pinned: !snapshot.pinned,
        }).catch(() => {}),
      })),
    ];
  }

  #renderDecisions() {
    this.$.decisions = decisionRows(this.#workspace).map((row) => ({
      ...row,
      onConfirm: () => {
        if (!globalThis.confirm(`${EDITOR_TEXT.confirmGrant} ${row.id}: ${row.summary}`)) return;
        this.#write('decision.grant', {
          id: row.id,
        }).catch(() => {});
      },
    }));
  }

  /**
   * A person waives a finding of the variant in view, for its subject, with the reason typed above the findings.
   *
   * @param {{ check: string, subject?: string }} finding
   */
  #waive(finding) {
    let reason = this.ref.reason.value.trim();
    if (!reason) {
      this.$.notice = EDITOR_TEXT.reasonNeeded;
      this.ref.reason.focus();
      return;
    }
    this.#write('decision.waive', {
      check: finding.check,
      scope: finding.subject ?? 'avatar',
      reason,
    }).then(() => {
      this.ref.reason.value = '';
    }).catch(() => {});
  }

  /**
   * @param {string} slotId
   * @param {string | null} variantId null shows the slot's shown variant
   */
  #focusOn(slotId, variantId) {
    if (variantId) this.#selection = {
      ...this.#selection,
      [slotId]: variantId,
    };
    let view = variantView(this.#workspace, slotId, variantId, this.#selection);
    if (!view) return;
    this.#focus = {
      slot: view.slot,
      variant: view.variant,
    };
    this.$.focusLabel = `${view.slot} / ${view.variant}`;
    this.$.passportRows = passportRows(view.passport).map(({ key, value }) => ({
      label: EDITOR_TEXT.passportRows[key] ?? key,
      value,
    }));
    this.$.canUse = this.$.writable && this.#workspace.slots[view.slot].selected !== view.variant;
    this.$.findings = (view.passport.findings ?? []).map((finding) => ({
      check: finding.check,
      message: finding.message,
      writable: this.$.writable,
      onWaive: () => this.#waive(finding),
    }));
    this.ref.viewport.view = view;
    this.#fillCompare(view);
    this.#renderTree();
  }

  /**
   * @param {NonNullable<ReturnType<typeof variantView>>} view
   */
  #fillCompare(view) {
    let select = this.ref.compare;
    select.replaceChildren(...[
      view.parent ? ['', `${EDITOR_TEXT.parent} (${view.parent.slot})`] : null,
      ...view.siblings.map((sibling) => [sibling, sibling]),
    ].filter(Boolean).map(([value, label]) => new Option(label, value)));
    this.#updateCompare();
  }

  #updateCompare() {
    let value = this.ref.compare.value;
    let other = value && this.#focus ? variantView(this.#workspace, this.#focus.slot, value, this.#selection) : null;
    this.ref.viewport.compare = other?.layer ?? null;
  }

  /**
   * @param {string} mode
   */
  #setMode(mode) {
    let live = mode === 'live';
    this.$.liveMode = live;
    this.ref.viewport.hidden = live;
    this.ref.live.hidden = !live;
    if (live && !this.ref.live.getAttribute('src')) this.ref.live.setAttribute('src', this.#liveAvatar);
    if (!live) this.ref.viewport.setAttribute('mode', mode);
  }

  async #attachInspector() {
    let overrides = this.#liveOverrides ? await fetch(this.#liveOverrides).then((response) => response.json()) : null;
    this.ref.inspector.attach(this.ref.live, overrides);
  }

  /**
   * @param {any} overrides
   */
  #checkOverrides(overrides) {
    clearTimeout(this.#checkTimer);
    this.#checkTimer = setTimeout(() => {
      this.#client.call('overrides.check', {
        overrides,
      }).then((result) => this.ref.inspector.showCheck(result)).catch((error) => {
        this.ref.inspector.showCheck({
          errors: [error.message],
        });
      });
    }, CHECK_DELAY_MS);
  }

  renderCallback() {
    this.ref.live.addEventListener('robla-ready', () => this.#attachInspector());
    this.ref.inspector.addEventListener('robla-overrides-change', (event) => {
      this.#checkOverrides(/** @type {CustomEvent} */ (event).detail.overrides);
    });
    this.ref.inspector.addEventListener('robla-overrides-save', (event) => {
      this.#write('overrides.save', {
        overrides: /** @type {CustomEvent} */ (event).detail.overrides,
      }).then((saved) => {
        this.#liveOverrides = `/character/${saved.file}`;
        this.ref.inspector.showCheck(saved);
      }).catch((error) => this.ref.inspector.showCheck({
        errors: [error.message],
      }));
    });
    this.ref.tree.storageKey = 'robla-avatar-editor-tree';
    this.ref.tree.addEventListener('sn-tree-select', (event) => {
      let { slot, variant } = parseTreeId(event.detail.item.id);
      this.#focusOn(slot, variant);
    });
    this.ref.mode.addEventListener('sn-segmented-change', () => this.#setMode(this.ref.mode.value));
    this.ref.background.addEventListener('sn-segmented-change', () => {
      this.ref.viewport.setAttribute('background', this.ref.background.value);
    });
    this.#init().catch((error) => {
      this.$.statusText = error.message;
    });
  }

  destroyCallback() {
    for (let tool of this.#tools) tool.unregister();
  }
}

RoblaAvatarEditor.template = template;
RoblaAvatarEditor.rootStyles = styles;

RoblaAvatarEditor.reg('robla-avatar-editor');
