import Symbiote, { css, html } from '@symbiotejs/symbiote';
import 'symbiote-ui/control/button';
import 'symbiote-ui/menu/Menu/Menu.js';
import { describeEntry, historyTargets } from './studio-history.js';
import { STUDIO_TEXT } from './studio-text.js';

/**
 * @param {EventTarget | null} target
 */
function isTyping(target) {
  let element = /** @type {HTMLElement | null} */ (target);
  return Boolean(element?.closest?.('input, textarea, select, [contenteditable=""], [contenteditable="true"]'));
}

/**
 * `<robla-studio-bar>`: the Studio's actions for the tab in front: undo and redo over the folder's production history
 * (studio-history.js), the Preview toggle and the Layout menu (save this workspace's layout, reset it, or use the
 * built-in one again). It acts on nothing itself; it emits `studio-undo` and `studio-redo` (`detail.seq`, the history
 * entry to undo), `studio-preview` (`detail.on`) and `studio-layout` (`detail.action`: 'save' | 'reset' | 'forget').
 * With the `shortcuts` attribute Ctrl/Cmd+Z and Ctrl/Cmd+Shift+Z work anywhere outside a text field.
 */
export class RoblaStudioBar extends Symbiote {
  init$ = {
    canUndo: false,
    canRedo: false,
    undoTitle: STUDIO_TEXT.nothingToUndo,
    redoTitle: STUDIO_TEXT.nothingToRedo,
    previewOn: false,
    hasSaved: false,
    onUndo: () => this.#emit('studio-undo', {
      seq: this.#targets.undo?.seq,
    }, this.$.canUndo),
    onRedo: () => this.#emit('studio-redo', {
      seq: this.#targets.redo?.seq,
    }, this.$.canRedo),
    onPreview: () => {
      this.$.previewOn = !this.$.previewOn;
      this.#emit('studio-preview', {
        on: this.$.previewOn,
      });
    },
  };

  /** @type {ReturnType<typeof historyTargets>} */
  #targets = {
    undo: null,
    redo: null,
  };

  /**
   * @param {string} type
   * @param {Record<string, unknown>} detail
   * @param {boolean} [allowed]
   */
  #emit(type, detail, allowed = true) {
    if (!allowed) return;
    this.dispatchEvent(new CustomEvent(type, {
      bubbles: true,
      composed: true,
      detail,
    }));
  }

  /**
   * The history of the folder in front (`history.list` entries) and whether it may be written.
   *
   * @param {import('./studio-history.js').HistoryListEntry[]} entries
   * @param {{ writable?: boolean }} [options]
   */
  setHistory(entries, { writable = true } = {}) {
    this.#targets = writable ? historyTargets(entries) : {
      undo: null,
      redo: null,
    };
    let { undo, redo } = this.#targets;
    this.$.canUndo = Boolean(undo);
    this.$.canRedo = Boolean(redo);
    this.$.undoTitle = undo ? `${STUDIO_TEXT.undoWhat(describeEntry(undo, entries))} (${STUDIO_TEXT.shortcuts.undo})` : STUDIO_TEXT.nothingToUndo;
    this.$.redoTitle = redo ? `${STUDIO_TEXT.redoWhat(describeEntry(redo, entries))} (${STUDIO_TEXT.shortcuts.redo})` : STUDIO_TEXT.nothingToRedo;
  }

  /**
   * @param {boolean} saved whether the workspace in front has a saved layout
   */
  setLayoutSaved(saved) {
    this.$.hasSaved = saved;
  }

  /**
   * @param {boolean} on
   */
  setPreview(on) {
    this.$.previewOn = on;
  }

  /**
   * @param {KeyboardEvent} event
   */
  #onKey = (event) => {
    if (!(event.ctrlKey || event.metaKey) || event.altKey || event.key.toLowerCase() !== 'z' || isTyping(event.target)) return;
    event.preventDefault();
    if (event.shiftKey) this.$.onRedo();
    else this.$.onUndo();
  };

  renderCallback() {
    let items = {
      save: this.ref.save,
      reset: this.ref.reset,
      forget: this.ref.forget,
    };
    for (let [action, item] of Object.entries(items)) {
      item.addEventListener('sn-menu-item-select', () => this.#emit('studio-layout', {
        action,
      }));
    }
    this.sub('hasSaved', (saved) => {
      this.ref.forget.disabled = !saved;
    });
    if (this.hasAttribute('shortcuts')) globalThis.addEventListener('keydown', this.#onKey);
  }

  destroyCallback() {
    globalThis.removeEventListener('keydown', this.#onKey);
  }
}

RoblaStudioBar.template = html`
  <sn-button size="sm" variant="icon" ${{onclick: 'onUndo', '@disabled': '!canUndo', '@title': 'undoTitle', '@aria-label': 'undoTitle'}}>
    <span class="material-symbols-outlined">undo</span>
  </sn-button>
  <sn-button size="sm" variant="icon" ${{onclick: 'onRedo', '@disabled': '!canRedo', '@title': 'redoTitle', '@aria-label': 'redoTitle'}}>
    <span class="material-symbols-outlined">redo</span>
  </sn-button>
  <sn-dropdown>
    <sn-button slot="trigger" size="sm" variant="icon" title="${STUDIO_TEXT.layoutMenu}" aria-label="${STUDIO_TEXT.layoutMenu}">
      <span class="material-symbols-outlined">space_dashboard</span>
    </sn-button>
    <sn-menu aria-label="${STUDIO_TEXT.layoutMenu}">
      <sn-menu-item ref="save" icon="bookmark_add">${STUDIO_TEXT.saveLayout}</sn-menu-item>
      <sn-menu-item ref="reset" icon="restart_alt" title="${STUDIO_TEXT.resetLayoutHint}">${STUDIO_TEXT.resetLayout}</sn-menu-item>
      <sn-menu-item ref="forget" icon="bookmark_remove" disabled>${STUDIO_TEXT.forgetLayout}</sn-menu-item>
    </sn-menu>
  </sn-dropdown>
  <sn-button size="sm" variant="primary" title="${STUDIO_TEXT.previewHint}" ${{onclick: 'onPreview', pressed: 'previewOn'}}>
    <span slot="prefix" class="material-symbols-outlined">play_circle</span>
    ${STUDIO_TEXT.preview}
  </sn-button>
`;

RoblaStudioBar.rootStyles = css`
  robla-studio-bar {
    display: flex;
    flex: none;
    align-items: center;
    gap: var(--sn-space-xs);
  }
`;

RoblaStudioBar.reg('robla-studio-bar');
