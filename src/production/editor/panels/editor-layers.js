import Symbiote, { html } from '@symbiotejs/symbiote';
import 'symbiote-ui/display/EmptyState/EmptyState.js';
import 'symbiote-ui/tree/TreePanel';
import { editor } from '../editor-session.js';
import { EDITOR_TEXT } from '../editor-text.js';
import { parseTreeId, TREE_IDS } from '../editor-model.js';
import { packedLayerView } from '../packed-layer.js';
import { nameTreeRows } from '../tree-names.js';

/**
 * `<robla-editor-layers>`: the layer tree. The packed rig's layers with their visibility (it shows in the assembled
 * and live views), and the source slots with their variants over time; choosing a variant previews it, its pick
 * button makes it the slot's variant. Choosing a packed layer shows it in the viewport and the Passport: its source
 * slot when one has its id, else the layer as packed (the rig records no source slot for it).
 */
export class RoblaEditorLayers extends Symbiote {
  init$ = {
    'EDITOR/hasRig': false,
    'EDITOR/portrait': null,
    '+hideRigNotice': () => Boolean(this.$['EDITOR/hasRig'] || this.$['EDITOR/portrait']),
    'EDITOR/writable': false,
  };

  /**
   * @param {CustomEvent} event
   */
  #onAction(event) {
    let { item, action } = event.detail;
    let session = editor.active;
    if (!session) return;
    let target = parseTreeId(item.id);
    if (action === 'visibility') session.toggleLayer(item.id === TREE_IDS.rig ? null : target.layer);
    if (action === 'pick' && target.variant && session.state.writable) session.pick(target.slot, target.variant).catch(() => {});
  }

  /**
   * @param {string} layerId
   */
  #showPacked(layerId) {
    let session = editor.active;
    if (!session) return;
    if (session.workspace?.slots?.[layerId]) {
      session.focusOn(layerId, null);
      return;
    }
    let shown = packedLayerView(session.rig, layerId, new URL(session.state.liveAvatar ?? '', globalThis.location.href).href, EDITOR_TEXT.packedLayer);
    if (!shown) return;
    session.set({
      view: shown.view,
      focusLabel: EDITOR_TEXT.packedLayer.title(layerId),
      passportRows: shown.rows,
      canUse: false,
      findings: [],
      compareOptions: [],
      compare: null,
    });
  }

  renderCallback() {
    let tree = this.ref.tree;
    tree.storageKey = 'robla-avatar-editor-tree';
    nameTreeRows(tree);
    tree.defaultExpandedIds = [
      TREE_IDS.rig,
      TREE_IDS.slots,
    ];
    this.sub('EDITOR/treeItems', (items) => {
      tree.items = items;
      if (items.length) tree.showTree();
    });
    // While a packed layer is in view the tree keeps it chosen, whichever variant the session last focused.
    let select = () => {
      let packed = editor.active?.state.view?.packed;
      let id = packed ? TREE_IDS.layer(packed) : editor.active?.state.selectedTreeId;
      if (!id) return;
      tree.expandAncestors(id);
      tree.selectedId = id;
    };
    this.sub('EDITOR/selectedTreeId', select);
    this.sub('EDITOR/view', select, false);
    tree.addEventListener('sn-tree-select', (event) => {
      let target = parseTreeId(/** @type {CustomEvent} */ (event).detail.item.id);
      if (target.kind === 'slot') {
        editor.active?.focusOn(target.slot, target.variant);
        if (editor.active?.state.mode === 'portrait') editor.active.set({
          mode: 'layer',
        });
      }
      if (target.kind === 'layer') this.#showPacked(target.layer);
    });
    tree.addEventListener('sn-tree-action', (event) => this.#onAction(/** @type {CustomEvent} */ (event)));
  }
}

RoblaEditorLayers.template = html`
  <sn-tree-panel
    ref="tree"
    aria-label="${EDITOR_TEXT.layers}"
    placeholder="${EDITOR_TEXT.loading}"
    filter-placeholder="${EDITOR_TEXT.filter}"
    collapse-title="${EDITOR_TEXT.collapseAll}"
  ></sn-tree-panel>
  <sn-empty-state ${{
    '@hidden': 'hideRigNotice',
  }}>${EDITOR_TEXT.noRig}</sn-empty-state>
`;

RoblaEditorLayers.reg('robla-editor-layers');
