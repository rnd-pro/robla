import Symbiote, { html } from '@symbiotejs/symbiote';
import 'symbiote-ui/control/button';
import 'symbiote-ui/control/Field/Field.js';
import { annotate, cancelAnnotation, handOff, readHandoffs, reviewContext } from '../editor-handoff.js';
import { PRODUCTION_TEXT } from '../production-text.js';

/** The handoffs are read again this long after the last change they hear of. */
const READ_DELAY_MS = 300;

/**
 * `<robla-editor-handoffs>`: annotate the canvas of the tab in front and hand off what is wrong, with what it is about
 * and a note; then each handoff of the folder with its context, the responses, and Accept or Reopen for a person.
 */
export class RoblaEditorHandoffs extends Symbiote {
  init$ = {
    'REVIEW/handoffs': [],
    'REVIEW/noHandoffs': true,
    'REVIEW/writable': false,
    'REVIEW/annotating': false,
    'REVIEW/marked': false,
    'REVIEW/markText': '',
    'REVIEW/findingText': '',
    'EDITOR/suggestions': [],
    'EDITOR/activeId': '',
    'SCENE/doc': null,
    'SCENE/activeId': '',
    onAnnotate: () => annotate(),
    onCancel: () => cancelAnnotation(),
    onHandOff: () => {
      let note = this.ref.note.value.trim();
      if (!note) {
        this.ref.note.focus();
        return;
      }
      handOff(note, this.ref.target.value).then((item) => {
        if (item) this.ref.note.value = '';
      });
    },
  };

  #timer = null;

  renderCallback() {
    let later = () => {
      clearTimeout(this.#timer);
      this.#timer = setTimeout(() => readHandoffs(), READ_DELAY_MS);
    };
    for (let key of ['EDITOR/suggestions', 'EDITOR/activeId', 'SCENE/doc', 'SCENE/activeId']) this.sub(key, later, false);
    // A select's options cannot come from a template (the parser drops it), so they are made here.
    this.sub('REVIEW/targets', (targets) => {
      this.ref.target.replaceChildren(...targets.map((/** @type {any} */ option) => new Option(option.label, option.value, false, option.chosen)));
    });
    readHandoffs();
  }
}

RoblaEditorHandoffs.template = html`
  <div class="link">
    <sn-button size="sm" ${{onclick: 'onAnnotate', '@disabled': '!REVIEW/writable', '@hidden': 'REVIEW/annotating'}}>${PRODUCTION_TEXT.annotate}</sn-button>
  </div>
  <section ${{'@hidden': '!REVIEW/annotating'}}>
    <p>{{REVIEW/markText}}</p>
    <small>{{REVIEW/findingText}}</small>
    <sn-field process-inner-html="false">
      <select ref="target" aria-label="${PRODUCTION_TEXT.handoffTarget}"></select>
    </sn-field>
    <sn-field process-inner-html="false">
      <input ref="note" placeholder="${PRODUCTION_TEXT.handoffNote}" aria-label="${PRODUCTION_TEXT.handoffNote}">
    </sn-field>
    <div class="link">
      <sn-button size="sm" ${{onclick: 'onHandOff', '@disabled': '!REVIEW/marked'}}>${PRODUCTION_TEXT.handOff}</sn-button>
      <sn-button size="sm" ${{onclick: 'onCancel'}}>${PRODUCTION_TEXT.annotateCancel}</sn-button>
    </div>
  </section>
  <p ${{'@hidden': '!REVIEW/noHandoffs'}}>${PRODUCTION_TEXT.noHandoffs}</p>
  <ul itemize="REVIEW/handoffs">
    <template>
      <li ${{'@data-state': 'state'}}>
        <span>
          {{summary}} <small>{{meta}}</small>
          <small class="responses">{{responses}}</small>
          <small>{{decision}}</small>
          <img ${{'@src': 'frameUrl', '@alt': 'summary', '@hidden': '!hasFrameUrl'}}>
          <sn-field process-inner-html="false" ${{'@hidden': '!canRespond'}}>
            <input placeholder="${PRODUCTION_TEXT.respondNote}" aria-label="${PRODUCTION_TEXT.respondNote}">
          </sn-field>
        </span>
        <span>
          <sn-button size="sm" ${{onclick: 'onFrame', '@hidden': '!hasFrame'}}>${PRODUCTION_TEXT.show}</sn-button>
          <sn-button size="sm" ${{onclick: 'onRespond', '@hidden': '!canRespond'}}>${PRODUCTION_TEXT.respond}</sn-button>
          <sn-button size="sm" ${{onclick: 'onAccept', '@hidden': '!canDecide'}}>${PRODUCTION_TEXT.accept}</sn-button>
          <sn-button size="sm" ${{onclick: 'onReopen', '@hidden': '!canReopen'}}>${PRODUCTION_TEXT.reopen}</sn-button>
        </span>
      </li>
    </template>
  </ul>
`;

RoblaEditorHandoffs.reg('robla-editor-handoffs');
