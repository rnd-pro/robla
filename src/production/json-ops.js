// Changes of a JSON document as a list of operations, each a path with the value before and after. The editor's
// history keeps them per accepted write, so one change can be taken back on its own (`revertOps`) while later changes
// to other paths stay, and a refused draft can be merged onto the version that refused it (`mergeDraft`). Arrays
// whose items all carry a unique `id` (decisions, issues, snapshots, layers, cues) are compared item by item; any
// other array is one value. Pure functions, for Node and the editor page alike.

/**
 * A path segment: an object key, or `{ id }` for the item of an id-keyed array.
 *
 * @typedef {string | { id: string | number }} PathSegment
 */

/**
 * @typedef {Object} JsonOp
 * @property {PathSegment[]} path
 * @property {unknown} [before] absent: the path did not exist
 * @property {unknown} [after] absent: the path was removed
 */

const isObject = (value) => Boolean(value) && typeof value === 'object' && !Array.isArray(value);

/**
 * @param {unknown} a
 * @param {unknown} b
 * @returns {boolean}
 */
export function deepEqual(a, b) {
  if (a === b) return true;
  if (Array.isArray(a) && Array.isArray(b)) return a.length === b.length && a.every((item, index) => deepEqual(item, b[index]));
  if (isObject(a) && isObject(b)) {
    let keys = Object.keys(a);
    return keys.length === Object.keys(b).length && keys.every((key) => Object.hasOwn(b, key) && deepEqual(a[key], b[key]));
  }
  return false;
}

/**
 * @param {unknown} list
 */
function keyedArray(list) {
  if (!Array.isArray(list) || !list.length) return false;
  let ids = new Set();
  for (let item of list) {
    if (!isObject(item) || !['string', 'number'].includes(typeof item.id) || ids.has(item.id)) return false;
    ids.add(item.id);
  }
  return true;
}

/**
 * Two arrays compared item by item: both keyed (or empty) and the items they share in the same order, so a change of
 * order stays one change of the whole array.
 *
 * @param {unknown} a
 * @param {unknown} b
 */
function keyedPair(a, b) {
  let keyedOrEmpty = (list) => keyedArray(list) || (Array.isArray(list) && !list.length);
  if (!keyedOrEmpty(a) || !keyedOrEmpty(b) || !(keyedArray(a) || keyedArray(b))) return false;
  let ids = new Set(/** @type {any[]} */ (b).map((item) => item.id));
  let shared = /** @type {any[]} */ (a).map((item) => item.id).filter((id) => ids.has(id));
  let order = /** @type {any[]} */ (b).map((item) => item.id).filter((id) => shared.includes(id));
  return shared.every((id, index) => order[index] === id);
}

/**
 * @param {Record<string, unknown>} op
 * @param {'before' | 'after'} side
 * @param {unknown} value
 */
function withSide(op, side, value) {
  if (value !== undefined) op[side] = structuredClone(value);
  return op;
}

/**
 * The operations that turn `a` into `b`.
 *
 * @param {unknown} a
 * @param {unknown} b
 * @param {PathSegment[]} [path]
 * @returns {JsonOp[]}
 */
export function diffJson(a, b, path = []) {
  if (deepEqual(a, b)) return [];
  if (isObject(a) && isObject(b)) {
    let keys = new Set([
      ...Object.keys(a),
      ...Object.keys(b),
    ]);
    return [...keys].flatMap((key) => diffJson(a[key], b[key], [
      ...path,
      key,
    ]));
  }
  if (keyedPair(a, b)) {
    let before = new Map(/** @type {any[]} */ (a).map((item) => [item.id, item]));
    let after = new Map(/** @type {any[]} */ (b).map((item) => [item.id, item]));
    let ids = new Set([
      ...before.keys(),
      ...after.keys(),
    ]);
    return [...ids].flatMap((id) => diffJson(before.get(id), after.get(id), [
      ...path,
      { id },
    ]));
  }
  return [withSide(withSide({ path }, 'before', a), 'after', b)];
}

/**
 * @param {unknown} doc
 * @param {PathSegment[]} path
 * @returns {unknown} undefined when the path does not exist
 */
