import Symbiote, { html } from '@symbiotejs/symbiote';
import { GRAPH_TEXT as copy } from './graph-text.js';
import { editor } from './editor-session.js';

let label = slot => Object.hasOwn(copy.steps, slot) ? copy.steps[slot] : slot;
let nodeFor = (item, follow) => {
  let node = document.createElement('button');
  node.type = 'button';
  node.textContent = label(item.slot);
  node.title = item.reason || item.state;
  node.dataset.state = item.state;
  node.onclick = () => follow(item.slot);
  return node;
};

/** One neighbourhood at a time keeps the graph navigable even in a narrow inspector. */
class RoblaPortraitGraph extends Symbiote {
  #selected = 'assembly';
  #nodes;

  #draw = slot => {
    this.#selected = slot;
    let {
      before,
      after,
      current,
      status,
      open,
    } = this.ref;
    let item = this.#nodes.get(slot);
    if (!item) return;
    let inputs = item.needs.map(key => this.#nodes.get(key)).filter(Boolean);
    let uses = [
      ...this.#nodes.values(),
    ].filter(node => node.needs.includes(slot));
    for (let [
      row,
      group,
    ] of [
      [
        before,
        inputs,
      ],
      [
        after,
        uses,
      ],
    ]) {
      row.hidden = !group.length;
      row.replaceChildren(...group.map(node => nodeFor(node, this.#draw)));
    }
    current.textContent = label(slot);
    current.dataset.state = item.state;
    status.textContent = item.reason || item.state;
    open.hidden = !item.source && slot !== 'assembly';
    let preview = item.record?.files.some(file => file.path === 'portrait/portrait.json');
    open.disabled = !item.revision || (slot === 'assembly' && !preview);
    open.textContent = item.source ? 'View layer' : 'Live portrait';
    open.onclick = () => {
      let session = editor.active;
      if (item.source) session.focusOn(slot, null);
      session.set({
        mode: item.source ? 'layer' : 'portrait',
      });
    };
  };

  renderCallback() {
    this.sub('EDITOR/portrait', report => {
      this.hidden = !report;
      if (!report) return;
      let sources = report.sources.map(source => ({
        ...source,
        state: source.action ? 'blocked' : 'ready',
        source: true,
        needs: editor.active.workspace.graph[source.slot]?.inputs.map(edge => edge.slot) ?? [],
      }));
      this.#nodes = new Map([
        ...sources,
        ...report.steps,
      ].map(node => [
        node.slot,
        node,
      ]));
      this.#draw(this.#nodes.has(this.#selected) ? this.#selected : 'assembly');
      this.ref.jobs.replaceChildren(...report.observations.map(item => {
        let row = document.createElement('div');
        row.dataset.state = item.stale ? 'stale' : item.state;
        row.textContent = 'Job · ' + label(item.step) + ' · ' + (item.stale ? 'inputs changed' : item.state);
        row.title = item.job + ' · ' + new Date(item.at).toLocaleString();
        return row;
      }));
    });
  }
}

RoblaPortraitGraph.template = html`
  <header>Dependencies</header>
  <div class="links upstream" ref="before"></div>
  <div class="current">
    <strong ref="current"></strong>
    <small ref="status"></small>
    <button type="button" ref="open"></button>
  </div>
  <div class="links downstream" ref="after"></div>
  <aside ref="jobs" aria-live="polite"></aside>
`;

RoblaPortraitGraph.reg('robla-portrait-graph');
