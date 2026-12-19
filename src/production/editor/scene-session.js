import { PubSub } from '@symbiotejs/symbiote';
import { validateScene } from '../../scene/validate.js';
import { createEditorClient } from './editor-client.js';
import { editor } from './editor-session.js';
import { EDITOR_TEXT } from './editor-text.js';
import { addCue, addDust, addFog, itemOf, moveItem, moveTimed, placeAsset, previewOf, removeItem, scaleItem, setField, setKeyAt, shiftDepth } from './scene-edits.js';

/**
 * What the Scene workspace's panels show for the scene tab in front, published as the `SCENE` named context: each
 * panel binds `SCENE/<key>`, and a tab switch publishes the other scene's state at once.
 */
export const SCENE_STATE = {
  name: '',
  notice: '',
  statusText: EDITOR_TEXT.loading,
  writable: false,
  hasScene: false,
  dirty: false,
  /** @type {any} the page's copy of the document, which the panels edit and the save button writes */
  doc: null,
  /** @type {string[]} why the copy is not valid (then it is neither previewed nor saved) */
  errors: [],
  /** @type {any[]} the findings of the last scene.check */
  findings: [],
  /** @type {any[]} scene.assets */
  files: [],
  /** @type {any[]} scene.avatars */
  avatars: [],
  /** @type {any} scene.sounds: the sound library and the folder's sound files */
  sounds: null,
  /** @type {string[]} keys of the items hidden in the preview */
  hidden: [],
  composition: 'desktop',
  selected: 'scene',
  playheadMs: 0,
  playing: false,
  filesUrl: '',
};

/** The scene state of the scene tab in front. */
export const sceneContext = PubSub.registerCtx({
  ...SCENE_STATE,
  activeId: '',
  /** Counts the documents the stage should show: bumped by every edit, load and visibility change. */
  shown: 0,
}, 'SCENE');

/**
 * One scene folder the server serves: its command client and the page's copy of its document. Its state is the
 * `SCENE` context's while it is the scene tab in front. Edits change the copy at once (the stage previews every valid
 * version); the save button, or an agent's robla_scene_save, writes it.
 */
export class SceneSession {
  /** @type {typeof SCENE_STATE} */
  state = structuredClone(SCENE_STATE);
  active = false;
  kind = 'scene';
  commands = [];
  /** @type {any} the stage's player (robla/scene), while the stage panel shows this scene */
  player = null;
  /** Counts the edits of the page's copy, so a save answered after later edits does not undo them. */
  #edits = 0;

  /**
   * @param {{ id: string, name: string, folder: string, base: string }} entry a workspace the server lists
   */
  constructor({ id, name, folder, base }) {
    this.id = id;
    this.folder = folder;
    this.base = base;
    this.client = createEditorClient(base);
    this.state.name = name;
  }

  /**
   * @param {Partial<typeof SCENE_STATE>} changes
   */
  set(changes) {
    Object.assign(this.state, changes);
    if (this.active) sceneContext.multiPub(changes);
    if (this.active && ('doc' in changes || 'hidden' in changes || 'composition' in changes)) sceneContext.pub('shown', sceneContext.read('shown') + 1);
  }

  publish() {
    sceneContext.multiPub(this.state);
    sceneContext.pub('shown', sceneContext.read('shown') + 1);
  }

  async open() {
    let info = await fetch(`${this.base}editor.json`).then((response) => response.json());
    this.commands = info.commands;
    this.set({
      writable: info.writable,
      filesUrl: new URL(info.files, globalThis.location?.href).href,
      notice: info.writable ? '' : `${EDITOR_TEXT.readOnly} ${info.holder?.owner} (pid ${info.holder?.pid})`,
    });
    await this.load();
  }

  async load() {
    try {
      let [{ scene }, files, avatars, sounds] = await Promise.all([
        this.client.call('scene.get'),
        this.client.call('scene.assets'),
        this.client.call('scene.avatars'),
        this.client.call('scene.sounds'),
      ]);
      this.set({
        doc: scene,
        hasScene: Boolean(scene),
        dirty: false,
        errors: scene ? validateScene(scene).errors : [],
        files,
        avatars,
        sounds,
        statusText: scene ? '' : EDITOR_TEXT.scene.noScene,
        selected: scene && this.state.selected !== 'scene' && !this.#exists(scene, this.state.selected) ? 'scene' : this.state.selected,
      });
    } catch (error) {
      this.set({
        statusText: error.message,
      });
    }
  }

