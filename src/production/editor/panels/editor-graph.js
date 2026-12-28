import Symbiote, { html } from '@symbiotejs/symbiote';
import 'symbiote-ui/control/button';
import 'symbiote-ui/control/Field/Field.js';
import { DECISIONS, PART_KINDS } from '../../production-graph.js';
import { editor } from '../editor-session.js';
import { GRAPH_TEXT as copy } from '../graph-text.js';

const inputLabel = ({ role, slot }) => role + ':' + slot;

function parseInputs(value) {
  if (!value.trim()) return [];
  return value.split(',').map((entry) => {
    let fields = entry.trim().split(':');
    if (fields.length !== 2) throw new Error(copy.invalid);
    return {
      role: fields[0].trim(),
      slot: fields[1].trim(),
    };
  });
}

export class RoblaEditorGraph extends Symbiote {
  init$ = {
    'EDITOR/branches': [],
    'EDITOR/writable': false,
    'EDITOR/view': null,
    rows: [],
    empty: true,
    output: '',
    canCompare: false,
    add: () => {
      this.#fill(null);
      this.ref.slot.focus();
    },
    save: () => this.#save(),
    compare: () => {
      let session = editor.active;
      session.setCompare('@master');
      session.set({ mode: 'flip' });
    },
  };

  #fill(node) {
    let { slot, kind, inputs } = this.ref;
    slot.value = node?.slot ?? '';
    kind.value = node?.kind ?? 'character';
    inputs.value = node ? node.inputs.map(inputLabel).join(', ') : 'pose:master';
    for (let key of DECISIONS) this.ref[key].value = node?.decisions[key] ?? '';
    this.$.output = '';
  }

  async #save() {
    try {
      await editor.active.write('production.plan', {
        slot: this.ref.slot.value.trim(),
        kind: this.ref.kind.value,
        inputs: parseInputs(this.ref.inputs.value),
        decisions: Object.fromEntries(DECISIONS.map((key) => [key, this.ref[key].value.trim()])),
      });
    } catch (error) {
      this.$.output = error.message;
      this.ref.report.scrollIntoView({ block: 'nearest' });
    }
  }

  async #prepare(slot) {
    let session = editor.active;
    try {
      let result = await session.client.call('production.prepare', { slot });
      if (session !== editor.active) return;
      let action = result.conversation ? copy.resume + ' ' + result.conversation : copy.fresh;
      this.$.output = [
        slot,
        action,
        ...result.files,
      ].join(' · ');
    } catch (error) {
      if (session !== editor.active) return;
      this.$.output = error.message;
    }
    this.ref.report.scrollIntoView({ block: 'nearest' });
  }

  renderCallback() {
    this.sub('EDITOR/view', (view) => {
      this.$.canCompare = Boolean(view?.slot && view.slot !== 'master' && editor.active?.workspace?.slots.master);
    });
    this.sub('EDITOR/branches', (branches) => {
      this.$.empty = !branches.length;
      this.$.rows = branches.map((node) => {
        let stale = node.stale[node.selected];
        return {
          label: node.slot + (node.selected ? ' / ' + node.selected : ''),
          inputs: node.inputs.map(inputLabel).join(' · '),
          open: Boolean(node.open.length || stale),
          status: node.open.join(', ') || (stale ? copy.change + ' · ' + stale : copy.ready),
          edit: () => {
            this.#fill(node);
            if (node.selected) {
              editor.active.focusOn(node.slot, node.selected);
              editor.active.set({ mode: 'onion' });
            }
            this.ref.slot.focus();
          },
          check: () => this.#prepare(node.slot),
        };
      });
      this.#fill(branches.find((node) => node.slot === this.ref.slot.value) ?? branches[0]);
    });
  }
}

RoblaEditorGraph.template = html`
  <div class="actions">
    <sn-button size="sm" ${{onclick: 'add'}}>${copy.add}</sn-button>
    <sn-button size="sm" ${{onclick: 'compare', '@disabled': '!canCompare'}}>${copy.compare}</sn-button>
  </div>
  <p ref="report" aria-live="polite">{{output}}</p>
  <p ${{'@hidden': '!empty'}}>${copy.missing}</p>
  <div itemize="rows">
    <template>
      <article ${{'@data-open': 'open'}}>
        <sn-button size="sm" process-inner-html="false" ${{onclick: 'edit'}}>{{label}}</sn-button>
        <sn-button size="sm" ${{onclick: 'check'}}>${copy.prepare}</sn-button>
        <p>{{inputs}}</p>
        <code>{{status}}</code>
      </article>
    </template>
  </div>
  <h3>${copy.edit}</h3>
  <label>${copy.branch}<sn-field process-inner-html="false"><input ref="slot"></sn-field></label>
  <label>${copy.kind}<sn-field process-inner-html="false"><select ref="kind">
    ${PART_KINDS.map((kind) => `<option value="${kind}">${copy[kind]}</option>`).join('')}
  </select></sn-field></label>
  <label>${copy.inputs}<sn-field process-inner-html="false"><input ref="inputs"></sn-field></label>
  <p>${copy.hint}</p>
  ${DECISIONS.map((key) => `<label>${copy[key]}<sn-field process-inner-html="false"><input ref="${key}"></sn-field></label>`).join('')}
  <sn-button size="sm" ${{onclick: 'save', '@disabled': '!EDITOR/writable'}}>${copy.save}</sn-button>
`;

RoblaEditorGraph.reg('robla-editor-graph');
