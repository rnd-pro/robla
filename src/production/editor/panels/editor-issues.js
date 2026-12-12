import Symbiote, { html } from '@symbiotejs/symbiote';
import 'symbiote-ui/control/button';
import 'symbiote-ui/control/Field/Field.js';
import { editor } from '../editor-session.js';
import { EDITOR_TEXT } from '../editor-text.js';

/**
 * @param {{ id: string, status: string, detail?: string, reason: string }} entry
 */
function presenceRow({ id, status, detail = '', reason }) {
  return {
    id,
    detail,
    reason,
    statusText: EDITOR_TEXT.presence[status] ?? status,
    severity: status === 'missing' ? 'blocking' : '',
  };
}

/**
 * `<robla-editor-issues>`: where the character stands against the base standard (`base.report`: each criterion met,
 * missing or left to review, and each required mouth and emotion present or missing), everything still open
 * (`issues.list`) and the recorded issues resolved so far. A person or an agent records an issue no check reports
 * and resolves it with a note. Read again whenever the workspace is.
 */
export class RoblaEditorIssues extends Symbiote {
  init$ = {
    'EDITOR/suggestions': [],
    'EDITOR/writable': false,
    'EDITOR/liveReady': 0,
    standardRows: [],
    visemeRows: [],
    emotionRows: [],
    issueRows: [],
    resolvedRows: [],
    baseText: '',
    baseSeverity: '',
    noIssues: true,
    onAdd: () => this.#add(),
  };

  #read() {
    let session = editor.active;
    if (!session) return;
    let writable = this.$['EDITOR/writable'];
    session.client.call('issues.list', {
      resolved: true,
    }).then(({ issues, resolved }) => {
      this.$.issueRows = issues.map((issue) => ({
        ...issue,
        canResolve: writable && Boolean(issue.id),
        onResolve: () => this.#resolve(issue.id),
      }));
      this.$.noIssues = !issues.length;
      this.$.resolvedRows = resolved.map((issue) => ({
        ...issue,
        note: `${issue.resolution.note} (${issue.resolution.by}, ${issue.resolution.at})`,
      }));
    }).catch((error) => this.#notice(error));
    if (!session.state.hasRig) {
      this.$.standardRows = [];
      this.$.visemeRows = [];
      this.$.emotionRows = [];
      this.$.baseText = '';
      return;
    }
    session.client.call('base.report').then(({ visemes, emotions, standard }) => {
      this.$.standardRows = standard.criteria.map(({ id, status, text, reason }) => presenceRow({
        id,
        status,
        detail: text,
        reason,
      }));
      this.$.visemeRows = visemes.map(({ sounds, ...viseme }) => presenceRow({
        ...viseme,
        detail: sounds,
      }));
      this.$.emotionRows = emotions.map(presenceRow);
      this.$.baseText = standard.met ? EDITOR_TEXT.baseMet : EDITOR_TEXT.baseNotMet;
      this.$.baseSeverity = standard.met ? '' : 'blocking';
    }).catch((error) => this.#notice(error));
  }

  #add() {
    let text = this.ref.text.value.trim();
    if (!text) {
      this.ref.text.focus();
      return;
    }
    editor.active?.write('issue.add', {
      text,
      subject: this.ref.subject.value.trim(),
    }).then(() => {
      this.ref.text.value = '';
      this.ref.subject.value = '';
    }).catch(() => {});
  }

  /**
   * @param {string} id
   */
  #resolve(id) {
    let note = this.ref.note.value.trim();
    if (!note) {
      editor.active?.set({
        notice: EDITOR_TEXT.noteNeeded,
      });
      this.ref.note.focus();
      return;
    }
    editor.active?.write('issue.resolve', {
      id,
      note,
    }).then(() => {
      this.ref.note.value = '';
    }).catch(() => {});
  }

  /**
   * @param {Error} error
   */
  #notice(error) {
    editor.active?.set({
      notice: error.message,
    });
  }

  renderCallback() {
    // The suggestions are published on every read of the workspace: a write, an agent's change, another tab.
    this.sub('EDITOR/suggestions', () => this.#read());
    this.sub('EDITOR/liveReady', () => this.#read(), false);
  }
}

RoblaEditorIssues.template = html`
  <h3>${EDITOR_TEXT.baseLevel}</h3>
  <p ${{'@data-severity': 'baseSeverity'}}>{{baseText}}</p>
  <h3>${EDITOR_TEXT.standard}</h3>
  <ul itemize="standardRows">
    <template>
      <li><span><code>{{id}}</code> {{detail}} <small>{{reason}}</small></span><span ${{'@data-severity': 'severity'}}>{{statusText}}</span></li>
    </template>
  </ul>
  <h3>${EDITOR_TEXT.visemes}</h3>
  <ul itemize="visemeRows">
    <template>
      <li><span><code>{{id}}</code> {{detail}} <small>{{reason}}</small></span><span ${{'@data-severity': 'severity'}}>{{statusText}}</span></li>
    </template>
  </ul>
  <h3>${EDITOR_TEXT.emotions}</h3>
  <ul itemize="emotionRows">
    <template>
      <li><span><code>{{id}}</code> <small>{{reason}}</small></span><span ${{'@data-severity': 'severity'}}>{{statusText}}</span></li>
    </template>
  </ul>
  <h3>${EDITOR_TEXT.openIssues}</h3>
  <div class="link">
    <sn-field process-inner-html="false">
      <input ref="text" placeholder="${EDITOR_TEXT.issueText}" aria-label="${EDITOR_TEXT.issueText}" ${{'@disabled': '!EDITOR/writable'}}>
    </sn-field>
    <sn-field process-inner-html="false">
      <input ref="subject" size="8" placeholder="${EDITOR_TEXT.issueSubject}" aria-label="${EDITOR_TEXT.issueSubject}" ${{'@disabled': '!EDITOR/writable'}}>
    </sn-field>
    <sn-button size="sm" ${{onclick: 'onAdd', '@disabled': '!EDITOR/writable'}}>${EDITOR_TEXT.addIssue}</sn-button>
  </div>
  <sn-field process-inner-html="false">
    <input ref="note" placeholder="${EDITOR_TEXT.issueNote}" aria-label="${EDITOR_TEXT.issueNote}" ${{'@disabled': '!EDITOR/writable'}}>
  </sn-field>
  <p ${{'@hidden': '!noIssues'}}>${EDITOR_TEXT.noIssues}</p>
  <ul itemize="issueRows">
    <template>
      <li>
        <span><code>{{kind}}</code> {{subject}}: {{message}} <small>{{action}}</small></span>
        <sn-button size="sm" ${{onclick: 'onResolve', '@hidden': '!canResolve'}}>${EDITOR_TEXT.resolveIssue}</sn-button>
      </li>
    </template>
  </ul>
  <h3>${EDITOR_TEXT.resolvedIssues}</h3>
  <ul itemize="resolvedRows">
    <template>
      <li><span><code>{{id}}</code> {{subject}}: {{text}} <small>{{note}}</small></span></li>
    </template>
  </ul>
`;

RoblaEditorIssues.reg('robla-editor-issues');
