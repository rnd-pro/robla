import Symbiote, { html } from '@symbiotejs/symbiote';
import 'symbiote-ui/control/button';
import { EDITOR_TEXT } from '../editor-text.js';
import { keptParameters } from '../scene-parameter-fields.js';
import { rehearseEdges, shownOf } from '../scene-rehearsal.js';
import { sceneFieldsOf } from '../scene-fields.js';
import { sceneContext, sceneEditor } from '../scene-session.js';
import './scene-sound-lanes.js';

const TEXT = EDITOR_TEXT.scene;

/** How a field's input gives its value: an empty optional field is left out of the document. */
const VALUE_OF = {
  number: (input) => {
    if (input.validity.badInput) return NaN;
    return input.value === '' ? undefined : Number(input.value);
  },
  range: (input) => Number(input.value),
  text: (input) => input.value,
  flag: (input) => input.checked,
  choice: (input) => (input.value === '' ? undefined : input.value),
};

/**
 * One field as a label and its input.
 *
 * @param {import('../scene-field-rows.js').SceneFieldRow} row
 */
function fieldElement(row) {
  let input = row.type === 'choice' ? document.createElement('select') : document.createElement('input');
  if (input instanceof HTMLSelectElement) {
    input.replaceChildren(...row.options.map(({ value, label }) => new Option(label, value)));
    input.value = String(row.value ?? '');
  } else if (row.type === 'flag') {
    input.type = 'checkbox';
    input.checked = Boolean(row.value);
  } else if (row.type === 'range') {
    input.type = 'range';
    input.min = String(row.min);
    input.max = String(row.max);
    input.step = row.step ?? 'any';
    input.value = String(row.value);
  } else {
    input.type = row.type;
    if (row.type === 'number') input.step = 'any';
    input.value = String(row.value ?? '');
  }
  input.name = row.field;
  input.setAttribute('aria-label', row.label);
  let label = document.createElement('label');
  label.toggleAttribute('data-flag', row.type === 'flag');
  if (row.type === 'range') {
    let output = document.createElement('output');
    output.textContent = input.value;
    input.addEventListener('input', () => {
      output.textContent = input.value;
      row.set(VALUE_OF.range(input));
    });
    let control = document.createElement('div');
    control.append(input, output);
    label.append(Object.assign(document.createElement('span'), {
      textContent: row.label,
    }), control);
    return label;
  }
  input.disabled = !sceneContext.read('writable');
  input.addEventListener('change', () => {
    let value = VALUE_OF[row.type](input);
    if (row.type === 'number' && value !== undefined && !Number.isFinite(value)) return;
    row.set(value);
  });
  label.append(Object.assign(document.createElement('span'), {
    textContent: row.label,
  }), input);
  return label;
}

/**
 * `<robla-scene-inspector>`: the fields of the item selected in the scene layers, on the stage or on the timeline,
 * for the composition in front (placement goes to its `place` override outside the desktop one) and, for the camera
 * and layers, their keys at the playhead; for a sound, a track or a cue, the sound lanes. Below: why the page's copy is
 * not valid yet, and the folder's checks.
 */
export class RoblaSceneInspector extends Symbiote {
  init$ = {
    'SCENE/hasScene': false,
    'SCENE/errors': [],
    'SCENE/findings': [],
    'SCENE/writable': false,
    'SCENE/checkText': '',
    title: '',
    note: '',
    checkText: '',
    errorRows: [],
    hasErrors: false,
    findingRows: [],
    onCheck: () => sceneEditor.active?.check(),
    onEdges: () => this.#edges(),
    testing: false,
    edgeText: '',
    reports: [],
  };

  #run = 0;

