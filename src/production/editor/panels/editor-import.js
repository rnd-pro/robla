import Symbiote, { html } from '@symbiotejs/symbiote';
import 'symbiote-ui/control/button';
import 'symbiote-ui/control/Field/Field.js';
import 'symbiote-ui/control/FileUpload/FileUpload.js';
import { readHistory } from '../editor-history.js';
import { editor } from '../editor-session.js';
import { PRODUCTION_TEXT } from '../production-text.js';

const ROLES = Object.keys(PRODUCTION_TEXT.roles);

/**
 * @param {File} file
 */
async function base64Of(file) {
  let bytes = new Uint8Array(await file.arrayBuffer());
  let text = '';
  for (let index = 0; index < bytes.length; index += 0x8000) text += String.fromCharCode(...bytes.subarray(index, index + 0x8000));
  return btoa(text);
}

/**
 * `<robla-editor-import>`: brings source files into the character folder in front while the editor runs (the
 * master, candidates, layers or recorded voice, copied, never moved) and runs the inventory that gives new images
 * their passports, so no editor restart or shell is needed.
 */
export class RoblaEditorImport extends Symbiote {
  init$ = {
    'EDITOR/writable': false,
    onInventory: () => {
      let sheets = this.ref.sheets.value.split(',').map((slot) => slot.trim()).filter(Boolean);
      let preset = this.ref.preset.value.trim();
      editor.active?.write('workspace.inventory', {
        ...(sheets.length ? { sheets } : {}),
        ...(preset ? { preset } : {}),
      }).then((result) => {
        editor.active?.set({
          notice: PRODUCTION_TEXT.inventoried(result),
        });
        readHistory();
      }).catch(() => {});
    },
  };

  /** @type {WeakSet<File>} */
  #sent = new WeakSet();

  /**
   * @param {File[]} files
   */
  async #import(files) {
    let session = editor.active;
    if (!files.length || !session) return;
    let variant = this.ref.variant.value.trim();
    let result = await session.write('source.import', {
      role: this.ref.role.value,
      files: await Promise.all(files.map(async (file) => ({
        name: file.webkitRelativePath || file.name,
        data: await base64Of(file),
      }))),
      ...(variant ? { variant } : {}),
    }).catch(() => null);
    if (!result) return;
    session.set({
      notice: PRODUCTION_TEXT.imported(result),
    });
    readHistory();
  }

  renderCallback() {
    // The upload lists every file chosen so far; only the ones not imported yet go.
    this.ref.upload.addEventListener('sn-file-select', (event) => {
      let files = /** @type {File[]} */ ((/** @type {CustomEvent} */ (event)).detail.files).filter((file) => !this.#sent.has(file));
      for (let file of files) this.#sent.add(file);
      this.#import(files);
    });
  }
}

RoblaEditorImport.template = html`
  <sn-field process-inner-html="false">
    <select ref="role" aria-label="${PRODUCTION_TEXT.importRole}" title="${PRODUCTION_TEXT.importRole}" ${{'@disabled': '!EDITOR/writable'}}>
      ${ROLES.map((role) => `<option value="${role}">${PRODUCTION_TEXT.roles[role]}</option>`).join('')}
    </select>
  </sn-field>
  <sn-field process-inner-html="false">
    <input ref="variant" placeholder="${PRODUCTION_TEXT.importVariant}" aria-label="${PRODUCTION_TEXT.importVariant}" ${{'@disabled': '!EDITOR/writable'}}>
  </sn-field>
  <sn-file-upload ref="upload" multiple placeholder="${PRODUCTION_TEXT.chooseFiles}" ${{'@disabled': '!EDITOR/writable'}}></sn-file-upload>
  <h3>${PRODUCTION_TEXT.inventory}</h3>
  <sn-field process-inner-html="false">
    <input ref="sheets" placeholder="${PRODUCTION_TEXT.sheets}" aria-label="${PRODUCTION_TEXT.sheets}" ${{'@disabled': '!EDITOR/writable'}}>
  </sn-field>
  <sn-field process-inner-html="false">
    <input ref="preset" placeholder="${PRODUCTION_TEXT.preset}" aria-label="${PRODUCTION_TEXT.preset}" ${{'@disabled': '!EDITOR/writable'}}>
  </sn-field>
  <sn-button size="sm" ${{onclick: 'onInventory', '@disabled': '!EDITOR/writable'}}>${PRODUCTION_TEXT.inventory}</sn-button>
`;

RoblaEditorImport.reg('robla-editor-import');
