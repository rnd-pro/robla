import { PubSub } from '@symbiotejs/symbiote';
import { PRODUCTION_TEXT } from './production-text.js';

/**
 * The production history of the tab in front, character or scene, published as the `HISTORY` named context for the
 * Changes panel: where the folder stands (resume), refused drafts to settle and the recorded entries.
 */
export const historyContext = PubSub.registerCtx({
  resumeText: '',
  drafts: [],
  entries: [],
  writable: false,
  noDrafts: true,
  noEntries: true,
}, 'HISTORY');

/** @type {WeakMap<object, { overrides: any, base: string }>} */
const drafts = new WeakMap();

/**
 * The inspector's overrides of a character tab: `overrides` while they differ from the saved ones (a draft not to
 * lose on a reload, null when there is none), and `base`, the revision of out/overrides.json they are based on.
 *
 * @param {object} session
 */
export function overridesDraftOf(session) {
  if (!drafts.has(session)) {
    drafts.set(session, {
      overrides: null,
      base: 'none',
    });
  }
  return /** @type {{ overrides: any, base: string }} */ (drafts.get(session));
}

/** The session the Changes panel shows: the tab in front. */
let shown = null;
let reading = 0;

/** The session of the tab in front, character or scene. */
export const frontSession = () => shown;

/**
 * Show the history of a session (the tab in front) and read it again.
 *
 * @param {any} session an EditorSession or a SceneSession
 */
export function showHistoryOf(session) {
  shown = session;
  return readHistory();
}

/** Read the shown session's history again. */
export async function readHistory() {
  let session = shown;
  if (!session) return;
  let ticket = ++reading;
  let listed = await session.client.call('history.list', { limit: 30 }).catch(() => null);
  if (!listed || ticket !== reading) return;
  historyContext.multiPub({
    resumeText: PRODUCTION_TEXT.resume(listed.resume),
    writable: session.state.writable,
    drafts: listed.resume.drafts.map((entry) => ({
      seq: entry.seq,
      summary: PRODUCTION_TEXT.draftSummary(entry),
      writable: session.state.writable,
      onMerge: () => settle('history.recover', { seq: entry.seq, prefer: 'theirs' }),
      onMine: () => settle('history.recover', { seq: entry.seq, prefer: 'mine' }),
      onDismiss: () => settle('history.dismiss', { seq: entry.seq }),
    })),
    entries: listed.entries.map((entry) => ({
      seq: entry.seq,
      summary: PRODUCTION_TEXT.entrySummary(entry),
      meta: PRODUCTION_TEXT.entryMeta(entry),
      kind: entry.actor.kind,
      canUndo: session.state.writable && entry.undoable && !entry.undone,
      onUndo: () => settle('history.undo', { seq: entry.seq }),
    })),
    noDrafts: !listed.resume.drafts.length,
    noEntries: !listed.entries.length,
  });
}

/**
 * A person's history write, on the state as it is now: the page reads it first, so a recovery after a refused save
 * is not refused again. A scene's unsaved edits are saved first, as before any other write.
 *
 * @param {string} name
 * @param {Record<string, unknown>} input
 */
export async function settle(name, input) {
  let session = shown;
  if (!session) return null;
  let scene = session.kind === 'scene';
  if (scene && session.state.dirty && name === 'history.undo') await session.save();
  await session.client.call(scene ? 'scene.get' : 'workspace.get');
  let result = await session.write(name, input).catch(() => null);
  let overrides = result?.resource === 'overrides' || result?.resources?.some((entry) => entry.resource === 'overrides' && entry.reverted.length);
  if (!scene && overrides) {
    // The overrides changed under the inspector: it takes the file again.
    overridesDraftOf(session).overrides = null;
    await session.open();
  }
  await readHistory();
  return result;
}

/**
 * @param {string} label
 */
export function checkpoint(label) {
  return settle('history.checkpoint', { label });
}
