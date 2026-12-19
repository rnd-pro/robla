import Symbiote, { html } from '@symbiotejs/symbiote';
import 'symbiote-ui/control/button';
import 'symbiote-ui/control/Field/Field.js';
import { annotate } from '../editor-handoff.js';
import { frontSession } from '../editor-history.js';
import { PRODUCTION_TEXT } from '../production-text.js';

/** The review is read again this long after the last change it hears of. */
const READ_DELAY_MS = 300;

/**
 * The rows of a character's review: one per check of a variant, and with `all` one for each variant without any, so
 * a variant's acceptance and its outstanding checks read apart.
 *
 * @param {any} review quality.review
 * @param {boolean} all
 */
function characterRows(review, all) {
  return review.layers.flatMap((layer) => layer.variants.flatMap((variant) => {
    let base = {
      label: `${layer.slot} / ${variant.variant}${variant.selected ? ' *' : ''}`,
      acceptance: PRODUCTION_TEXT.acceptance(variant.acceptance),
      frame: PRODUCTION_TEXT.frameOf(variant.frame),
      slot: layer.slot,
      variant: variant.variant,
    };
    let checks = variant.checks.filter((check) => all || check.outstanding || check.waiver);
    if (!checks.length) {
      return all ? [{
        ...base,
        check: '',
        state: PRODUCTION_TEXT.noChecks,
        severity: 'none',
        mask: true,
        finding: null,
      }] : [];
    }
    return checks.map((check) => ({
      ...base,
      check: check.check,
      message: check.message,
      state: PRODUCTION_TEXT.checkState(check),
      severity: check.outstanding ? 'blocking' : check.waiver?.state === 'granted' ? 'waived' : 'advisory',
      // Every layer image has its alpha noise to show, a finding of it or not.
      mask: true,
      finding: {
        check: check.check,
        severity: check.severity,
        message: check.message,
        slot: layer.slot,
        variant: variant.variant,
        frame: variant.frame,
      },
    }));
  }));
}

/**
 * @param {any} review quality.review of a scene
 * @param {boolean} all
 */
function sceneRows(review, all) {
  return review.findings.filter((finding) => all || finding.outstanding).map((finding) => ({
    label: finding.target ? `${finding.target.kind} ${finding.target.id}` : finding.path ?? '',
    acceptance: '',
    frame: PRODUCTION_TEXT.frameOf(finding.frame),
    check: finding.check,
    message: finding.message,
    state: PRODUCTION_TEXT.checkState(finding),
    severity: finding.outstanding ? 'blocking' : 'advisory',
    mask: false,
    target: finding.target,
    finding: {
      id: finding.check,
      severity: finding.severity,
      message: finding.message,
      path: finding.path,
      frame: finding.frame,
    },
  }));
}

/**
 * `<robla-editor-quality>`: the quality review of the tab in front. For a character, each layer variant's acceptance
 * apart from its outstanding checks, with severity and waiver state, linked to the layer (Show) and its frame; the
 * problem pixels of a check that measures them (Pixels: before and after, the marks on or off, or against another
 * variant). For a scene, each finding with the part and composition it is about. Hand off starts an annotation of
 * the canvas with the finding attached (Handoffs panel).
 */
