// The operation layer every write of a folder goes through, whoever asks (the editor page as a person, an agent
// through the page's tools or through MCP): it reads the folder's JSON documents before and after the domain command,
// records what changed in the history (history.js), keeps a refused stale save as a draft with what merging it would
// do, and runs the history commands: list, checkpoint, selective undo, and recovery or dismissal of a refused draft.
// The domain checks (who may grant, which stage is the owner's, what a valid scene is) stay in each workspace's
// endpoint and commands; this layer adds no rule of its own beyond "an agent undoes only an agent's change".

import { existsSync, mkdirSync, readFileSync, unlinkSync } from 'node:fs';
import { dirname, join } from 'node:path';

import { sha256Hex } from '../hash.js';
import { actorOf, changesBetween, createHistory, summarize } from './history.js';
import { mergeDraft, revertOps } from './json-ops.js';
import { assertWriter, writeAtomic } from './lock.js';

/** The revision of a document that does not exist yet. */
export const NO_REVISION = 'none';

export const HISTORY_READS = new Set([
  'history.list',
]);
export const HISTORY_WRITES = new Set([
  'history.checkpoint',
  'history.undo',
  'history.recover',
  'history.dismiss',
]);

export const HISTORY_DESCRIPTIONS = {
  'history.list': 'The folder\'s production history, newest first: each accepted write with who made it (person or agent, through the page or MCP; a local label, not a verified identity), the command, the stage and the paths it changed; refused stale saves with their drafts; checkpoints, undos and recoveries. `resume` says where the folder stands after a reopen: the last checkpoint, the stage, the changes since by person and agent, and the drafts still to settle.',
  'history.checkpoint': 'Record a checkpoint: a label and the revision of every document, to resume from or to compare with later.',
  'history.undo': 'Take back one recorded change: each path it changed goes back to its value before it, unless a later change set it again (that later value is kept and reported). An agent may undo only an agent\'s change.',
  'history.recover': 'Settle a refused draft: merge its changes onto the saved version. Paths the draft and the saved version both changed are conflicts: prefer "theirs" (default) keeps the saved value, "mine" takes the draft\'s.',
  'history.dismiss': 'Settle a refused draft by dropping it: the saved version stays as it is.',
};

/**
 * @typedef {Object} Resource
 * @property {string} file relative to the folder
 * @property {(doc: any) => string[]} validate why a document cannot be written (empty: it can)
 */

/**
 * @param {Object} options
 * @param {string} options.folder
 * @param {Record<string, Resource>} options.resources the folder's JSON documents
 * @param {string} [options.lock] the writer lock file name
 * @param {() => string | null} [options.stage] the stage the folder is at, recorded with each entry
 */
