import { PubSub } from '@symbiotejs/symbiote';
import { actorStatesAt } from '../../scene/timeline.js';
import { captureCanvas } from './editor-capture.js';
import { frontSession, readHistory } from './editor-history.js';
import { editor, editorContext } from './editor-session.js';
import { PRODUCTION_TEXT } from './production-text.js';

/**
 * The handoffs of the tab in front and the annotation in progress, published as the `REVIEW` named context for the
 * Handoffs panel. A person marks a point or a box on the canvas the tab shows (the avatar viewport, the scene stage),
 * picks what it is about and writes a note; the handoff carries the revision seen, the coordinates, the time, the pose
 * and the frame captured with the mark drawn on it. Writes go to the same commands an agent's tools call.
 */
export const reviewContext = PubSub.registerCtx({
  handoffs: [],
  noHandoffs: true,
  writable: false,
  annotating: false,
  marked: false,
  markText: '',
  targets: [],
  findingText: '',
}, 'REVIEW');

/** How far a press must move to mark a box instead of a point, in CSS pixels. */
const BOX_MIN_PX = 6;
const MARK_COLOR = '#ff2d55';

/**
 * @typedef {Object} Annotation
 * @property {HTMLCanvasElement} canvas
 * @property {HTMLElement} overlay
 * @property {{ x: number, y: number, width: number, height: number } | null} frameBox the mark in frame pixels
 * @property {{ x: number, y: number } | null} framePoint
 * @property {any} finding a quality finding handed off with it
 */

/** @type {Annotation | null} */
let annotation = null;
let reading = 0;

let shell = () => /** @type {any} */ (document.querySelector('robla-avatar-editor'));
let actorKind = () => (editor.agentDriving ? 'agent' : 'person');

/** What the canvas's frame pixels are in: the avatar canvas (a source layer), the scene stage, or the frame itself. */
function spaceOf(session, canvas) {
  if (session.kind === 'scene') {
    let doc = session.state.doc;
    let stage = doc?.compositions[session.state.composition]?.stage;
    return stage ? {
      space: 'stage',
      sx: stage.width / canvas.width,
      sy: stage.height / canvas.height,
    } : null;
  }
  return canvas.closest('robla-layer-viewport') ? {
    space: 'canvas',
    sx: 1,
    sy: 1,
  } : null;
}

/**
 * What a handoff can be about in the tab in front, with the one in view first chosen.
 *
 * @param {any} session
 */
function targetsOf(session) {
  if (session.kind === 'scene') {
    let doc = session.state.doc;
    let chosen = session.state.selected;
    return [
      {
        value: '',
        label: PRODUCTION_TEXT.wholeTarget('scene'),
      },
      ...(doc?.layers ?? []).map((layer) => ({
        value: `layer:${layer.id}`,
        label: `layer ${layer.id}`,
      })),
      ...(doc?.actors ?? []).map((actor) => ({
        value: `actor:${actor.id}`,
        label: `actor ${actor.id}`,
      })),
    ].map((option) => ({
      ...option,
      chosen: option.value === chosen,
    }));
  }
  let slots = session.workspace?.slots ?? {};
  let shown = annotation?.canvas.closest('robla-layer-viewport') ? session.state.view : null;
  let focus = annotation?.finding?.slot ?? shown?.slot;
  return [
    {
      value: '',
      label: PRODUCTION_TEXT.wholeTarget('avatar'),
    },
    ...Object.entries(slots).map(([slotId, slot]) => {
      let variant = slotId === focus ? annotation?.finding?.variant ?? shown?.variant ?? slot.selected : slot.selected;
      return {
        value: `layer:${slotId}:${variant}`,
        label: `${slotId} / ${variant}`,
      };
    }),
  ].map((option) => ({
    ...option,
    chosen: Boolean(focus) && option.value.startsWith(`layer:${focus}:`),
  }));
}

/** The pose the tab shows: the avatar's mood and speech and the view, or each scene actor's state at the time. */
function poseOf(session) {
  if (session.kind === 'scene') {
    let doc = session.state.doc;
    return doc ? {
      composition: session.state.composition,
      playing: session.state.playing,
      actors: actorStatesAt(doc, session.state.playheadMs),
    } : null;
  }
  return {
    view: session.state.mode,
    mood: editor.liveElement?.getAttribute('mood') || editorContext.read('performMood'),
    speaking: editorContext.read('performSpeaking') || null,
  };
}

function removeOverlay() {
  annotation?.overlay.remove();
  annotation = null;
  reviewContext.multiPub({
    annotating: false,
    marked: false,
    markText: '',
    findingText: '',
  });
}

/**
 * Put a marking layer over the canvas in view: a press marks a point, a drag a box.
 *
 * @param {any} [finding] a quality finding to hand off with the mark
 */
