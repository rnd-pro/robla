import Symbiote, { html } from '@symbiotejs/symbiote';
import 'symbiote-ui/display/EmptyState/EmptyState.js';
import { EDITOR_TEXT } from '../editor-text.js';

/**
 * `<robla-editor-catalog>`: the catalog items (traits, presets, effects, checks, recipes) for the stage chosen in
 * the stages panel.
 */
export class RoblaEditorCatalog extends Symbiote {
  init$ = {
    'EDITOR/lensTitle': '',
    'EDITOR/catalogItems': [],
    noItems: true,
  };

  renderCallback() {
    this.sub('EDITOR/catalogItems', (items) => {
      this.$.noItems = !items.length;
    });
  }
}

RoblaEditorCatalog.template = html`
  <h3>${EDITOR_TEXT.catalog}: {{EDITOR/lensTitle}}</h3>
  <sn-empty-state ${{'@hidden': '!noItems'}}>${EDITOR_TEXT.noCatalogItems}</sn-empty-state>
  <ul itemize="EDITOR/catalogItems">
    <template>
      <li><code>{{id}}</code> <strong>{{title}}</strong> {{summary}}</li>
    </template>
  </ul>
`;

RoblaEditorCatalog.reg('robla-editor-catalog');