export function createOperations({ folder, resources, lock, stage = () => null }) {
  let history = createHistory(folder);
  let path = (resource) => join(folder, resources[resource].file);

  /**
   * @param {string} resource
   * @returns {{ content: any, revision: string }}
   */
  let read = (resource) => {
    let file = path(resource);
    if (!existsSync(file)) {
      return {
        content: undefined,
        revision: NO_REVISION,
      };
    }
    let bytes = readFileSync(file);
    let content;
    try {
      content = JSON.parse(bytes.toString('utf8'));
    } catch {
      content = undefined;
    }
    return {
      content,
      revision: sha256Hex(bytes),
    };
  };
  let readAll = () => Object.fromEntries(Object.keys(resources).map((resource) => [resource, read(resource)]));

  /**
   * @param {string} resource
   * @param {unknown} doc undefined removes the file
   */
  let write = (resource, doc) => {
    let errors = doc === undefined ? [] : resources[resource].validate(doc);
    if (errors.length) throw new Error(`${resources[resource].file} would be invalid: ${errors.join('; ')}`);
    assertWriter(folder, lock);
    let file = path(resource);
    if (doc === undefined) {
      if (existsSync(file)) unlinkSync(file);
      return;
    }
    mkdirSync(dirname(file), { recursive: true });
    writeAtomic(file, `${JSON.stringify(doc, null, 2)}\n`);
  };

  /**
   * Run a write and record what it changed.
   *
   * @template T
   * @param {{ actor: import('./history.js').Actor, command: string, type?: 'change' | 'undo' | 'recover' }} about
   * @param {() => T} perform
   * @param {(result: T) => Partial<import('./history.js').HistoryEntry>} [extra] more fields, from the result
   * @returns {{ result: T, entry: import('./history.js').HistoryEntry | null }}
   */
  let record = ({ actor, command, type = 'change' }, perform, extra = () => ({})) => {
    let before = readAll();
    let result = perform();
    let changes = changesBetween(before, readAll());
    let more = extra(result);
    let entry = changes.length || Object.keys(more).length ? history.append({
      type,
      actor,
      command,
      stage: stage(),
      changes,
      ...more,
    }) : null;
    return {
      result,
      entry,
    };
  };

  /**
   * What merging a draft made on `base` onto the saved version would do.
   *
   * @param {string} resource
   * @param {string} base
   * @param {unknown} draft
   * @param {'mine' | 'theirs'} [prefer]
   */
  let merge = (resource, base, draft, prefer) => {
    let current = read(resource);
    let baseContent = base === NO_REVISION ? undefined : history.contentAt(resource, current.content, current.revision, base);
    let known = base === NO_REVISION || baseContent !== null;
    return {
      current,
      known,
      ...mergeDraft(known ? baseContent : null, draft, current.content, { prefer }),
    };
  };

  /**
   * Keep a save refused because the document changed since its base: the draft goes into the history, and the
   * answer shows the conflict (what merging would apply and where both sides changed the same path).
   *
   * @param {{ actor: import('./history.js').Actor, command: string, resource: string, base: string, draft: unknown }} refused
   */
  let refuse = ({ actor, command, resource, base, draft }) => {
    let { current, known, applied, conflicts } = merge(resource, base, draft);
    let entry = history.append({
      type: 'refused',
      actor,
      command,
      stage: stage(),
      draft: {
        resource,
        base,
        revision: current.revision,
        content: draft,
      },
    });
    return {
      draft: entry.seq,
      resource,
      base,
      revision: current.revision,
      baseKnown: known,
      applies: applied,
      conflicts,
    };
  };

  /**
   * @param {number} seq
   */
  let openDraft = (seq) => {
    let entry = history.openDrafts().find((item) => item.seq === seq);
    if (!entry) throw new Error(`no open draft ${seq}: history.list names them under resume.drafts`);
    return entry;
  };

  /** @type {Record<string, (input: any, actor: import('./history.js').Actor) => any>} */
  let commands = {
    'history.list': ({ limit, since, ops } = {}) => {
      let undone = new Set(history.entries().map((entry) => entry.undoes).filter(Boolean));
      return {
        resume: history.resume(),
        revisions: Object.fromEntries(Object.entries(readAll()).map(([resource, { revision }]) => [resource, revision])),
        entries: history.list({ limit, since, ops }).map((entry) => ({
          ...entry,
          undone: undone.has(entry.seq),
        })),
      };
    },
    'history.checkpoint': ({ label }, actor) => summarize(history.append({
      type: 'checkpoint',
      actor,
      command: 'history.checkpoint',
      stage: stage(),
      label,
      revisions: Object.fromEntries(Object.entries(readAll()).map(([resource, { revision }]) => [resource, revision])),
    })),
    'history.undo': ({ seq }, actor) => {
      let target = history.get(seq);
      if (!target?.changes?.length) throw new Error(`entry ${seq} changed nothing to undo`);
      if (actor.kind === 'agent' && target.actor.kind !== 'agent') throw new Error(`entry ${seq} is a person's change: an agent undoes only an agent's change`);
      let report = [];
      let { entry } = record({ actor, command: 'history.undo', type: 'undo' }, () => {
        for (let change of target.changes) {
          let { doc, reverted, kept } = revertOps(read(change.resource).content, change.ops);
          if (reverted.length) write(change.resource, doc);
          report.push({
            resource: change.resource,
            reverted,
            kept,
          });
        }
        if (!report.some((item) => item.reverted.length)) throw new Error(`nothing of entry ${seq} is left to undo: every path it changed was changed again since`);
      }, () => ({
        undoes: seq,
        kept: report.flatMap((item) => item.kept),
      }));
      return {
        seq: entry?.seq ?? null,
        undoes: seq,
        resources: report,
      };
    },
    'history.recover': ({ seq, prefer = 'theirs' }, actor) => {
      let refused = openDraft(seq);
      let { resource, base, content } = refused.draft;
      let merged = merge(resource, base, content, prefer);
      let { entry } = record({ actor, command: 'history.recover', type: 'recover' }, () => write(resource, merged.doc), () => ({
        resolves: seq,
      }));
      return {
        seq: entry?.seq ?? null,
        resolves: seq,
        resource,
        applied: merged.applied,
        conflicts: merged.conflicts,
        prefer,
        revision: read(resource).revision,
      };
    },
    'history.dismiss': ({ seq }, actor) => {
      openDraft(seq);
      return summarize(history.append({
        type: 'dismiss',
        actor,
        command: 'history.dismiss',
        stage: stage(),
        resolves: seq,
      }));
    },
  };

  return {
    history,
    read,
    write,
    /** The revision of every document. */
    revisions: () => Object.fromEntries(Object.entries(readAll()).map(([resource, { revision }]) => [resource, revision])),
    record,
    refuse,
    /**
     * @param {string} name a history command
     * @param {any} input
     * @param {import('./history.js').Actor} actor
     */
    run: (name, input, actor) => commands[name](input ?? {}, actor),
    has: (/** @type {string} */ name) => Object.hasOwn(commands, name),
  };
}

export { actorOf };
