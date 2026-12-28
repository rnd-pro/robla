// The state of the Scene workspace's scene tabs: what a tab keeps, the `SCENE` named context the panels bind and the
// sessions with the one in front (scene-session.js makes and runs them).
import { PubSub } from '@symbiotejs/symbiote';
import { EDITOR_TEXT } from './editor-text.js';

/**
 * What the Scene workspace's panels show for the scene tab in front, published as the `SCENE` named context: each
 * panel binds `SCENE/<key>`, and a tab switch publishes the other scene's state at once.
 */
export const SCENE_STATE = {
  name: '',
  notice: '',
  /** @type {'loading' | 'empty' | 'ready' | 'failed'} the folder's scene: not read yet, none yet, open, or unreadable */
  phase: 'loading',
  loadError: '',
  writable: false,
  hasScene: false,
  dirty: false,
  /** True while the page's copy is being written. */
  saving: false,
  /** Why the last save of the copy failed; cleared by the next save that works. */
  saveError: '',
  /** @type {'unchecked' | 'checking' | 'checked' | 'stale' | 'failed'} the folder checks: `stale` after a later write */
  checkState: 'unchecked',
  checkError: '',
  /** Derived by sceneStatus() from the state above: what the panels show instead of a scene, and the two statuses. */
  statusText: EDITOR_TEXT.scene.loadingScene,
  saveState: '',
  saveText: '',
  checkText: '',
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
  /** @type {number[] | null} Optional preview viewport, independent of the authored stage. */
  screen: null,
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
  previewed: 0,
}, 'SCENE');

/** The scene sessions the server serves and the one in front; the Scene workspace's panels act on `active`. */
export const sceneEditor = {
  /** @type {Map<string, import('./scene-session.js').SceneSession>} */
  sessions: new Map(),
  /** @type {import('./scene-session.js').SceneSession | null} */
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