export class RoblaEditorQuality extends Symbiote {
  init$ = {
    'EDITOR/suggestions': [],
    'EDITOR/activeId': '',
    'SCENE/doc': null,
    'SCENE/activeId': '',
    summary: '',
    rows: [],
    noRows: true,
    all: false,
    maskShown: false,
    maskTitle: '',
    before: '',
    beforeMask: '',
    after: '',
    afterMask: '',
    marksOn: true,
    onAll: () => {
      this.$.all = !this.$.all;
      this.#read();
    },
    onMarks: () => {
      this.$.marksOn = this.ref.marks.checked;
    },
    onCompare: () => {
      if (this.#masked) this.#mask(this.#masked.slot, this.#masked.variant, this.ref.compare.value || null);
    },
    onCloseMask: () => {
      this.$.maskShown = false;
      this.#masked = null;
    },
  };

  #timer = null;
  #reading = 0;
  /** @type {{ slot: string, variant: string } | null} */
  #masked = null;

  async #read() {
    let session = frontSession();
    if (!session) return;
    let ticket = ++this.#reading;
    let review = await session.client.call('quality.review').catch(() => null);
    if (ticket !== this.#reading) return;
    let scene = session.kind === 'scene';
    let rows = review ? (scene ? sceneRows(review, this.$.all) : characterRows(review, this.$.all)) : [];
    this.$.summary = review ? PRODUCTION_TEXT.qualitySummary(review.summary) : PRODUCTION_TEXT.noQuality;
    this.$.noRows = !rows.length;
    this.$.rows = rows.map((row) => ({
      ...row,
      onShow: () => (scene ? session.select(row.target ? `${row.target.kind}:${row.target.id}` : 'scene') : session.focusOn(row.slot, row.variant)),
      canShow: !scene || Boolean(row.target && row.target.kind !== 'asset'),
      onPixels: () => this.#mask(row.slot, row.variant, null),
      onHandOff: () => {
        if (!scene) session.focusOn(row.slot, row.variant);
        else if (row.target) session.select(`${row.target.kind}:${row.target.id}`);
        annotate(row.finding);
      },
    }));
  }

  /**
   * @param {string} slot
   * @param {string} variant
   * @param {string | null} against
   */
  async #mask(slot, variant, against) {
    let session = frontSession();
    let mask = await session?.client.call('quality.mask', {
      slot,
      variant,
      ...(against ? { against } : {}),
    }).catch((error) => {
      session.set({
        notice: error.message,
      });
      return null;
    });
    if (!mask) return;
    this.#masked = {
      slot,
      variant,
    };
    let siblings = Object.keys(session.workspace?.slots[slot]?.variants ?? {}).filter((id) => id !== variant);
    // A select's options cannot come from a template (the parser drops it), so they are made here.
    this.ref.compare.replaceChildren(new Option(PRODUCTION_TEXT.asGenerated, ''), ...siblings.map((id) => new Option(id, id)));
    this.ref.compare.value = against ?? '';
    this.$.maskTitle = mask.box ? PRODUCTION_TEXT.maskTitle(mask) : PRODUCTION_TEXT.noPixels;
    this.$.before = mask.images?.before ?? '';
    this.$.beforeMask = mask.images?.beforeMask ?? '';
    this.$.after = mask.images?.after ?? '';
    this.$.afterMask = mask.images?.afterMask ?? '';
    this.$.maskShown = true;
  }

  renderCallback() {
    let later = () => {
      clearTimeout(this.#timer);
      this.#timer = setTimeout(() => this.#read(), READ_DELAY_MS);
    };
    for (let key of ['EDITOR/suggestions', 'EDITOR/activeId', 'SCENE/doc', 'SCENE/activeId']) this.sub(key, later, false);
    this.#read();
  }
}

RoblaEditorQuality.template = html`
  <p>{{summary}}</p>
  <label>
    <input type="checkbox" ${{onchange: 'onAll', '@checked': '!all'}}>
    <span>${PRODUCTION_TEXT.onlyOutstanding}</span>
  </label>
  <section ${{'@hidden': '!maskShown'}}>
    <header>
      <small>{{maskTitle}}</small>
      <sn-button size="sm" ${{onclick: 'onCloseMask'}}>${PRODUCTION_TEXT.annotateCancel}</sn-button>
    </header>
    <div class="link">
      <label>
        <input ref="marks" type="checkbox" checked ${{onchange: 'onMarks'}}>
        <span>${PRODUCTION_TEXT.maskOn}</span>
      </label>
      <sn-field process-inner-html="false">
        <select ref="compare" aria-label="${PRODUCTION_TEXT.compareWith}" ${{onchange: 'onCompare'}}></select>
      </sn-field>
    </div>
    <div class="compare" ${{'@data-marks': 'marksOn'}}>
      <figure title="${PRODUCTION_TEXT.beforeHint}">
        <img ${{'@src': 'before'}} alt="${PRODUCTION_TEXT.before}">
        <img class="marks" ${{'@src': 'beforeMask'}} alt="">
        <figcaption>${PRODUCTION_TEXT.before}</figcaption>
      </figure>
      <figure title="${PRODUCTION_TEXT.afterHint}">
        <img ${{'@src': 'after'}} alt="${PRODUCTION_TEXT.after}">
        <img class="marks" ${{'@src': 'afterMask'}} alt="">
        <figcaption>${PRODUCTION_TEXT.after}</figcaption>
      </figure>
    </div>
  </section>
  <p ${{'@hidden': '!noRows'}}>${PRODUCTION_TEXT.noQuality}</p>
  <ul itemize="rows">
    <template>
      <li>
        <span>
          <code>{{label}}</code> {{acceptance}} <small>{{frame}}</small><br>
          <span ${{'@data-severity': 'severity'}}>{{check}}</span> <small>{{state}}</small>
        </span>
        <span>
          <sn-button size="sm" ${{onclick: 'onShow', '@hidden': '!canShow'}}>${PRODUCTION_TEXT.show}</sn-button>
          <sn-button size="sm" ${{onclick: 'onPixels', '@hidden': '!mask'}}>${PRODUCTION_TEXT.pixels}</sn-button>
          <sn-button size="sm" ${{onclick: 'onHandOff', '@hidden': '!finding'}}>${PRODUCTION_TEXT.handOff}</sn-button>
        </span>
      </li>
    </template>
  </ul>
`;

RoblaEditorQuality.reg('robla-editor-quality');
