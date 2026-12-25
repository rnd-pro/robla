import Symbiote, { html } from '@symbiotejs/symbiote';
import 'symbiote-ui/control/button';
import 'symbiote-ui/control/FileUpload/FileUpload.js';
import { SCENE_ASSET_ORIGINS } from '../../../scene/validate.js';
import { editor } from '../editor-session.js';
import { EDITOR_TEXT } from '../editor-text.js';
import { sceneEditor } from '../scene-session.js';

const TEXT = EDITOR_TEXT.scene;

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
 * `<robla-scene-assets>`: what the scene can show. The registered assets, each placed as a new layer by its button;
 * the images in layers/ the document does not register yet, and an upload of a new one, registered with the origin
 * chosen; the avatars on offer: the packed avatars of the character tabs (copied in when added) and those already in
 * the scene folder; and the sound library, each sound added as a new source (its clips copied into sounds/), with the
 * folder's sound files.
 */
export class RoblaSceneAssets extends Symbiote {
  init$ = {
    'SCENE/hasScene': false,
    'SCENE/writable': false,
    canEdit: false,
    assetRows: [],
    fileRows: [],
    avatarRows: [],
    noAssets: true,
    noAvatars: true,
    soundRows: [],
    soundFileRows: [],
    noSounds: true,
  };

  #origin() {
    return this.ref.origin.value;
  }

  /**
   * @param {CustomEvent} event
   */
  async #onUpload(event) {
    let [file] = event.detail.files;
    let session = sceneEditor.active;
    if (!file || !session) return;
    await session.upload({
      name: file.name,
      data: await base64Of(file),
    }, this.#origin()).catch(() => {});
  }

  #fill() {
    let session = sceneEditor.active;
    let { doc, files = [], avatars = [] } = session?.state ?? {};
    let assets = doc?.assets ?? [];
    let { canEdit } = this.$;
    this.$.assetRows = assets.map((asset) => ({
      id: asset.id,
      detail: `${asset.src} ${asset.width}x${asset.height}`,
      origin: TEXT.origins[asset.origin] ?? asset.origin,
      canEdit,
      onPlace: () => session.place(asset.id),
    }));
    this.$.noAssets = !assets.length;
    this.$.fileRows = files.filter((file) => !file.asset).map((file) => ({
      file: file.file,
      detail: `${file.width}x${file.height}`,
      canEdit,
      onRegister: () => session.register(file.file, this.#origin()).catch(() => {}),
    }));
    let used = new Set(doc?.actors.map((actor) => actor.avatar));
    let copied = new Set(avatars.filter((entry) => entry.source === 'scene').map((entry) => entry.avatar));
    let offered = avatars.filter((entry) => !(entry.source === 'character' && copied.has(entry.avatar)));
    this.$.avatarRows = offered.map((entry) => ({
      title: entry.title,
      detail: entry.source === 'character' ? TEXT.fromCharacter(editor.sessions.get(entry.character)?.state.name ?? entry.character) : TEXT.inFolder,
      canAdd: canEdit && !used.has(entry.avatar),
      onAdd: () => session.addActor(entry.source === 'character' ? {
        character: entry.character,
      } : {
        avatar: entry.src.split('/')[1],
      }).catch(() => {}),
    }));
    this.$.noAvatars = !offered.length;
    let { sounds = [], files: soundFiles = [] } = session?.state.sounds ?? {};
    this.$.soundRows = sounds.map((entry) => ({
      label: entry.label,
      detail: TEXT.sound.sounds(entry.files.length, entry.files.reduce((sum, file) => sum + file.bytes, 0)),
      credit: `${TEXT.origins[entry.files[0]?.origin] ?? entry.files[0]?.origin}, ${entry.files[0]?.license}`,
      canEdit,
      onAdd: () => session.addSound(entry.id).catch(() => {}),
    }));
    this.$.noSounds = !sounds.length;
    this.$.soundFileRows = soundFiles.map((file) => ({
      file: file.file,
      detail: file.clip ? `${Math.round(file.bytes / 1024)} KB` : `${Math.round(file.bytes / 1024)} KB, ${TEXT.sound.unused}`,
    }));
  }

  renderCallback() {
    this.ref.origin.replaceChildren(...SCENE_ASSET_ORIGINS.map((origin) => new Option(TEXT.origins[origin] ?? origin, origin)));
    this.ref.upload.addEventListener('sn-file-select', (event) => this.#onUpload(/** @type {CustomEvent} */ (event)));
    let editable = () => {
      this.$.canEdit = this.$['SCENE/hasScene'] && this.$['SCENE/writable'];
      this.#fill();
    };
    this.sub('SCENE/hasScene', editable);
    this.sub('SCENE/writable', editable);
    this.sub('SCENE/shown', () => this.#fill());
  }
}

RoblaSceneAssets.template = html`
  <h3>${TEXT.assets}</h3>
  <p ${{'@hidden': '!noAssets'}}>${TEXT.noAssets}</p>
  <ul itemize="assetRows">
    <template>
      <li>
        <span><code>{{id}}</code> {{detail}} <small>{{origin}}</small></span>
        <sn-button size="sm" ${{onclick: 'onPlace', '@hidden': '!canEdit'}}>${TEXT.place}</sn-button>
      </li>
    </template>
  </ul>
  <h3>${TEXT.files}</h3>
  <label class="origin">
    <span>${TEXT.origin}</span>
    <select ref="origin" ${{'@disabled': '!canEdit'}}></select>
  </label>
  <ul itemize="fileRows">
    <template>
      <li>
        <span><code>{{file}}</code> {{detail}}</span>
        <sn-button size="sm" ${{onclick: 'onRegister', '@hidden': '!canEdit'}}>${TEXT.register}</sn-button>
      </li>
    </template>
  </ul>
  <sn-file-upload ref="upload" accept=".png,.webp,.svg,image/png,image/webp,image/svg+xml" placeholder="${TEXT.upload}" ${{'@disabled': '!canEdit'}}></sn-file-upload>
  <h3>${TEXT.avatars}</h3>
  <p ${{'@hidden': '!noAvatars'}}>${TEXT.noAvatars}</p>
  <ul itemize="avatarRows">
    <template>
      <li>
        <span>{{title}} <small>{{detail}}</small></span>
        <sn-button size="sm" ${{onclick: 'onAdd', '@hidden': '!canAdd'}}>${TEXT.addActor}</sn-button>
      </li>
    </template>
  </ul>
  <h3>${TEXT.sound.library}</h3>
  <p ${{'@hidden': '!noSounds'}}>${TEXT.sound.noLibrary}</p>
  <ul itemize="soundRows">
    <template>
      <li>
        <span>{{label}} <small>{{detail}}; {{credit}}</small></span>
        <sn-button size="sm" ${{onclick: 'onAdd', '@hidden': '!canEdit'}}>${TEXT.sound.add}</sn-button>
      </li>
    </template>
  </ul>
  <h3>${TEXT.sound.folder}</h3>
  <ul itemize="soundFileRows">
    <template>
      <li><span><code>{{file}}</code> {{detail}}</span></li>
    </template>
  </ul>
`;

RoblaSceneAssets.reg('robla-scene-assets');
