import Symbiote, { css, html } from '@symbiotejs/symbiote';
import 'symbiote-ui/control/button';
import 'symbiote-ui/control/Field/Field.js';
import 'symbiote-ui/control/segmented-control';
import 'symbiote-ui/surface/Dialog/Dialog.js';
import { SCENE_COMPOSITIONS } from '../../../scene/validate.js';
import { EDITOR_TEXT } from '../editor-text.js';
import { createBlankScene, newSceneRequest, sceneIdFrom } from './studio-new-scene-model.js';
import { STUDIO_TEXT } from './studio-text.js';

const TEXT = STUDIO_TEXT.newSceneDialog;

/**
 * `<robla-studio-new-scene>`: the New scene dialog over a scene tab whose folder has no scene yet. It asks for a name,
 * an optional id, the composition to start in and the length, and makes the scene with the tab's own operations
 * (studio-new-scene-model.js). `open(session, { seconds })` shows it for a scene session; `seconds` fills the
 * length (scene.create's default when the host knows it). It emits `studio-scene-created` (`detail.id`, the tab)
 * once the scene is written.
 */
export class RoblaStudioNewScene extends Symbiote {
  init$ = {
    idPlaceholder: '',
    idInvalid: false,
    secondsInvalid: false,
    busy: false,
    failure: '',
    onCancel: () => this.ref.dialog.close(),
    onCreate: () => this.#submit(),
    onSubmit: (/** @type {SubmitEvent} */ event) => event.preventDefault(),
    onKey: (/** @type {KeyboardEvent} */ event) => {
      if (event.key !== 'Enter' || /** @type {HTMLElement} */ (event.target).localName !== 'input') return;
      event.preventDefault();
      this.#submit();
    },
    onName: () => {
      this.$.idPlaceholder = sceneIdFrom(this.ref.name.value);
    },
  };

  /** @type {any} */
  #session = null;
  #tabId = '';

  /**
   * @param {any} session a SceneSession whose folder has no scene.json
   * @param {{ id?: string, seconds?: number | string }} [defaults]
   */
  open(session, { id = session?.id ?? '', seconds = '' } = {}) {
    this.#session = session;
    this.#tabId = id;
    this.ref.form.reset();
    this.ref.seconds.value = String(seconds);
    this.ref.composition.value = 'desktop';
    Object.assign(this.$, {
      idPlaceholder: '',
      idInvalid: false,
      secondsInvalid: false,
      busy: false,
      failure: '',
    });
    this.ref.dialog.show();
  }

  close() {
    this.ref.dialog.close();
  }

  async #submit() {
    let { request, errors } = newSceneRequest({
      name: this.ref.name.value,
      id: this.ref.id.value,
      composition: this.ref.composition.value,
      seconds: this.ref.seconds.value,
    });
    this.$.idInvalid = Boolean(errors.id);
    this.$.secondsInvalid = Boolean(errors.seconds);
    if (!request || !this.#session) return;
    this.$.busy = true;
    this.$.failure = '';
    try {
      await createBlankScene(this.#session, request);
      this.ref.dialog.close();
      this.dispatchEvent(new CustomEvent('studio-scene-created', {
        bubbles: true,
        composed: true,
        detail: {
          id: this.#tabId,
        },
      }));
    } catch (error) {
      this.$.failure = /** @type {Error} */ (error).message;
    } finally {
      this.$.busy = false;
    }
  }

  renderCallback() {
    this.ref.composition.replaceChildren(...SCENE_COMPOSITIONS.map((value) => Object.assign(document.createElement('button'), {
      type: 'button',
      value,
      textContent: EDITOR_TEXT.scene.compositions[value] ?? value,
    })));
  }
}

RoblaStudioNewScene.template = html`
  <sn-dialog ref="dialog" label="${TEXT.title}">
    <form ref="form" novalidate ${{onsubmit: 'onSubmit', onkeydown: 'onKey'}}>
      <sn-field>
        <label slot="label">${TEXT.name}</label>
        <input ref="name" name="name" autocomplete="off" aria-label="${TEXT.name}" ${{oninput: 'onName'}}>
        <small slot="hint">${TEXT.nameHint}</small>
      </sn-field>
      <sn-field ${{'@invalid': 'idInvalid'}}>
        <label slot="label">${TEXT.id}</label>
        <input ref="id" name="id" autocomplete="off" spellcheck="false" aria-label="${TEXT.id}" ${{'@placeholder': 'idPlaceholder', '@aria-invalid': 'idInvalid'}}>
        <small slot="hint">${TEXT.idHint}</small>
        <small slot="error" ${{'@hidden': '!idInvalid'}}>${TEXT.badId}</small>
      </sn-field>
      <sn-field>
        <label slot="label">${TEXT.firstComposition}</label>
        <sn-segmented-control ref="composition" value="desktop" aria-label="${TEXT.firstComposition}"></sn-segmented-control>
        <small slot="hint">${TEXT.compositionHint}</small>
      </sn-field>
      <sn-field ${{'@invalid': 'secondsInvalid'}}>
        <label slot="label">${TEXT.duration}</label>
        <input ref="seconds" name="seconds" type="number" min="0.1" step="0.1" inputmode="decimal" aria-label="${TEXT.duration}" ${{'@aria-invalid': 'secondsInvalid'}}>
        <small slot="hint">${TEXT.durationHint}</small>
        <small slot="error" ${{'@hidden': '!secondsInvalid'}}>${TEXT.badDuration}</small>
      </sn-field>
      <p class="failure" role="alert" ${{'@hidden': '!failure'}}>{{failure}}</p>
      <div class="actions">
        <sn-button ${{onclick: 'onCancel'}}>${TEXT.cancel}</sn-button>
        <sn-button variant="primary" ${{onclick: 'onCreate', '@loading': 'busy', '@disabled': 'busy'}}>${TEXT.create}</sn-button>
      </div>
    </form>
  </sn-dialog>
`;

RoblaStudioNewScene.rootStyles = css`
  robla-studio-new-scene {
    & form {
      display: grid;
      gap: var(--sn-space-sm);
      min-width: min(calc(var(--sn-step-12) * 14), 80vw);
    }

    & .failure {
      margin: 0;
      color: var(--sn-sys-danger, var(--sn-sys-accent));
      font-size: var(--sn-text-sm);
      overflow-wrap: anywhere;
    }

    & .actions {
      display: flex;
      justify-content: end;
      gap: var(--sn-space-sm);
    }
  }
`;

RoblaStudioNewScene.reg('robla-studio-new-scene');
