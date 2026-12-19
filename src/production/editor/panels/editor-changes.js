import Symbiote, { html } from '@symbiotejs/symbiote';
import 'symbiote-ui/control/button';
import 'symbiote-ui/control/Field/Field.js';
import { checkpoint, readHistory } from '../editor-history.js';
import { PRODUCTION_TEXT } from '../production-text.js';

/** The history is read again this long after the last change it hears of. */
const READ_DELAY_MS = 300;

/**
 * `<robla-editor-changes>`: the production history of the tab in front (character or scene): where it stands for a
 * resume, the refused drafts to merge or dismiss, a checkpoint, and each recorded change with who made it and an
 * Undo that takes back only that change.
 */
export class RoblaEditorChanges extends Symbiote {
  init$ = {
    'HISTORY/resumeText': '',
    'HISTORY/drafts': [],
    'HISTORY/entries': [],
    'HISTORY/writable': false,
    'HISTORY/noDrafts': true,
    'HISTORY/noEntries': true,
    'EDITOR/suggestions': [],
    'SCENE/doc': null,
    onCheckpoint: () => {
      let label = this.ref.label.value.trim();
      if (!label) {
        this.ref.label.focus();
        return;
      }
      checkpoint(label).then(() => {
        this.ref.label.value = '';
      });
    },
  };

  #timer = null;

  renderCallback() {
    // A character workspace is read again after each write (its suggestions are published), a scene after each load
    // and each notice, as a refused save leaves its document as it was.
    let later = () => {
      clearTimeout(this.#timer);
      this.#timer = setTimeout(() => readHistory(), READ_DELAY_MS);
    };
    this.sub('EDITOR/suggestions', later, false);
    this.sub('SCENE/doc', later, false);
    this.sub('SCENE/notice', later, false);
    readHistory();
  }
}

RoblaEditorChanges.template = html`
  <p>{{HISTORY/resumeText}}</p>
  <small>${PRODUCTION_TEXT.trust}</small>
  <div class="link">
    <sn-field process-inner-html="false">
      <input ref="label" placeholder="${PRODUCTION_TEXT.checkpointLabel}" aria-label="${PRODUCTION_TEXT.checkpointLabel}" ${{'@disabled': '!HISTORY/writable'}}>
    </sn-field>
    <sn-button size="sm" ${{onclick: 'onCheckpoint', '@disabled': '!HISTORY/writable'}}>${PRODUCTION_TEXT.checkpoint}</sn-button>
  </div>
  <h3>${PRODUCTION_TEXT.drafts}</h3>
  <p ${{'@hidden': '!HISTORY/noDrafts'}}>${PRODUCTION_TEXT.noDrafts}</p>
  <ul itemize="HISTORY/drafts">
    <template>
      <li>
        <span><code>#{{seq}}</code> {{summary}}</span>
        <span>
          <sn-button size="sm" title="${PRODUCTION_TEXT.mergeHint}" ${{onclick: 'onMerge', '@disabled': '!writable'}}>${PRODUCTION_TEXT.merge}</sn-button>
          <sn-button size="sm" title="${PRODUCTION_TEXT.useMineHint}" ${{onclick: 'onMine', '@disabled': '!writable'}}>${PRODUCTION_TEXT.useMine}</sn-button>
          <sn-button size="sm" ${{onclick: 'onDismiss', '@disabled': '!writable'}}>${PRODUCTION_TEXT.dismiss}</sn-button>
        </span>
      </li>
    </template>
  </ul>
  <h3>${PRODUCTION_TEXT.entries}</h3>
  <p ${{'@hidden': '!HISTORY/noEntries'}}>${PRODUCTION_TEXT.noEntries}</p>
  <ul itemize="HISTORY/entries">
    <template>
      <li ${{'@data-actor': 'kind'}}>
        <span>{{summary}} <small>{{meta}}</small></span>
        <sn-button size="sm" ${{onclick: 'onUndo', '@hidden': '!canUndo'}}>${PRODUCTION_TEXT.undo}</sn-button>
      </li>
    </template>
  </ul>
`;

RoblaEditorChanges.reg('robla-editor-changes');
