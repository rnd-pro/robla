import { html } from '@symbiotejs/symbiote';
import { ROBLA_INSPECTOR_LABELS_EN } from '../../components/labels.js';
import { EDITOR_TEXT } from './editor-text.js';
import { segmentButtons } from './editor-model.js';

const INSPECTOR_LABELS = Object.entries({
  ...ROBLA_INSPECTOR_LABELS_EN,
  save: EDITOR_TEXT.inspectorSave,
}).map(([key, text]) => `label-${key}="${text}"`).join(' ');

export default html`
  <header>
    <h1>{{name}}</h1>
    <sn-segmented-control ref="mode" value="onion">${segmentButtons(EDITOR_TEXT.modes)}</sn-segmented-control>
    <sn-segmented-control ref="background" value="checker">${segmentButtons(EDITOR_TEXT.backgrounds)}</sn-segmented-control>
    <label>${EDITOR_TEXT.compareWith} <select ref="compare" ${{onchange: 'onCompare'}}></select></label>
    <small>{{notice}}</small>
  </header>
  <nav>
    <h2>${EDITOR_TEXT.slots}</h2>
    <sn-tree-view ref="tree"></sn-tree-view>
  </nav>
  <main>
    <robla-layer-viewport ref="viewport" mode="onion" background="checker"></robla-layer-viewport>
    <robla-avatar ref="live" hidden></robla-avatar>
    <p ${{'@hidden': '!statusText'}}>{{statusText}}</p>
  </main>
  <aside>
    <section ${{'@hidden': '!liveMode'}}>
      <h2>${EDITOR_TEXT.inspectorTitle}</h2>
      <robla-avatar-inspector ref="inspector" ${INSPECTOR_LABELS}></robla-avatar-inspector>
    </section>
    <section ${{'@hidden': 'liveMode'}}>
      <h2>${EDITOR_TEXT.passport} {{focusLabel}}</h2>
      <sn-button ${{onclick: 'onUse', '@disabled': '!canUse'}}>${EDITOR_TEXT.useVariant}</sn-button>
      <dl itemize="passportRows">
        <template>
          <div>
            <dt>{{label}}</dt>
            <dd>{{value}}</dd>
          </div>
        </template>
      </dl>
    </section>
    <section ${{'@hidden': 'liveMode'}}>
      <h2>${EDITOR_TEXT.findings}</h2>
      <sn-field>
        <input ref="reason" placeholder="${EDITOR_TEXT.reason}" ${{'@disabled': '!writable'}}>
      </sn-field>
      <ul itemize="findings">
        <template>
          <li>
            <code>{{check}}</code> {{message}}
            <sn-button size="sm" ${{onclick: 'onWaive', '@disabled': '!writable'}}>${EDITOR_TEXT.waive}</sn-button>
          </li>
        </template>
      </ul>
      <h3>${EDITOR_TEXT.decisions}</h3>
      <ul itemize="decisions">
        <template>
          <li>
            <code>{{id}}</code> {{summary}} <small>{{meta}}</small>
            <sn-button size="sm" ${{onclick: 'onConfirm', '@hidden': '!proposed'}}>${EDITOR_TEXT.confirm}</sn-button>
          </li>
        </template>
      </ul>
    </section>
    <section ${{'@hidden': 'liveMode'}}>
      <h2>${EDITOR_TEXT.stages}</h2>
      <ol itemize="stages">
        <template>
          <li>
            <button type="button" ${{onclick: 'onSelect', '@aria-pressed': 'lens'}}>{{stage}}</button>
            <span>{{status}}</span>
          </li>
        </template>
      </ol>
      <h3>${EDITOR_TEXT.catalog} {{lensStage}}</h3>
      <ul itemize="catalogItems">
        <template>
          <li><code>{{id}}</code> <strong>{{title}}</strong> {{summary}}</li>
        </template>
      </ul>
      <h3>${EDITOR_TEXT.next}</h3>
      <ul itemize="suggestions">
        <template>
          <li><code>{{action}}</code> {{target}}: {{reason}}</li>
        </template>
      </ul>
    </section>
  </aside>
  <footer>
    <h2>${EDITOR_TEXT.snapshots}</h2>
    <sn-button ${{onclick: 'onSnapshot', '@disabled': '!writable'}}>${EDITOR_TEXT.takeSnapshot}</sn-button>
    <ul itemize="snapshots">
      <template>
        <li>
          <button type="button" ${{onclick: 'onSelect'}}>{{label}}</button>
          <small>{{meta}}</small>
          <sn-button size="sm" ${{onclick: 'onPin', '@hidden': 'hidePin', '@disabled': '!writable'}}>${EDITOR_TEXT.pin}</sn-button>
          <sn-button size="sm" ${{onclick: 'onPin', '@hidden': 'hideUnpin', '@disabled': '!writable'}}>${EDITOR_TEXT.unpin}</sn-button>
        </li>
      </template>
    </ul>
  </footer>
`;