  async #edges() {
    let session = sceneEditor.active;
    let preview = session?.preview();
    let run = ++this.#run;
    this.$.reports = [];
    let canvas = this.closest('robla-avatar-editor')?.querySelector('robla-scene-stage canvas');
    let gl = session?.player && canvas?.getContext('webgl2');
    if (!preview || session.state.errors.length || !gl) {
      this.$.edgeText = TEXT.edgeUnavailable;
      return;
    }
    this.$.testing = true;
    this.$.edgeText = TEXT.edgeProgress;
    try {
      let doc = shownOf(preview, keptParameters(session));
      let reports = await rehearseEdges(doc, session.state.filesUrl, gl.getParameter(gl.MAX_TEXTURE_SIZE));
      if (run !== this.#run) return;
      this.$.reports = reports.map(({ width, height, name, gaps, samples }) => {
        let gap = gaps[0];
        return {
          size: `${width}×${height}`,
          detail: TEXT.edgeResult(samples, gaps.length),
          point: gap ? TEXT.edgeTime(gap.time, ...gap.missed[0]) : '',
          visit: () => {
            session.showComposition(name, [width, height]);
            if (gap) session.stopAt(gap.time);
          },
        };
      });
      this.$.edgeText = TEXT.edgePreview;
    } catch (error) {
      if (run === this.#run) this.$.edgeText = error.message;
    } finally {
      if (run === this.#run) this.$.testing = false;
    }
  }

  #fill() {
    let session = sceneEditor.active;
    let shown = session ? sceneFieldsOf(session) : null;
    this.$.title = shown?.title ?? TEXT.nothingSelected;
    this.$.note = shown?.note ?? '';
    this.ref.fields.replaceChildren(...(shown?.rows ?? []).map(fieldElement));
    let writable = sceneContext.read('writable');
    this.ref.actions.replaceChildren(...(shown?.actions ?? []).filter((action) => writable || action.preview).map(({ id, label, run }) => {
      let button = document.createElement('sn-button');
      button.setAttribute('size', 'sm');
      button.dataset.action = id;
      button.textContent = label;
      button.addEventListener('click', run);
      return button;
    }));
  }

  renderCallback() {
    for (let key of ['activeId', 'doc', 'hidden', 'previewed']) this.sub(`SCENE/${key}`, () => {
      this.#run++;
      this.$.testing = false;
      this.$.reports = [];
      this.$.edgeText = '';
    }, false);
    for (let key of ['shown', 'selected', 'writable']) this.sub(`SCENE/${key}`, () => this.#fill(), false);
    this.sub('SCENE/playheadMs', () => {
      if (!sceneContext.read('playing')) this.#fill();
    }, false);
    this.sub('SCENE/playing', (playing) => {
      if (!playing) this.#fill();
    }, false);
    this.sub('SCENE/errors', (errors) => {
      this.$.errorRows = errors.map((text) => ({
        text,
      }));
      this.$.hasErrors = errors.length > 0;
    });
    this.sub('SCENE/checkText', (text) => {
      this.$.checkText = text;
    });
    this.sub('SCENE/findings', (findings) => {
      this.$.findingRows = findings.map((finding) => ({
        ...finding,
        severityText: TEXT.severity[finding.severity] ?? finding.severity,
        severityKey: finding.severity === 'hard' ? 'blocking' : 'advisory',
      }));
    });
    this.#fill();
  }
}

RoblaSceneInspector.template = html`
  <h2>{{title}}</h2>
  <div class="fields" ref="fields"></div>
  <p ${{'@hidden': '!note'}}>{{note}}</p>
  <div class="actions" ref="actions"></div>
  <robla-scene-sound-lanes></robla-scene-sound-lanes>
  <div ${{'@hidden': '!hasErrors'}}>
    <h3>${TEXT.invalid}</h3>
    <ul itemize="errorRows">
      <template>
        <li><code>{{text}}</code></li>
      </template>
    </ul>
  </div>
  <h3>${TEXT.checks}</h3>
  <div class="actions">
    <sn-button size="sm" ${{onclick: 'onCheck', '@disabled': '!SCENE/hasScene'}}>${TEXT.runCheck}</sn-button>
    <sn-button size="sm" ${{onclick: 'onEdges', '@hidden': '!SCENE/hasScene', '@disabled': 'testing'}}>${TEXT.rehearseEdges}</sn-button>
  </div>
  <section aria-live="polite" ${{'@hidden': '!edgeText'}}>
    <small>{{edgeText}}</small>
    <ul itemize="reports">
      <template>
        <li>
          <sn-button size="sm" process-inner-html="false" ${{onclick: 'visit'}}>{{size}}</sn-button>
          <span>{{detail}} <small>{{point}}</small></span>
        </li>
      </template>
    </ul>
  </section>
  <p ${{'@hidden': '!checkText'}}>{{checkText}}</p>
  <ul itemize="findingRows">
    <template>
      <li><span><code>{{id}}</code> {{message}}</span><span ${{'@data-severity': 'severityKey'}}>{{severityText}}</span></li>
    </template>
  </ul>
`;

RoblaSceneInspector.reg('robla-scene-inspector');
