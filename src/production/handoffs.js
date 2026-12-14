// Handoffs: a finding one side hands to the other through the shared workflow. A person marks a point or a box on the
// canvas (an avatar's, a scene's stage) or picks a quality finding, writes what is wrong, and hands it off; an agent
// reads it with its context (the revision seen, the layer or object, the coordinates, the time, the pose and the
// captured frame), works on it and responds with what it did; a person accepts the response or reopens the handoff.
// Either side may hand off; only a person accepts, never the one who responded. Each write goes through the operation
// layer as a document of its own (production.handoffs.json), so it is in the history and can be undone like any
// change; the captured frames are files beside it (handoffs/<id>.png) that an undo leaves in place.

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { sha256Hex } from '../hash.js';

export const HANDOFF_FILE = 'production.handoffs.json';
export const HANDOFF_FRAMES = 'handoffs';
const SCHEMA = 'robla-handoffs';
const STATES = new Set([
  'open',
  'responded',
  'accepted',
]);
/** The largest captured frame a handoff keeps. */
const FRAME_MAX_BYTES = 8 * 1024 * 1024;
const PNG_DATA_URL = /^data:image\/png;base64,/;

export const HANDOFF_READS = new Set([
  'handoff.list',
  'handoff.frame',
]);
export const HANDOFF_WRITES = new Set([
  'handoff.create',
  'handoff.respond',
  'handoff.decide',
]);
/** Only a person decides a handoff: agent tools never offer it and the endpoints refuse an agent. */
export const HANDOFF_PERSON = new Set([
  'handoff.decide',
]);

export const HANDOFF_DESCRIPTIONS = {
  'handoff.list': 'The handoffs of this folder, newest first: findings a person (or an agent) handed off with a note, the revision of the document they saw, the layer or object, the coordinates (in the frame and on the canvas or stage), the time, the pose and a captured frame (frameFile, a local PNG; or handoff.frame). State open, responded (with the responses) or accepted (with who decided).',
  'handoff.frame': 'The captured frame of a handoff as a PNG data URL.',
  'handoff.create': 'Hand off a finding: a note, the target (layer, actor or object), and what the canvas showed (revision, point or box, time, pose, the frame as a PNG data URL). Any side may hand off.',
  'handoff.respond': 'Respond to a handoff with what was done (and the history entry or revision it made); it waits for a person to accept it or reopen it.',
  'handoff.decide': 'Accept a handoff\'s response, or reopen it with a note. People only, and never the one who responded.',
};

/**
 * @param {any} doc
 * @returns {string[]}
 */
export function validateHandoffs(doc) {
  let errors = [];
  if (doc?.schema !== SCHEMA || doc.version !== 1) errors.push(`schema must be ${SCHEMA} version 1`);
  if (!Array.isArray(doc?.items)) return [...errors, 'items must be a list'];
  let ids = new Set();
  for (let item of doc.items) {
    if (!/^ho-\d{4,}$/.test(item.id ?? '')) errors.push(`bad handoff id ${item.id}`);
    if (ids.has(item.id)) errors.push(`duplicate handoff ${item.id}`);
    ids.add(item.id);
    if (!STATES.has(item.state)) errors.push(`${item.id}: bad state ${item.state}`);
    if (!item.note) errors.push(`${item.id}: a handoff needs a note`);
  }
  return errors;
}

export const HANDOFF_RESOURCE = {
  file: HANDOFF_FILE,
  validate: validateHandoffs,
};

/**
 * @param {{ folder: string, operations: ReturnType<typeof import('./operations.js').createOperations> }} options
 */