export function getAt(doc, path) {
  let node = doc;
  for (let segment of path) {
    if (typeof segment === 'object') node = Array.isArray(node) ? node.find((item) => item?.id === segment.id) : undefined;
    else node = isObject(node) ? node[segment] : undefined;
    if (node === undefined) return undefined;
  }
  return node;
}

/**
 * Set (or with `undefined`, remove) the value at a path of a copy of `doc`; missing objects on the way are created.
 *
 * @param {unknown} doc
 * @param {PathSegment[]} path
 * @param {unknown} value
 * @returns {unknown} the changed copy
 */
export function setAt(doc, path, value) {
  if (!path.length) return value === undefined ? undefined : structuredClone(value);
  let [segment, ...rest] = path;
  if (typeof segment === 'object') {
    let list = Array.isArray(doc) ? [...doc] : [];
    let index = list.findIndex((item) => item?.id === segment.id);
    let next = setAt(index >= 0 ? list[index] : undefined, rest, value);
    if (next === undefined) {
      if (index >= 0) list.splice(index, 1);
    } else if (index >= 0) {
      list[index] = next;
    } else {
      list.push(next);
    }
    return list;
  }
  let object = isObject(doc) ? { ...doc } : {};
  let next = setAt(object[segment], rest, value);
  if (next === undefined) delete object[segment];
  else object[segment] = next;
  return object;
}

/**
 * Take back the operations of one change, newest first: a path goes back to its value before the change when it
 * still holds the value the change left; a path changed again since keeps the later value and is reported as kept.
 *
 * @param {unknown} doc
 * @param {JsonOp[]} ops
 * @returns {{ doc: unknown, reverted: PathSegment[][], kept: Array<{ path: PathSegment[], now: unknown, after: unknown }> }}
 */
export function revertOps(doc, ops) {
  let reverted = [];
  let kept = [];
  for (let op of [...ops].reverse()) {
    let now = getAt(doc, op.path);
    if (deepEqual(now, op.after)) {
      doc = setAt(doc, op.path, op.before);
      reverted.push(op.path);
    } else {
      kept.push({
        path: op.path,
        now,
        after: op.after,
      });
    }
  }
  return {
    doc,
    reverted,
    kept,
  };
}

/**
 * Apply the operations of a change backwards whatever the document holds now: the version before the change.
 *
 * @param {unknown} doc
 * @param {JsonOp[]} ops
 */
export function undoOps(doc, ops) {
  for (let op of [...ops].reverse()) doc = setAt(doc, op.path, op.before);
  return doc;
}

/**
 * Merge a draft made on `base` onto `theirs`, the version saved since: each path the draft changed takes the draft's
 * value unless `theirs` changed it too, to something else (a conflict, which keeps their value unless `prefer` is
 * `mine`).
 *
 * @param {unknown} base the version the draft was made on (null when unknown: every difference is a conflict)
 * @param {unknown} mine the draft
 * @param {unknown} theirs the version on disk
 * @param {{ prefer?: 'mine' | 'theirs' }} [options]
 * @returns {{ doc: unknown, applied: PathSegment[][], conflicts: Array<{ path: PathSegment[], base: unknown, mine: unknown, theirs: unknown }> }}
 */
export function mergeDraft(base, mine, theirs, { prefer = 'theirs' } = {}) {
  let doc = theirs;
  let applied = [];
  let conflicts = [];
  let ops = base == null ? diffJson(theirs, mine) : diffJson(base, mine);
  for (let op of ops) {
    let now = getAt(theirs, op.path);
    let untouched = base != null && deepEqual(now, op.before);
    if (untouched || deepEqual(now, op.after)) {
      doc = setAt(doc, op.path, op.after);
      applied.push(op.path);
      continue;
    }
    conflicts.push({
      path: op.path,
      base: base == null ? undefined : op.before,
      mine: op.after,
      theirs: now,
    });
    if (prefer === 'mine') doc = setAt(doc, op.path, op.after);
  }
  return {
    doc,
    applied,
    conflicts,
  };
}

/**
 * A path as text: `layers[id=sky].depth`.
 *
 * @param {PathSegment[]} path
 */
export function pathText(path) {
  return path.map((segment, index) => (typeof segment === 'object' ? `[id=${segment.id}]` : `${index ? '.' : ''}${segment}`)).join('') || '(document)';
}