export async function annotate(finding = null) {
  removeOverlay();
  let session = frontSession();
  let canvas = await shell()?.viewportCanvas();
  if (!session || !canvas) {
    session?.set({
      notice: PRODUCTION_TEXT.annotateHint,
    });
    return;
  }
  let rect = canvas.getBoundingClientRect();
  let overlay = document.createElement('div');
  Object.assign(overlay.style, {
    position: 'fixed',
    left: `${rect.left}px`,
    top: `${rect.top}px`,
    width: `${rect.width}px`,
    height: `${rect.height}px`,
    cursor: 'crosshair',
    zIndex: '1000',
    outline: `1px dashed ${MARK_COLOR}`,
  });
  overlay.setAttribute('aria-label', PRODUCTION_TEXT.annotateHint);
  let box = document.createElement('div');
  Object.assign(box.style, {
    position: 'absolute',
    border: `2px solid ${MARK_COLOR}`,
    pointerEvents: 'none',
  });
  box.hidden = true;
  overlay.append(box);
  document.body.append(overlay);
  annotation = {
    canvas,
    overlay,
    frameBox: null,
    framePoint: null,
    finding,
  };
  let start = null;
  let toFrame = (x, y) => ({
    x: (x / rect.width) * canvas.width,
    y: (y / rect.height) * canvas.height,
  });
  let draw = (from, to) => {
    Object.assign(box.style, {
      left: `${Math.min(from.x, to.x)}px`,
      top: `${Math.min(from.y, to.y)}px`,
      width: `${Math.max(2, Math.abs(to.x - from.x))}px`,
      height: `${Math.max(2, Math.abs(to.y - from.y))}px`,
    });
    box.hidden = false;
  };
  overlay.addEventListener('pointerdown', (event) => {
    start = {
      x: event.offsetX,
      y: event.offsetY,
    };
    overlay.setPointerCapture(event.pointerId);
  });
  overlay.addEventListener('pointermove', (event) => {
    if (start) draw(start, { x: event.offsetX, y: event.offsetY });
  });
  overlay.addEventListener('pointerup', (event) => {
    if (!start || !annotation) return;
    let end = {
      x: event.offsetX,
      y: event.offsetY,
    };
    let isBox = Math.hypot(end.x - start.x, end.y - start.y) >= BOX_MIN_PX;
    draw(isBox ? start : { x: end.x - 4, y: end.y - 4 }, isBox ? end : { x: end.x + 4, y: end.y + 4 });
    let a = toFrame(Math.min(start.x, end.x), Math.min(start.y, end.y));
    let b = toFrame(Math.max(start.x, end.x), Math.max(start.y, end.y));
    annotation.frameBox = isBox ? {
      x: a.x,
      y: a.y,
      width: b.x - a.x,
      height: b.y - a.y,
    } : null;
    annotation.framePoint = isBox ? null : toFrame(end.x, end.y);
    start = null;
    let space = spaceOf(session, canvas);
    reviewContext.multiPub({
      marked: true,
      markText: PRODUCTION_TEXT.marked({
        box: annotation.frameBox,
        at: annotation.frameBox ?? annotation.framePoint,
        space: space?.space ?? 'frame',
      }),
    });
  });
  reviewContext.multiPub({
    annotating: true,
    marked: false,
    markText: PRODUCTION_TEXT.marked(null),
    targets: targetsOf(session),
    findingText: finding ? `${finding.check ?? finding.id}: ${finding.message}` : '',
  });
}

export const cancelAnnotation = removeOverlay;

/**
 * The captured frame with the mark drawn on it, as a PNG data URL.
 *
 * @param {Annotation} current
 */
async function markedFrame(current) {
  let shot = await captureCanvas(current.canvas);
  let image = new Image();
  image.src = shot.dataUrl;
  await image.decode();
  let canvas = document.createElement('canvas');
  canvas.width = image.naturalWidth;
  canvas.height = image.naturalHeight;
  let context = /** @type {CanvasRenderingContext2D} */ (canvas.getContext('2d'));
  context.drawImage(image, 0, 0);
  context.strokeStyle = MARK_COLOR;
  context.lineWidth = Math.max(2, canvas.width / 300);
  let mark = current.frameBox ?? {
    x: (current.framePoint?.x ?? 0) - 8,
    y: (current.framePoint?.y ?? 0) - 8,
    width: 16,
    height: 16,
  };
  context.strokeRect(mark.x, mark.y, mark.width, mark.height);
  return canvas.toDataURL('image/png');
}

