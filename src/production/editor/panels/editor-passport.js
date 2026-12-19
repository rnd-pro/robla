import Symbiote, { html } from '@symbiotejs/symbiote';
import 'symbiote-ui/display/EmptyState/EmptyState.js';
import 'symbiote-ui/display/DescriptionList/DescriptionList.js';
import 'symbiote-ui/control/button';
import 'symbiote-ui/control/Field/Field.js';
import { editor } from '../editor-session.js';
import { EDITOR_TEXT } from '../editor-text.js';
import { PRODUCTION_TEXT } from '../production-text.js';

/**
 * `<robla-editor-passport>`: the variant in view (its passport, "Use this variant"), its findings with a waiver
 * reason, and the workspace's decisions, where a person confirms an agent's proposed waiver.
 */
export class RoblaEditorPassport extends Symbiote {
  init$ = {
    'EDITOR/focusLabel': '',
    'EDITOR/passportRows': [],
    'EDITOR/canUse': false,
    'EDITOR/writable': false,
    'EDITOR/decisions': [],
    findingRows: [],
    noFindings: true,
    noDecisions: true,
    onUse: () => editor.active?.useFocused().catch(() => {}),
  };

  /**
   * @param {any} finding
   */
  #waive(finding) {
    let reason = this.ref.reason.value.trim();
    if (!reason) {
      editor.active?.set({
        notice: EDITOR_TEXT.reasonNeeded,
      });
      this.ref.reason.focus();
      return;
    }
    editor.active?.waive(finding, reason).then(() => {
      this.ref.reason.value = '';
    }).catch(() => {});
  }

  renderCallback() {
    this.sub('EDITOR/findings', (findings) => {
      this.$.noFindings = !findings.length;
      this.$.findingRows = findings.map((row) => ({
        check: row.check,
        message: row.message,
        writable: this.$['EDITOR/writable'],
        onWaive: () => this.#waive(row.finding),
      }));
    });
    this.sub('EDITOR/decisions', (decisions) => {
      this.$.noDecisions = !decisions.length;
    });
  }
}

RoblaEditorPassport.template = html`
  <header>
    <h2 ${{'@hidden': '!EDITOR/focusLabel'}}>{{EDITOR/focusLabel}}</h2>
    <sn-empty-state ${{'@hidden': 'EDITOR/focusLabel'}}><span class="material-symbols-outlined">account_tree</span>${EDITOR_TEXT.nothingInView}</sn-empty-state>
    <sn-button size="sm" ${{onclick: 'onUse', '@disabled': '!EDITOR/canUse', '@hidden': '!EDITOR/focusLabel'}}>${EDITOR_TEXT.useVariant}</sn-button>
  </header>
  <sn-description-list itemize="EDITOR/passportRows">
    <template>
      <sn-description-item process-inner-html="false" ${{'@label': 'label'}}>{{value}}</sn-description-item>
    </template>
  </sn-description-list>
  <h3>${EDITOR_TEXT.findings}</h3>
  <sn-field process-inner-html="false">
    <input ref="reason" placeholder="${EDITOR_TEXT.reason}" aria-label="${EDITOR_TEXT.reason}" ${{'@disabled': '!EDITOR/writable'}}>
  </sn-field>
  <p ${{'@hidden': '!noFindings'}}>${EDITOR_TEXT.noFindings}</p>
  <ul itemize="findingRows">
    <template>
      <li>
        <span><code>{{check}}</code> {{message}}</span>
        <sn-button size="sm" ${{onclick: 'onWaive', '@disabled': '!writable'}}>${EDITOR_TEXT.waive}</sn-button>
      </li>
    </template>
  </ul>
  <h3>${EDITOR_TEXT.decisions}</h3>
  <p ${{'@hidden': '!noDecisions'}}>${EDITOR_TEXT.noDecisions}</p>
  <ul itemize="EDITOR/decisions">
    <template>
      <li>
        <span><code>{{id}}</code> {{summary}} <small>{{meta}}</small></span>
        <span ${{'@hidden': '!proposed'}}>
          <sn-button size="sm" ${{onclick: 'onConfirm', '@disabled': '!writable'}}>${EDITOR_TEXT.confirm}</sn-button>
          <sn-button size="sm" ${{onclick: 'onDecline', '@disabled': '!writable'}}>${PRODUCTION_TEXT.decline}</sn-button>
        </span>
      </li>
    </template>
  </ul>
`;

RoblaEditorPassport.reg('robla-editor-passport');
