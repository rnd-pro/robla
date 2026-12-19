// The command endpoint of a scene folder, with the contract of the character endpoint (editor-endpoint.js): every
// command allowlisted and its input checked, the folder supplied by the server, writes only while the server holds
// the folder's writer lock (`scene.lock`) and only with the `if-match` revision of scene.json the caller read (`none`
// before its first save), so a change on disk since then is refused instead of overwritten. A refused scene.save is
// kept as a draft with what merging it would do, and every write is recorded in the folder's history through the
// operation layer the character endpoint uses too (operations.js).

import { join } from 'node:path';

import { validateScene } from '../scene/validate.js';
import { checkInput, COMMAND_INPUTS } from './command-inputs.js';
import { NO_WORKSPACE } from './editor-endpoint.js';
import { acquireWriter, fileRevision, readLock } from './lock.js';
import { actorOf, createOperations, HISTORY_DESCRIPTIONS, HISTORY_READS, HISTORY_WRITES } from './operations.js';
import { HANDOFF_DESCRIPTIONS, HANDOFF_PERSON, HANDOFF_READS, HANDOFF_RESOURCE, HANDOFF_WRITES, handoffCommands } from './handoffs.js';
import { sceneQualityReview } from './quality-commands.js';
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

/** Every command a scene folder offers: its own and the shared history commands. */
const READS = new Set([
  ...SCENE_READS,
  'quality.review',
  ...HISTORY_READS,
  ...HANDOFF_READS,
]);
const WRITES = new Set([
  ...SCENE_WRITES,
  ...HISTORY_WRITES,
  ...HANDOFF_WRITES,
]);
const QUALITY_DESCRIPTION = 'The quality review of the scene: each finding of the scene checks with its severity, outstanding unless advisory (scenes have no waivers), linked to the layer, actor or asset it names and to the composition and time it is seen in.';

/**
 * @param {string} folder the scene folder
 * @param {{ characters?: () => Array<{ id: string, folder: string }>, person?: string }} [options] the character tabs the
 *   server serves, and the name a person's writes are recorded with
 */
export function createSceneEndpoint(folder, { characters, person = 'person' } = {}) {
  let scene = createSceneCommands({ characters });
  let currentRevision = () => fileRevision(join(folder, SCENE_FILE)) ?? NO_WORKSPACE;
  let operations = createOperations({
    folder,
    lock: SCENE_LOCK,
    resources: {
      scene: {
        file: SCENE_FILE,
        validate: (doc) => validateScene(doc).errors,
      },
      handoffs: HANDOFF_RESOURCE,
    },
  });
  let handoffs = handoffCommands({
    folder,
    operations,
  });
  let writer = null;
  let refusal = '';
  try {
    writer = acquireWriter(folder, 'robla avatar-editor', SCENE_LOCK);
  } catch (error) {
    refusal = error.message;
  }

  /**
   * @param {string} name
   * @param {unknown} input
   * @param {import('./history.js').Actor} who
   */
  let perform = (name, input, who) => {
    if (operations.has(name)) return operations.run(name, input, who);
    if (handoffs.has(name)) return handoffs.run(name, input, who);
    if (name === 'quality.review') return sceneQualityReview(folder);
    return operations.record({
      actor: who,
      command: name,
    }, () => scene.run(name, {
      ...(/** @type {object} */ (input)),
      folder,
    })).result;
  };

  /**
   * Run a command for a request.
   *
   * @param {string} name
   * @param {unknown} input
   * @param {{ actor: 'person' | 'agent', revision?: string | null, via?: 'page' | 'mcp', session?: string }} request
   *   `revision`: the `if-match` header; `via` and `session`: the way in, recorded in the history
   * @returns {{ status: number, body: Record<string, unknown> }}
   */
  let run = (name, input, { actor = 'agent', revision, via = 'page', session }) => {
    let write = WRITES.has(name);
    let refuse = (status, error, more = {}) => ({
      status,
      body: {
        error,
        revision: currentRevision(),
        ...more,
      },
    });
    let who = actorOf(actor, {
      name: actor === 'person' ? person : session ? `agent ${session.slice(0, 8)}` : 'agent',
      via,
    });
    if (!write && !READS.has(name)) return refuse(403, `${name} is not available for a scene folder`);
    if (HANDOFF_PERSON.has(name) && actor !== 'person') return refuse(403, `${name} is for a person; what an agent proposes stays proposed`);
    let errors = checkInput(name, input ?? {});
    if (errors.length) return refuse(400, errors.join('; '));
    if (write && !writer) return refuse(409, `this editor is read-only: ${refusal}`);
    // A handoff is its own document: a scene changed since the canvas was seen does not refuse it.
    if (write && !handoffs.has(name)) {
      if (!revision) return refuse(428, 'a write needs the if-match revision of the scene it was based on');
      if (revision !== currentRevision()) {
        let draft = name === 'scene.save' ? {
          conflict: operations.refuse({
            actor: who,
            command: name,
            resource: 'scene',
            base: revision,
            draft: /** @type {any} */ (input).scene,
          }),
        } : {};
        return refuse(412, `scene.json changed on disk since it was read; ${draft.conflict ? 'your scene is kept as a draft: read it again, or recover the draft (history.recover)' : 'reload it and try again'}`, draft);
      }
    }
    try {
      let result = perform(name, input, who);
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
    writes: (/** @type {string} */ name) => WRITES.has(name),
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
    commands: () => [...READS, ...WRITES].map((name) => ({
      name,
      description: scene.commands[name]?.description ?? HISTORY_DESCRIPTIONS[name] ?? HANDOFF_DESCRIPTIONS[name] ?? QUALITY_DESCRIPTION,
      input: COMMAND_INPUTS[name],
      stages: [],
      write: WRITES.has(name),
      person: HANDOFF_PERSON.has(name),
    })),
    /** The folder's production history (history.js). */
    history: operations.history,
    release: () => writer?.release(),
  };
}
