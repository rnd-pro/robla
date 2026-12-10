import Symbiote, { html } from '@symbiotejs/symbiote';
import 'symbiote-ui/tree/TreeView';
import 'symbiote-ui/control/segmented-control';
import '../../components/robla-avatar.js';
import './layer-viewport.js';
import './avatar-inspector.js';
import styles from './avatar-editor.css.js';
import { EDITOR_TEXT } from './editor-text.js';
import { parseTreeId, passportRows, slotTreeItems, snapshotSelection, variantView } from './editor-model.js';

const STAGE_DONE = 'DONE';
/** The inspector's changes are checked on the server once the sliders rest this long. */
const CHECK_DELAY_MS = 300;

/**
 * Run a production command on the editor server; the server adds the character folder.
 *
 * @param {string} name
 * @param {Record<string, unknown>} [args]
 */
export async function runCommand(name, args = {}) {
  let response = await fetch(`/api/${name}`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
    },
    body: JSON.stringify(args),
  });
  let body = await response.json();
  if (!response.ok) throw new Error(body.error ?? `${name} failed`);
  return body.result;
}

/**
 * @param {Record<string, string>} labels value -> label
 */
function segments(labels) {
  return Object.entries(labels).map(([value, label]) => `<button type="button" value="${value}">${label}</button>`).join('');
}

/**
 * `<robla-avatar-editor>`: the read-only production viewer of one character workspace. Slot tree with passports,
 * the layer on its parent (layer, onion, A/B flip) or the packed avatar live, the stage lens with suggested actions
 * and catalog items, and snapshots. Choosing a variant or a snapshot changes only what is shown. In the live mode
 * the inspector tunes the packed avatar with overrides, checks them on the server and exports them as a download.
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
    onCompare: () => this.#updateCompare(),
  };

  #workspace = null;
  #selection = {};
  #focus = null;
  #liveAvatar = null;
  #liveOverrides = null;
  #checkTimer = null;

  async #loadWorkspace() {
    try {
      let [workspace, suggestions] = await Promise.all([
        runCommand('workspace.get'),
        runCommand('stage.suggest'),
        fetch('/editor.json').then((response) => response.json()).then(({ liveAvatar, liveOverrides }) => {
          this.#liveAvatar = liveAvatar;
          this.#liveOverrides = liveOverrides;
        }),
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
      if (!this.#liveAvatar) this.ref.mode.querySelector('[value="live"]').remove();
      this.#renderStages();
      this.#renderSnapshots();
      this.#renderTree();
      let firstLayer = Object.keys(workspace.slots).find((slotId) => workspace.slots[slotId].parent) ?? Object.keys(workspace.slots)[0];
      if (firstLayer) this.#focusOn(firstLayer, null);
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
    runCommand('catalog.search', { stage: this.$.lensStage }).then((items) => {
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
        onSelect: preview({}),
      },
      ...this.#workspace.snapshots.map((snapshot) => ({
        label: snapshot.label || snapshot.id,
        meta: [snapshot.pinned ? 'pinned' : '', snapshot.by, snapshot.at].filter(Boolean).join(' '),
        onSelect: preview(snapshotSelection(this.#workspace, snapshot.id)),
      })),
    ];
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
    this.$.findings = (view.passport.findings ?? []).map(({ check, message }) => ({
      check,
      message,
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
      runCommand('overrides.check', {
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
    this.ref.tree.storageKey = 'robla-avatar-editor-tree';
    this.ref.tree.addEventListener('sn-tree-select', (event) => {
      let { slot, variant } = parseTreeId(event.detail.item.id);
      this.#focusOn(slot, variant);
    });
    this.ref.mode.addEventListener('sn-segmented-change', () => this.#setMode(this.ref.mode.value));
    this.ref.background.addEventListener('sn-segmented-change', () => {
      this.ref.viewport.setAttribute('background', this.ref.background.value);
    });
    this.#loadWorkspace();
  }
}

RoblaAvatarEditor.template = html`
  <header>
    <h1>{{name}}</h1>
    <sn-segmented-control ref="mode" value="onion">${segments(EDITOR_TEXT.modes)}</sn-segmented-control>
    <sn-segmented-control ref="background" value="checker">${segments(EDITOR_TEXT.backgrounds)}</sn-segmented-control>
    <label>${EDITOR_TEXT.compareWith} <select ref="compare" ${{onchange: 'onCompare'}}></select></label>
    <small>${EDITOR_TEXT.readOnly}</small>
  </header>
  <nav>
    <h2>${EDITOR_TEXT.slots}</h2>
    <sn-tree-view ref="tree"></sn-tree-view>
  </nav>
  <main>
    <robla-layer-viewport ref="viewport" mode="onion" background="checker"></robla-layer-viewport>
    <robla-avatar ref="live" hidden></robla-avatar>
    <p ${{'@hidden': '!statusText'}}>{{statusText}}</p>
  </main>
  <aside>
    <section ${{'@hidden': '!liveMode'}}>
      <h2>${EDITOR_TEXT.inspectorTitle}</h2>
      <robla-avatar-inspector ref="inspector"></robla-avatar-inspector>
    </section>
    <section ${{'@hidden': 'liveMode'}}>
      <h2>${EDITOR_TEXT.passport} {{focusLabel}}</h2>
      <dl itemize="passportRows">
        <template>
          <div>
            <dt>{{label}}</dt>
            <dd>{{value}}</dd>
          </div>
        </template>
      </dl>
    </section>
    <section ${{'@hidden': 'liveMode'}}>
      <h2>${EDITOR_TEXT.findings}</h2>
      <ul itemize="findings">
        <template>
          <li><code>{{check}}</code> {{message}}</li>
        </template>
      </ul>
    </section>
    <section ${{'@hidden': 'liveMode'}}>
      <h2>${EDITOR_TEXT.stages}</h2>
      <ol itemize="stages">
        <template>
          <li>
            <button type="button" ${{onclick: 'onSelect', '@aria-pressed': 'lens'}}>{{stage}}</button>
            <span>{{status}}</span>
          </li>
        </template>
      </ol>
      <h3>${EDITOR_TEXT.catalog} {{lensStage}}</h3>
      <ul itemize="catalogItems">
        <template>
          <li><code>{{id}}</code> <strong>{{title}}</strong> {{summary}}</li>
        </template>
      </ul>
      <h3>${EDITOR_TEXT.next}</h3>
      <ul itemize="suggestions">
        <template>
          <li><code>{{action}}</code> {{target}}: {{reason}}</li>
        </template>
      </ul>
    </section>
  </aside>
  <footer>
    <h2>${EDITOR_TEXT.snapshots}</h2>
    <ul itemize="snapshots">
      <template>
        <li><button type="button" ${{onclick: 'onSelect'}}>{{label}}</button> <small>{{meta}}</small></li>
      </template>
    </ul>
  </footer>
`;

RoblaAvatarEditor.rootStyles = styles;

RoblaAvatarEditor.reg('robla-avatar-editor');
