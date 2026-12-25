import Symbiote, { html } from '@symbiotejs/symbiote';
import 'symbiote-ui/display/EmptyState/EmptyState.js';
import 'symbiote-ui/tree/TreePanel';
import { EDITOR_TEXT } from '../editor-text.js';
import { parseKey } from '../scene-edits.js';
import { addParameterAction } from '../scene-parameter-actions.js';
import { sceneEditor } from '../scene-session.js';
import { sceneTreeItems } from '../scene-views.js';
import { nameTreeRows } from '../tree-names.js';

const TEXT = EDITOR_TEXT.scene;

/**
 * `<robla-scene-layers>`: the scene in front as a tree: the scene and its camera, the layers far to near, the actors,
 * the atmosphere (fog, dust and the effects: particles, wind, lightning, grade) and the sound tracks with their sources.
 * Choosing an item selects it for the inspector and the stage; each layer, fog, dust, effect and sound track can be
 * hidden (muted) in the preview (never in the document), and a layer moved a place farther or nearer (it swaps depths
 * with its neighbour). The atmosphere's actions add fog, dust, rain, hail, wind, lightning or grade.
 */
export class RoblaSceneLayers extends Symbiote {
  init$ = {
    'SCENE/hasScene': false,
    'SCENE/statusText': '',
  };

  /**
   * @param {CustomEvent} event
   */
  #onAction(event) {
    let { item, action } = event.detail;
    let session = sceneEditor.active;
    if (!session) return;
    let { id } = parseKey(item.id);
    let actions = {
      visibility: () => session.toggleHidden(item.id),
      farther: () => session.shiftDepth(id, 1),
      nearer: () => session.shiftDepth(id, -1),
      'add-fog': () => session.addFog(),
      'add-dust': () => session.addDust(),
      'add-rain': () => session.addEffect('rain'),
      'add-hail': () => session.addEffect('hail'),
      'add-wind': () => session.addEffect('wind'),
      'add-lightning': () => session.addEffect('lightning'),
      'add-grade': () => session.addEffect('grade'),
      'add-parameter': () => addParameterAction(session),
    };
    actions[action]?.();
  }

  #fill() {
    let state = sceneEditor.active?.state;
    let tree = this.ref.tree;
    tree.items = state?.doc ? sceneTreeItems(state.doc, new Set(state.hidden), TEXT) : [];
    if (tree.items.length) tree.showTree();
  }

  renderCallback() {
    let tree = this.ref.tree;
    tree.storageKey = 'robla-scene-editor-tree';
    nameTreeRows(tree);
    tree.defaultExpandedIds = [
      'group:layers',
      'group:actors',
      'group:atmosphere',
      'group:parameters',
      'group:sound',
    ];
    this.sub('SCENE/shown', () => this.#fill());
    this.sub('SCENE/selected', (key) => {
      tree.expandAncestors(key);
      tree.selectedId = key;
    });
    tree.addEventListener('sn-tree-select', (event) => {
      let { id } = /** @type {CustomEvent} */ (event).detail.item;
      if (!id.startsWith('group:')) sceneEditor.active?.select(id);
    });
    tree.addEventListener('sn-tree-action', (event) => this.#onAction(/** @type {CustomEvent} */ (event)));
  }
}

RoblaSceneLayers.template = html`
  <sn-tree-panel
    ref="tree"
    aria-label="${TEXT.layersPanel}"
    placeholder="${TEXT.loadingScene}"
    ${{'@hidden': '!SCENE/hasScene'}}
    filter-placeholder="${TEXT.filter}"
    collapse-title="${EDITOR_TEXT.collapseAll}"
  ></sn-tree-panel>
  <sn-empty-state ${{'@hidden': 'SCENE/hasScene'}}>{{SCENE/statusText}}</sn-empty-state>
`;

RoblaSceneLayers.reg('robla-scene-layers');
