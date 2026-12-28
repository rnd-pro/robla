import { validateScene } from '../../scene/validate.js';
import { createEditorClient } from './editor-client.js';
import { editor } from './editor-session.js';
import { EDITOR_TEXT } from './editor-text.js';
import { addCue, addDust, addFog, itemOf, moveItem, moveTimed, placeAsset, previewOf, removeItem, scaleItem, setField, setKeyAt, shiftDepth } from './scene-edits.js';
import { SCENE_STATE, sceneContext } from './scene-state.js';
import { addEffect, presentSingleton } from './scene-effect-edits.js';
import { sceneStatus } from './scene-views.js';

export { SCENE_STATE, sceneContext, sceneEditor } from './scene-state.js';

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
  /** The timeline zoom chosen with its buttons (pixels a frame), for a timeline panel that shows this scene again. */
  timelineZoom = 0;
  /** Counts the edits of the page's copy, so a save answered after later edits does not undo them. */
  #edits = 0;
  /** Preview values of the parameters, by id: not part of the document, so they never make it dirty. */
  parameterValues = {};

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
    let derived = Object.entries(sceneStatus(this.state, EDITOR_TEXT.scene)).filter(([key, value]) => this.state[key] !== value);
    if (derived.length) {
      changes = {
        ...changes,
        ...Object.fromEntries(derived),
      };
      Object.assign(this.state, changes);
    }
    if (this.active) sceneContext.multiPub(changes);
    if (this.active && ('doc' in changes || 'hidden' in changes || 'composition' in changes)) sceneContext.pub('shown', sceneContext.read('shown') + 1);
  }

  publish() {
    sceneContext.multiPub(this.state);
    sceneContext.pub('shown', sceneContext.read('shown') + 1);
  }

  async open() {
    try {
      let info = await fetch(`${this.base}editor.json`).then((response) => response.json());
      this.commands = info.commands;
      this.set({
        writable: info.writable,
        filesUrl: new URL(info.files, globalThis.location?.href).href,
        notice: info.writable ? '' : `${EDITOR_TEXT.readOnly} ${info.holder?.owner} (pid ${info.holder?.pid})`,
      });
    } catch (error) {
      this.#failed(error);
      return;
    }
    await this.load();
  }

  /**
   * A scene that could not be read: the panels say why, unless a scene is already shown (then the notice does).
   *
   * @param {Error} error
   */
  #failed(error) {
    let shown = Boolean(this.state.doc);
    this.set({
      notice: error.message,
      phase: shown ? this.state.phase : 'failed',
      loadError: shown ? this.state.loadError : error.message,
    });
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
        phase: scene ? 'ready' : 'empty',
        loadError: '',
        doc: scene,
        hasScene: Boolean(scene),
        dirty: false,
        saveError: '',
        errors: scene ? validateScene(scene).errors : [],
        files,
        avatars,
        sounds,
        statusText: scene ? '' : EDITOR_TEXT.scene.noScene,
        selected: scene && this.state.selected !== 'scene' && !this.#exists(scene, this.state.selected) ? 'scene' : this.state.selected,
      });
    } catch (error) {
      this.#failed(error);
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
    let saving = name === 'scene.save';
    if (saving) this.set({
      saving: true,
    });
    try {
      let result = await this.client.call(name, input, {
        actor,
        write: true,
      });
      this.set({
        notice: `${EDITOR_TEXT.done} ${name}`,
        saving: false,
        saveError: saving ? '' : this.state.saveError,
        checkState: ['checked', 'failed'].includes(this.state.checkState) ? 'stale' : this.state.checkState,
      });
      // Edits made while a save was on its way stay in the copy, still to be saved.
      if (name === 'scene.save' && edits !== this.#edits) await this.#refreshFiles();
      else await this.load();
      return result;
    } catch (error) {
      this.set({
        notice: error.message,
        saving: false,
        saveError: saving ? error.message : this.state.saveError,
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
    this.set({
      checkState: 'checking',
    });
    try {
      let { findings } = await this.client.call('scene.check', {
        uncut: this.player?.uncut() ?? [],
      });
      this.set({
        findings,
        checkState: 'checked',
        checkError: '',
      });
    } catch (error) {
      this.set({
        notice: error.message,
        checkState: 'failed',
        checkError: error.message,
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
  showComposition(composition, screen = null) {
    this.set({
      composition,
      screen,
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
   * Adds an effect (rain, hail, wind, lightning or grade) and selects it; a singleton already present is only selected.
   *
   * @param {string} name
   */
  addEffect(name) {
    let key = presentSingleton(this.state.doc, name);
    if (!key) {
      this.edit((doc) => {
        key = addEffect(doc, name);
      });
    }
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
   * @param {string} target "camera" or a layer or actor id
   * @param {string} [field]
   * @param {number | boolean} [value]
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
