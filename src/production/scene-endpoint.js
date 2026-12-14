// The command endpoint of a scene folder, with the contract of the character endpoint (editor-endpoint.js): every
// command allowlisted and its input checked, the folder supplied by the server, writes only while the server holds
// the folder's writer lock (`scene.lock`) and only with the `if-match` revision of scene.json the caller read (`none`
// before its first save), so a change on disk since then is refused instead of overwritten.

import { join } from 'node:path';

import { checkInput, COMMAND_INPUTS } from './command-inputs.js';
import { NO_WORKSPACE } from './editor-endpoint.js';
import { acquireWriter, fileRevision, readLock } from './lock.js';
import { SCENE_FILE } from './scene-check.js';
import { createSceneCommands, SCENE_LOCK } from './scene-commands.js';

/** Scene commands that read. */
export const SCENE_READS = new Set([
  'scene.get',
  'scene.avatars',
  'scene.assets',
  'scene.check',
  'scene.sounds',
]);

/** Scene commands that write the scene folder. */
export const SCENE_WRITES = new Set([
  'scene.create',
  'scene.save',
  'scene.asset.add',
  'scene.poster.save',
  'scene.actor.add',
  'scene.actor.refresh',
  'scene.sound.add',
]);

/**
 * @param {string} folder the scene folder
 * @param {{ characters?: () => Array<{ id: string, folder: string }> }} [options] the character tabs the server serves
 */
export function createSceneEndpoint(folder, { characters } = {}) {
  let scene = createSceneCommands({ characters });
  let currentRevision = () => fileRevision(join(folder, SCENE_FILE)) ?? NO_WORKSPACE;
  let writer = null;
  let refusal = '';
  try {
    writer = acquireWriter(folder, 'robla avatar-editor', SCENE_LOCK);
  } catch (error) {
    refusal = error.message;
  }

  /**
   * Run a command for a request.
   *
   * @param {string} name
   * @param {unknown} input
   * @param {{ actor: 'person' | 'agent', revision?: string | null }} request `revision`: the `if-match` header
   * @returns {{ status: number, body: Record<string, unknown> }}
   */
  let run = (name, input, { revision }) => {
    let write = SCENE_WRITES.has(name);
    let refuse = (status, error) => ({
      status,
      body: {
        error,
        revision: currentRevision(),
      },
    });
    if (!write && !SCENE_READS.has(name)) return refuse(403, `${name} is not available for a scene folder`);
    let errors = checkInput(name, input ?? {});
    if (errors.length) return refuse(400, errors.join('; '));
    if (write) {
      if (!writer) return refuse(409, `this editor is read-only: ${refusal}`);
      if (!revision) return refuse(428, 'a write needs the if-match revision of the scene it was based on');
      if (revision !== currentRevision()) return refuse(412, 'scene.json changed on disk since it was read; reload it and try again');
    }
    try {
      let result = scene.run(name, {
        ...(/** @type {object} */ (input)),
        folder,
      });
      return {
        status: 200,
        body: {
          result: result ?? null,
          revision: currentRevision(),
        },
      };
    } catch (error) {
      return refuse(400, error.message);
    }
  };

  return {
    kind: 'scene',
    run,
    /** Whether a command writes the folder. */
    writes: (/** @type {string} */ name) => SCENE_WRITES.has(name),
    /**
     * Whether this endpoint may write and, when it may not, the live holder of the lock (null when no process holds it,
     * such as a folder this process cannot write to) and why the lock was refused.
     */
    writer: () => ({
      writable: Boolean(writer),
      holder: writer ? null : readLock(folder, SCENE_LOCK),
      refusal,
    }),
    /** The commands on offer with their descriptions and input schemas, for the page and its agent tools. */
    commands: () => [...SCENE_READS, ...SCENE_WRITES].map((name) => ({
      name,
      description: scene.commands[name].description,
      input: COMMAND_INPUTS[name],
      stages: [],
      write: SCENE_WRITES.has(name),
      person: false,
    })),
    release: () => writer?.release(),
  };
}
