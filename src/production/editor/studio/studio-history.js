/**
 * Undo and redo for the Studio bar over the folder's production history (row 65: `history.list` entries, newest
 * first, and the selective `history.undo` by `seq`). The history has no redo command: a redo is the undo of an undo
 * entry, and undoing that redo is the undo of a redo entry. So, among the entries that changed something and are not
 * undone yet:
 * - Undo takes the newest change (a write, a recovery, or a redo);
 * - Redo takes the newest undo of a change, unless a change was written after it (a new change ends the redo chain,
 *   as in any editor). Redo entries are passed over, so several undos can be redone one after another.
 * An agent may undo only an agent's change (row 65's rule): `actorKind` 'agent' leaves a person's entries out.
 * Pure: the bar shows what the targets say, and the shell runs `history.undo` with their `seq`.
 */

/**
 * @typedef {Object} HistoryListEntry
 * @property {number} seq
 * @property {string} type 'change' | 'refused' | 'checkpoint' | 'undo' | 'recover' | 'dismiss'
 * @property {{ kind: 'person' | 'agent', name?: string }} actor
 * @property {string} command
 * @property {number} [undoes] the entry an undo took back
 * @property {boolean} [undoable] it changed a document
 * @property {boolean} [undone] a later undo took it back
 */

/**
 * @param {HistoryListEntry} entry
 * @param {Map<number, HistoryListEntry>} bySeq
 * @returns {'change' | 'undo' | 'redo' | null}
 */
export function roleOf(entry, bySeq) {
  if (entry.type === 'change' || entry.type === 'recover') return 'change';
  if (entry.type !== 'undo') return null;
  // An undo whose target is outside the listed page is taken as an undo of a change.
  return bySeq.get(entry.undoes ?? -1)?.type === 'undo' ? 'redo' : 'undo';
}

/**
 * @param {HistoryListEntry[]} entries
 * @param {'person' | 'agent'} [actorKind]
 */
export function historyTargets(entries, actorKind = 'person') {
  let newestFirst = [...entries].sort((a, b) => b.seq - a.seq);
  let bySeq = new Map(newestFirst.map((entry) => [entry.seq, entry]));
  let open = newestFirst.filter((entry) => entry.undoable && !entry.undone && (actorKind === 'person' || entry.actor?.kind === 'agent'));
  let undo = open.find((entry) => ['change', 'redo'].includes(roleOf(entry, bySeq) ?? '')) ?? null;
  let redo = null;
  for (let entry of open) {
    let role = roleOf(entry, bySeq);
    if (role === 'change') break;
    if (role === 'undo') {
      redo = entry;
      break;
    }
  }
  return {
    undo,
    redo,
  };
}

/**
 * What an entry did, for the button's tooltip: "scene.save by agent".
 *
 * @param {HistoryListEntry | null} entry
 * @param {HistoryListEntry[]} entries
 */
export function describeEntry(entry, entries) {
  if (!entry) return '';
  let target = entry.type === 'undo' ? entries.find((item) => item.seq === entry.undoes) ?? entry : entry;
  let who = target.actor?.name || target.actor?.kind || '';
  return who ? `${target.command} (${who})` : target.command;
}
