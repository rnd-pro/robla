import Symbiote, { html } from '@symbiotejs/symbiote';
import 'symbiote-ui/display/EmptyState/EmptyState.js';
import 'symbiote-ui/control/button';
import 'symbiote-ui/control/Field/Field.js';
import { editor } from '../editor-session.js';
import { EDITOR_TEXT } from '../editor-text.js';

/**
 * `<robla-editor-tours>`: the tours that use the character (stage S8). Links and unlinks a tour's scenes folder, runs
 * the tour checks (`tour.check`) and lists their findings, each with a waiver like the passport's findings. The checks
 * (static and quick) run whenever the panel shows linked tours and again whenever the workspace is read again, so a
 * tour an agent linked, a waiver or an agent's change shows at once, and "no findings" is never shown unchecked.
 */
export class RoblaEditorTours extends Symbiote {
  init$ = {
    'EDITOR/tours': [],
    'EDITOR/tourReports': [],
    'EDITOR/writable': false,
    tourRows: [],
    findingRows: [],
    noTours: true,
    noFindings: true,
    onLink: () => this.#link(),
    onCheck: () => this.#check(),
  };

  #check() {
    let session = editor.active;
    if (!session) return;
    session.client.call('tour.check').then(({ tours }) => {
      session.set({
        tourReports: tours,
      });
    }).catch((error) => session.set({
      notice: error.message,
    }));
  }

  #link() {
    let scenes = this.ref.scenes.value.trim();
    if (!scenes) {
      this.ref.scenes.focus();
      return;
    }
    editor.active?.write('tour.link', {
      scenes,
      locale: this.ref.locale.value.trim(),
    }).then(() => {
      this.ref.scenes.value = '';
      this.#check();
    }).catch(() => {});
  }

  /**
   * @param {any} result
   */
  #waive(result) {
    let reason = this.ref.reason.value.trim();
    if (!reason) {
      editor.active?.set({
        notice: EDITOR_TEXT.reasonNeeded,
      });
      this.ref.reason.focus();
      return;
    }
    editor.active?.waive(result, reason).then(() => {
      this.ref.reason.value = '';
    }).catch(() => {});
  }

  #render() {
    let writable = this.$['EDITOR/writable'];
    let reports = this.$['EDITOR/tourReports'];
    this.$.tourRows = this.$['EDITOR/tours'].map((tour) => {
      let report = reports.find((entry) => entry.scenes === tour.scenes);
      return {
        scenes: tour.scenes,
        locale: report?.locale || tour.locale,
        summary: report ? EDITOR_TEXT.tourSummary(report) : '',
        writable,
        onUnlink: () => editor.active?.write('tour.unlink', {
          scenes: tour.scenes,
        }).catch(() => {}),
      };
    });
    this.$.findingRows = reports.flatMap((report) => report.results.map((result) => {
      let state = result.waivedBy ? 'waived' : result.blocking ? 'blocking' : 'advisory';
      return {
        severity: state,
        severityText: EDITOR_TEXT.severityText[state],
        check: result.check.replace(/^check\//, ''),
        place: result.subject?.slice(report.scenes.length + 1) ?? '',
        message: result.message,
        canWaive: writable && !result.waivedBy && result.severity !== 'hard',
        onWaive: () => this.#waive(result),
      };
    }));
    this.$.noTours = !this.$.tourRows.length;
    this.$.noFindings = !this.$.findingRows.length;
  }

  renderCallback() {
    this.sub('EDITOR/tours', () => {
      // A workspace read again (a write, an agent's change, another tab) may change what the checks find.
      if (this.$['EDITOR/tours'].length) this.#check();
      this.#render();
    });
    this.sub('EDITOR/tourReports', () => this.#render());
    this.sub('EDITOR/writable', () => this.#render());
  }
}

RoblaEditorTours.template = html`
  <div class="link">
    <sn-field process-inner-html="false">
      <input ref="scenes" placeholder="${EDITOR_TEXT.tourScenes}" aria-label="${EDITOR_TEXT.tourScenes}" ${{'@disabled': '!EDITOR/writable'}}>
    </sn-field>
    <sn-field process-inner-html="false">
      <input ref="locale" size="4" placeholder="${EDITOR_TEXT.tourLocale}" aria-label="${EDITOR_TEXT.tourLocale}" ${{'@disabled': '!EDITOR/writable'}}>
    </sn-field>
    <sn-button size="sm" ${{onclick: 'onLink', '@disabled': '!EDITOR/writable'}}>${EDITOR_TEXT.linkTour}</sn-button>
  </div>
  <sn-empty-state ${{'@hidden': '!noTours'}}>${EDITOR_TEXT.noTours}</sn-empty-state>
  <ul itemize="tourRows">
    <template>
      <li>
        <span><code>{{scenes}}</code> {{locale}} <small>{{summary}}</small></span>
        <sn-button size="sm" ${{onclick: 'onUnlink', '@disabled': '!writable'}}>${EDITOR_TEXT.unlinkTour}</sn-button>
      </li>
    </template>
  </ul>
  <sn-button size="sm" ${{onclick: 'onCheck', '@disabled': 'noTours'}}>${EDITOR_TEXT.checkTours}</sn-button>
  <h3>${EDITOR_TEXT.findings}</h3>
  <sn-field process-inner-html="false">
    <input ref="reason" placeholder="${EDITOR_TEXT.reason}" aria-label="${EDITOR_TEXT.reason}" ${{'@disabled': '!EDITOR/writable'}}>
  </sn-field>
  <p ${{'@hidden': '!noFindings'}}>${EDITOR_TEXT.noTourFindings}</p>
  <ul itemize="findingRows">
    <template>
      <li>
        <span><span ${{'@data-severity': 'severity'}}>{{severityText}}</span> <code>{{check}}</code> {{place}}: {{message}}</span>
        <sn-button size="sm" ${{onclick: 'onWaive', '@disabled': '!canWaive'}}>${EDITOR_TEXT.waive}</sn-button>
      </li>
    </template>
  </ul>
`;

RoblaEditorTours.reg('robla-editor-tours');
