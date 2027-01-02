import '../portrait-graph.js';
import Symbiote, { html } from '@symbiotejs/symbiote';
import 'symbiote-ui/display/EmptyState/EmptyState.js';
import '../../../components/robla-avatar-inspector.js';
import '../../../components/robla-placement-editor.js';
import { ROBLA_INSPECTOR_LABELS_EN, ROBLA_PLACEMENT_LABELS_EN } from '../../../components/labels.js';
import { overridesDraftOf, readHistory } from '../editor-history.js';
import { editor } from '../editor-session.js';
import { EDITOR_TEXT } from '../editor-text.js';
import { PRODUCTION_TEXT } from '../production-text.js';

const INSPECTOR_LABELS = Object.entries({
  ...ROBLA_INSPECTOR_LABELS_EN,
  save: EDITOR_TEXT.inspectorSave,
}).map(([key, text]) => `label-${key}="${text}"`).join(' ');
const PLACEMENT_LABELS = Object.entries(ROBLA_PLACEMENT_LABELS_EN).map(([key, text]) => `label-${key}="${text}"`).join(' ');

/** The inspector's changes are checked on the server once the sliders rest this long. */
const CHECK_DELAY_MS = 300;

/**
 * `<robla-editor-inspector>`: tunes the packed rig in the viewport (physics, parallax, effects, moods), checks each
 * change on the server and saves the overrides to the folder on the revision it read. Its unsaved tuning is a draft
 * that a reload of the avatar keeps; a save refused because someone saved meanwhile keeps it too, and the Changes
 * panel settles it.
 * Placement changes preview live and stay in the browser.
 */
export class RoblaEditorInspector extends Symbiote {
  init$ = {
    'EDITOR/hasRig': false,
    'EDITOR/portrait': null,
    '+hideRigNotice': () => Boolean(this.$['EDITOR/hasRig'] || this.$['EDITOR/portrait']),
  };

  #checkTimer = null;

  async #attach() {
    let session = editor.active;
    let target = editor.liveElement;
    if (!session || !target?.avatar) return;
    this.ref.placement.attach(target);
    let draft = overridesDraftOf(session);
    if (draft.overrides) {
      this.ref.inspector.attach(target, draft.overrides);
      return;
    }
    let { overrides, revision } = await session.client.call('overrides.get');
    if (session !== editor.active || target !== editor.liveElement) return;
    draft.base = revision;
    this.ref.inspector.attach(target, overrides);
  }

  /**
   * @param {any} overrides
   */
  #check(overrides) {
    clearTimeout(this.#checkTimer);
    this.#checkTimer = setTimeout(() => {
      editor.active?.client.call('overrides.check', {
        overrides,
      }).then((result) => this.ref.inspector.showCheck(result)).catch((error) => this.ref.inspector.showCheck({
        errors: [error.message],
      }));
    }, CHECK_DELAY_MS);
  }

  /**
   * @param {any} overrides
   */
  async #save(overrides) {
    let session = editor.active;
    if (!session) return;
    let draft = overridesDraftOf(session);
    try {
      let saved = await session.write('overrides.save', {
        overrides,
        base: draft.base,
      });
      draft.base = saved.revision;
      draft.overrides = null;
      session.liveOverrides = `${session.base}character/${saved.file}`;
      this.ref.inspector.showCheck(saved);
    } catch (error) {
      if (error.body?.conflict) session.set({
        notice: PRODUCTION_TEXT.conflict(error.body.conflict),
      });
      this.ref.inspector.showCheck({
        errors: [error.message],
      });
      readHistory();
    }
  }

  renderCallback() {
    let inspector = this.ref.inspector;
    this.sub('EDITOR/writable', (writable) => {
      inspector.savable = writable;
    });
    this.sub('EDITOR/liveReady', () => this.#attach().catch(() => {}));
    this.ref.placement.addEventListener('robla-placement-change', (event) => {
      if (editor.liveElement) editor.liveElement.placement = /** @type {CustomEvent} */ (event).detail.settings;
    });
    inspector.addEventListener('robla-overrides-change', (event) => {
      let { overrides } = /** @type {CustomEvent} */ (event).detail;
      if (editor.active) overridesDraftOf(editor.active).overrides = overrides;
      this.#check(overrides);
    });
    inspector.addEventListener('robla-overrides-save', (event) => this.#save(/** @type {CustomEvent} */ (event).detail.overrides));
  }
}

RoblaEditorInspector.template = html`
  <robla-portrait-graph hidden></robla-portrait-graph>
  <sn-empty-state ${{
    '@hidden': 'hideRigNotice',
  }}><span class="material-symbols-outlined">tune</span>${EDITOR_TEXT.noLiveAvatar}</sn-empty-state>
  <robla-avatar-inspector ref="inspector" ${INSPECTOR_LABELS} ${{'@hidden': '!EDITOR/hasRig'}}></robla-avatar-inspector>
  <robla-placement-editor ref="placement" storage-key="robla.placement.v1" ${PLACEMENT_LABELS} ${{'@hidden': '!EDITOR/hasRig'}}></robla-placement-editor>
`;

RoblaEditorInspector.reg('robla-editor-inspector');
