import Symbiote, { html } from '@symbiotejs/symbiote';
import 'symbiote-ui/list/ListItem/ListItem.js';
import { editor } from '../editor-session.js';
import { EDITOR_TEXT } from '../editor-text.js';

/**
 * `<robla-editor-stages>`: the production stages with their status, as a lens (choosing one shows its catalog
 * items), and the actions the workspace suggests next.
 */
export class RoblaEditorStages extends Symbiote {
  init$ = {
    'EDITOR/stages': [],
    'EDITOR/suggestions': [],
    noSuggestions: true,
  };

  renderCallback() {
    this.sub('EDITOR/suggestions', (suggestions) => {
      this.$.noSuggestions = !suggestions.length;
    });
    this.addEventListener('sn-list-item-select', (event) => {
      editor.active?.showStage(/** @type {CustomEvent} */ (event).detail.item);
    });
  }
}

RoblaEditorStages.template = html`
  <div itemize="EDITOR/stages">
    <template>
      <!-- No whitespace inside the item: a text node would fill its default slot and hide the label. -->
      <sn-list-item process-inner-html="false" ${{'$.label': 'label', '$.item': 'stage', '$.selected': 'lens', '@title': 'note'}}><span slot="suffix" ${{'@data-status': 'status'}}>{{statusText}}</span></sn-list-item>
    </template>
  </div>
  <h3>${EDITOR_TEXT.next}</h3>
  <p ${{'@hidden': '!noSuggestions'}}>${EDITOR_TEXT.noSuggestions}</p>
  <ul itemize="EDITOR/suggestions">
    <template>
      <li><code>{{action}}</code> {{target}}: {{reason}}</li>
    </template>
  </ul>
`;

RoblaEditorStages.reg('robla-editor-stages');
