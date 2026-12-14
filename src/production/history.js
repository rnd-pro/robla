// The production history of a folder, kept next to its documents in production.history.jsonl: one line per accepted
// write (who, through which way in, the command, the stage, and the JSON operations it made on each document with
// the revisions before and after), per refused stale save (the draft, kept so nothing typed is lost), per checkpoint
// and per undo or recovery. It outlives the editor process, so a person or an agent who opens the folder again
// resumes from it. Who acted is what the local request said (`trust: 'local'`): it is a label, not a proven identity.

import { appendFileSync, existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { diffJson, undoOps } from './json-ops.js';

export const HISTORY_FILE = 'production.history.jsonl';
/** What the actor fields rest on: the editor's own requests on this machine, never a verified identity. */
export const ACTOR_TRUST = 'local';
/** How many entries a list returns by default. */
const LIST_LIMIT = 40;

/**
 * @typedef {Object} Actor
 * @property {'person' | 'agent'} kind
 * @property {string} name
 * @property {'page' | 'mcp'} via the editor page's requests, or the MCP endpoint
 * @property {string} trust
 */

/**
 * @typedef {Object} DocChange
 * @property {string} resource
 * @property {string} before revision before the write
 * @property {string} after revision after it
 * @property {import('./json-ops.js').JsonOp[]} ops
 */

/**
 * @typedef {Object} HistoryEntry
 * @property {number} seq
 * @property {string} at
 * @property {'change' | 'refused' | 'checkpoint' | 'undo' | 'recover' | 'dismiss'} type
 * @property {Actor} actor
 * @property {string} command
 * @property {string | null} stage
 * @property {DocChange[]} [changes]
 * @property {string} [label]
 * @property {Record<string, string>} [revisions] a checkpoint's revision of every document
 * @property {{ resource: string, base: string, revision: string, content: unknown }} [draft] a refused save
 * @property {number} [undoes]
 * @property {number} [resolves] the refused draft a recovery or dismissal settles
 * @property {Array<{ path: any[], now: unknown, after: unknown }>} [kept] paths an undo left, changed again later
 */

/**
 * @param {'person' | 'agent'} kind
 * @param {{ name?: string, via?: 'page' | 'mcp' }} [about]
 * @returns {Actor}
 */
export function actorOf(kind, { name, via = 'page' } = {}) {
  return {
    kind,
    name: name || kind,
    via,
    trust: ACTOR_TRUST,
  };
}

/**
 * @param {string} folder
 */
export function createHistory(folder) {
  let file = join(folder, HISTORY_FILE);
  /** @type {HistoryEntry[] | null} */
  let cache = null;

  /** @returns {HistoryEntry[]} */
  let entries = () => {
    if (!cache) {
      cache = existsSync(file) ? readFileSync(file, 'utf8').split('\n').filter(Boolean).flatMap((line) => {
        try {
          return [JSON.parse(line)];
        } catch {
          // A line cut by a crash is skipped; every whole line before and after it still counts.
          return [];
        }
      }) : [];
    }
    return cache;
  };

  /**
   * @param {Omit<HistoryEntry, 'seq' | 'at'> & { at?: string }} entry
   * @returns {HistoryEntry}
   */
  let append = (entry) => {
    let list = entries();
    let recorded = {
      seq: (list.at(-1)?.seq ?? 0) + 1,
      at: entry.at ?? new Date().toISOString(),
      ...entry,
    };
    appendFileSync(file, `${JSON.stringify(recorded)}\n`);
    list.push(recorded);
    return recorded;
  };

  /**
   * The content of a document at an earlier revision, rebuilt from the current content by taking back the recorded
   * changes after it; null when the history does not reach it (a change made outside the editor in between).
   *
   * @param {string} resource
   * @param {unknown} current
   * @param {string} currentRevision
   * @param {string} revision
   */
  let contentAt = (resource, current, currentRevision, revision) => {
    let doc = current;
    let at = currentRevision;
    for (let entry of [...entries()].reverse()) {
      if (at === revision) return doc;
      let change = entry.changes?.find((item) => item.resource === resource);
      if (!change) continue;
      if (change.after !== at) return null;
      doc = undoOps(doc, change.ops);
      at = change.before;
    }
    return at === revision ? doc : null;
  };

  /**
   * Refused drafts nobody has recovered or dismissed yet.
   */
  let openDrafts = () => {
    let settled = new Set(entries().map((entry) => entry.resolves).filter(Boolean));
    return entries().filter((entry) => entry.type === 'refused' && !settled.has(entry.seq));
  };

  return {
    file,
    entries,
    append,
    contentAt,
    openDrafts,
    /**
     * @param {number} seq
     */
    get: (seq) => entries().find((entry) => entry.seq === seq) ?? null,
    /**
     * Where the folder stands for whoever opens it again: the last checkpoint, the stage of the last write, what
     * changed since that checkpoint by whom, and the refused drafts still to settle.
     */
    resume: () => {
      let list = entries();
      let checkpoint = [...list].reverse().find((entry) => entry.type === 'checkpoint') ?? null;
      let since = list.filter((entry) => entry.seq > (checkpoint?.seq ?? 0) && entry.type !== 'checkpoint');
      let count = (kind) => since.filter((entry) => entry.actor.kind === kind && entry.changes?.length).length;
      return {
        entries: list.length,
        checkpoint: checkpoint && {
          seq: checkpoint.seq,
          label: checkpoint.label,
          at: checkpoint.at,
          stage: checkpoint.stage,
          by: checkpoint.actor,
        },
        stage: [...list].reverse().find((entry) => entry.stage)?.stage ?? null,
        last: list.at(-1) ? summarize(/** @type {HistoryEntry} */ (list.at(-1))) : null,
        sinceCheckpoint: {
          person: count('person'),
          agent: count('agent'),
        },
        drafts: openDrafts().map(summarize),
        trust: ACTOR_TRUST,
      };
    },
    /**
     * Entries newest first, without their operations unless asked.
     *
     * @param {{ limit?: number, since?: number, ops?: boolean }} [options]
     */
    list: ({ limit = LIST_LIMIT, since = 0, ops = false } = {}) => [...entries()].reverse()
      .filter((entry) => entry.seq > since).slice(0, limit).map((entry) => (ops ? entry : summarize(entry))),
  };
}

/**
 * An entry for lists: who, what and where, the paths it changed, and whether it can be undone.
 *
 * @param {HistoryEntry} entry
 */
export function summarize(entry) {
  let { changes, draft, kept, ...rest } = entry;
  return {
    ...rest,
    ...(changes ? {
      changes: changes.map(({ resource, before, after, ops }) => ({
        resource,
        before,
        after,
        paths: ops.map((op) => op.path),
      })),
    } : {}),
    ...(draft ? {
      draft: {
        resource: draft.resource,
        base: draft.base,
        revision: draft.revision,
      },
    } : {}),
    ...(kept ? { kept: kept.map((item) => item.path) } : {}),
    undoable: Boolean(changes?.some((change) => change.ops.length)),
  };
}

/**
 * The changes one write made to the documents, from their contents and revisions before and after.
 *
 * @param {Record<string, { content: unknown, revision: string }>} before
 * @param {Record<string, { content: unknown, revision: string }>} after
 * @returns {DocChange[]}
 */
export function changesBetween(before, after) {
  return Object.keys(after).filter((resource) => before[resource].revision !== after[resource].revision).map((resource) => ({
    resource,
    before: before[resource].revision,
    after: after[resource].revision,
    ops: diffJson(before[resource].content, after[resource].content),
  }));
}