/** Scale a point or box from frame pixels into the canvas's own units. */
function scaled(value, space) {
  if (!value || !space) return value;
  return Object.fromEntries(Object.entries(value).map(([key, number]) => [key, ['x', 'width'].includes(key) ? number * space.sx : number * space.sy]));
}

/**
 * Hand off the marked finding with its note and target.
 *
 * @param {string} note
 * @param {string} targetKey `layer:<slot>:<variant>`, `layer:<id>`, `actor:<id>`, or '' for the whole avatar or scene
 */
export async function handOff(note, targetKey) {
  let session = frontSession();
  let current = annotation;
  if (!session || !current) return null;
  let [kind, id, variant] = targetKey.split(':');
  let space = spaceOf(session, current.canvas);
  let scene = session.kind === 'scene';
  let item = await session.client.call('handoff.create', {
    note,
    target: kind ? {
      kind,
      id,
      ...(variant ? { variant } : {}),
    } : {
      kind: scene ? 'scene' : 'avatar',
      id: session.id,
    },
    ...(session.client.revision ? { revision: session.client.revision } : {}),
    ...(current.framePoint ? { point: scaled(current.framePoint, space) } : {}),
    ...(current.frameBox ? { box: scaled(current.frameBox, space) } : {}),
    space: space?.space ?? 'frame',
    frameSize: {
      width: current.canvas.width,
      height: current.canvas.height,
    },
    ...(scene ? { timeMs: session.state.playheadMs } : {}),
    pose: poseOf(session),
    ...(current.finding ? { finding: current.finding } : {}),
    frame: await markedFrame(current),
  }, {
    actor: actorKind(),
    write: true,
  }).catch((error) => {
    session.set({
      notice: error.message,
    });
    return null;
  });
  if (!item) return null;
  removeOverlay();
  session.set({
    notice: PRODUCTION_TEXT.handedOff(item),
  });
  await Promise.all([
    readHandoffs(),
    readHistory(),
  ]);
  return item;
}

/**
 * A person's (or a driving agent's) response or decision on a handoff.
 *
 * @param {string} name handoff.respond or handoff.decide
 * @param {Record<string, unknown>} input
 */
async function settleHandoff(name, input) {
  let session = frontSession();
  if (!session) return;
  await session.client.call(name, input, {
    actor: actorKind(),
    write: true,
  }).catch((error) => session.set({
    notice: error.message,
  }));
  await Promise.all([
    readHandoffs(),
    readHistory(),
  ]);
}

/**
 * @param {any} item
 */
async function showFrame(item) {
  let frame = await frontSession()?.client.call('handoff.frame', { id: item.id }).catch(() => null);
  if (!frame) return;
  reviewContext.pub('handoffs', reviewContext.read('handoffs').map((row) => (row.id === item.id ? {
    ...row,
    frameUrl: frame.dataUrl,
    hasFrameUrl: true,
  } : row)));
}

/** Read the handoffs of the tab in front again. */
export async function readHandoffs() {
  let session = frontSession();
  if (!session) return;
  let ticket = ++reading;
  let listed = await session.client.call('handoff.list').catch(() => null);
  if (!listed || ticket !== reading) return;
  let writable = session.state.writable;
  reviewContext.multiPub({
    writable,
    noHandoffs: !listed.handoffs.length,
    handoffs: listed.handoffs.map((item) => ({
      id: item.id,
      state: item.state,
      summary: PRODUCTION_TEXT.handoffSummary(item),
      meta: PRODUCTION_TEXT.handoffMeta(item),
      responses: item.responses.map((response) => PRODUCTION_TEXT.responseText(response)).join('\n'),
      decision: PRODUCTION_TEXT.decisionText(item.decision),
      hasFrame: Boolean(item.frame),
      hasFrameUrl: false,
      frameUrl: '',
      canRespond: writable && item.state !== 'accepted',
      canDecide: writable && item.state !== 'accepted' && !editor.agentDriving,
      canReopen: writable && item.state === 'accepted' && !editor.agentDriving,
      onFrame: () => showFrame(item),
      onRespond: (/** @type {Event} */ event) => {
        let input = /** @type {HTMLInputElement | null} */ ((/** @type {HTMLElement} */ (event.target)).closest('li')?.querySelector('input'));
        let note = input?.value.trim();
        if (!note) {
          input?.focus();
          return undefined;
        }
        return settleHandoff('handoff.respond', {
          id: item.id,
          note,
        });
      },
      onAccept: () => settleHandoff('handoff.decide', {
        id: item.id,
        verdict: 'accepted',
      }),
      onReopen: () => {
        let note = globalThis.prompt(PRODUCTION_TEXT.reopenAsk) ?? '';
        return settleHandoff('handoff.decide', {
          id: item.id,
          verdict: 'reopened',
          note,
        });
      },
    })),
  });
}
