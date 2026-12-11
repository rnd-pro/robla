import Symbiote, { html } from '@symbiotejs/symbiote';
import 'symbiote-ui/display/EmptyState/EmptyState.js';
import 'symbiote-ui/control/button';
import 'symbiote-ui/list/ListItem/ListItem.js';
import { editor } from '../editor-session.js';
import { EDITOR_TEXT } from '../editor-text.js';

/**
 * `<robla-editor-snapshots>`: the selection history. Choosing a snapshot previews its selection in the tree and the
 * viewport; taking and pinning one writes to the folder.
 */
export class RoblaEditorSnapshots extends Symbiote {
  init$ = {
    'EDITOR/snapshots': [],
    'EDITOR/writable': false,
    noSnapshots: true,
    onSnapshot: () => editor.active?.write('snapshot.take', {}).catch(() => {}),
  };

  renderCallback() {
    // The first row is the current selection; the rest are taken snapshots.
    this.sub('EDITOR/snapshots', (snapshots) => {
      this.$.noSnapshots = snapshots.length < 2;
    });
    this.addEventListener('sn-list-item-select', (event) => {
      editor.active?.previewSnapshot(/** @type {CustomEvent} */ (event).detail.item);
    });
  }
}

RoblaEditorSnapshots.template = html`
  <sn-button size="sm" ${{onclick: 'onSnapshot', '@disabled': '!EDITOR/writable'}}>${EDITOR_TEXT.takeSnapshot}</sn-button>
  <div itemize="EDITOR/snapshots">
    <template>
      <!-- No whitespace inside the item: a text node would fill its default slot and hide the label. -->
      <sn-list-item process-inner-html="false" ${{'$.label': 'label', '$.description': 'meta', '$.item': 'id', '$.selected': 'shown'}}><span slot="suffix">
          <sn-button size="sm" ${{onclick: 'onPin', '@hidden': 'hidePin', '@disabled': '!writable'}}>${EDITOR_TEXT.pin}</sn-button>
          <sn-button size="sm" ${{onclick: 'onPin', '@hidden': 'hideUnpin', '@disabled': '!writable'}}>${EDITOR_TEXT.unpin}</sn-button>
        </span></sn-list-item>
    </template>
  </div>
  <sn-empty-state ${{'@hidden': '!noSnapshots'}}>${EDITOR_TEXT.noSnapshots}</sn-empty-state>
`;

RoblaEditorSnapshots.reg('robla-editor-snapshots');
