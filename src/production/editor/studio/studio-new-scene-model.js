/**
 * A blank scene from the Studio's New scene dialog, through the operations the Scene workspace already has and
 * nothing else: `scene.create` (id and title; it writes both compositions, a camera at rest and the default length),
 * then, when another length was asked for, the scene's `durationMs` edited and saved with `scene.save`. The
 * composition chosen is the one the stage shows first: a scene always has both. The scene format has no frame rate
 * (the timeline steps at its own fixed rate), so none is asked for.
 */

import { SCENE_COMPOSITIONS } from '../../../scene/validate.js';

/** The scene vocabulary's ids (scene-commands.js makes folder names into these). */
const SCENE_ID = /^[a-z0-9-]+$/u;

/**
 * An id of the scene vocabulary from a name, as scene.create makes one from the folder name.
 *
 * @param {string} name
 */
export function sceneIdFrom(name) {
  return String(name).toLowerCase().replace(/[^a-z0-9-]+/gu, '-').replace(/^-+|-+$/gu, '');
}

/**
 * @typedef {Object} NewSceneForm
 * @property {string} [name]
 * @property {string} [id] empty: from the name, else scene.create's own (the folder name)
 * @property {string} [composition]
 * @property {string | number} [seconds] empty: the length scene.create writes
 */

/**
 * @typedef {Object} NewSceneRequest
 * @property {string} [id]
 * @property {string} [title]
 * @property {'desktop' | 'portrait'} composition
 * @property {number | null} durationMs null: keep scene.create's length
 */

/**
 * The request a filled form makes, or why it cannot be made (the keys of the fields at fault).
 *
 * @param {NewSceneForm} form
 * @returns {{ request: NewSceneRequest | null, errors: { id?: true, seconds?: true } }}
 */
export function newSceneRequest({ name = '', id = '', composition = 'desktop', seconds = '' }) {
  let title = name.trim();
  let sceneId = id.trim() || sceneIdFrom(title);
  let errors = {};
  if (sceneId && !SCENE_ID.test(sceneId)) errors.id = true;
  let text = String(seconds).trim();
  let durationMs = text === '' ? null : Math.round(Number(text) * 1000);
  if (durationMs !== null && !(durationMs > 0)) errors.seconds = true;
  if (Object.keys(errors).length) {
    return {
      request: null,
      errors,
    };
  }
  return {
    request: {
      ...(sceneId ? { id: sceneId } : {}),
      ...(title ? { title } : {}),
      composition: SCENE_COMPOSITIONS.includes(composition) ? /** @type {'desktop' | 'portrait'} */ (composition) : 'desktop',
      durationMs,
    },
    errors,
  };
}

/**
 * Make the scene in a scene tab whose folder has none, with the tab's own session methods (scene-session.js).
 *
 * @param {{ state: { doc: any }, write: (name: string, input: Record<string, unknown>) => Promise<unknown>,
 *   setField: (key: string, field: string, value: unknown) => void, save: () => Promise<unknown>,
 *   showComposition: (composition: 'desktop' | 'portrait') => void }} session
 * @param {NewSceneRequest} request
 */
export async function createBlankScene(session, { id, title, composition, durationMs }) {
  await session.write('scene.create', {
    ...(id ? { id } : {}),
    ...(title ? { title } : {}),
  });
  if (durationMs !== null && session.state.doc && session.state.doc.durationMs !== durationMs) {
    session.setField('scene', 'durationMs', durationMs);
    await session.save();
  }
  session.showComposition(composition);
}
