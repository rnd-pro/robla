// The local command endpoint of the editor: the production commands the page and agent tools may run on the one
// character folder the server was started on. Every command is allowlisted and its input checked against its
// schema; the folder, who acts and in which role come from the server, never from the request. Writes need the
// server to hold the folder's writer lock and the `if-match` revision of avatar.workspace.json the caller read, so a
// change on disk since then is refused instead of overwritten. Node runs one command at a time, so writes of one
// server never interleave.

import { userInfo } from 'node:os';
import { join } from 'node:path';

import { checkInput, COMMAND_INPUTS } from './command-inputs.js';
import { createProductionCommands, LIVE_AVATAR } from './commands.js';
import { acquireWriter, fileRevision, readLock } from './lock.js';
import { WORKSPACE_FILE } from './workspace.js';

/** Commands that read; each gets the character folder from the server. */
export const READ_COMMANDS = new Set([
  'workspace.get',
  'stage.suggest',
  'snapshot.compare',
  'catalog.search',
  'catalog.get',
  'effect.list',
  'effect.describe',
  'overrides.check',
  'check.run',
  'tour.check',
  'base.report',
  'issues.list',
  'phrases.list',
]);

/** Commands that write the character folder. */
export const WRITE_COMMANDS = new Set([
  'workspace.inventory',
  'variant.select',
  'variant.judge',
  'stage.set',
  'snapshot.restore',
  'snapshot.take',
  'snapshot.pin',
  'overrides.save',
  'decision.waive',
  'decision.grant',
  'tour.link',
  'tour.unlink',
  'issue.add',
  'issue.resolve',
]);

/** Commands only a person may run: agent tools never offer them and the endpoint refuses an agent. */
export const PERSON_COMMANDS = new Set([
  'decision.grant',
]);

/** The stage whose verdict is the owner's: an agent may ask for it (AWAITING_OWNER) but not give it. */
export const OWNER_STAGE = 'S7';
const OWNER_VERDICTS = new Set([
  'PASSED',
  'FAILED',
]);

/** The revision of a folder without a workspace yet, so its first write (an inventory) can be based on a read too. */
export const NO_WORKSPACE = 'none';

/** The request header that says who acts: `person`, or anything else (or nothing) for an agent. */
export const ACTOR_HEADER = 'x-robla-actor';

/**
 * @param {string} folder the character folder
 * @param {Object} [options]
 * @param {string} [options.catalogFolder]
 * @param {string} [options.person] the name a person's decisions are recorded with (default: the OS user)
 */
export function createCommandEndpoint(folder, { person = userInfo().username, ...options } = {}) {
  let production = createProductionCommands(options);
  let workspaceFile = join(folder, WORKSPACE_FILE);
  let currentRevision = () => fileRevision(workspaceFile) ?? NO_WORKSPACE;
  let writer = null;
  let refusal = '';
  try {
    writer = acquireWriter(folder, 'robla avatar-editor');
  } catch (error) {
    refusal = error.message;
  }

  /**
   * What the server adds to a command's input: the folder, and who acts for the commands that record it.
   *
   * @param {string} name
   * @param {'person' | 'agent'} actor
   */
  let supplied = (name, actor) => {
    let by = actor === 'person' ? person : 'agent';
    let role = actor === 'person' ? 'human' : 'agent';
    return {
      folder,
      ...(name === 'snapshot.take' ? { by } : {}),
      ...(['decision.waive', 'decision.grant', 'variant.judge', 'issue.add', 'issue.resolve'].includes(name) ? {
        by,
        role,
      } : {}),
      ...(name === 'check.run' ? { avatarFile: join(folder, LIVE_AVATAR) } : {}),
    };
  };

  /**
   * Run a command for a request.
   *
   * @param {string} name
   * @param {unknown} input
   * @param {{ actor: 'person' | 'agent', revision?: string | null }} request `revision`: the `if-match` header
   * @returns {{ status: number, body: Record<string, unknown> }}
   */
  let run = (name, input, { actor, revision }) => {
    let write = WRITE_COMMANDS.has(name);
    let refuse = (status, error) => ({
      status,
      body: {
        error,
        revision: currentRevision(),
      },
    });
    if (!write && !READ_COMMANDS.has(name)) return refuse(403, `${name} is not available in the editor`);
    if (PERSON_COMMANDS.has(name) && actor !== 'person') return refuse(403, `${name} is for a person; an agent's waiver stays proposed`);
    let errors = checkInput(name, input ?? {});
    if (errors.length) return refuse(400, errors.join('; '));
    let { stage, status } = /** @type {any} */ (input);
    if (name === 'stage.set' && stage === OWNER_STAGE && OWNER_VERDICTS.has(status) && actor !== 'person') {
      return refuse(403, `the ${OWNER_STAGE} verdict is the owner's: set ${OWNER_STAGE} to AWAITING_OWNER and ask for a review`);
    }
    if (write) {
      if (!writer) return refuse(409, `this editor is read-only: ${refusal}`);
      let current = currentRevision();
      if (!revision) return refuse(428, 'a write needs the if-match revision of the workspace it was based on');
      if (revision !== current) return refuse(412, 'avatar.workspace.json changed on disk since it was read; reload it and try again');
    }
    try {
      let result = production.run(name, {
        ...(/** @type {object} */ (input)),
        ...supplied(name, actor),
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
    kind: 'character',
    run,
    /** Whether a command writes the folder. */
    writes: (/** @type {string} */ name) => WRITE_COMMANDS.has(name),
    /**
     * Whether this endpoint may write and, when it may not, the live holder of the lock (null when no process holds it,
     * such as a folder this process cannot write to) and why the lock was refused.
     */
    writer: () => ({
      writable: Boolean(writer),
      holder: writer ? null : readLock(folder),
      refusal,
    }),
    /** The commands on offer with their descriptions, input schemas and stages, for the page and its agent tools. */
    commands: () => [...READ_COMMANDS, ...WRITE_COMMANDS].map((name) => ({
      name,
      description: production.commands[name].description,
      input: COMMAND_INPUTS[name],
      stages: production.commands[name].stages,
      write: WRITE_COMMANDS.has(name),
      person: PERSON_COMMANDS.has(name),
    })),
    release: () => writer?.release(),
  };
}