export function handoffCommands({ folder, operations }) {
  let load = () => operations.read('handoffs').content ?? {
    schema: SCHEMA,
    version: 1,
    items: [],
  };
  let find = (doc, id) => {
    let item = doc.items.find((entry) => entry.id === id);
    if (!item) throw new Error(`no handoff ${id}: handoff.list names them`);
    return item;
  };
  let frameFile = (item) => (item.frame ? join(folder, item.frame.file) : null);
  /**
   * @param {string} command
   * @param {import('./history.js').Actor} actor
   * @param {(doc: any) => any} update returns the handoff it changed
   */
  let change = (command, actor, update) => operations.record({
    actor,
    command,
  }, () => {
    let doc = structuredClone(load());
    let item = update(doc);
    operations.write('handoffs', doc);
    return item;
  }).result;
  let who = (actor) => ({
    by: actor.name,
    kind: actor.kind,
    via: actor.via,
  });

  /** @type {Record<string, (input: any, actor: import('./history.js').Actor) => any>} */
  let commands = {
    'handoff.list': ({ state } = {}) => {
      let items = load().items.filter((item) => !state || item.state === state);
      return {
        open: items.filter((item) => item.state !== 'accepted').length,
        handoffs: items.toReversed().map((item) => ({
          ...item,
          frameFile: frameFile(item),
        })),
      };
    },
    'handoff.frame': ({ id }) => {
      let item = find(load(), id);
      let file = frameFile(item);
      if (!file || !existsSync(file)) throw new Error(`handoff ${id} has no captured frame`);
      return {
        id,
        ...item.frame,
        dataUrl: `data:image/png;base64,${readFileSync(file).toString('base64')}`,
      };
    },
    'handoff.create': ({ note, target, revision, point, box, space, frameSize, timeMs, pose, finding, frame }, actor) => {
      let png = null;
      if (frame) {
        if (!PNG_DATA_URL.test(frame)) throw new Error('frame must be a PNG data URL');
        png = Buffer.from(frame.replace(PNG_DATA_URL, ''), 'base64');
        if (png.length > FRAME_MAX_BYTES) throw new Error(`the frame is over ${FRAME_MAX_BYTES} bytes`);
      }
      return change('handoff.create', actor, (doc) => {
        let last = Math.max(0, ...doc.items.map((item) => Number(item.id.slice(3))));
        let id = `ho-${String(last + 1).padStart(4, '0')}`;
        let file = `${HANDOFF_FRAMES}/${id}.png`;
        if (png) {
          mkdirSync(join(folder, HANDOFF_FRAMES), { recursive: true });
          writeFileSync(join(folder, file), png);
        }
        let item = {
          id,
          state: 'open',
          note,
          ...who(actor),
          at: new Date().toISOString(),
          target: target ?? null,
          seen: {
            revision: revision ?? null,
            revisions: operations.revisions(),
          },
          point: point ?? null,
          box: box ?? null,
          space: space ?? null,
          frameSize: frameSize ?? null,
          timeMs: timeMs ?? null,
          pose: pose ?? null,
          finding: finding ?? null,
          frame: png ? {
            file,
            sha256: sha256Hex(png),
            bytes: png.length,
          } : null,
          responses: [],
          decision: null,
        };
        doc.items.push(item);
        return item;
      });
    },
    'handoff.respond': ({ id, note, ref }, actor) => change('handoff.respond', actor, (doc) => {
      let item = find(doc, id);
      if (item.state === 'accepted') throw new Error(`handoff ${id} is accepted already: a person reopens it first`);
      item.responses.push({
        ...who(actor),
        at: new Date().toISOString(),
        note,
        ref: ref ?? null,
        revisions: operations.revisions(),
      });
      item.state = 'responded';
      return item;
    }),
    'handoff.decide': ({ id, verdict, note = '' }, actor) => change('handoff.decide', actor, (doc) => {
      if (actor.kind !== 'person') throw new Error('only a person decides a handoff');
      let item = find(doc, id);
      let response = item.responses.at(-1);
      if (verdict === 'accepted' && item.state === 'accepted') throw new Error(`handoff ${id} is accepted already`);
      if (verdict === 'accepted' && response?.by === actor.name) throw new Error(`${actor.name} responded to handoff ${id} and cannot also accept it`);
      item.state = verdict === 'accepted' ? 'accepted' : 'open';
      item.decision = {
        verdict,
        by: actor.name,
        at: new Date().toISOString(),
        note,
      };
      return item;
    }),
  };
  return {
    has: (/** @type {string} */ name) => Object.hasOwn(commands, name),
    run: (/** @type {string} */ name, /** @type {any} */ input, /** @type {any} */ actor) => commands[name](input ?? {}, actor),
  };
}