  /**
   * @param {any} doc
   * @param {string} key
   */
  #exists(doc, key) {
    return key === 'camera' || key.startsWith('key:') || Boolean(itemOf(doc, key));
  }

  /**
   * Run a write command and show the scene it leaves. An agent acting through the interface writes as the agent.
   *
   * @param {string} name
   * @param {Record<string, unknown>} input
   * @param {'person' | 'agent'} [actor]
   */
  async write(name, input, actor = editor.agentDriving ? 'agent' : 'person') {
    let edits = this.#edits;
    try {
      let result = await this.client.call(name, input, {
        actor,
        write: true,
      });
      this.set({
        notice: `${EDITOR_TEXT.done} ${name}`,
      });
      // Edits made while a save was on its way stay in the copy, still to be saved.
      if (name === 'scene.save' && edits !== this.#edits) await this.#refreshFiles();
      else await this.load();
      return result;
    } catch (error) {
      this.set({
        notice: error.message,
      });
      throw error;
    }
  }

  /**
   * Change the page's copy of the document: `change` edits a fresh copy, which is shown when it is valid.
   *
   * @param {(doc: any) => void} change
   */
  edit(change) {
    if (!this.state.doc) return;
    let doc = structuredClone(this.state.doc);
    change(doc);
    this.#edits += 1;
    this.set({
      doc,
      dirty: true,
      errors: validateScene(doc).errors,
    });
  }

  /**
   * Run a write command for an agent's tool: unsaved edits of the copy are saved first, as they are before the
   * interface's own writes, so the scene the command leaves does not drop them.
   *
   * @param {string} name
   * @param {Record<string, unknown>} input
   */
  async command(name, input) {
    if (name !== 'scene.save') await this.#flush('agent');
    return this.write(name, input, 'agent');
  }

  async #refreshFiles() {
    let [files, avatars] = await Promise.all([
      this.client.call('scene.assets'),
      this.client.call('scene.avatars'),
    ]);
    this.set({
      files,
      avatars,
    });
  }

  /**
   * Save the copy, when it has changes, before a command that writes the folder reads it.
   *
   * @param {'person' | 'agent'} actor
   */
  async #flush(actor) {
    if (this.state.dirty) await this.save(actor);
  }

  /**
   * @param {'person' | 'agent'} [actor]
   */
  save(actor) {
    return this.write('scene.save', {
      scene: this.state.doc,
    }, actor);
  }

  create() {
    return this.write('scene.create', {});
  }

  /**
   * @param {{ name: string, data: string }} upload base64 data
   * @param {string} origin
   */
  async upload(upload, origin) {
    let actor = this.#actor();
    await this.#flush(actor);
    return this.write('scene.asset.add', {
      ...upload,
      origin,
    }, actor);
  }

  /** Who a write started now is made by; asked before any wait, while an agent's interaction is still running. */
  #actor() {
    return editor.agentDriving ? 'agent' : 'person';
  }

  /**
   * @param {string} file a path under layers/
   * @param {string} origin
   */
  async register(file, origin) {
    let actor = this.#actor();
    await this.#flush(actor);
    return this.write('scene.asset.add', {
      file,
      origin,
    }, actor);
  }

  /**
   * Adds a library sound as a new source and selects it.
   *
   * @param {string} sound a library sound id
   */
  async addSound(sound) {
    let by = this.#actor();
    await this.#flush(by);
    let { source } = await this.write('scene.sound.add', {
      sound,
    }, by);
    this.select(`sound:${source.id}`);
  }

  /**
   * @param {{ character?: string, avatar?: string }} from a character tab, or an avatar already in the folder
   */
  async addActor(from) {
    let by = this.#actor();
    await this.#flush(by);
    let { actor } = await this.write('scene.actor.add', from, by);
    this.select(`actor:${actor.id}`);
  }

  /** The folder checks, with the actors the stage found to have no bottom cut. */
  async check() {
    try {
      let { findings } = await this.client.call('scene.check', {
        uncut: this.player?.uncut() ?? [],
      });
      this.set({
        findings,
      });
    } catch (error) {
      this.set({
        notice: error.message,
      });
    }
  }

  /** The document the stage shows (see previewOf). */
  preview() {
    return this.state.doc ? previewOf(this.state.doc, new Set(this.state.hidden)) : null;
  }

  /**
   * @param {string} key
   */
  select(key) {
    this.set({
      selected: key,
    });
  }

  /**
   * @param {string} key
   */
  toggleHidden(key) {
    let hidden = new Set(this.state.hidden);
    if (!hidden.delete(key)) hidden.add(key);
    this.set({
      hidden: [...hidden],
    });
  }

  /**
   * @param {'desktop' | 'portrait'} composition
   */
  showComposition(composition) {
    this.set({
      composition,
    });
  }

  /**
   * @param {string} key
   * @param {string} field
   * @param {unknown} value
   */
  setField(key, field, value) {
    this.edit((doc) => setField(doc, key, field, value, this.state.composition));
  }

  /**
   * @param {string} key
   * @param {number} dx
   * @param {number} dy
   */
  move(key, dx, dy) {
    this.edit((doc) => moveItem(doc, key, dx, dy, this.state.composition));
  }

  /**
   * @param {string} key
   * @param {number} factor
   */
  scale(key, factor) {
    this.edit((doc) => scaleItem(doc, key, factor, this.state.composition));
  }

  /**
   * @param {string} assetId
   */
  place(assetId) {
    let key = '';
    this.edit((doc) => {
      key = placeAsset(doc, assetId, this.state.composition);
    });
    this.select(key);
  }

  /**
   * @param {string} layerId
   * @param {1 | -1} direction
   */
  shiftDepth(layerId, direction) {
    this.edit((doc) => shiftDepth(doc, layerId, direction));
  }

  addFog() {
    let key = '';
    this.edit((doc) => {
      key = addFog(doc);
    });
    this.select(key);
  }

  addDust() {
    let key = '';
    this.edit((doc) => {
      key = addDust(doc);
    });
    this.select(key);
  }

  /**
   * @param {string} key
   */
  remove(key) {
    this.edit((doc) => removeItem(doc, key, this.state.composition));
    this.select('scene');
  }

  /**
   * Set a keyed value of the camera or a layer at the playhead, adding a key there when there is none.
   *
   * @param {string} target "camera" or a layer id
   * @param {string} [field]
   * @param {number} [value]
   */
  setKeyAt(target, field, value) {
    this.edit((doc) => setKeyAt(doc, target, this.state.composition, this.state.playheadMs, field, value));
  }

  /**
   * @param {string} actorId
   */
  addCue(actorId) {
    let states = this.state.avatars.find((entry) => entry.source === 'scene' && entry.src === this.state.doc.actors.find((actor) => actor.id === actorId)?.src)?.states ?? [];
    let key = '';
    this.edit((doc) => {
      key = addCue(doc, actorId, this.state.playheadMs, states);
    });
    this.select(key);
  }

  /**
   * @param {string} key
   * @param {number} deltaMs
   */
  moveTimed(key, deltaMs) {
    this.edit((doc) => moveTimed(doc, key, deltaMs, this.state.composition));
  }

  /**
   * Show the scene at a time (pure state: no gesture or line replayed).
   *
   * @param {number} atMs
   */
  seek(atMs) {
    this.player?.seek(atMs);
    this.set({
      playheadMs: Math.round(atMs),
    });
  }

  togglePlay() {
    if (!this.player) return;
    if (this.player.playing()) this.player.pause();
    else {
      // The play click is the person's gesture that lets the scene's sound start.
      this.player.sound?.unlock();
      this.player.play();
    }
    this.set({
      playing: this.player.playing(),
    });
  }

  /**
   * Stop and go to a time.
   *
   * @param {number} atMs
   */
  stopAt(atMs) {
    this.player?.pause();
    this.set({
      playing: false,
    });
    this.seek(atMs);
  }
}

/** The scene sessions the server serves and the one in front; the Scene workspace's panels act on `active`. */
export const sceneEditor = {
  /** @type {Map<string, SceneSession>} */
  sessions: new Map(),
  /** @type {SceneSession | null} */
  active: null,

  /**
   * @param {string} id
   */
  activate(id) {
    let next = this.sessions.get(id);
    if (!next || next === this.active) return;
    if (this.active) this.active.active = false;
    next.active = true;
    this.active = next;
    next.publish();
    sceneContext.pub('activeId', id);
  },
};
