import Symbiote, { html } from '@symbiotejs/symbiote';
import 'symbiote-ui/control/button';
import { editor } from '../editor-session.js';
import { stopSpeaking } from '../editor-perform.js';
import { GRAPH_TEXT as copy } from '../graph-text.js';

const METRICS = [
  'area',
  'flips',
  'seam',
  'tip',
  'travel',
  'impulse',
  'shadowLoss',
  'shadowDrift',
];

function measure(key, value) {
  if (value == null) return '—';
  if (key === 'flips' || key === 'shadowLoss') return String(value);
  return value.toFixed(2) + (key === 'area' ? '×' : ' px');
}

class RoblaEditorRehearsal extends Symbiote {
  init$ = {
    'EDITOR/mode': '',
    'EDITOR/activeId': '',
    rows: [],
    status: '',
    pose: '',
    running: false,
    run: () => this.#run(),
    release: () => this.#release(),
  };

  #held = null;

  #release() {
    if (!this.#held) return;
    let { adapter, parameters } = this.#held;
    for (let parameter of parameters) adapter.setParameter(parameter.id, null);
    this.#held = null;
    this.$.pose = '';
  }

  #show(sample) {
    let session = editor.active;
    let element = editor.liveElement;
    if (!element?.isConnected || !element.adapter || element.getAttribute('src') !== session.state.liveAvatar) {
      this.$.status = copy.waiting;
      return;
    }
    stopSpeaking();
    session.set({ mode: 'assembled' });
    let parameters = session.rig.parameters;
    this.#release();
    this.#held = {
      adapter: element.adapter,
      parameters,
    };
    for (let param of parameters) {
      let value = sample.values[param.id] ?? param.default;
      this.#held.adapter.setParameter(param.id, Math.max(param.min, Math.min(param.max, value)));
    }
    this.$.pose = sample.name;
  }

  async #run() {
    let session = editor.active;
    this.$.running = true;
    try {
      let result = await session.client.call('rehearsal.run');
      if (editor.active !== session || !this.isConnected) return;
      this.$.status = result.samples + ' ' + copy.frames + ' · ' + copy.unmeasured;
      this.$.rows = result.layers.map((row) => ({
        name: row.id,
        findings: row.findings.map((key) => copy[key + 'Error'] ?? copy[key]).join(' · '),
        metrics: METRICS.map((key) => ({
          label: copy[key] + ' ' + measure(key, row[key]),
          unavailable: !row.poses[key],
          sample: row.poses[key]?.name ?? '',
          show: () => this.#show(row.poses[key]),
        })),
      }));
    } catch (error) {
      this.$.status = error.message;
    } finally {
      this.$.running = false;
    }
  }

  renderCallback() {
    this.sub('EDITOR/mode', (mode) => {
      if (mode !== 'assembled') this.#release();
    });
    this.sub('EDITOR/activeId', () => {
      this.#release();
      this.$.rows = [];
      this.$.status = '';
    });
  }

  destroyCallback() {
    this.#release();
  }
}

RoblaEditorRehearsal.template = html`
  <div class="actions">
    <sn-button size="sm" ${{onclick: 'run', '@disabled': 'running'}}>${copy.run}</sn-button>
    <sn-button size="sm" ${{onclick: 'release', '@hidden': '!pose'}}>${copy.rest}</sn-button>
    <code>{{pose}}</code>
    <p aria-live="polite">{{status}}</p>
  </div>
  <div itemize="rows">
    <template>
      <article>
        <strong>{{name}}</strong> <code>{{findings}}</code>
        <div class="actions" itemize="metrics">
          <template>
            <sn-button size="sm" process-inner-html="false" ${{onclick: 'show', '@title': 'sample', '@disabled': 'unavailable'}}>{{label}}</sn-button>
          </template>
        </div>
      </article>
    </template>
  </div>
`;
RoblaEditorRehearsal.reg('robla-editor-rehearsal');
