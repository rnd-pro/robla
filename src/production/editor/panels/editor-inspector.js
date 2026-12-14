import Symbiote, { html } from '@symbiotejs/symbiote';
import 'symbiote-ui/display/EmptyState/EmptyState.js';
import '../../../components/robla-avatar-inspector.js';
import '../../../components/robla-placement-editor.js';
import { ROBLA_INSPECTOR_LABELS_EN, ROBLA_PLACEMENT_LABELS_EN } from '../../../components/labels.js';
import { editor } from '../editor-session.js';
import { EDITOR_TEXT } from '../editor-text.js';

const INSPECTOR_LABELS = Object.entries({
  ...ROBLA_INSPECTOR_LABELS_EN,
  save: EDITOR_TEXT.inspectorSave,
}).map(([key, text]) => `label-${key}="${text}"`).join(' ');
const PLACEMENT_LABELS = Object.entries(ROBLA_PLACEMENT_LABELS_EN).map(([key, text]) => `label-${key}="${text}"`).join(' ');

/**
 * `<robla-editor-inspector>`: tunes the packed rig in the viewport (physics, parallax, effects, moods), checks each
 * change on the server and saves the overrides to the folder. Below, the placement of a partial-body rig (profile, fit,
 * anchor and their settings) with a live preview; the viewport follows the edits, and saved settings stay in the
 * browser.
 */
export class RoblaEditorInspector extends Symbiote {
  init$ = {
    'EDITOR/hasRig': false,
  };

  async #attach() {
    let session = editor.active;
    let target = editor.liveElement;
    if (!session || !target?.avatar) return;
    let overrides = session.liveOverrides ? await fetch(session.liveOverrides).then((response) => response.json()) : null;
    this.ref.inspector.attach(target, overrides);
    this.ref.placement.attach(target);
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
      editor.active?.checkOverrides(/** @type {CustomEvent} */ (event).detail.overrides, (result) => inspector.showCheck(result));
    });
    inspector.addEventListener('robla-overrides-save', (event) => {
      editor.active?.saveOverrides(/** @type {CustomEvent} */ (event).detail.overrides).then((saved) => inspector.showCheck(saved)).catch((error) => inspector.showCheck({
        errors: [error.message],
      }));
    });
  }
}

RoblaEditorInspector.template = html`
  <sn-empty-state ${{'@hidden': 'EDITOR/hasRig'}}><span class="material-symbols-outlined">tune</span>${EDITOR_TEXT.noLiveAvatar}</sn-empty-state>
  <robla-avatar-inspector ref="inspector" ${INSPECTOR_LABELS} ${{'@hidden': '!EDITOR/hasRig'}}></robla-avatar-inspector>
  <robla-placement-editor ref="placement" storage-key="robla.placement.v1" ${PLACEMENT_LABELS} ${{'@hidden': '!EDITOR/hasRig'}}></robla-placement-editor>
`;

RoblaEditorInspector.reg('robla-editor-inspector');
